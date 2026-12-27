import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CopyCheck,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { DuplicateGroup, PhotoRecord } from '../../shared/types';
import { baseName, formatBytes, formatDateShort, thumbUrl } from '../utils';

interface DuplicatesViewProps {
  photos: PhotoRecord[];
  onTrashPhotos: (photoIds: string[]) => Promise<void>;
  onOpenPhoto: (id: string, groupPhotos: PhotoRecord[]) => void;
}

// Compute 64-bit perceptual difference hash (dHash) using a 9x8 grayscale canvas
function computeDHashFromImage(img: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 9, 8);
    const data = ctx.getImageData(0, 0, 9, 8).data;
    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const i1 = (y * 9 + x) * 4;
        const i2 = (y * 9 + x + 1) * 4;
        const l1 = data[i1] * 0.299 + data[i1 + 1] * 0.587 + data[i1 + 2] * 0.114;
        const l2 = data[i2] * 0.299 + data[i2 + 1] * 0.587 + data[i2 + 2] * 0.114;
        bits += l1 > l2 ? '1' : '0';
      }
    }
    return bits;
  } catch {
    return null;
  }
}

function hammingDistance(a: string, b: string): number {
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) dist++;
  }
  return dist;
}

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Pick best copy to keep: highest resolution, then largest file size, then starred
function pickBestId(items: PhotoRecord[]): string {
  const sorted = [...items].sort((a, b) => {
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    const areaA = (a.width || 0) * (a.height || 0);
    const areaB = (b.width || 0) * (b.height || 0);
    if (areaB !== areaA) return areaB - areaA;
    if (b.fileSize !== a.fileSize) return b.fileSize - a.fileSize;
    return a.dateTaken - b.dateTaken;
  });
  return sorted[0].id;
}

export const DuplicatesView: React.FC<DuplicatesViewProps> = ({
  photos,
  onTrashPhotos,
  onOpenPhoto,
}) => {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [hasScanned, setHasScanned] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ label: '', done: 0, total: 0 });
  const [tab, setTab] = useState<'all' | 'exact' | 'similar'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [keepOverrides, setKeepOverrides] = useState<Record<string, string>>({});
  const cancelRef = useRef(false);

  const photosById = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  const handleScan = async (includeSimilar: boolean) => {
    if (!window.suvadu || scanning) return;
    cancelRef.current = false;
    setScanning(true);
    setHasScanned(false);
    setProgress({ label: 'Checking exact duplicates (size + SHA-1)…', done: 0, total: photos.length });

    const exactGroups = await window.suvadu.findExactDuplicates();
    const allGroups: DuplicateGroup[] = [...exactGroups];

    const exactSeenIds = new Set<string>();
    for (const g of exactGroups) g.photoIds.forEach((id) => exactSeenIds.add(id));

    if (includeSimilar && !cancelRef.current) {
      const candidates = photos.filter((p) => p.ext !== '.gif' && p.ext !== '.svg');
      const hashes: { id: string; hash: string }[] = [];
      let done = 0;

      for (const p of candidates) {
        if (cancelRef.current) break;
        const img = await loadImg(thumbUrl(p.id));
        if (img) {
          const hash = computeDHashFromImage(img);
          if (hash) hashes.push({ id: p.id, hash });
        }
        done++;
        if (done % 15 === 0 || done === candidates.length) {
          setProgress({ label: 'Computing perceptual similarity hashes…', done, total: candidates.length });
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }

      if (!cancelRef.current) {
        const used = new Set<string>();
        const SIMILAR_MAX_DIST = 6; // out of 64 bits
        for (let i = 0; i < hashes.length; i++) {
          if (used.has(hashes[i].id)) continue;
          const cluster = [hashes[i].id];
          for (let j = i + 1; j < hashes.length; j++) {
            if (used.has(hashes[j].id)) continue;
            if (hammingDistance(hashes[i].hash, hashes[j].hash) <= SIMILAR_MAX_DIST) {
              cluster.push(hashes[j].id);
              used.add(hashes[j].id);
            }
          }
          if (cluster.length >= 2) {
            // Skip clusters already fully covered as exact duplicates
            const allAlreadyExact = cluster.every((id) => exactSeenIds.has(id));
            if (!allAlreadyExact) {
              used.add(hashes[i].id);
              allGroups.push({
                id: `sim_${hashes[i].id}`,
                kind: 'similar',
                photoIds: cluster,
              });
            }
          }
        }
      }
    }

    setGroups(allGroups);
    setSelectedIds(new Set());
    setKeepOverrides({});
    setHasScanned(true);
    setScanning(false);
  };

  // Drop deleted photos cleanly from current results
  const resolvedGroups = useMemo(() => {
    return groups
      .filter((g) => (tab === 'all' ? true : g.kind === tab))
      .map((g) => ({
        ...g,
        items: g.photoIds
          .map((id) => photosById.get(id))
          .filter((p): p is PhotoRecord => Boolean(p)),
      }))
      .filter((g) => g.items.length >= 2);
  }, [groups, photosById, tab]);

  const exactCount = useMemo(() => groups.filter((g) => g.kind === 'exact').length, [groups]);
  const similarCount = useMemo(() => groups.filter((g) => g.kind === 'similar').length, [groups]);

  const getKeepId = (groupId: string, items: PhotoRecord[]): string => {
    const override = keepOverrides[groupId];
    if (override && items.some((i) => i.id === override)) return override;
    return pickBestId(items);
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setGroupKeep = (groupId: string, newKeepId: string) => {
    setKeepOverrides((prev) => ({ ...prev, [groupId]: newKeepId }));
    setSelectedIds((prev) => {
      if (!prev.has(newKeepId)) return prev;
      const next = new Set(prev);
      next.delete(newKeepId);
      return next;
    });
  };

  const selectExtras = (mode: 'exact' | 'visible') => {
    const next = new Set<string>();
    const source =
      mode === 'exact'
        ? groups
            .filter((g) => g.kind === 'exact')
            .map((g) => ({
              ...g,
              items: g.photoIds.map((id) => photosById.get(id)).filter((p): p is PhotoRecord => Boolean(p)),
            }))
            .filter((g) => g.items.length >= 2)
        : resolvedGroups;

    for (const g of source) {
      const keepId = getKeepId(g.id, g.items);
      for (const item of g.items) {
        if (item.id !== keepId) next.add(item.id);
      }
    }
    setSelectedIds(next);
  };

  const selectedVisibleBytes = useMemo(() => {
    let bytes = 0;
    for (const id of selectedIds) {
      const p = photosById.get(id);
      if (p) bytes += p.fileSize;
    }
    return bytes;
  }, [selectedIds, photosById]);

  const handleTrashSelected = async () => {
    const ids = Array.from(selectedIds).filter((id) => photosById.has(id));
    if (ids.length === 0) return;
    await onTrashPhotos(ids);
    setSelectedIds(new Set());
  };

  const totalExtraBytes = useMemo(() => {
    let bytes = 0;
    for (const g of resolvedGroups) {
      const keepId = getKeepId(g.id, g.items);
      for (const item of g.items) {
        if (item.id !== keepId) bytes += item.fileSize;
      }
    }
    return bytes;
  }, [resolvedGroups, keepOverrides]);

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CopyCheck className="w-4 h-4 text-amber-400" />
            <h1 className="text-[14px] font-semibold text-zinc-100">Duplicates &amp; Similar</h1>
            {hasScanned && (
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {resolvedGroups.length} groups • ~{formatBytes(totalExtraBytes)} reclaimable
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Finds exact copies (SHA-1) and near-duplicate bursts (perceptual 8×8 dHash). Always moves extras to Recycle Bin.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {scanning ? (
            <button
              onClick={() => {
                cancelRef.current = true;
              }}
              className="h-7 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-amber-400" />
              <span>Stop</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => void handleScan(false)}
                disabled={photos.length < 2}
                className="h-7 px-3 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 disabled:opacity-40 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Exact Only (Fast)</span>
              </button>
              <button
                onClick={() => void handleScan(true)}
                disabled={photos.length < 2}
                className="h-7 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 disabled:opacity-40 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Scan Exact + Similar</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {scanning && (
        <div className="shrink-0 bg-amber-500/10 border-b border-amber-500/20 px-5 py-2 flex items-center gap-3 text-[11px]">
          <span className="text-zinc-200">{progress.label}</span>
          <span className="text-amber-300 tabular-nums">
            {progress.done}/{progress.total}
          </span>
          <div className="flex-1 max-w-xs h-1.5 rounded-full bg-zinc-800 overflow-hidden ml-auto">
            <div
              className="h-full bg-amber-500 transition-all"
              style={{
                width: `${progress.total > 0 ? Math.min(100, (progress.done / progress.total) * 100) : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Tabs & Bulk Selection Bar */}
      {hasScanned && groups.length > 0 && (
        <div className="shrink-0 px-5 pt-2.5 pb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900">
          <div className="flex items-center gap-1">
            {([
              ['all', `All (${exactCount + similarCount})`],
              ['exact', `Exact (${exactCount})`],
              ['similar', `Similar (${similarCount})`],
            ] as ['all' | 'exact' | 'similar', string][]).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                  tab === id
                    ? 'border-amber-400 text-amber-300'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            {exactCount > 0 && (
              <button
                onClick={() => selectExtras('exact')}
                title="Select all byte-for-byte duplicate extras (safe)"
                className="h-6.5 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] cursor-pointer"
              >
                Select Exact Extras
              </button>
            )}
            <button
              onClick={() => selectExtras('visible')}
              title="Select all non-KEEP photos in current tab"
              className="h-6.5 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] cursor-pointer"
            >
              Select All Extras
            </button>
            {selectedIds.size > 0 && (
              <>
                <button
                  onClick={() => setSelectedIds(new Set())}
                  className="h-6.5 px-2 py-1 rounded-md text-zinc-400 hover:text-zinc-200 text-[11px] cursor-pointer"
                >
                  Clear
                </button>
                <button
                  onClick={() => void handleTrashSelected()}
                  className="h-6.5 px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>
                    Trash Selected ({selectedIds.size} • {formatBytes(selectedVisibleBytes)})
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Groups */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!hasScanned && !scanning ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <CopyCheck className="w-7 h-7 text-amber-400/90" />
            </div>
            <h2 className="text-base font-semibold text-zinc-100 mb-1.5">
              Clean up duplicates safely
            </h2>
            <p className="text-[12px] text-zinc-400 max-w-sm mb-5 leading-relaxed">
              Run a fast exact check or full similarity scan to spot duplicate copies and burst shots across your library.
            </p>
          </div>
        ) : resolvedGroups.length === 0 && !scanning ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mb-3" />
            <h2 className="text-base font-semibold text-zinc-100 mb-1">No duplicates found</h2>
            <p className="text-[12px] text-zinc-400">Your library looks super clean.</p>
          </div>
        ) : (
          resolvedGroups.map((group) => {
            const keepId = getKeepId(group.id, group.items);
            const extras = group.items.filter((i) => i.id !== keepId);
            return (
              <div
                key={group.id}
                className="rounded-xl bg-zinc-900/50 border border-zinc-800/80 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
                        group.kind === 'exact'
                          ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {group.kind}
                    </span>
                    <span className="text-[12px] font-medium text-zinc-200">
                      {group.items.length} copies
                    </span>
                  </div>
                  <button
                    onClick={() => void onTrashPhotos(extras.map((e) => e.id))}
                    className="h-6.5 px-2.5 py-1 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Move {extras.length} Extra{extras.length === 1 ? '' : 's'} to Trash</span>
                  </button>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
                  {group.items.map((item) => {
                    const isKeep = item.id === keepId;
                    const isChecked = selectedIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`rounded-lg overflow-hidden bg-zinc-950 border transition-colors ${
                          isKeep
                            ? 'border-emerald-500/60'
                            : isChecked
                            ? 'border-red-500/70 ring-1 ring-red-500/40'
                            : 'border-zinc-800'
                        }`}
                      >
                        <div className="relative w-full aspect-square overflow-hidden bg-zinc-900">
                          <button
                            onClick={() => onOpenPhoto(item.id, group.items)}
                            className="block w-full h-full cursor-pointer"
                          >
                            <img
                              src={thumbUrl(item.id)}
                              alt={item.fileName}
                              decoding="async"
                              draggable={false}
                              style={
                                item.rotation ? { transform: `rotate(${item.rotation}deg)` } : undefined
                              }
                              className="w-full h-full object-cover"
                            />
                          </button>
                          {isKeep ? (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-emerald-500/90 text-zinc-950 text-[10px] font-bold pointer-events-none">
                              KEEP
                            </span>
                          ) : (
                            <>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelected(item.id);
                                }}
                                title={isChecked ? 'Unselect for trash' : 'Select for trash'}
                                className={`absolute top-1.5 left-1.5 w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                                  isChecked
                                    ? 'bg-red-500 border-red-400 text-white'
                                    : 'bg-zinc-950/75 border-zinc-500 hover:border-zinc-200 text-transparent'
                                }`}
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setGroupKeep(group.id, item.id);
                                }}
                                title="Mark this copy as KEEP instead"
                                className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-zinc-950/80 hover:bg-emerald-500/90 text-zinc-300 hover:text-zinc-950 text-[9px] font-semibold transition-colors cursor-pointer"
                              >
                                Keep
                              </button>
                            </>
                          )}
                        </div>
                        <div className="p-2 text-[10px] space-y-0.5">
                          <div className="text-zinc-200 font-medium truncate" title={item.fileName}>
                            {item.fileName}
                          </div>
                          <div className="text-zinc-500 truncate" title={item.folderPath}>
                            {baseName(item.folderPath)}
                          </div>
                          <div className="flex items-center justify-between text-zinc-400 tabular-nums pt-0.5">
                            <span>
                              {item.width && item.height
                                ? `${item.width}×${item.height}`
                                : formatDateShort(item.dateTaken)}
                            </span>
                            <span>{formatBytes(item.fileSize)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
