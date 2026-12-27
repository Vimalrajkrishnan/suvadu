import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { TagsSnapshot } from '../shared/types';

interface PersistedTags {
  version: 2;
  tagsByPhoto: Record<string, string[]>;
  scannedPhotoIds: string[];
}

class TagStore {
  private storePath = '';
  private tagsByPhoto: Record<string, string[]> = {};
  private scannedSet = new Set<string>();
  private saveTimer: NodeJS.Timeout | null = null;
  private isDirty = false;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    const userData = app.getPath('userData');
    this.storePath = path.join(userData, 'tags-v2.json');
    this.loadFromDisk();
    this.initialized = true;
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.storePath)) return;
    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedTags>;
      if (parsed.tagsByPhoto && typeof parsed.tagsByPhoto === 'object') {
        this.tagsByPhoto = parsed.tagsByPhoto;
      }
      if (Array.isArray(parsed.scannedPhotoIds)) {
        this.scannedSet = new Set(parsed.scannedPhotoIds);
      }
    } catch {
      this.tagsByPhoto = {};
      this.scannedSet.clear();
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
      this.saveTimer = setTimeout(() => this.flushSave(), 500);
    }
  }

  flushSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.isDirty || !this.storePath) return;
    try {
      const data: PersistedTags = {
        version: 2,
        tagsByPhoto: this.tagsByPhoto,
        scannedPhotoIds: Array.from(this.scannedSet),
      };
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmp, this.storePath);
      this.isDirty = false;
    } catch (err) {
      console.error('Failed to save tags-v2.json:', err);
    }
  }

  savePhotoTags(photoId: string, tags: string[]): TagsSnapshot {
    this.init();
    const clean = Array.from(
      new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))
    );
    if (clean.length > 0) {
      this.tagsByPhoto[photoId] = clean;
    } else {
      delete this.tagsByPhoto[photoId];
    }
    this.scannedSet.add(photoId);
    this.scheduleSave();
    return this.getSnapshot();
  }

  purgeDeletedPhoto(photoId: string): void {
    this.init();
    let changed = false;
    if (this.scannedSet.delete(photoId)) changed = true;
    if (this.tagsByPhoto[photoId]) {
      delete this.tagsByPhoto[photoId];
      changed = true;
    }
    if (changed) this.scheduleSave();
  }

  resetAll(): TagsSnapshot {
    this.init();
    this.tagsByPhoto = {};
    this.scannedSet.clear();
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  getSnapshot(): TagsSnapshot {
    this.init();
    return {
      tagsByPhoto: { ...this.tagsByPhoto },
      scannedPhotoIds: Array.from(this.scannedSet),
    };
  }
}

export const tagStore = new TagStore();
