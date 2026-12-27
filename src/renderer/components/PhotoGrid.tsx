import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Copy,
  ExternalLink,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  ImageOff,
  Maximize2,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AlbumRecord, GroupMode, PhotoRecord } from '../../shared/types';
import { baseName, formatMonthHeading, thumbUrl } from '../utils';
import { maybeCacheThumbnail } from '../thumbCache';

interface PhotoGridProps {
  photos: PhotoRecord[];
  groupMode: GroupMode;
  thumbSize: number;
  selectedId: string | null;
  manualAlbums?: AlbumRecord[];
  activeAlbumId?: string | null;
  activePersonId?: string | null;
  onAddPhotoToAlbum?: (albumId: string, photoId: string) => void;
  onRemovePhotoFromAlbum?: (albumId: string, photoId: string) => void;
  onSetFeaturePhoto?: (personId: string, photoId: string) => void;
  onSelectPhoto: (id: string | null) => void;
  onOpenPhoto: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onRotatePhoto: (id: string, delta: 90 | -90) => void;
  onTrashPhoto: (id: string) => void;
  onRevealPhoto: (filePath: string) => void;
  onCopyPath: (filePath: string) => void;
  hasWatchedFolders: boolean;
  onAddFolder: () => void;
  onQuickAddPictures?: () => void;
}

type GridRow =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'items'; key: string; items: { photo: PhotoRecord; flatIndex: number }[] };

const GAP = 10;
const PADDING_X = 20;
const HEADER_HEIGHT = 40;

interface PhotoTileProps {
  photo: PhotoRecord;
  size: number;
  isSelected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onRotate: (delta: 90 | -90) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

const PhotoTile: React.FC<PhotoTileProps> = React.memo(
  ({
    photo,
    size,
    isSelected,
    onSelect,
    onOpen,
    onToggleFavorite,
    onRotate,
    onContextMenu,
  }) => {
    const [loaded, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const src = thumbUrl(photo.id);

    useEffect(() => {
      setFailed(false);
    }, [src]);

    const rotationStyle = photo.rotation
      ? { transform: `rotate(${photo.rotation}deg)` }
      : undefined;

    return (
      <div
        role="button"
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
        onContextMenu={onContextMenu}
        style={{ width: size, height: size }}
        className={`group relative rounded-lg overflow-hidden bg-zinc-900 shrink-0 cursor-pointer transition-shadow ${
          isSelected
            ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-950 shadow-lg'
            : 'ring-1 ring-zinc-800/80 hover:ring-zinc-600'
        }`}
      >
        {!loaded && !failed && (
          <div className="absolute inset-0 bg-zinc-900 animate-pulse" />
        )}

        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-zinc-600">
            <ImageOff className="w-5 h-5" />
            <span className="text-[10px] truncate max-w-full">{photo.fileName}</span>
          </div>
        ) : (
          <img
            src={src}
            alt={photo.fileName}
            crossOrigin="anonymous"
            decoding="async"
            draggable={false}
            onLoad={(e) => {
              setLoaded(true);
              maybeCacheThumbnail(photo.id, e.currentTarget, photo.ext);
            }}
            onError={() => setFailed(true)}
            style={rotationStyle}
            className={`w-full h-full object-cover transition-opacity duration-150 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Persistent star badge when starred (hidden on hover since button appears) */}
        {photo.isFavorite && (
          <div className="absolute top-1.5 left-1.5 group-hover:opacity-0 transition-opacity pointer-events-none">
            <div className="w-5 h-5 rounded-full bg-zinc-950/75 flex items-center justify-center shadow">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            </div>
          </div>
        )}

        {/* Hover overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/80 via-transparent to-zinc-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-1.5 pointer-events-none">
          <div className="flex items-center justify-between pointer-events-auto">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite();
              }}
              title={photo.isFavorite ? 'Remove star (S)' : 'Star photo (S)'}
              className="w-6 h-6 rounded-full bg-zinc-950/70 hover:bg-zinc-900 flex items-center justify-center text-zinc-200 hover:text-amber-400 transition-colors cursor-pointer"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  photo.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                }`}
              />
            </button>

            <div className="flex items-center gap-1">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRotate(-90);
                }}
                title="Rotate left (L)"
                className="w-6 h-6 rounded-full bg-zinc-950/70 hover:bg-zinc-900 flex items-center justify-center text-zinc-200 hover:text-amber-400 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRotate(90);
                }}
                title="Rotate right (R)"
                className="w-6 h-6 rounded-full bg-zinc-950/70 hover:bg-zinc-900 flex items-center justify-center text-zinc-200 hover:text-amber-400 transition-colors cursor-pointer"
              >
                <RotateCw className="w-3 h-3" />
              </button>
            </div>
          </div>

          {size >= 112 && (
            <div className="text-[10px] font-medium text-zinc-100 truncate px-0.5 drop-shadow">
              {photo.fileName}
            </div>
          )}
        </div>
      </div>
    );
  }
);

PhotoTile.displayName = 'PhotoTile';

export const PhotoGrid: React.FC<PhotoGridProps> = ({
  photos,
  groupMode,
  thumbSize,
  selectedId,
  manualAlbums = [],
  activeAlbumId = null,
  activePersonId = null,
  onAddPhotoToAlbum,
  onRemovePhotoFromAlbum,
  onSetFeaturePhoto,
  onSelectPhoto,
  onOpenPhoto,
  onToggleFavorite,
  onRotatePhoto,
  onTrashPhoto,
  onRevealPhoto,
  onCopyPath,
  hasWatchedFolders,
  onAddFolder,
  onQuickAddPictures,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(960);
  const [scrubberLabel, setScrubberLabel] = useState<{ text: string; topPct: number } | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [showAlbumPicker, setShowAlbumPicker] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    photo: PhotoRecord;
    x: number;
    y: number;
  } | null>(null);

  // Measure grid width dynamically
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewportWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [photos.length === 0]);

  // Dismiss context menu on click/escape/scroll
  useEffect(() => {
    if (!contextMenu) {
      setShowAlbumPicker(false);
      return;
    }
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [contextMenu]);

  const usableWidth = Math.max(200, viewportWidth - PADDING_X * 2);
  const colCount = Math.max(1, Math.floor((usableWidth + GAP) / (thumbSize + GAP)));
  const actualTileSize = Math.floor((usableWidth - GAP * (colCount - 1)) / colCount);

  // Build virtualized rows respecting groupMode
  const { rows, indexToRow } = useMemo(() => {
    const builtRows: GridRow[] = [];
    const idxMap = new Map<string, number>();

    if (groupMode === 'none') {
      for (let i = 0; i < photos.length; i += colCount) {
        const slice = photos.slice(i, i + colCount).map((photo, offset) => {
          idxMap.set(photo.id, builtRows.length);
          return { photo, flatIndex: i + offset };
        });
        builtRows.push({ kind: 'items', key: `row-${i}`, items: slice });
      }
    } else {
      const groups: { key: string; label: string; items: { photo: PhotoRecord; flatIndex: number }[] }[] = [];
      const groupLookup = new Map<string, typeof groups[number]>();

      photos.forEach((photo, flatIndex) => {
        const key =
          groupMode === 'month'
            ? (() => {
                const d = new Date(photo.dateTaken);
                return isNaN(d.getTime()) ? 'unknown' : `${d.getFullYear()}-${d.getMonth()}`;
              })()
            : photo.folderPath.toLowerCase();

        let grp = groupLookup.get(key);
        if (!grp) {
          const label =
            groupMode === 'month'
              ? formatMonthHeading(photo.dateTaken)
              : baseName(photo.folderPath) || photo.folderPath;
          grp = { key, label, items: [] };
          groupLookup.set(key, grp);
          groups.push(grp);
        }
        grp.items.push({ photo, flatIndex });
      });

      for (const grp of groups) {
        builtRows.push({
          kind: 'header',
          key: `hdr-${grp.key}`,
          label: grp.label,
          count: grp.items.length,
        });
        for (let i = 0; i < grp.items.length; i += colCount) {
          const slice = grp.items.slice(i, i + colCount);
          const rowIndex = builtRows.length;
          for (const entry of slice) {
            idxMap.set(entry.photo.id, rowIndex);
          }
          builtRows.push({
            kind: 'items',
            key: `row-${grp.key}-${i}`,
            items: slice,
          });
        }
      }
    }

    return { rows: builtRows, indexToRow: idxMap };
  }, [photos, groupMode, colCount]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      rows[index].kind === 'header' ? HEADER_HEIGHT : actualTileSize + GAP,
    overscan: 4,
  });

  // Timeline Scrubber markers (unique years when grouping by Month)
  const timelineStops = useMemo(() => {
    if (groupMode !== 'month' || rows.length < 6) return [];
    const headerIndices: { rowIdx: number; label: string; year: number }[] = [];
    const seenYears = new Set<number>();
    const yearTicks: { rowIdx: number; year: number; pct: number }[] = [];

    rows.forEach((r, idx) => {
      if (r.kind === 'header') {
        const match = r.label.match(/(\d{4})$/);
        const year = match ? Number(match[1]) : 0;
        headerIndices.push({ rowIdx: idx, label: r.label, year });
        if (year && !seenYears.has(year)) {
          seenYears.add(year);
          yearTicks.push({
            rowIdx: idx,
            year,
            pct: rows.length > 1 ? (idx / (rows.length - 1)) * 100 : 0,
          });
        }
      }
    });
    return yearTicks.length >= 2 ? yearTicks : [];
  }, [rows, groupMode]);

  const scrubToClientY = (clientY: number, shouldScroll: boolean) => {
    const rail = railRef.current;
    if (!rail || rows.length === 0) return;
    const rect = rail.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    const targetIdx = Math.min(rows.length - 1, Math.round(pct * (rows.length - 1)));
    if (shouldScroll) {
      virtualizer.scrollToIndex(targetIdx, { align: 'start' });
    }

    // Walk backward to nearest header label for crisp pill tooltip
    let label = '';
    for (let i = targetIdx; i >= 0; i--) {
      if (rows[i].kind === 'header') {
        label = (rows[i] as { kind: 'header'; label: string }).label;
        break;
      }
    }
    if (label) {
      setScrubberLabel({ text: label, topPct: pct * 100 });
    }
  };

  // Re-measure rows when tile size or column count changes
  useEffect(() => {
    virtualizer.measure();
  }, [actualTileSize, colCount, groupMode, virtualizer]);

  // Keep keyboard-selected photo scrolled into view
  useEffect(() => {
    if (!selectedId) return;
    const rowIdx = indexToRow.get(selectedId);
    if (rowIdx !== undefined) {
      virtualizer.scrollToIndex(rowIdx, { align: 'auto' });
    }
  }, [selectedId, indexToRow, virtualizer]);

  // Keyboard navigation in grid (when viewer is closed — parent guards focus)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (photos.length === 0) return;
    const curIdx = selectedId ? photos.findIndex((p) => p.id === selectedId) : -1;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = curIdx < 0 ? 0 : Math.min(photos.length - 1, curIdx + 1);
      onSelectPhoto(photos[next].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = curIdx < 0 ? 0 : Math.max(0, curIdx - 1);
      onSelectPhoto(photos[prev].id);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = curIdx < 0 ? 0 : Math.min(photos.length - 1, curIdx + colCount);
      onSelectPhoto(photos[next].id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = curIdx < 0 ? 0 : Math.max(0, curIdx - colCount);
      onSelectPhoto(photos[prev].id);
    } else if (e.key === 'Enter' && curIdx >= 0) {
      e.preventDefault();
      onOpenPhoto(photos[curIdx].id);
    } else if ((e.key === 's' || e.key === 'S' || e.key === 'f' || e.key === 'F') && curIdx >= 0) {
      e.preventDefault();
      onToggleFavorite(photos[curIdx].id);
    } else if ((e.key === 'r' || e.key === 'R') && curIdx >= 0) {
      e.preventDefault();
      onRotatePhoto(photos[curIdx].id, 90);
    } else if ((e.key === 'l' || e.key === 'L') && curIdx >= 0) {
      e.preventDefault();
      onRotatePhoto(photos[curIdx].id, -90);
    } else if (e.key === 'Delete' && curIdx >= 0) {
      e.preventDefault();
      onTrashPhoto(photos[curIdx].id);
    }
  };

  if (photos.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-zinc-950">
        <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
          <FolderOpen className="w-7 h-7 text-amber-400/90" />
        </div>
        <h2 className="text-base font-semibold text-zinc-100 mb-1.5">
          {hasWatchedFolders ? 'No matching photos' : 'Welcome to Suvadu'}
        </h2>
        <p className="text-[12px] text-zinc-400 max-w-sm mb-5 leading-relaxed">
          {hasWatchedFolders
            ? 'Try clearing your search or selecting a different folder from the sidebar.'
            : 'Add a folder containing your photos, or drag and drop any folder right into this window.'}
        </p>
        {!hasWatchedFolders && (
          <div className="flex items-center gap-2.5">
            <button
              onClick={onAddFolder}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Add Photo Folder
            </button>
            {onQuickAddPictures && (
              <button
                onClick={onQuickAddPictures}
                className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[12px] font-medium transition-colors cursor-pointer"
              >
                Scan Pictures Folder
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 relative overflow-hidden">
      <div
        ref={scrollRef}
        tabIndex={0}
        onClick={() => onSelectPhoto(null)}
        onKeyDown={handleKeyDown}
        onScroll={() => setContextMenu(null)}
        className="w-full h-full overflow-y-auto bg-zinc-950 focus:outline-none relative pr-6"
      >
      <div
        style={{
          height: `${virtualizer.getTotalSize() + 24}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((vRow) => {
          const row = rows[vRow.index];
          return (
            <div
              key={row.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${vRow.start + 8}px)`,
                paddingLeft: `${PADDING_X}px`,
                paddingRight: `${PADDING_X}px`,
              }}
            >
              {row.kind === 'header' ? (
                <div className="h-[40px] flex items-end pb-2 gap-2">
                  <span className="text-[13px] font-semibold text-zinc-200 tracking-tight truncate">
                    {row.label}
                  </span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {row.count}
                  </span>
                </div>
              ) : (
                <div className="flex" style={{ gap: `${GAP}px` }}>
                  {row.items.map(({ photo }) => (
                    <PhotoTile
                      key={photo.id}
                      photo={photo}
                      size={actualTileSize}
                      isSelected={photo.id === selectedId}
                      onSelect={() => onSelectPhoto(photo.id)}
                      onOpen={() => onOpenPhoto(photo.id)}
                      onToggleFavorite={() => onToggleFavorite(photo.id)}
                      onRotate={(delta) => onRotatePhoto(photo.id, delta)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelectPhoto(photo.id);
                        setContextMenu({
                          photo,
                          x: Math.min(e.clientX, window.innerWidth - 210),
                          y: Math.min(e.clientY, window.innerHeight - 260),
                        });
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 py-1 rounded-lg bg-zinc-900 border border-zinc-700/80 shadow-2xl text-[12px] text-zinc-200"
        >
          <button
            onClick={() => {
              onOpenPhoto(contextMenu.photo.id);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>View Fullscreen</span>
          </button>
          <button
            onClick={() => {
              onToggleFavorite(contextMenu.photo.id);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <Star
              className={`w-3.5 h-3.5 ${
                contextMenu.photo.isFavorite
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-zinc-400'
              }`}
            />
            <span>{contextMenu.photo.isFavorite ? 'Remove Star' : 'Star Photo'}</span>
          </button>
          <div className="my-1 border-t border-zinc-800" />
          <button
            onClick={() => {
              onRotatePhoto(contextMenu.photo.id, -90);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
            <span>Rotate Left</span>
          </button>
          <button
            onClick={() => {
              onRotatePhoto(contextMenu.photo.id, 90);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5 text-zinc-400" />
            <span>Rotate Right</span>
          </button>
          <div className="my-1 border-t border-zinc-800" />
          {onAddPhotoToAlbum && manualAlbums.length > 0 && (
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAlbumPicker((v) => !v);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <FolderPlus className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Add to Album</span>
                </span>
                <span className="text-[10px] text-zinc-500">▸</span>
              </button>
              {showAlbumPicker && (
                <div className="bg-zinc-950/80 border-y border-zinc-800 py-0.5 max-h-36 overflow-y-auto">
                  {manualAlbums.map((album) => (
                    <button
                      key={album.id}
                      onClick={() => {
                        onAddPhotoToAlbum(album.id, contextMenu.photo.id);
                        setContextMenu(null);
                      }}
                      className="w-full pl-8 pr-3 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 hover:text-amber-300 text-left truncate cursor-pointer"
                    >
                      {album.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {activePersonId && onSetFeaturePhoto && (
            <button
              onClick={() => {
                onSetFeaturePhoto(activePersonId, contextMenu.photo.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 hover:text-amber-300 text-left cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-400" />
              <span>Set as Feature Photo</span>
            </button>
          )}
          {activeAlbumId && onRemovePhotoFromAlbum && (
            <button
              onClick={() => {
                onRemovePhotoFromAlbum(activeAlbumId, contextMenu.photo.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
            >
              <FolderMinus className="w-3.5 h-3.5 text-zinc-400" />
              <span>Remove from Album</span>
            </button>
          )}
          <button
            onClick={() => {
              onRevealPhoto(contextMenu.photo.filePath);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
            <span>Show in Explorer</span>
          </button>
          <button
            onClick={() => {
              onCopyPath(contextMenu.photo.filePath);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-zinc-800 text-left cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-zinc-400" />
            <span>Copy File Path</span>
          </button>
          <div className="my-1 border-t border-zinc-800" />
          <button
            onClick={() => {
              onTrashPhoto(contextMenu.photo.id);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-red-500/15 text-red-400 text-left cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Move to Recycle Bin</span>
          </button>
        </div>
      )}
      </div>

      {/* Classic Google Photos floating Timeline Scrubber Rail */}
      {timelineStops.length >= 2 && (
        <div
          ref={railRef}
          onPointerDown={(e) => {
            e.stopPropagation();
            setIsScrubbing(true);
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            scrubToClientY(e.clientY, true);
          }}
          onPointerMove={(e) => scrubToClientY(e.clientY, isScrubbing)}
          onPointerUp={() => setIsScrubbing(false)}
          onPointerCancel={() => setIsScrubbing(false)}
          onMouseLeave={() => {
            if (!isScrubbing) setScrubberLabel(null);
          }}
          title="Click or drag to jump to a year"
          className="absolute right-2 top-4 bottom-4 w-10 z-20 select-none cursor-ns-resize flex flex-col justify-between group"
        >
          {timelineStops.map((stop) => (
            <div
              key={stop.year}
              style={{ top: `${stop.pct}%` }}
              className="absolute right-0 -translate-y-1/2 text-[9px] font-medium tabular-nums text-zinc-500 group-hover:text-amber-300 bg-zinc-950/75 px-1 rounded transition-colors pointer-events-none"
            >
              {stop.year}
            </div>
          ))}
          {scrubberLabel && (
            <div
              style={{ top: `${Math.max(4, Math.min(96, scrubberLabel.topPct))}%` }}
              className="absolute right-12 -translate-y-1/2 whitespace-nowrap px-2.5 py-1 rounded-md bg-zinc-900 border border-amber-500/50 text-[11px] font-semibold text-amber-200 shadow-xl pointer-events-none"
            >
              {scrubberLabel.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
