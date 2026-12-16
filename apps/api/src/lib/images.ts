import { PHOTO_LIMITS } from '@building-desk/shared';
import sharp, { type Metadata } from 'sharp';
import { HttpError } from './problem';

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/**
 * Covers phone photos up to 24 MP with room to spare (the mobile app sends 2048 px). A PNG or
 * WebP this size still decodes to about 128 MB, so decompression bombs stop before decoding.
 */
export const MAX_INPUT_PIXELS = 32_000_000;
/** Decodes running at once; further uploads wait their turn instead of adding memory. */
const MAX_CONCURRENT_JOBS = 2;
let running = 0;
const waiting: Array<() => void> = [];

async function withJobSlot<T>(job: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_JOBS) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await job();
  } finally {
    // Hand the slot straight to the next waiter, or give it back.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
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
  return withJobSlot(() => decodeAndClean(input));
}

async function decodeAndClean(input: Uint8Array): Promise<ProcessedPhoto> {
  const options = { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' } as const;
  let meta: Metadata;
  try {
    // Only the header is read here, so the pixel cap is checked by hand just below.
    meta = await sharp(input, { ...options, limitInputPixels: false }).metadata();
  } catch {
    throw unsupportedPhoto();
  }
  if (!meta.format || !ACCEPTED_FORMATS.has(meta.format)) throw unsupportedPhoto();
  // Read from the header, so nothing has been decoded yet.
  if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_INPUT_PIXELS) {
    throw new HttpError(413, 'photo_too_large', 'Photos can be at most 32 megapixels');
  }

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
