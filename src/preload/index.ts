import { contextBridge, ipcRenderer } from 'electron';
import type {
  DetectedFaceInput,
  LibrarySnapshot,
  ScanProgress,
  ScanSummary,
  SmartAlbumRules,
  SuvaduAPI,
} from '../shared/types';

const api: SuvaduAPI = {
  getLibrary: () => ipcRenderer.invoke('library:get'),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  addAndScanFolder: (folderPath?: string) => ipcRenderer.invoke('library:add-scan-folder', folderPath),
  scanFolder: (folderPath: string) => ipcRenderer.invoke('library:scan-folder', folderPath),
  rescanAll: () => ipcRenderer.invoke('library:rescan-all'),
  removeFolder: (folderPath: string) => ipcRenderer.invoke('library:remove-folder', folderPath),
  cancelScan: () => ipcRenderer.invoke('library:cancel-scan'),

  toggleFavorite: (photoId: string) => ipcRenderer.invoke('photo:toggle-favorite', photoId),
  rotatePhoto: (photoId: string, delta: 90 | -90) => ipcRenderer.invoke('photo:rotate', photoId, delta),
  trashPhoto: (photoId: string) => ipcRenderer.invoke('photo:trash', photoId),
  revealInExplorer: (filePath: string) => ipcRenderer.invoke('photo:reveal', filePath),
  copyPath: (filePath: string) => ipcRenderer.invoke('photo:copy-path', filePath),
  saveThumb: (photoId: string, bytes: Uint8Array) => ipcRenderer.invoke('thumb:save', photoId, bytes),
  saveEditedCopy: (photoId: string, jpegBytes: Uint8Array) =>
    ipcRenderer.invoke('photo:save-edited', photoId, jpegBytes),

  // Phase 2: Faces & People
  getFaces: () => ipcRenderer.invoke('faces:get'),
  savePhotoFaces: (photoId: string, faces: DetectedFaceInput[]) =>
    ipcRenderer.invoke('faces:save-photo', photoId, faces),
  renamePerson: (personId: string, name: string) =>
    ipcRenderer.invoke('people:rename', personId, name),
  mergePeople: (targetPersonId: string, sourcePersonId: string) =>
    ipcRenderer.invoke('people:merge', targetPersonId, sourcePersonId),
  getSimilarPeople: (personId: string) =>
    ipcRenderer.invoke('people:get-similar', personId),
  dismissSimilarPair: (personA: string, personB: string) =>
    ipcRenderer.invoke('people:dismiss-similar', personA, personB),
  setPersonHidden: (personId: string, hidden: boolean) =>
    ipcRenderer.invoke('people:set-hidden', personId, hidden),
  setPersonCoverFace: (personId: string, faceId: string) =>
    ipcRenderer.invoke('people:set-cover-face', personId, faceId),
  setPersonDob: (personId: string, dob: string | null) =>
    ipcRenderer.invoke('people:set-dob', personId, dob),
  assignFaceToPerson: (faceId: string, personId: string | null, newPersonName?: string) =>
    ipcRenderer.invoke('faces:assign', faceId, personId, newPersonName),
  resetFaces: () => ipcRenderer.invoke('faces:reset'),

  // Phase 4: Albums & Duplicates
  getAlbums: () => ipcRenderer.invoke('albums:get'),
  createAlbum: (input: {
    title: string;
    description?: string;
    isSmart?: boolean;
    rules?: SmartAlbumRules;
    photoIds?: string[];
  }) => ipcRenderer.invoke('albums:create', input),
  renameAlbum: (albumId: string, title: string) =>
    ipcRenderer.invoke('albums:rename', albumId, title),
  deleteAlbum: (albumId: string) => ipcRenderer.invoke('albums:delete', albumId),
  addPhotosToAlbum: (albumId: string, photoIds: string[]) =>
    ipcRenderer.invoke('albums:add-photos', albumId, photoIds),
  removePhotoFromAlbum: (albumId: string, photoId: string) =>
    ipcRenderer.invoke('albums:remove-photo', albumId, photoId),
  findExactDuplicates: () => ipcRenderer.invoke('duplicates:find-exact'),

  // Phase 5: Visual / Object Tags & Exports
  getTags: () => ipcRenderer.invoke('tags:get'),
  savePhotoTags: (photoId: string, tags: string[]) =>
    ipcRenderer.invoke('tags:save-photo', photoId, tags),
  resetTags: () => ipcRenderer.invoke('tags:reset'),
  saveExportFile: (input: {
    defaultName: string;
    filterName: string;
    extension: string;
    bytes: Uint8Array;
  }) => ipcRenderer.invoke('export:save-file', input),

  getSystemPaths: () => ipcRenderer.invoke('system:paths'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  setFullscreen: (enabled: boolean) => ipcRenderer.invoke('window:set-fullscreen', enabled),
  openExternal: (url: string) => ipcRenderer.invoke('system:open-external', url),

  onScanProgress: (callback: (progress: ScanProgress) => void) => {
    const handler = (_: Electron.IpcRendererEvent, progress: ScanProgress) => callback(progress);
    ipcRenderer.on('scan:progress', handler);
    return () => ipcRenderer.removeListener('scan:progress', handler);
  },
  onScanComplete: (callback: (summary: ScanSummary) => void) => {
    const handler = (_: Electron.IpcRendererEvent, summary: ScanSummary) => callback(summary);
    ipcRenderer.on('scan:complete', handler);
    return () => ipcRenderer.removeListener('scan:complete', handler);
  },
  onLibraryUpdated: (callback: (snapshot: LibrarySnapshot) => void) => {
    const handler = (_: Electron.IpcRendererEvent, snapshot: LibrarySnapshot) => callback(snapshot);
    ipcRenderer.on('library:updated', handler);
    return () => ipcRenderer.removeListener('library:updated', handler);
  },
};

contextBridge.exposeInMainWorld('suvadu', api);
