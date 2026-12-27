export interface PhotoRecord {
  id: string;
  filePath: string;
  fileName: string;
  folderPath: string;
  ext: string;
  fileSize: number;
  width: number;
  height: number;
  /** Effective timestamp (ms) used for chronological timeline: EXIF DateTimeOriginal or file mtime */
  dateTaken: number;
  dateModified: number;
  /** User-applied non-destructive rotation override (0 | 90 | 180 | 270) */
  rotation: 0 | 90 | 180 | 270;
  isFavorite: boolean;
  cameraMake?: string;
  cameraModel?: string;
  aperture?: string;
  shutterSpeed?: string;
  iso?: number;
  focalLength?: string;
  latitude?: number;
  longitude?: number;
}

export interface LibrarySnapshot {
  watchedFolders: string[];
  photos: PhotoRecord[];
}

export interface ScanProgress {
  isScanning: boolean;
  folderPath: string;
  discovered: number;
  processed: number;
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  currentFile: string;
}

export interface ScanSummary {
  folderPath: string;
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  totalInFolder: number;
  durationMs: number;
  cancelled: boolean;
}

export interface SystemPaths {
  pictures: string;
  downloads: string;
  desktop: string;
}

export type SortField = 'dateTaken' | 'dateModified' | 'fileName' | 'fileSize';
export type SortOrder = 'asc' | 'desc';
export type GroupMode = 'month' | 'folder' | 'none';

// --- Phase 2: People & Face Recognition Types ---

export interface FaceBox {
  /** Normalized coordinates (0..1) relative to upright image dimensions */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectedFaceInput {
  box: FaceBox;
  score: number;
  /** 128-D ResNet face embedding */
  descriptor: number[];
  /** Cropped JPEG avatar bytes */
  thumbBytes: Uint8Array;
}

export interface FaceOverlay {
  id: string;
  photoId: string;
  personId: string | null;
  personName: string;
  box: FaceBox;
  score: number;
}

export interface PersonSummary {
  id: string;
  name: string;
  coverFaceId: string | null;
  photoCount: number;
  faceCount: number;
  isHidden: boolean;
  /** Up to 4 sample face IDs for quick preview */
  sampleFaceIds: string[];
  /** Optional date of birth (YYYY-MM-DD) for exact age display & filtering */
  dob?: string;
  createdAt: number;
}

export interface FacesSnapshot {
  people: PersonSummary[];
  facesByPhoto: Record<string, FaceOverlay[]>;
  scannedPhotoIds: string[];
  totalFaces: number;
}

export interface FaceScanProgress {
  isScanning: boolean;
  processed: number;
  total: number;
  facesFound: number;
  currentFile: string;
}

export interface SimilarPersonSuggestion {
  person: PersonSummary;
  distance: number;
  matchPct: number;
}

// --- Phase 4: Albums, Smart Albums, Duplicates & Editor Types ---

export interface SmartAlbumRules {
  query?: string;
  starredOnly?: boolean;
  hasGps?: boolean;
  personId?: string;
  year?: number;
  orientation?: 'portrait' | 'landscape' | 'square' | 'panorama';
  minSizeMB?: number;
}

export interface AlbumRecord {
  id: string;
  title: string;
  description?: string;
  isSmart: boolean;
  rules?: SmartAlbumRules;
  photoIds: string[];
  coverPhotoId: string | null;
  createdAt: number;
}

export interface DuplicateGroup {
  id: string;
  kind: 'exact' | 'similar';
  photoIds: string[];
}

// --- Phase 5: Visual / Object Search Tags & Export Types ---

export interface TagsSnapshot {
  tagsByPhoto: Record<string, string[]>;
  scannedPhotoIds: string[];
}

export interface TagScanProgress {
  isScanning: boolean;
  processed: number;
  total: number;
  tagsAdded: number;
  currentFile: string;
}

export interface SuvaduAPI {
  getLibrary: () => Promise<LibrarySnapshot>;
  pickFolder: () => Promise<string | null>;
  addAndScanFolder: (folderPath?: string) => Promise<{ folderPath: string | null; started: boolean }>;
  scanFolder: (folderPath: string) => Promise<boolean>;
  rescanAll: () => Promise<boolean>;
  removeFolder: (folderPath: string) => Promise<LibrarySnapshot>;
  cancelScan: () => Promise<boolean>;

  toggleFavorite: (photoId: string) => Promise<boolean>;
  rotatePhoto: (photoId: string, delta: 90 | -90) => Promise<0 | 90 | 180 | 270>;
  trashPhoto: (photoId: string) => Promise<{ ok: boolean; error?: string }>;
  revealInExplorer: (filePath: string) => Promise<void>;
  copyPath: (filePath: string) => Promise<void>;
  saveThumb: (photoId: string, bytes: Uint8Array) => Promise<boolean>;
  saveEditedCopy: (photoId: string, jpegBytes: Uint8Array) => Promise<{ ok: boolean; photo?: PhotoRecord; error?: string }>;

  // Phase 2: Faces & People
  getFaces: () => Promise<FacesSnapshot>;
  savePhotoFaces: (photoId: string, faces: DetectedFaceInput[]) => Promise<FacesSnapshot>;
  renamePerson: (personId: string, name: string) => Promise<FacesSnapshot>;
  mergePeople: (targetPersonId: string, sourcePersonId: string) => Promise<FacesSnapshot>;
  getSimilarPeople: (personId: string) => Promise<SimilarPersonSuggestion[]>;
  dismissSimilarPair: (personA: string, personB: string) => Promise<boolean>;
  setPersonHidden: (personId: string, hidden: boolean) => Promise<FacesSnapshot>;
  setPersonCoverFace: (personId: string, faceId: string) => Promise<FacesSnapshot>;
  setPersonDob: (personId: string, dob: string | null) => Promise<FacesSnapshot>;
  assignFaceToPerson: (faceId: string, personId: string | null, newPersonName?: string) => Promise<FacesSnapshot>;
  resetFaces: () => Promise<FacesSnapshot>;

  // Phase 4: Albums & Duplicates
  getAlbums: () => Promise<AlbumRecord[]>;
  createAlbum: (input: { title: string; description?: string; isSmart?: boolean; rules?: SmartAlbumRules; photoIds?: string[] }) => Promise<AlbumRecord[]>;
  renameAlbum: (albumId: string, title: string) => Promise<AlbumRecord[]>;
  deleteAlbum: (albumId: string) => Promise<AlbumRecord[]>;
  addPhotosToAlbum: (albumId: string, photoIds: string[]) => Promise<AlbumRecord[]>;
  removePhotoFromAlbum: (albumId: string, photoId: string) => Promise<AlbumRecord[]>;
  findExactDuplicates: () => Promise<DuplicateGroup[]>;

  // Phase 5: Visual / Object Tags & Exports
  getTags: () => Promise<TagsSnapshot>;
  savePhotoTags: (photoId: string, tags: string[]) => Promise<TagsSnapshot>;
  resetTags: () => Promise<TagsSnapshot>;
  saveExportFile: (input: {
    defaultName: string;
    filterName: string;
    extension: string;
    bytes: Uint8Array;
  }) => Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }>;

  getSystemPaths: () => Promise<SystemPaths>;
  toggleFullscreen: () => Promise<boolean>;
  setFullscreen: (enabled: boolean) => Promise<boolean>;
  openExternal: (url: string) => Promise<void>;

  onScanProgress: (callback: (progress: ScanProgress) => void) => () => void;
  onScanComplete: (callback: (summary: ScanSummary) => void) => () => void;
  onLibraryUpdated: (callback: (snapshot: LibrarySnapshot) => void) => () => void;
}

declare global {
  interface Window {
    suvadu: SuvaduAPI;
  }
}
