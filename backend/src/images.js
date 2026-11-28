// Icon uploads for player listings: decode, re-encode and fingerprint.
//
// Every upload is decoded and re-encoded on the server as a 256x256 WebP. That throws away
// metadata (EXIF, GPS), anything hidden after the image data, and extra animation frames,
// so the only thing we ever serve is pixels we produced ourselves.
//
// Duplicates are caught with a difference hash (dHash): shrink to 9x8 greyscale and record,
// for each pixel, whether it is brighter than its right-hand neighbour. That gives 64 bits that
// barely change when a picture is resized, recompressed or slightly recoloured, so two icons
// within a few bits of each other are the same picture.
import fs from 'node:fs';
import sharp from 'sharp';

export const ICON_SIZE = 256;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
// Two icons whose hashes differ in this many bits or fewer count as the same picture.
export const SAME_PICTURE_BITS = 8;

export class ImageError extends Error {
  status = 400;
}

// "data:image/png;base64,...." -> Buffer
export function decodeDataUrl(raw) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(raw ?? ''));
  if (!m) throw new ImageError('icon must be an image, sent as a base64 data URL');
  if (!TYPES.has(m[1].toLowerCase())) throw new ImageError('icon must be a PNG, JPEG, WebP or GIF');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new ImageError('icon is empty');
  if (buf.length > MAX_UPLOAD_BYTES) throw new ImageError('icon must be 3 MB or smaller');
  return buf;
}

// Returns { webp, jpeg, hash }: the icon we store and serve, a JPEG copy for moderation, and its dHash.
export async function processIcon(buf) {
  let square;
  try {
    const img = sharp(buf, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) throw new Error('no size');
    if (meta.width < 32 || meta.height < 32) throw new ImageError('icon must be at least 32x32 pixels');
    // Rotate by the EXIF orientation, then centre-crop to a square. Output keeps no metadata.
    square = await img
      .rotate()
      .resize(ICON_SIZE, ICON_SIZE, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#16181d' })
      .png()
      .toBuffer();
  } catch (err) {
    if (err instanceof ImageError) throw err;
    throw new ImageError("That file couldn't be read as an image");
  }
  const [webp, jpeg, hash] = await Promise.all([
    sharp(square).webp({ quality: 85 }).toBuffer(),
    sharp(square).jpeg({ quality: 85 }).toBuffer(),
    dHash(square),
  ]);
  return { webp, jpeg, hash };
}

// 64-bit difference hash, as 16 hex characters.
export async function dHash(buf) {
  const px = await sharp(buf).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) bits = (bits << 1n) | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1n : 0n);
  }
  return bits.toString(16).padStart(16, '0');
}

export function hammingDistance(a, b) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

// Hashes of the catalogue's own artwork (frontend/public/meme-artwork), made by
// `npm run hash-artwork`, so nobody can relist an existing meme's picture under a new name.
let artwork = null;
export function artworkHashes() {
  if (!artwork) {
    try {
      artwork = JSON.parse(fs.readFileSync(new URL('./artworkHashes.json', import.meta.url), 'utf8'));
    } catch {
      artwork = {};
    }
  }
  return artwork;
}
