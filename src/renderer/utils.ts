import { PhotoRecord } from '../shared/types';

export function thumbUrl(id: string): string {
  return `suvadu://thumb/${id}`;
}

export function photoUrl(id: string): string {
  return `suvadu://photo/${id}`;
}

export function faceUrl(faceId: string): string {
  return `suvadu://face/${faceId}`;
}

export function hasValidGps(
  photo: PhotoRecord
): photo is PhotoRecord & { latitude: number; longitude: number } {
  return (
    typeof photo.latitude === 'number' &&
    typeof photo.longitude === 'number' &&
    Number.isFinite(photo.latitude) &&
    Number.isFinite(photo.longitude) &&
    Math.abs(photo.latitude) <= 90 &&
    Math.abs(photo.longitude) <= 180 &&
    !(Math.abs(photo.latitude) < 0.001 && Math.abs(photo.longitude) < 0.001)
  );
}

/**
 * Computes exact age between a YYYY-MM-DD birth date and a photo timestamp.
 * Returns null if the photo predates the birth date or the DOB is invalid.
 */
export function calculateAgeAt(
  dob: string | undefined,
  timestampMs: number
): { years: number; months: number; label: string } | null {
  if (!dob || !timestampMs) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!match) return null;
  const by = Number(match[1]);
  const bm = Number(match[2]) - 1;
  const bd = Number(match[3]);

  const target = new Date(timestampMs);
  if (isNaN(target.getTime())) return null;

  let years = target.getFullYear() - by;
  let months = target.getMonth() - bm;
  if (target.getDate() < bd) {
    months--;
  }
  if (months < 0) {
    years--;
    months += 12;
  }
  if (years < 0) return null;

  let label: string;
  if (years === 0) {
    label = months <= 0 ? 'Newborn' : `${months} ${months === 1 ? 'mo' : 'mos'}`;
  } else if (years < 6 && months > 0) {
    label = `${years} ${years === 1 ? 'yr' : 'yrs'} ${months} ${months === 1 ? 'mo' : 'mos'}`;
  } else {
    label = `${years} ${years === 1 ? 'yr' : 'yrs'}`;
  }
  return { years, months, label };
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDateShort(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateFull(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatMonthHeading(ts: number): string {
  if (!ts) return 'Unknown Date';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return 'Unknown Date';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function baseName(winPath: string): string {
  const clean = winPath.replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function isPathInFolder(filePath: string, folderPath: string): boolean {
  const nf = filePath.toLowerCase();
  const nd = folderPath.replace(/[\\/]+$/, '').toLowerCase();
  return nf === nd || nf.startsWith(nd + '\\') || nf.startsWith(nd + '/');
}

export interface FolderTreeNode {
  path: string;
  name: string;
  count: number; // recursive count
  directCount: number;
  children: FolderTreeNode[];
}

export function buildFolderTree(
  watchedFolders: string[],
  photos: PhotoRecord[]
): FolderTreeNode[] {
  // Count direct photos per folder path (case-insensitive map preserving display casing)
  const directCounts = new Map<string, { path: string; count: number }>();
  for (const p of photos) {
    const key = p.folderPath.toLowerCase();
    const entry = directCounts.get(key);
    if (entry) {
      entry.count++;
    } else {
      directCounts.set(key, { path: p.folderPath, count: 1 });
    }
  }

  const nodes = new Map<string, FolderTreeNode>();
  const roots: FolderTreeNode[] = [];

  const ensureNode = (folderPath: string): FolderTreeNode => {
    const norm = folderPath.replace(/[\\/]+$/, '');
    const key = norm.toLowerCase();
    let existing = nodes.get(key);
    if (!existing) {
      existing = {
        path: norm,
        name: baseName(norm) || norm,
        count: 0,
        directCount: directCounts.get(key)?.count ?? 0,
        children: [],
      };
      nodes.set(key, existing);
    }
    return existing;
  };

  // Create root nodes for every watched folder (skip those nested inside another watched folder)
  const sortedWatched = [...watchedFolders]
    .map((f) => f.replace(/[\\/]+$/, ''))
    .sort((a, b) => a.length - b.length);

  const rootPaths: string[] = [];
  for (const wf of sortedWatched) {
    const nested = rootPaths.some((r) => isPathInFolder(wf, r) && wf.toLowerCase() !== r.toLowerCase());
    if (!nested) {
      rootPaths.push(wf);
      roots.push(ensureNode(wf));
    }
  }

  // Attach every subfolder that contains photos to its matching watched root
  for (const { path: fp } of directCounts.values()) {
    const root = rootPaths.find((r) => isPathInFolder(fp, r));
    if (!root) continue;

    let currentPath = fp.replace(/[\\/]+$/, '');
    const rootKey = root.toLowerCase();

    while (currentPath.toLowerCase() !== rootKey) {
      const child = ensureNode(currentPath);
      const lastSep = Math.max(currentPath.lastIndexOf('\\'), currentPath.lastIndexOf('/'));
      if (lastSep <= 2) break;
      const parentPath = currentPath.slice(0, lastSep);
      if (parentPath.toLowerCase() === currentPath.toLowerCase()) break;
      const parent = ensureNode(parentPath);
      if (!parent.children.some((c) => c.path.toLowerCase() === child.path.toLowerCase())) {
        parent.children.push(child);
      }
      currentPath = parentPath;
    }
  }

  // Compute recursive counts and sort children alphabetically
  const finalize = (node: FolderTreeNode): number => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    let total = node.directCount;
    for (const c of node.children) {
      total += finalize(c);
    }
    node.count = total;
    return total;
  };

  roots.sort((a, b) => a.name.localeCompare(b.name));
  for (const r of roots) {
    finalize(r);
  }

  return roots;
}
