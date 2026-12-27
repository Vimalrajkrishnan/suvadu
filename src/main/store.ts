import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import { LibrarySnapshot, PhotoRecord } from '../shared/types';

interface PersistedData {
  version: 2;
  watchedFolders: string[];
  photos: PhotoRecord[];
}

export function normalizeWinPath(p: string): string {
  const resolved = path.resolve(p);
  return resolved.endsWith(path.sep) && resolved.length > 3
    ? resolved.slice(0, -1)
    : resolved;
}

export function photoIdForPath(filePath: string): string {
  const key = normalizeWinPath(filePath).toLowerCase();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
}

export function isPathInside(filePath: string, folderPath: string): boolean {
  const normFile = normalizeWinPath(filePath).toLowerCase();
  const normFolder = normalizeWinPath(folderPath).toLowerCase();
  if (normFile === normFolder) return true;
  const prefix = normFolder.endsWith(path.sep) ? normFolder : normFolder + path.sep;
  return normFile.startsWith(prefix);
}

class LibraryStore {
  private storePath = '';
  private watchedFolders: string[] = [];
  private photosMap = new Map<string, PhotoRecord>();
  private saveTimer: NodeJS.Timeout | null = null;
  private isDirty = false;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    const userData = app.getPath('userData');
    if (!fs.existsSync(userData)) {
      fs.mkdirSync(userData, { recursive: true });
    }
    this.storePath = path.join(userData, 'library-v2.json');
    this.loadFromDisk();
    this.initialized = true;
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.storePath)) {
      this.watchedFolders = [];
      this.photosMap.clear();
      return;
    }

    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      if (Array.isArray(parsed.watchedFolders)) {
        this.watchedFolders = parsed.watchedFolders.map(normalizeWinPath);
      }
      if (Array.isArray(parsed.photos)) {
        this.photosMap.clear();
        for (const p of parsed.photos) {
          if (p && p.id && p.filePath) {
            this.photosMap.set(p.id, p);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load library-v2.json, starting fresh:', err);
      this.watchedFolders = [];
      this.photosMap.clear();
    }
  }

  scheduleSave(immediate = false): void {
    this.isDirty = true;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (immediate) {
      this.flushSave();
    } else {
      this.saveTimer = setTimeout(() => {
        this.flushSave();
      }, 400);
    }
  }

  flushSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.isDirty || !this.storePath) return;

    try {
      const data: PersistedData = {
        version: 2,
        watchedFolders: this.watchedFolders,
        photos: Array.from(this.photosMap.values()),
      };
      const tmpPath = `${this.storePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmpPath, this.storePath);
      this.isDirty = false;
    } catch (err) {
      console.error('Failed to save library-v2.json:', err);
    }
  }

  getSnapshot(): LibrarySnapshot {
    return {
      watchedFolders: [...this.watchedFolders],
      photos: Array.from(this.photosMap.values()),
    };
  }

  getWatchedFolders(): string[] {
    return [...this.watchedFolders];
  }

  addWatchedFolder(folderPath: string): string {
    const normalized = normalizeWinPath(folderPath);
    const exists = this.watchedFolders.some(
      (f) => f.toLowerCase() === normalized.toLowerCase()
    );
    if (!exists) {
      this.watchedFolders.push(normalized);
      this.watchedFolders.sort((a, b) => a.localeCompare(b));
      this.scheduleSave(true);
    }
    return normalized;
  }

  removeWatchedFolder(folderPath: string): LibrarySnapshot {
    const normalized = normalizeWinPath(folderPath);
    this.watchedFolders = this.watchedFolders.filter(
      (f) => f.toLowerCase() !== normalized.toLowerCase()
    );
    // Keep photos that are still inside another watched folder
    for (const [id, photo] of this.photosMap.entries()) {
      if (isPathInside(photo.filePath, normalized)) {
        const coveredByOther = this.watchedFolders.some((wf) =>
          isPathInside(photo.filePath, wf)
        );
        if (!coveredByOther) {
          this.photosMap.delete(id);
        }
      }
    }
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  getPhoto(id: string): PhotoRecord | undefined {
    return this.photosMap.get(id);
  }

  upsertPhoto(photo: PhotoRecord): void {
    this.photosMap.set(photo.id, photo);
    this.isDirty = true;
  }

  deletePhoto(id: string): boolean {
    const removed = this.photosMap.delete(id);
    if (removed) {
      this.scheduleSave();
    }
    return removed;
  }

  getPhotosInFolder(folderPath: string): PhotoRecord[] {
    const result: PhotoRecord[] = [];
    for (const photo of this.photosMap.values()) {
      if (isPathInside(photo.filePath, folderPath)) {
        result.push(photo);
      }
    }
    return result;
  }

  toggleFavorite(photoId: string): boolean {
    const photo = this.photosMap.get(photoId);
    if (!photo) return false;
    photo.isFavorite = !photo.isFavorite;
    this.scheduleSave();
    return photo.isFavorite;
  }

  rotatePhoto(photoId: string, delta: 90 | -90): 0 | 90 | 180 | 270 {
    const photo = this.photosMap.get(photoId);
    if (!photo) return 0;
    const next = (((photo.rotation || 0) + delta + 360) % 360) as 0 | 90 | 180 | 270;
    photo.rotation = next;
    this.scheduleSave();
    return next;
  }
}

export const libraryStore = new LibraryStore();
