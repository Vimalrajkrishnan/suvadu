import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Info,
  MapPin,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ScanFace,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FaceOverlay, PersonSummary, PhotoRecord } from '../../shared/types';
import { calculateAgeAt, faceUrl, formatBytes, formatDateFull, hasValidGps, photoUrl, thumbUrl } from '../utils';

interface PhotoViewerProps {
  photos: PhotoRecord[];
  activeId: string;
  faces: FaceOverlay[];
  people: PersonSummary[];
  photoTags?: string[];
  onSelectTag?: (tag: string) => void;
  onClose: () => void;
  onNavigate: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onRotate: (id: string, delta: 90 | -90) => void;
  onTrash: (id: string) => void;
  onReveal: (filePath: string) => void;
  onCopyPath: (filePath: string) => void;
  onToggleFullscreen: () => void;
  onRenamePerson: (personId: string, name: string) => void;
  onAssignFace: (faceId: string, personId: string | null, newPersonName?: string) => void;
  onSetFeatureFace?: (personId: string, faceId: string) => void;
  onEdit: (photo: PhotoRecord) => void;
  onShowOnMap?: (lat: number, lng: number) => void;
}

const FILMSTRIP_RADIUS = 18; // keeps filmstrip super lightweight even for 50k photos
const SLIDESHOW_MS = 3000;

export const PhotoViewer: React.FC<PhotoViewerProps> = ({
  photos,
  activeId,
  faces,
  people,
  photoTags = [],
  onSelectTag,
  onClose,
  onNavigate,
  onToggleFavorite,
  onRotate,
  onTrash,
  onReveal,
  onCopyPath,
  onToggleFullscreen,
  onRenamePerson,
  onAssignFace,
  onSetFeatureFace,
  onEdit,
  onShowOnMap,
}) => {
  const currentIndex = useMemo(
    () => photos.findIndex((p) => p.id === activeId),
    [photos, activeId]
  );
  const photo = currentIndex >= 0 ? photos[currentIndex] : null;

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const [showInfo, setShowInfo] = useState(false);
  const [showFaces, setShowFaces] = useState(false);
  const [editingFaceId, setEditingFaceId] = useState<string | null>(null);
  const [faceNameDraft, setFaceNameDraft] = useState('');
  const [isSlideshow, setIsSlideshow] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [hoverStrip, setHoverStrip] = useState(false);
  const hudTimerRef = useRef<number | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [loadError, setLoadError] = useState(false);

  const activeStripItemRef = useRef<HTMLButtonElement | null>(null);

  const revealHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 2200);
  }, []);

  const enterImmersive = useCallback(() => {
    setIsImmersive(true);
    revealHud();
    void window.suvadu?.setFullscreen?.(true);
  }, [revealHud]);

  const exitImmersive = useCallback(() => {
    setIsImmersive(false);
    setHoverStrip(false);
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    void window.suvadu?.setFullscreen?.(false);
  }, []);

  const toggleImmersive = useCallback(() => {
    if (isImmersive) exitImmersive();
    else enterImmersive();
  }, [isImmersive, enterImmersive, exitImmersive]);

  // Ensure OS fullscreen exits cleanly if viewer unmounts
  useEffect(() => {
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      void window.suvadu?.setFullscreen?.(false);
    };
  }, []);

  // Reset zoom/pan/error on photo change
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNaturalSize(null);
    setLoadError(false);
    setEditingFaceId(null);
  }, [activeId]);

  // Keep active filmstrip thumbnail centered
  useEffect(() => {
    activeStripItemRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeId]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      onNavigate(photos[currentIndex - 1].id);
    }
  }, [currentIndex, photos, onNavigate]);

  const goNext = useCallback(() => {
    if (currentIndex >= 0 && currentIndex < photos.length - 1) {
      onNavigate(photos[currentIndex + 1].id);
    } else if (isSlideshow && photos.length > 1) {
      onNavigate(photos[0].id);
    }
  }, [currentIndex, photos, onNavigate, isSlideshow]);

  // Preload adjacent full-resolution images for instant flipping
  useEffect(() => {
    const preloadIds: string[] = [];
    if (currentIndex > 0) preloadIds.push(photos[currentIndex - 1].id);
    if (currentIndex >= 0 && currentIndex < photos.length - 1) {
      preloadIds.push(photos[currentIndex + 1].id);
    }
    for (const id of preloadIds) {
      const img = new Image();
      img.src = photoUrl(id);
    }
  }, [currentIndex, photos]);

  // Slideshow timer
  useEffect(() => {
    if (!isSlideshow || photos.length <= 1) return;
    const timer = window.setInterval(() => {
      goNext();
    }, SLIDESHOW_MS);
    return () => window.clearInterval(timer);
  }, [isSlideshow, photos.length, goNext]);

  // Keyboard shortcuts (classic Picasa ergonomics)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!photo) return;
      // Don't hijack typing inside face tag input
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (editingFaceId) {
          setEditingFaceId(null);
        } else if (isSlideshow) {
          setIsSlideshow(false);
        } else if (isImmersive) {
          exitImmersive();
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsSlideshow(false);
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsSlideshow(false);
        goNext();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsSlideshow((s) => !s);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => {
          const next = Math.max(1, Number((z / 1.25).toFixed(2)));
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === 's' || e.key === 'S' || e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        onToggleFavorite(photo.id);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        onRotate(photo.id, 90);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        onRotate(photo.id, -90);
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        setShowInfo((s) => !s);
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setShowFaces((s) => !s);
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        onEdit(photo);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        onTrash(photo.id);
      } else if (e.key === 'F11') {
        e.preventDefault();
        toggleImmersive();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    photo,
    isSlideshow,
    isImmersive,
    editingFaceId,
    onClose,
    goPrev,
    goNext,
    onToggleFavorite,
    onRotate,
    onTrash,
    toggleImmersive,
    exitImmersive,
    onEdit,
  ]);

  if (!photo) return null;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setZoom((prev) => {
      const next = Math.min(8, Math.max(1, Number((prev * factor).toFixed(3))));
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
        return 1;
      }
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1 || e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    setPan({
      x: dragStartRef.current.px + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.py + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleDoubleClick = () => {
    if (zoom > 1) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } else {
      setZoom(2);
    }
  };

  const displayW = naturalSize?.w || photo.width || 0;
  const displayH = naturalSize?.h || photo.height || 0;

  const stripStart = Math.max(0, currentIndex - FILMSTRIP_RADIUS);
  const stripEnd = Math.min(photos.length, currentIndex + FILMSTRIP_RADIUS + 1);
  const filmstripPhotos = photos.slice(stripStart, stripEnd);

  const hasExif = Boolean(
    photo.cameraMake ||
      photo.cameraModel ||
      photo.aperture ||
      photo.shutterSpeed ||
      photo.iso ||
      photo.focalLength
  );

  // Silence unused prop lint if caller still passes onToggleFullscreen
  void onToggleFullscreen;

  return (
    <div
      onMouseMove={() => {
        if (isImmersive) revealHud();
      }}
      className={`fixed inset-0 z-40 flex flex-col ${
        isImmersive
          ? `bg-black ${!hudVisible && !hoverStrip && !showInfo && !editingFaceId ? 'cursor-none' : ''}`
          : 'bg-zinc-950'
      }`}
    >
      {/* Top viewer bar (hidden in Picasa Immersive Fullscreen) */}
      {!isImmersive && (
      <div className="h-12 shrink-0 bg-zinc-900/95 border-b border-zinc-800/80 px-3 pr-[144px] flex items-center justify-between gap-4 app-drag">
        <div className="flex items-center gap-2.5 min-w-0 app-no-drag">
          <button
            onClick={onClose}
            title="Back to gallery (Esc)"
            className="h-7 px-2 rounded-md hover:bg-zinc-800 text-zinc-200 hover:text-amber-300 flex items-center gap-1.5 text-[12px] font-medium shrink-0 whitespace-nowrap cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>Back</span>
          </button>
          <span className="text-zinc-700 shrink-0">|</span>
          <span className="text-[12px] font-medium text-zinc-100 truncate max-w-[260px]">
            {photo.fileName}
          </span>
          <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
            {currentIndex + 1} / {photos.length}
          </span>
        </div>

        {/* Viewer actions */}
        <div className="flex items-center gap-1 shrink-0 app-no-drag">
          <button
            onClick={() => onToggleFavorite(photo.id)}
            title="Star photo (S)"
            className={`p-1.5 rounded-md hover:bg-zinc-800 transition-colors cursor-pointer ${
              photo.isFavorite ? 'text-amber-400' : 'text-zinc-300'
            }`}
          >
            <Star className={`w-4 h-4 ${photo.isFavorite ? 'fill-amber-400' : ''}`} />
          </button>

          <button
            onClick={() => onRotate(photo.id, -90)}
            title="Rotate left (L)"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => onRotate(photo.id, 90)}
            title="Rotate right (R)"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-800" />

          <button
            onClick={() => {
              const next = Math.max(1, Number((zoom / 1.25).toFixed(2)));
              setZoom(next);
              if (next === 1) setPan({ x: 0, y: 0 });
            }}
            title="Zoom out (-)"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset zoom (0)"
            className="min-w-[42px] px-1 py-0.5 rounded-md hover:bg-zinc-800 text-[11px] tabular-nums text-zinc-300 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
            title="Zoom in (+)"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-800" />

          <button
            onClick={() => setIsSlideshow((s) => !s)}
            title="Slideshow (Space)"
            className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition-colors cursor-pointer ${
              isSlideshow
                ? 'bg-amber-500/20 text-amber-300'
                : 'hover:bg-zinc-800 text-zinc-300'
            }`}
          >
            {isSlideshow ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{isSlideshow ? 'Pause' : 'Slideshow'}</span>
          </button>

          <button
            onClick={() => onEdit(photo)}
            title="Edit photo (E)"
            className="px-2 py-1 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Edit</span>
          </button>

          <button
            onClick={() => setShowFaces((s) => !s)}
            title="Show/hide face tags (T)"
            className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition-colors cursor-pointer ${
              showFaces
                ? 'bg-amber-500/20 text-amber-300'
                : 'hover:bg-zinc-800 text-zinc-300'
            }`}
          >
            <ScanFace className="w-3.5 h-3.5" />
            {faces.length > 0 && (
              <span className="tabular-nums text-[10px]">{faces.length}</span>
            )}
          </button>

          <button
            onClick={() => setShowInfo((s) => !s)}
            title="Photo info (I)"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              showInfo
                ? 'bg-amber-500/20 text-amber-300'
                : 'hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100'
            }`}
          >
            <Info className="w-4 h-4" />
          </button>

          <button
            onClick={toggleImmersive}
            title="Picasa Fullscreen (F11)"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
          >
            <Maximize className="w-4 h-4" />
          </button>

          <button
            onClick={() => onTrash(photo.id)}
            title="Move to Recycle Bin (Delete)"
            className="p-1.5 rounded-md hover:bg-red-500/15 text-zinc-400 hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            onClick={onClose}
            title="Close viewer (Esc)"
            className="ml-1 p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      )}

      {/* Subtle auto-hiding top-left caption in Picasa Fullscreen */}
      {isImmersive && (
        <div
          className={`fixed top-4 left-4 z-50 px-3 py-1.5 rounded-lg bg-zinc-950/75 backdrop-blur-md border border-zinc-800/70 text-[12px] text-zinc-100 flex items-center gap-2.5 transition-opacity duration-300 pointer-events-none ${
            hudVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <span className="font-medium truncate max-w-[320px]">{photo.fileName}</span>
          <span className="text-[11px] text-zinc-400 tabular-nums">
            {currentIndex + 1} / {photos.length}
          </span>
        </div>
      )}

      {/* Center stage + optional Info drawer */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Image canvas */}
        <div
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          className={`flex-1 flex items-center justify-center relative overflow-hidden ${
            isImmersive ? 'bg-black' : 'bg-zinc-950'
          } ${
            zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {loadError ? (
            <div className="text-center text-zinc-500 space-y-2 p-6">
              <p className="text-sm font-medium text-zinc-300">Unable to display this image</p>
              <p className="text-xs break-all max-w-md">{photo.filePath}</p>
            </div>
          ) : (
            <div
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom}) rotate(${photo.rotation || 0}deg)`,
                transition: isDragging ? 'none' : 'transform 140ms ease-out',
              }}
              className="relative max-w-full max-h-full flex items-center justify-center"
            >
              <img
                key={photo.id}
                src={photoUrl(photo.id)}
                alt={photo.fileName}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                }}
                onError={() => setLoadError(true)}
                className={`${
                  isImmersive ? 'max-h-screen' : 'max-h-[calc(100vh-122px)]'
                } max-w-full object-contain select-none block`}
              />

              {/* Interactive Picasa-style face bounding boxes & labels */}
              {showFaces && faces.length > 0 && (
                <div className="absolute inset-0 pointer-events-none">
                  {faces.map((face) => {
                    const isEditing = editingFaceId === face.id;
                    return (
                      <div
                        key={face.id}
                        style={{
                          left: `${face.box.x * 100}%`,
                          top: `${face.box.y * 100}%`,
                          width: `${face.box.w * 100}%`,
                          height: `${face.box.h * 100}%`,
                        }}
                        className="absolute border-2 border-amber-400/85 rounded-md shadow-sm pointer-events-auto"
                      >
                        <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1 z-20">
                          {isEditing ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                const trimmed = faceNameDraft.trim();
                                if (!trimmed) {
                                  setEditingFaceId(null);
                                  return;
                                }
                                const existing = people.find(
                                  (p) => p.name.toLowerCase() === trimmed.toLowerCase()
                                );
                                if (existing) {
                                  onAssignFace(face.id, existing.id);
                                } else if (face.personId) {
                                  onRenamePerson(face.personId, trimmed);
                                } else {
                                  onAssignFace(face.id, null, trimmed);
                                }
                                setEditingFaceId(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1 bg-zinc-900 border border-amber-500/70 rounded px-1.5 py-1 shadow-xl"
                            >
                              <input
                                autoFocus
                                value={faceNameDraft}
                                onChange={(e) => setFaceNameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    setEditingFaceId(null);
                                  }
                                }}
                                placeholder="Person name"
                                className="w-28 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-[11px] text-zinc-100 focus:outline-none focus:border-amber-400"
                              />
                              <button
                                type="submit"
                                className="px-1.5 py-0.5 rounded bg-amber-500 text-zinc-950 text-[10px] font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              {face.personId && onSetFeatureFace && (
                                <button
                                  type="button"
                                  title="Use this face crop as the person's feature photo"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSetFeatureFace(face.personId!, face.id);
                                    setEditingFaceId(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 text-[10px] whitespace-nowrap cursor-pointer"
                                >
                                  Feature
                                </button>
                              )}
                            </form>
                          ) : (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingFaceId(face.id);
                                setFaceNameDraft(face.personName || '');
                              }}
                              className="whitespace-nowrap px-2 py-0.5 rounded bg-zinc-950/85 hover:bg-zinc-900 border border-amber-400/50 text-[11px] font-medium text-amber-200 shadow-lg cursor-pointer"
                            >
                              {face.personName || 'Add name'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Prev / Next floating arrows */}
          {currentIndex > 0 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsSlideshow(false);
                goPrev();
              }}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-zinc-900/70 hover:bg-zinc-800/90 border border-zinc-700/60 text-zinc-200 flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {currentIndex < photos.length - 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsSlideshow(false);
                goNext();
              }}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-zinc-900/70 hover:bg-zinc-800/90 border border-zinc-700/60 text-zinc-200 flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {isSlideshow && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-zinc-900/80 border border-amber-500/40 text-[11px] text-amber-300 backdrop-blur-sm pointer-events-none">
              Slideshow playing • Space to pause
            </div>
          )}
        </div>

        {/* EXIF / File Info Drawer */}
        {showInfo && (
          <aside className="w-72 shrink-0 bg-zinc-900 border-l border-zinc-800/80 overflow-y-auto p-4 space-y-5 text-[12px]">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-zinc-100">Details</h2>
              <button
                onClick={() => setShowInfo(false)}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">File</div>
                <div className="text-zinc-200 break-all mt-0.5">{photo.fileName}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Folder</div>
                <div className="text-zinc-300 break-all mt-0.5 text-[11px]">{photo.folderPath}</div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">Dimensions</div>
                  <div className="text-zinc-200 tabular-nums mt-0.5">
                    {displayW > 0 && displayH > 0 ? `${displayW} × ${displayH}` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">Size</div>
                  <div className="text-zinc-200 tabular-nums mt-0.5">
                    {formatBytes(photo.fileSize)}
                  </div>
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Date Taken</div>
                <div className="text-zinc-200 mt-0.5">{formatDateFull(photo.dateTaken)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Modified</div>
                <div className="text-zinc-300 mt-0.5">{formatDateFull(photo.dateModified)}</div>
              </div>
            </div>

            {hasExif && (
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
                  <Camera className="w-3 h-3" />
                  <span>Camera</span>
                </div>
                {(photo.cameraMake || photo.cameraModel) && (
                  <div className="text-zinc-200">
                    {[photo.cameraMake, photo.cameraModel].filter(Boolean).join(' ')}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-300 tabular-nums">
                  {photo.aperture && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-800">{photo.aperture}</span>
                  )}
                  {photo.shutterSpeed && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-800">{photo.shutterSpeed}</span>
                  )}
                  {photo.iso && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-800">ISO {photo.iso}</span>
                  )}
                  {photo.focalLength && (
                    <span className="px-1.5 py-0.5 rounded bg-zinc-800">{photo.focalLength}</span>
                  )}
                </div>
              </div>
            )}

            {hasValidGps(photo) && (
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
                  <MapPin className="w-3 h-3" />
                  <span>Location</span>
                </div>
                <button
                  onClick={() => onShowOnMap?.(photo.latitude, photo.longitude)}
                  title="Jump to this location on Suvadu World Map"
                  className="text-left text-amber-300 hover:text-amber-200 hover:underline tabular-nums text-[12px] cursor-pointer block"
                >
                  {photo.latitude.toFixed(5)}, {photo.longitude.toFixed(5)}
                </button>
                <div className="flex items-center gap-1.5 pt-0.5">
                  {onShowOnMap && (
                    <button
                      onClick={() => onShowOnMap(photo.latitude, photo.longitude)}
                      className="flex-1 py-1 px-2 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>World Map</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const url = `https://www.openstreetmap.org/?mlat=${photo.latitude}&mlon=${photo.longitude}#map=15/${photo.latitude}/${photo.longitude}`;
                      void window.suvadu?.openExternal(url);
                    }}
                    title="Open location in browser (OpenStreetMap)"
                    className="flex-1 py-1 px-2 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>OpenStreetMap</span>
                  </button>
                </div>
              </div>
            )}

            {faces.length > 0 && (
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  People
                </div>
                <div className="space-y-1.5">
                  {Array.from(
                    new Map(
                      faces
                        .filter((f) => f.personId)
                        .map((f) => [f.personId!, f])
                    ).values()
                  ).map((f) => {
                    const p = people.find((x) => x.id === f.personId);
                    const age = p?.dob ? calculateAgeAt(p.dob, photo.dateTaken) : null;
                    return (
                      <div key={f.id} className="flex items-center gap-2 text-[11px]">
                        {p?.coverFaceId ? (
                          <img
                            src={faceUrl(p.coverFaceId)}
                            alt=""
                            className="w-6 h-6 rounded-full object-cover shrink-0 ring-1 ring-zinc-700"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-zinc-800 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-zinc-200 truncate">
                            {p?.name || 'Unnamed'}
                          </div>
                          {age && (
                            <div className="text-[10px] text-amber-300/90 tabular-nums">
                              {age.label} in this photo
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {photoTags.length > 0 && (
              <div className="pt-3 border-t border-zinc-800 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Visual Tags
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {photoTags.map((t) => (
                    <button
                      key={t}
                      onClick={() => onSelectTag?.(t)}
                      className="px-2 py-0.5 rounded-full bg-zinc-800 hover:bg-amber-500/20 hover:text-amber-300 text-zinc-300 text-[10px] capitalize cursor-pointer transition-colors"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-zinc-800 flex flex-col gap-1.5">
              <button
                onClick={() => onReveal(photo.filePath)}
                className="w-full py-1.5 px-2.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Show in Explorer</span>
              </button>
              <button
                onClick={() => onCopyPath(photo.filePath)}
                className="w-full py-1.5 px-2.5 rounded-md bg-zinc-800/70 hover:bg-zinc-700 text-zinc-300 text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy File Path</span>
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Floating Picasa-style auto-hiding pill toolbar (only in Immersive Fullscreen) */}
      {isImmersive && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-50 px-2.5 py-1.5 rounded-full bg-zinc-900/80 backdrop-blur-lg border border-zinc-700/70 shadow-2xl flex items-center gap-1 transition-all duration-300 ${
            hoverStrip ? 'bottom-[86px]' : 'bottom-5'
          } ${
            hudVisible || hoverStrip || isSlideshow ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3 pointer-events-none'
          }`}
        >
          <button
            onClick={() => {
              setIsSlideshow(false);
              goPrev();
            }}
            disabled={currentIndex <= 0}
            title="Previous (←)"
            className="p-2 rounded-full hover:bg-zinc-800 text-zinc-200 disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsSlideshow((s) => !s)}
            title={isSlideshow ? 'Pause Slideshow (Space)' : 'Play Slideshow (Space)'}
            className={`p-2 rounded-full cursor-pointer ${
              isSlideshow
                ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                : 'bg-zinc-800 text-amber-300 hover:bg-zinc-700'
            }`}
          >
            {isSlideshow ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            onClick={() => {
              setIsSlideshow(false);
              goNext();
            }}
            disabled={currentIndex >= photos.length - 1}
            title="Next (→)"
            className="p-2 rounded-full hover:bg-zinc-800 text-zinc-200 disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-700" />

          <button
            onClick={() => {
              const next = Math.max(1, Number((zoom / 1.25).toFixed(2)));
              setZoom(next);
              if (next === 1) setPan({ x: 0, y: 0 });
            }}
            title="Zoom out (-)"
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[10px] tabular-nums text-zinc-300 min-w-[34px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
            title="Zoom in (+)"
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-700" />

          <button
            onClick={() => onToggleFavorite(photo.id)}
            title="Star (S)"
            className={`p-1.5 rounded-full hover:bg-zinc-800 cursor-pointer ${
              photo.isFavorite ? 'text-amber-400' : 'text-zinc-200'
            }`}
          >
            <Star className={`w-4 h-4 ${photo.isFavorite ? 'fill-amber-400' : ''}`} />
          </button>
          <button
            onClick={() => onRotate(photo.id, -90)}
            title="Rotate Left (L)"
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => onRotate(photo.id, 90)}
            title="Rotate Right (R)"
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowFaces((s) => !s)}
            title="Face tags (T)"
            className={`p-1.5 rounded-full hover:bg-zinc-800 cursor-pointer ${
              showFaces ? 'text-amber-300' : 'text-zinc-200'
            }`}
          >
            <ScanFace className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowInfo((s) => !s)}
            title="Details (I)"
            className={`p-1.5 rounded-full hover:bg-zinc-800 cursor-pointer ${
              showInfo ? 'text-amber-300' : 'text-zinc-200'
            }`}
          >
            <Info className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              exitImmersive();
              onEdit(photo);
            }}
            title="Edit (E)"
            className="p-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-700" />

          <button
            onClick={exitImmersive}
            title="Exit Fullscreen (Esc / F11)"
            className="px-2.5 py-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
          >
            <Minimize className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
        </div>
      )}

      {/* Bottom hover trigger zone for auto-hiding filmstrip in Picasa Fullscreen */}
      {isImmersive && photos.length > 1 && (
        <div
          onMouseEnter={() => setHoverStrip(true)}
          className="fixed inset-x-0 bottom-0 h-5 z-40"
        />
      )}

      {/* Classic Picasa bottom filmstrip (always visible normally; hover-reveal in Immersive Fullscreen) */}
      {photos.length > 1 && (!isImmersive || hoverStrip) && (
        <div
          onMouseLeave={() => {
            if (isImmersive) setHoverStrip(false);
          }}
          className={`h-[74px] shrink-0 flex items-center px-3 overflow-x-auto gap-1.5 ${
            isImmersive
              ? 'fixed inset-x-0 bottom-0 z-50 bg-zinc-950/90 backdrop-blur-md border-t border-zinc-800/80'
              : 'bg-zinc-900/95 border-t border-zinc-800/80'
          }`}
        >
          <div className="flex items-center gap-1.5 mx-auto">
            {filmstripPhotos.map((item) => {
              const isActive = item.id === photo.id;
              return (
                <button
                  key={item.id}
                  ref={isActive ? activeStripItemRef : undefined}
                  onClick={() => {
                    setIsSlideshow(false);
                    onNavigate(item.id);
                  }}
                  title={item.fileName}
                  className={`relative w-12 h-12 shrink-0 rounded overflow-hidden bg-zinc-950 transition-all cursor-pointer ${
                    isActive
                      ? 'ring-2 ring-amber-400 scale-105 opacity-100'
                      : 'opacity-55 hover:opacity-90'
                  }`}
                >
                  <img
                    src={thumbUrl(item.id)}
                    alt=""
                    decoding="async"
                    draggable={false}
                    style={
                      item.rotation ? { transform: `rotate(${item.rotation}deg)` } : undefined
                    }
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
