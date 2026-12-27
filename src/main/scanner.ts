import fs from 'fs';
import path from 'path';
import exifr from 'exifr';
import { BrowserWindow } from 'electron';
import { PhotoRecord, ScanProgress, ScanSummary } from '../shared/types';
import { libraryStore, normalizeWinPath, photoIdForPath } from './store';
import { deleteThumb } from './thumbnails';
import { readFileHeader } from './fileHeader';

export const SUPPORTED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.tiff',
  '.tif',
  '.heic',
  '.heif',
  '.avif',
  '.ico',
]);

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '$recycle.bin',
  'system volume information',
  'windows',
  'appdata',
]);

const EXIF_EXTENSIONS = new Set(['.jpg', '.jpeg', '.tiff', '.tif', '.heic', '.heif', '.webp', '.avif']);

let activeScan = false;
let cancelRequested = false;

export function cancelActiveScan(): void {
  if (activeScan) {
    cancelRequested = true;
  }
}

function sendToWindow(win: BrowserWindow | null, channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
}

function formatShutterSpeed(exposureTime: number | undefined): string | undefined {
  if (!exposureTime || exposureTime <= 0) return undefined;
  if (exposureTime >= 1) return `${Number(exposureTime.toFixed(1))}s`;
  return `1/${Math.round(1 / exposureTime)}s`;
}

function toTimestamp(val: unknown): number | undefined {
  if (!val) return undefined;
  if (val instanceof Date && !isNaN(val.getTime())) return val.getTime();
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  return undefined;
}

async function readExifFast(filePath: string, ext: string): Promise<Partial<PhotoRecord>> {
  if (!EXIF_EXTENSIONS.has(ext)) return {};
  try {
    // Pass a bounded in-memory header Buffer so exifr never opens/leaks FileHandles ([DEP0137])
    const header = await readFileHeader(filePath, 131072);
    if (!header) return {};
    const exif = await exifr.parse(header, {
      tiff: true,
      exif: true,
      gps: true,
      jfif: false,
      ihdr: true,
      translateKeys: true,
      reviveValues: true,
    });
    if (!exif) return {};

    const width = Number(exif.ExifImageWidth || exif.ImageWidth || 0) || 0;
    const height = Number(exif.ExifImageHeight || exif.ImageHeight || 0) || 0;
    const orientation = typeof exif.Orientation === 'number' ? exif.Orientation : 1;
    // Swap reported width/height for rotated EXIF orientations 5-8
    const swapped = orientation >= 5 && orientation <= 8;

    return {
      width: swapped ? height : width,
      height: swapped ? width : height,
      dateTaken: toTimestamp(exif.DateTimeOriginal || exif.CreateDate),
      cameraMake: typeof exif.Make === 'string' ? exif.Make.trim() || undefined : undefined,
      cameraModel: typeof exif.Model === 'string' ? exif.Model.trim() || undefined : undefined,
      aperture: exif.FNumber ? `f/${Number(Number(exif.FNumber).toFixed(1))}` : undefined,
      shutterSpeed: formatShutterSpeed(exif.ExposureTime),
      iso: typeof exif.ISO === 'number' ? exif.ISO : undefined,
      focalLength: exif.FocalLength ? `${Math.round(Number(exif.FocalLength))}mm` : undefined,
      latitude: typeof exif.latitude === 'number' ? exif.latitude : undefined,
      longitude: typeof exif.longitude === 'number' ? exif.longitude : undefined,
    };
  } catch {
    return {};
  }
}

async function collectImageFiles(
  rootDir: string,
  onDiscover: (count: number) => void
): Promise<string[]> {
  const results: string[] = [];
  const stack: string[] = [rootDir];
  let lastEmit = 0;

  while (stack.length > 0 && !cancelRequested) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (cancelRequested) break;
      const name = entry.name;
      if (name.startsWith('.') || name.startsWith('$')) continue;

      const fullPath = path.join(current, name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(name.toLowerCase())) {
          stack.push(fullPath);
        }
      } else if (entry.isFile()) {
        const ext = path.extname(name).toLowerCase();
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          results.push(fullPath);
        }
      }
    }

    const now = Date.now();
    if (now - lastEmit > 120) {
      onDiscover(results.length);
      lastEmit = now;
    }
  }

  onDiscover(results.length);
  return results;
}

export async function scanFolder(
  rawFolderPath: string,
  mainWindow: BrowserWindow | null
): Promise<ScanSummary> {
  const folderPath = libraryStore.addWatchedFolder(normalizeWinPath(rawFolderPath));
  const startTime = Date.now();
  activeScan = true;
  cancelRequested = false;

  const progress: ScanProgress = {
    isScanning: true,
    folderPath,
    discovered: 0,
    processed: 0,
    added: 0,
    updated: 0,
    removed: 0,
    skipped: 0,
    currentFile: 'Discovering photos…',
  };

  sendToWindow(mainWindow, 'scan:progress', progress);

  const files = await collectImageFiles(folderPath, (count) => {
    progress.discovered = count;
    sendToWindow(mainWindow, 'scan:progress', { ...progress });
  });

  const seenIds = new Set<string>();
  let lastProgressEmit = 0;

  for (let i = 0; i < files.length; i++) {
    if (cancelRequested) break;

    const filePath = normalizeWinPath(files[i]);
    const id = photoIdForPath(filePath);
    seenIds.add(id);
    const fileName = path.basename(filePath);
    progress.currentFile = fileName;

    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size === 0) {
        progress.skipped++;
        progress.processed++;
        continue;
      }

      const existing = libraryStore.getPhoto(id);
      const mtime = Math.round(stat.mtimeMs);

      if (existing && existing.fileSize === stat.size && existing.dateModified === mtime) {
        progress.skipped++;
      } else {
        const ext = path.extname(fileName).toLowerCase();
        const exif = await readExifFast(filePath, ext);
        const record: PhotoRecord = {
          id,
          filePath,
          fileName,
          folderPath: path.dirname(filePath),
          ext,
          fileSize: stat.size,
          width: exif.width ?? existing?.width ?? 0,
          height: exif.height ?? existing?.height ?? 0,
          dateTaken: exif.dateTaken ?? mtime,
          dateModified: mtime,
          rotation: existing?.rotation ?? 0,
          isFavorite: existing?.isFavorite ?? false,
          cameraMake: exif.cameraMake,
          cameraModel: exif.cameraModel,
          aperture: exif.aperture,
          shutterSpeed: exif.shutterSpeed,
          iso: exif.iso,
          focalLength: exif.focalLength,
          latitude: exif.latitude,
          longitude: exif.longitude,
        };

        libraryStore.upsertPhoto(record);
        if (existing) {
          progress.updated++;
          deleteThumb(id); // invalidate stale cached thumbnail on file modification
        } else {
          progress.added++;
        }
      }
    } catch {
      progress.skipped++;
    }

    progress.processed++;

    // Periodic save & UI progress push (keeps UI silky smooth and avoids O(N²) disk writes)
    const now = Date.now();
    if (now - lastProgressEmit > 100 || i === files.length - 1) {
      sendToWindow(mainWindow, 'scan:progress', { ...progress });
      lastProgressEmit = now;
      // Yield briefly to event loop
      await new Promise((r) => setImmediate(r));
    }

    if ((progress.added + progress.updated) > 0 && (progress.added + progress.updated) % 100 === 0) {
      libraryStore.scheduleSave(true);
    }
  }

  // Remove stale records for deleted files (only if scan completed without cancellation)
  if (!cancelRequested) {
    const existingInFolder = libraryStore.getPhotosInFolder(folderPath);
    for (const p of existingInFolder) {
      if (!seenIds.has(p.id)) {
        libraryStore.deletePhoto(p.id);
        deleteThumb(p.id);
        progress.removed++;
      }
    }
  }

  libraryStore.scheduleSave(true);

  const summary: ScanSummary = {
    folderPath,
    added: progress.added,
    updated: progress.updated,
    removed: progress.removed,
    skipped: progress.skipped,
    totalInFolder: seenIds.size,
    durationMs: Date.now() - startTime,
    cancelled: cancelRequested,
  };

  activeScan = false;
  cancelRequested = false;

  sendToWindow(mainWindow, 'scan:progress', {
    ...progress,
    isScanning: false,
    currentFile: '',
  });
  sendToWindow(mainWindow, 'library:updated', libraryStore.getSnapshot());
  sendToWindow(mainWindow, 'scan:complete', summary);

  return summary;
}

export async function rescanAllFolders(mainWindow: BrowserWindow | null): Promise<void> {
  const folders = libraryStore.getWatchedFolders();
  for (const folder of folders) {
    if (cancelRequested) break;
    if (fs.existsSync(folder)) {
      await scanFolder(folder, mainWindow);
    }
  }
}
