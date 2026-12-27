import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import { libraryStore, normalizeWinPath, photoIdForPath } from './store';
import { cancelActiveScan, rescanAllFolders, scanFolder } from './scanner';
import { deleteThumb, saveThumbBuffer } from './thumbnails';
import { faceStore } from './faceStore';
import { albumStore } from './albumStore';
import { tagStore } from './tagStore';
import { findExactDuplicates } from './duplicates';
import { DetectedFaceInput, PhotoRecord, SmartAlbumRules } from '../shared/types';

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle('library:get', () => {
    return libraryStore.getSnapshot();
  });

  ipcMain.handle('dialog:pick-folder', async () => {
    const win = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      title: 'Select a photo folder to add to Suvadu',
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('library:add-scan-folder', async (_evt, folderPath?: string) => {
    const win = getMainWindow();
    let target = folderPath;
    if (!target) {
      const options: Electron.OpenDialogOptions = {
        properties: ['openDirectory'],
        title: 'Select a photo folder to add to Suvadu',
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return { folderPath: null, started: false };
      }
      target = result.filePaths[0];
    }
    // Kick off scan asynchronously so IPC returns immediately
    void scanFolder(target, win);
    return { folderPath: target, started: true };
  });

  ipcMain.handle('library:scan-folder', async (_evt, folderPath: string) => {
    if (!folderPath) return false;
    void scanFolder(folderPath, getMainWindow());
    return true;
  });

  ipcMain.handle('library:rescan-all', async () => {
    void rescanAllFolders(getMainWindow());
    return true;
  });

  ipcMain.handle('library:remove-folder', (_evt, folderPath: string) => {
    return libraryStore.removeWatchedFolder(folderPath);
  });

  ipcMain.handle('library:cancel-scan', () => {
    cancelActiveScan();
    return true;
  });

  ipcMain.handle('photo:toggle-favorite', (_evt, photoId: string) => {
    return libraryStore.toggleFavorite(photoId);
  });

  ipcMain.handle('photo:rotate', (_evt, photoId: string, delta: 90 | -90) => {
    return libraryStore.rotatePhoto(photoId, delta);
  });

  ipcMain.handle('photo:trash', async (_evt, photoId: string) => {
    const record = libraryStore.getPhoto(photoId);
    if (!record) return { ok: false, error: 'Photo not found in library' };
    try {
      await shell.trashItem(record.filePath);
      libraryStore.deletePhoto(photoId);
      deleteThumb(photoId);
      faceStore.removePhotoFaces(photoId);
      albumStore.purgeDeletedPhoto(photoId);
      tagStore.purgeDeletedPhoto(photoId);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to move file to Recycle Bin',
      };
    }
  });

  ipcMain.handle('photo:reveal', (_evt, filePath: string) => {
    if (filePath) {
      shell.showItemInFolder(filePath);
    }
  });

  ipcMain.handle('photo:copy-path', (_evt, filePath: string) => {
    if (filePath) {
      clipboard.writeText(filePath);
    }
  });

  ipcMain.handle('thumb:save', (_evt, photoId: string, bytes: Uint8Array) => {
    return saveThumbBuffer(photoId, bytes);
  });

  // Non-destructive editor: saves edited JPEG as a new sibling file next to original
  ipcMain.handle('photo:save-edited', async (_evt, photoId: string, jpegBytes: Uint8Array) => {
    const orig = libraryStore.getPhoto(photoId);
    if (!orig) return { ok: false, error: 'Original photo not found' };
    if (!jpegBytes || jpegBytes.byteLength < 64) {
      return { ok: false, error: 'Invalid image data' };
    }
    try {
      const dir = path.dirname(orig.filePath);
      const ext = path.extname(orig.fileName);
      const base = path.basename(orig.fileName, ext);
      let candidate = path.join(dir, `${base}_edited.jpg`);
      let counter = 2;
      while (fs.existsSync(candidate)) {
        candidate = path.join(dir, `${base}_edited_${counter}.jpg`);
        counter++;
      }
      await fs.promises.writeFile(candidate, jpegBytes);
      const stat = await fs.promises.stat(candidate);
      const norm = normalizeWinPath(candidate);
      const newRecord: PhotoRecord = {
        ...orig,
        id: photoIdForPath(norm),
        filePath: norm,
        fileName: path.basename(norm),
        ext: '.jpg',
        fileSize: stat.size,
        dateModified: Math.round(stat.mtimeMs),
        rotation: 0,
      };
      libraryStore.upsertPhoto(newRecord);
      libraryStore.scheduleSave(true);
      return { ok: true, photo: newRecord };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save edited copy',
      };
    }
  });

  // --- Phase 4: Albums & Smart Albums ---
  ipcMain.handle('albums:get', () => albumStore.getAll());
  ipcMain.handle(
    'albums:create',
    (
      _evt,
      input: {
        title: string;
        description?: string;
        isSmart?: boolean;
        rules?: SmartAlbumRules;
        photoIds?: string[];
      }
    ) => albumStore.create(input)
  );
  ipcMain.handle('albums:rename', (_evt, albumId: string, title: string) =>
    albumStore.rename(albumId, title)
  );
  ipcMain.handle('albums:delete', (_evt, albumId: string) =>
    albumStore.delete(albumId)
  );
  ipcMain.handle('albums:add-photos', (_evt, albumId: string, photoIds: string[]) =>
    albumStore.addPhotos(albumId, photoIds)
  );
  ipcMain.handle('albums:remove-photo', (_evt, albumId: string, photoId: string) =>
    albumStore.removePhoto(albumId, photoId)
  );

  // --- Phase 4: Exact Duplicate Finder ---
  ipcMain.handle('duplicates:find-exact', () => findExactDuplicates());

  // --- Phase 5: Visual / Object Tags & Exports ---
  ipcMain.handle('tags:get', () => tagStore.getSnapshot());
  ipcMain.handle('tags:save-photo', (_evt, photoId: string, tags: string[]) =>
    tagStore.savePhotoTags(photoId, tags)
  );
  ipcMain.handle('tags:reset', () => tagStore.resetAll());

  ipcMain.handle(
    'export:save-file',
    async (
      _evt,
      input: {
        defaultName: string;
        filterName: string;
        extension: string;
        bytes: Uint8Array;
      }
    ) => {
      const win = getMainWindow();
      const options: Electron.SaveDialogOptions = {
        defaultPath: path.join(app.getPath('pictures'), input.defaultName),
        filters: [{ name: input.filterName, extensions: [input.extension] }],
      };
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return { ok: false, cancelled: true };
      }
      try {
        await fs.promises.writeFile(result.filePath, input.bytes);
        return { ok: true, filePath: result.filePath };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to write export file',
        };
      }
    }
  );

  // --- Phase 2: Faces & People ---
  ipcMain.handle('faces:get', () => {
    return faceStore.getSnapshot();
  });

  ipcMain.handle('faces:save-photo', (_evt, photoId: string, faces: DetectedFaceInput[]) => {
    return faceStore.savePhotoFaces(photoId, faces);
  });

  ipcMain.handle('people:rename', (_evt, personId: string, name: string) => {
    return faceStore.renamePerson(personId, name);
  });

  ipcMain.handle('people:merge', (_evt, targetPersonId: string, sourcePersonId: string) => {
    return faceStore.mergePeople(targetPersonId, sourcePersonId);
  });

  ipcMain.handle('people:get-similar', (_evt, personId: string) => {
    return faceStore.getSimilarPeople(personId);
  });

  ipcMain.handle('people:dismiss-similar', (_evt, personA: string, personB: string) => {
    return faceStore.dismissSimilarPair(personA, personB);
  });

  ipcMain.handle('people:set-hidden', (_evt, personId: string, hidden: boolean) => {
    return faceStore.setPersonHidden(personId, hidden);
  });

  ipcMain.handle('people:set-cover-face', (_evt, personId: string, faceId: string) => {
    return faceStore.setPersonCoverFace(personId, faceId);
  });

  ipcMain.handle('people:set-dob', (_evt, personId: string, dob: string | null) => {
    return faceStore.setPersonDob(personId, dob);
  });

  ipcMain.handle(
    'faces:assign',
    (_evt, faceId: string, personId: string | null, newPersonName?: string) => {
      return faceStore.assignFaceToPerson(faceId, personId, newPersonName);
    }
  );

  ipcMain.handle('faces:reset', () => {
    return faceStore.resetAll();
  });

  ipcMain.handle('system:paths', () => {
    return {
      pictures: app.getPath('pictures'),
      downloads: app.getPath('downloads'),
      desktop: app.getPath('desktop'),
    };
  });

  ipcMain.handle('window:toggle-fullscreen', () => {
    const win = getMainWindow();
    if (!win) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });

  ipcMain.handle('window:set-fullscreen', (_evt, enabled: boolean) => {
    const win = getMainWindow();
    if (!win) return false;
    win.setFullScreen(Boolean(enabled));
    return win.isFullScreen();
  });

  ipcMain.handle('system:open-external', async (_evt, url: string) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });
}
