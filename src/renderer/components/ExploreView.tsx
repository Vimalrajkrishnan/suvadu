import React, { useMemo, useState } from 'react';
import {
  RotateCcw,
  ScanSearch,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { PhotoRecord, TagScanProgress } from '../../shared/types';
import { thumbUrl } from '../utils';

interface ExploreViewProps {
  photos: PhotoRecord[];
  tagsByPhoto: Record<string, string[]>;
  scannedCount: number;
  scanProgress: TagScanProgress | null;
  onStartScan: (rescanAll: boolean) => void;
  onCancelScan: () => void;
  onResetTags: () => void;
  onSelectTag: (tag: string) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  photos,
  tagsByPhoto,
  scannedCount,
  scanProgress,
  onStartScan,
  onCancelScan,
  onResetTags,
  onSelectTag,
}) => {
  const [query, setQuery] = useState('');
  const isScanning = Boolean(scanProgress?.isScanning);
  const unscannedCount = Math.max(0, photos.length - scannedCount);

  const tagCards = useMemo(() => {
    const map = new Map<string, { tag: string; count: number; coverId: string }>();
    const photosById = new Map(photos.map((p) => [p.id, p]));

    for (const [photoId, tags] of Object.entries(tagsByPhoto)) {
      if (!photosById.has(photoId)) continue;
      for (const t of tags) {
        const existing = map.get(t);
        if (existing) {
          existing.count++;
        } else {
          map.set(t, { tag: t, count: 1, coverId: photoId });
        }
      }
    }

    const q = query.trim().toLowerCase();
    return Array.from(map.values())
      .filter((c) => (!q ? true : c.tag.includes(q)))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [photos, tagsByPhoto, query]);

  const pct =
    scanProgress && scanProgress.total > 0
      ? Math.min(100, Math.round((scanProgress.processed / scanProgress.total) * 100))
      : 0;

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ScanSearch className="w-4 h-4 text-amber-400" />
            <h1 className="text-[14px] font-semibold text-zinc-100">Explore &amp; Visual Tags</h1>
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {tagCards.length} tags • {scannedCount}/{photos.length} analyzed
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Search photos by curated family &amp; scene tags (family, child, temple, beach, car, handwriting…). 100% offline CLIP ViT-B/32.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-44">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter tags…"
              className="w-full h-7 pl-8 pr-6 rounded-md bg-zinc-950/70 border border-zinc-800 text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {isScanning ? (
            <button
              onClick={onCancelScan}
              className="h-7 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-amber-400" />
              <span>Stop</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => onStartScan(unscannedCount === 0)}
                disabled={photos.length === 0}
                className="h-7 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {scannedCount === 0
                    ? 'Tag Photos'
                    : unscannedCount > 0
                    ? `Tag New (${unscannedCount})`
                    : 'Re-tag All'}
                </span>
              </button>
              {scannedCount > 0 && (
                <button
                  onClick={() => {
                    if (window.confirm('Clear all AI visual tags? Your photos will not be touched.')) {
                      onResetTags();
                    }
                  }}
                  title="Clear all visual tags"
                  className="h-7 w-7 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Live progress bar */}
      {isScanning && scanProgress && (
        <div className="shrink-0 bg-amber-500/10 border-b border-amber-500/20 px-5 py-2 flex items-center gap-3 text-[11px]">
          <Sparkles className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
          <span className="text-zinc-200 truncate max-w-[260px]">
            {scanProgress.currentFile || 'Loading offline CLIP model…'}
          </span>
          <span className="text-amber-300 tabular-nums shrink-0">
            {scanProgress.processed}/{scanProgress.total}
          </span>
          <span className="text-zinc-400 tabular-nums shrink-0">
            • {scanProgress.tagsAdded} tags
          </span>
          <div className="flex-1 max-w-xs h-1.5 rounded-full bg-zinc-800 overflow-hidden ml-auto">
            <div
              className="h-full bg-amber-500 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Tag grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {tagCards.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <Tag className="w-7 h-7 text-amber-400/90" />
            </div>
            <h2 className="text-base font-semibold text-zinc-100 mb-1.5">
              {scannedCount === 0 ? 'Analyze photos for visual search' : 'No matching tags'}
            </h2>
            <p className="text-[12px] text-zinc-400 max-w-sm mb-5 leading-relaxed">
              {scannedCount === 0
                ? 'Run offline CLIP zero-shot tagging to categorize photos into clean, accurate family & scene tags (family, child, temple, beach, car, bike, handwriting, food…) — zero cloud uploads.'
                : 'Try a different tag filter.'}
            </p>
            {scannedCount === 0 && photos.length > 0 && !isScanning && (
              <button
                onClick={() => onStartScan(false)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[12px] font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Start Offline Visual Tagging</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3.5">
            {tagCards.slice(0, 120).map((card) => (
              <button
                key={card.tag}
                onClick={() => onSelectTag(card.tag)}
                className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800/80 hover:border-amber-500/60 transition-all text-left cursor-pointer"
              >
                <img
                  src={thumbUrl(card.coverId)}
                  alt={card.tag}
                  decoding="async"
                  draggable={false}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent flex flex-col justify-end p-2.5">
                  <span className="text-[12px] font-semibold text-zinc-100 capitalize truncate">
                    {card.tag}
                  </span>
                  <span className="text-[10px] text-zinc-400 tabular-nums">
                    {card.count} {card.count === 1 ? 'photo' : 'photos'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
