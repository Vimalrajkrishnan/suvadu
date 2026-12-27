import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import { AlbumRecord, SmartAlbumRules } from '../shared/types';

interface PersistedAlbums {
  version: 2;
  albums: AlbumRecord[];
}

function makeAlbumId(): string {
  return `a_${crypto.randomBytes(5).toString('hex')}`;
}

class AlbumStore {
  private storePath = '';
  private albums: AlbumRecord[] = [];
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    const userData = app.getPath('userData');
    this.storePath = path.join(userData, 'albums-v2.json');
    this.loadFromDisk();
    this.initialized = true;
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.storePath)) {
      this.albums = [];
      return;
    }
    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedAlbums>;
      this.albums = Array.isArray(parsed.albums) ? parsed.albums : [];
    } catch {
      this.albums = [];
    }
  }

  private save(): void {
    if (!this.storePath) return;
    try {
      const data: PersistedAlbums = { version: 2, albums: this.albums };
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmp, this.storePath);
    } catch (err) {
      console.error('Failed to save albums-v2.json:', err);
    }
  }

  getAll(): AlbumRecord[] {
    this.init();
    return [...this.albums].sort((a, b) => b.createdAt - a.createdAt);
  }

  create(input: {
    title: string;
    description?: string;
    isSmart?: boolean;
    rules?: SmartAlbumRules;
    photoIds?: string[];
  }): AlbumRecord[] {
    this.init();
    const title = input.title.trim();
    if (!title) return this.getAll();
    const ids = Array.from(new Set(input.photoIds || []));
    const album: AlbumRecord = {
      id: makeAlbumId(),
      title,
      description: input.description?.trim() || undefined,
      isSmart: Boolean(input.isSmart),
      rules: input.isSmart ? input.rules || {} : undefined,
      photoIds: input.isSmart ? [] : ids,
      coverPhotoId: !input.isSmart && ids.length > 0 ? ids[0] : null,
      createdAt: Date.now(),
    };
    this.albums.unshift(album);
    this.save();
    return this.getAll();
  }

  rename(albumId: string, title: string): AlbumRecord[] {
    this.init();
    const trimmed = title.trim();
    const album = this.albums.find((a) => a.id === albumId);
    if (album && trimmed) {
      album.title = trimmed;
      this.save();
    }
    return this.getAll();
  }

  delete(albumId: string): AlbumRecord[] {
    this.init();
    this.albums = this.albums.filter((a) => a.id !== albumId);
    this.save();
    return this.getAll();
  }

  addPhotos(albumId: string, photoIds: string[]): AlbumRecord[] {
    this.init();
    const album = this.albums.find((a) => a.id === albumId);
    if (album && !album.isSmart) {
      const set = new Set(album.photoIds);
      for (const id of photoIds) set.add(id);
      album.photoIds = Array.from(set);
      if (!album.coverPhotoId && album.photoIds.length > 0) {
        album.coverPhotoId = album.photoIds[0];
      }
      this.save();
    }
    return this.getAll();
  }

  removePhoto(albumId: string, photoId: string): AlbumRecord[] {
    this.init();
    const album = this.albums.find((a) => a.id === albumId);
    if (album && !album.isSmart) {
      album.photoIds = album.photoIds.filter((id) => id !== photoId);
      if (album.coverPhotoId === photoId) {
        album.coverPhotoId = album.photoIds[0] ?? null;
      }
      this.save();
    }
    return this.getAll();
  }

  purgeDeletedPhoto(photoId: string): void {
    this.init();
    let changed = false;
    for (const album of this.albums) {
      if (album.photoIds.includes(photoId)) {
        album.photoIds = album.photoIds.filter((id) => id !== photoId);
        if (album.coverPhotoId === photoId) {
          album.coverPhotoId = album.photoIds[0] ?? null;
        }
        changed = true;
      }
    }
    if (changed) this.save();
  }
}

export const albumStore = new AlbumStore();
