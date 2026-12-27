import { FaceOverlay, PhotoRecord, SmartAlbumRules } from '../shared/types';
import { hasValidGps } from './utils';

export type QuickChip =
  | 'all'
  | 'starred'
  | 'screenshots'
  | 'portraits'
  | 'panoramas'
  | 'gps'
  | 'nogps';

export interface ParsedSearch {
  years: number[];
  starred?: boolean;
  hasGps?: boolean;
  screenshot?: boolean;
  orientation?: 'portrait' | 'landscape' | 'square' | 'panorama';
  minSizeBytes?: number;
  hasFaces?: boolean;
  personTerms: string[];
  tagTerms: string[];
  cameraTerms: string[];
  folderTerms: string[];
  exts: string[];
  freeTerms: string[];
}

const SCREENSHOT_NAME_RE = /(screenshot|screen[_ -]?shot|snip|capture|scrn)/i;

export function isScreenshotPhoto(photo: PhotoRecord): boolean {
  if (SCREENSHOT_NAME_RE.test(photo.fileName)) return true;
  if (SCREENSHOT_NAME_RE.test(photo.folderPath)) return true;
  return false;
}

export function getPhotoOrientation(
  photo: PhotoRecord
): 'portrait' | 'landscape' | 'square' | 'panorama' | null {
  const w = photo.width;
  const h = photo.height;
  if (!w || !h) return null;
  const swapped = photo.rotation === 90 || photo.rotation === 270;
  const effW = swapped ? h : w;
  const effH = swapped ? w : h;
  const ratio = effW / effH;
  if (ratio >= 2.05) return 'panorama';
  if (ratio >= 1.05) return 'landscape';
  if (ratio <= 0.95) return 'portrait';
  return 'square';
}

export function parseSmartQuery(raw: string): ParsedSearch {
  const parsed: ParsedSearch = {
    years: [],
    personTerms: [],
    tagTerms: [],
    cameraTerms: [],
    folderTerms: [],
    exts: [],
    freeTerms: [],
  };

  if (!raw.trim()) return parsed;

  // Support quoted terms like person:"John Doe"
  const tokenRegex = /(?:[a-z]+:"[^"]+"|"[^"]+"|\S+)/gi;
  const tokens = raw.match(tokenRegex) || [];

  for (const rawTok of tokens) {
    const colonIdx = rawTok.indexOf(':');
    if (colonIdx > 0) {
      const key = rawTok.slice(0, colonIdx).toLowerCase();
      const val = rawTok.slice(colonIdx + 1).replace(/^"|"$/g, '').trim().toLowerCase();
      if (!val) continue;
      if (key === 'person' || key === 'face') {
        parsed.personTerms.push(val);
        continue;
      }
      if (key === 'tag' || key === 'object' || key === 'thing') {
        parsed.tagTerms.push(val);
        continue;
      }
      if (key === 'camera' || key === 'cam') {
        parsed.cameraTerms.push(val);
        continue;
      }
      if (key === 'folder' || key === 'in') {
        parsed.folderTerms.push(val);
        continue;
      }
      if (key === 'ext' || key === 'type') {
        parsed.exts.push(val.startsWith('.') ? val : `.${val}`);
        continue;
      }
      if (key === 'year') {
        const y = Number(val);
        if (y >= 1970 && y <= 2100) parsed.years.push(y);
        continue;
      }
    }

    const tok = rawTok.replace(/^"|"$/g, '').toLowerCase();
    if (/^(19|20)\d{2}$/.test(tok)) {
      parsed.years.push(Number(tok));
    } else if (tok === 'starred' || tok === 'favorite' || tok === 'fav') {
      parsed.starred = true;
    } else if (tok === 'gps' || tok === 'location' || tok === 'geo') {
      parsed.hasGps = true;
    } else if (tok === 'nogps' || tok === 'nolocation') {
      parsed.hasGps = false;
    } else if (tok === 'screenshot' || tok === 'screenshots') {
      parsed.screenshot = true;
    } else if (tok === 'portrait' || tok === 'portraits') {
      parsed.orientation = 'portrait';
    } else if (tok === 'landscape') {
      parsed.orientation = 'landscape';
    } else if (tok === 'square') {
      parsed.orientation = 'square';
    } else if (tok === 'panorama' || tok === 'pano' || tok === 'panoramas') {
      parsed.orientation = 'panorama';
    } else if (tok === 'large') {
      parsed.minSizeBytes = 5 * 1024 * 1024;
    } else if (tok === 'faces' || tok === 'people') {
      parsed.hasFaces = true;
    } else if (tok === 'raw') {
      parsed.exts.push('.dng', '.cr2', '.nef', '.arw');
    } else {
      parsed.freeTerms.push(tok);
    }
  }

  return parsed;
}

export function matchesParsedSearch(
  photo: PhotoRecord,
  parsed: ParsedSearch,
  facesByPhoto: Record<string, FaceOverlay[]>,
  tagsByPhoto: Record<string, string[]> = {}
): boolean {
  if (parsed.starred && !photo.isFavorite) return false;
  if (parsed.hasGps === true && !hasValidGps(photo)) return false;
  if (parsed.hasGps === false && hasValidGps(photo)) return false;
  if (parsed.screenshot && !isScreenshotPhoto(photo)) return false;
  if (parsed.minSizeBytes && photo.fileSize < parsed.minSizeBytes) return false;

  if (parsed.orientation) {
    const ori = getPhotoOrientation(photo);
    if (parsed.orientation === 'landscape') {
      if (ori !== 'landscape' && ori !== 'panorama') return false;
    } else if (ori !== parsed.orientation) {
      return false;
    }
  }

  if (parsed.years.length > 0) {
    const year = new Date(photo.dateTaken).getFullYear();
    if (!parsed.years.includes(year)) return false;
  }

  if (parsed.exts.length > 0 && !parsed.exts.includes(photo.ext.toLowerCase())) {
    return false;
  }

  const pFaces = facesByPhoto[photo.id] || [];
  if (parsed.hasFaces && pFaces.length === 0) return false;

  if (parsed.personTerms.length > 0) {
    const names = pFaces.map((f) => (f.personName || '').toLowerCase());
    if (!parsed.personTerms.every((term) => names.some((n) => n.includes(term)))) {
      return false;
    }
  }

  if (parsed.cameraTerms.length > 0) {
    const cam = `${photo.cameraMake || ''} ${photo.cameraModel || ''}`.toLowerCase();
    if (!parsed.cameraTerms.every((term) => cam.includes(term))) return false;
  }

  if (parsed.folderTerms.length > 0) {
    const fp = photo.folderPath.toLowerCase();
    if (!parsed.folderTerms.every((term) => fp.includes(term))) return false;
  }

  const pTags = tagsByPhoto[photo.id] || [];
  if (parsed.tagTerms.length > 0) {
    if (!parsed.tagTerms.every((term) => pTags.some((t) => t.toLowerCase().includes(term)))) {
      return false;
    }
  }

  if (parsed.freeTerms.length > 0) {
    const faceNames = pFaces.map((f) => f.personName || '').join(' ');
    const tagStr = pTags.join(' ');
    const hay = `${photo.fileName} ${photo.folderPath} ${photo.cameraMake || ''} ${photo.cameraModel || ''} ${faceNames} ${tagStr}`.toLowerCase();
    if (!parsed.freeTerms.every((term) => hay.includes(term))) return false;
  }

  return true;
}

export function matchesQuickChip(photo: PhotoRecord, chip: QuickChip): boolean {
  switch (chip) {
    case 'starred':
      return photo.isFavorite;
    case 'screenshots':
      return isScreenshotPhoto(photo);
    case 'portraits':
      return getPhotoOrientation(photo) === 'portrait';
    case 'panoramas':
      return getPhotoOrientation(photo) === 'panorama';
    case 'gps':
      return hasValidGps(photo);
    case 'nogps':
      return !hasValidGps(photo);
    case 'all':
    default:
      return true;
  }
}

export function matchesSmartAlbumRules(
  photo: PhotoRecord,
  rules: SmartAlbumRules | undefined,
  facesByPhoto: Record<string, FaceOverlay[]>,
  tagsByPhoto: Record<string, string[]> = {}
): boolean {
  if (!rules) return true;
  if (rules.starredOnly && !photo.isFavorite) return false;
  if (rules.hasGps === true && !hasValidGps(photo)) return false;
  if (rules.hasGps === false && hasValidGps(photo)) return false;
  if (rules.year && new Date(photo.dateTaken).getFullYear() !== rules.year) return false;
  if (rules.minSizeMB && photo.fileSize < rules.minSizeMB * 1024 * 1024) return false;
  if (rules.personId) {
    const pFaces = facesByPhoto[photo.id] || [];
    if (!pFaces.some((f) => f.personId === rules.personId)) return false;
  }
  if (rules.orientation) {
    const ori = getPhotoOrientation(photo);
    if (rules.orientation === 'landscape') {
      if (ori !== 'landscape' && ori !== 'panorama') return false;
    } else if (ori !== rules.orientation) {
      return false;
    }
  }
  if (rules.query && rules.query.trim()) {
    const parsed = parseSmartQuery(rules.query);
    if (!matchesParsedSearch(photo, parsed, facesByPhoto, tagsByPhoto)) return false;
  }
  return true;
}
