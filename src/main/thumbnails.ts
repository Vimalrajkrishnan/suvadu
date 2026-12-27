import fs from 'fs';
import path from 'path';
import exifr from 'exifr';
import { app } from 'electron';
import { readFileHeader } from './fileHeader';

const EXIF_THUMB_EXTS = new Set(['.jpg', '.jpeg', '.tif', '.tiff']);
const MAX_CONCURRENT = 4;

let thumbsDir = '';
let activeCount = 0;
const waitQueue: Array<() => void> = [];
const inflight = new Map<string, Promise<Buffer | null>>();

export function initThumbsDir(): string {
  if (!thumbsDir) {
    thumbsDir = path.join(app.getPath('userData'), 'thumbs');
    if (!fs.existsSync(thumbsDir)) {
      fs.mkdirSync(thumbsDir, { recursive: true });
    }
  }
  return thumbsDir;
}

export function getThumbPath(photoId: string): string {
  return path.join(initThumbsDir(), `${photoId}.jpg`);
}

export function deleteThumb(photoId: string): void {
  const thumbPath = getThumbPath(photoId);
  fs.promises.unlink(thumbPath).catch(() => {});
}

function isCompleteJpeg(buf: Buffer | Uint8Array): boolean {
  return (
    buf.byteLength >= 4 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[buf.byteLength - 2] === 0xff &&
    buf[buf.byteLength - 1] === 0xd9
  );
}

export async function saveThumbBuffer(photoId: string, bytes: Uint8Array): Promise<boolean> {
  if (!photoId || !/^[a-f0-9]+$/i.test(photoId)) return false;
  if (!bytes || bytes.byteLength < 64 || bytes.byteLength > 2 * 1024 * 1024) return false;
  // Never persist truncated/corrupted JPEGs (prevents half-gray thumbnails)
  if (!isCompleteJpeg(bytes)) return false;
  const thumbPath = getThumbPath(photoId);
  const tmpPath = `${thumbPath}.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, bytes);
    await fs.promises.rename(tmpPath, thumbPath);
    return true;
  } catch {
    fs.promises.unlink(tmpPath).catch(() => {});
    return false;
  }
}

function acquireSlot(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) {
    activeCount++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeCount++;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

async function readOrExtractThumb(photoId: string, filePath: string): Promise<Buffer | null> {
  const thumbPath = getThumbPath(photoId);

  // 1. Ultra-fast disk cache check (<0.3ms), rejecting truncated legacy thumbs
  try {
    const cached = await fs.promises.readFile(thumbPath);
    if (isCompleteJpeg(cached)) {
      return cached;
    }
    // Auto-purge corrupt truncated thumbnail so it gets rebuilt cleanly
    fs.promises.unlink(thumbPath).catch(() => {});
  } catch {
    // Not cached yet
  }

  // 2. Fast header-only EXIF thumbnail extraction (~1ms, zero full image decode, zero main-thread freeze)
  const ext = path.extname(filePath).toLowerCase();
  if (!EXIF_THUMB_EXTS.has(ext)) {
    return null;
  }

  await acquireSlot();
  try {
    // Re-check disk cache after waiting for slot
    try {
      const cached = await fs.promises.readFile(thumbPath);
      if (isCompleteJpeg(cached)) return cached;
      fs.promises.unlink(thumbPath).catch(() => {});
    } catch {
      // Continue
    }

    // Read header once with guaranteed FileHandle close (avoids exifr [DEP0137] FD leak)
    const header = await readFileHeader(filePath, 131072);
    if (!header) return null;

    // Only reuse embedded EXIF thumbnail when orientation is upright (1 or unset),
    // because some cameras store un-rotated EXIF thumbnails. Otherwise let Chromium
    // decode & cache an exact EXIF-oriented thumbnail asynchronously on its worker threads.
    const orientation = await exifr.orientation(header).catch(() => 1);
    if (orientation && orientation !== 1) {
      return null;
    }

    const raw = await exifr.thumbnail(header).catch(() => null);
    if (raw && raw.length > 512) {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      // Verify JPEG EOI marker (0xFF 0xD9) — never cache/serve a truncated EXIF thumbnail!
      if (!isCompleteJpeg(buf)) {
        return null;
      }
      void saveThumbBuffer(photoId, buf);
      return buf;
    }
    return null;
  } finally {
    releaseSlot();
  }
}

export function getOrCreateThumb(photoId: string, filePath: string): Promise<Buffer | null> {
  const existing = inflight.get(photoId);
  if (existing) return existing;

  const task = readOrExtractThumb(photoId, filePath).finally(() => {
    inflight.delete(photoId);
  });
  inflight.set(photoId, task);
  return task;
}
