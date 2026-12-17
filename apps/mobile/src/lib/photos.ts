import { PHOTO_LIMITS, type RequestDetail } from '@building-desk/shared';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import BackupExclusion from '../../modules/backup-exclusion/src/BackupExclusionModule';
import { api } from './api';

/** A photo ready to upload: a JPEG kept in the app's own documents folder until it is sent. */
export type LocalPhoto = { uri: string; width: number; height: number };

/** The longest side sent. The server keeps at most 2048 px, so sending more only costs data. */
/**
 * How photos are saved before sending. With data saver on they are smaller and more compressed:
 * about a quarter of the bytes, still sharp enough to show the technician the problem.
 */
const QUALITY = {
  normal: { maxSide: 2048, compress: 0.85 },
  saver: { maxSide: 1280, compress: 0.6 },
} as const;

/**
 * Photos waiting to be sent live here rather than in the picker's cache, which iOS may empty
 * while a report waits in the outbox. The folder is private to the app and excluded from
 * iCloud and device backups (see modules/backup-exclusion): these are photos of the tenant's
 * home. Files are deleted as soon as they are sent or given up, and swept at startup.
 */
const folder = () => new Directory(BackupExclusion.privateFolder('report-photos'));

/** Where photos were kept before they moved out of backups; only swept now. */
const legacyFolder = () => new Directory(Paths.document, 'report-photos');

export type PickSource = 'camera' | 'library';

/**
 * Lets the tenant take or choose photos and returns them as JPEGs. Converting here means HEIC
 * photos from an iPhone camera are accepted, and resizing keeps uploads small on mobile data.
 * Returns null when the tenant cancels or does not allow the camera.
 */
export async function pickPhotos(
  source: PickSource,
  limit: number,
  saveData = false,
): Promise<LocalPhoto[] | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    // Location and camera details stay on the phone; the server strips them again anyway.
    exif: false,
  };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return null;
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      ...options,
      allowsMultipleSelection: limit > 1,
      selectionLimit: limit,
    });
  }
  if (result.canceled) return null;
  // One at a time: decoding several 48 MP photos at once can run the phone out of memory.
  // If one fails, the ones already converted are deleted, since nobody will own them.
  const converted: LocalPhoto[] = [];
  try {
    for (const asset of result.assets.slice(0, limit))
      converted.push(await toJpeg(asset, QUALITY[saveData ? 'saver' : 'normal']));
  } catch (err) {
    deletePhotos(converted.map((p) => p.uri));
    throw err;
  }
  return converted;
}

async function toJpeg(
  asset: ImagePicker.ImagePickerAsset,
  quality: { maxSide: number; compress: number },
): Promise<LocalPhoto> {
  const scale = Math.min(1, quality.maxSide / Math.max(asset.width, asset.height));
  const context = ImageManipulator.manipulate(asset.uri);
  if (scale < 1) {
    context.resize({
      width: Math.round(asset.width * scale),
      height: Math.round(asset.height * scale),
    });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality.compress });

  const kept = new File(folder(), `${Crypto.randomUUID()}.jpg`);
  await new File(saved.uri).move(kept);
  return { uri: kept.uri, width: saved.width, height: saved.height };
}

/**
 * Deletes photo files nothing refers to any more: ones left by a form that was open when the
 * app was killed, or by an upload that never finished. Call it at startup, before any form can
 * hold photos, with the files saved reports still need.
 */
export function sweepPhotos(keep: Set<string>) {
  for (const dir of [folder(), legacyFolder()]) {
    if (!dir.exists) continue;
    for (const entry of dir.list()) {
      if (entry instanceof File && !keep.has(entry.uri)) deletePhotos([entry.uri]);
    }
  }
}

/** Removes photos that were sent or are no longer wanted. Missing files are fine. */
export function deletePhotos(uris: string[]) {
  for (const uri of uris) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Already gone: nothing to clean up.
    }
  }
}

/**
 * Uploads one photo. The key makes a retry safe: if the first attempt reached the server, the
 * retry returns that photo instead of storing it twice.
 */
export function uploadPhoto(requestId: string, photo: { uri: string; key: string }) {
  const form = new FormData();
  // expo-file-system's File is a Blob, which Expo's fetch streams from disk. (The older
  // `{ uri, name, type }` part is not supported by it.)
  form.append('file', new File(photo.uri), 'photo.jpg');
  return api<RequestDetail>(`/requests/${encodeURIComponent(requestId)}/attachments`, {
    method: 'POST',
    body: form,
    headers: { 'idempotency-key': photo.key },
    timeoutMs: 60_000,
  });
}

export const photoLimit = PHOTO_LIMITS.maxPerRequest;
