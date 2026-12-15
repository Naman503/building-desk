import { PHOTO_LIMITS } from '@building-desk/shared';
import sharp from 'sharp';
import { HttpError } from './problem';

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Bigger than any phone photo; stops decompression bombs before they are decoded. */
const MAX_INPUT_PIXELS = 50_000_000;
const FULL_SIZE = 2048;
const THUMB_SIZE = 480;

export type ProcessedPhoto = {
  full: { bytes: Buffer; width: number; height: number };
  thumb: { bytes: Buffer };
};

export const unsupportedPhoto = () =>
  new HttpError(415, 'unsupported_photo', 'Photos must be JPEG, PNG or WebP images');

/**
 * Turns an uploaded file into the two JPEGs we store. The type is read from the file's own
 * bytes, never from its name or declared Content-Type. Re-encoding drops every bit of metadata
 * (EXIF, GPS position, camera serial numbers) after the orientation has been applied, and
 * anything that is not really an image fails here.
 */
export async function processPhoto(input: Uint8Array): Promise<ProcessedPhoto> {
  if (input.byteLength > PHOTO_LIMITS.maxBytes) {
    throw new HttpError(413, 'photo_too_large', 'Photos can be at most 8 MB');
  }
  const options = { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' } as const;
  let format: string | undefined;
  try {
    format = (await sharp(input, options).metadata()).format;
  } catch {
    throw unsupportedPhoto();
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) throw unsupportedPhoto();

  try {
    const full = await sharp(input, options)
      .rotate()
      .resize({ width: FULL_SIZE, height: FULL_SIZE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(full.data)
      .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: 'cover' })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return {
      full: { bytes: full.data, width: full.info.width, height: full.info.height },
      thumb: { bytes: thumb },
    };
  } catch {
    // Valid header, broken or truncated pixel data.
    throw unsupportedPhoto();
  }
}
