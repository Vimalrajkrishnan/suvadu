import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  LayoutGrid,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  AlbumRecord,
  FaceOverlay,
  PersonSummary,
  PhotoRecord,
} from '../../shared/types';
import { matchesSmartAlbumRules } from '../searchParser';
import { photoUrl, thumbUrl } from '../utils';

interface CreateStudioProps {
  photos: PhotoRecord[];
  albums: AlbumRecord[];
  people: PersonSummary[];
  facesByPhoto: Record<string, FaceOverlay[]>;
  tagsByPhoto: Record<string, string[]>;
  onNotify: (msg: string) => void;
}

type StudioMode = 'collage' | 'video';
type CollageLayout = 'grid' | 'magazine' | 'polaroid';
type CollageTheme = 'dark' | 'black' | 'white' | 'cream';
type VideoAspect = '16:9' | '9:16' | '1:1';

const THEMES: Record<CollageTheme, { label: string; bg: string; fg: string; sub: string; card: string }> = {
  dark: { label: 'Dark', bg: '#18181b', fg: '#f4f4f5', sub: '#a1a1aa', card: '#27272a' },
  black: { label: 'Black', bg: '#09090b', fg: '#fafafa', sub: '#a1a1aa', card: '#18181b' },
  white: { label: 'White', bg: '#ffffff', fg: '#18181b', sub: '#52525b', card: '#f4f4f5' },
  cream: { label: 'Cream', bg: '#f5efe6', fg: '#292524', sub: '#78716c', card: '#ffffff' },
};

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// Draw image with cover-fit & respecting photo.rotation
function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  radius = 0
): void {
  ctx.save();
  if (radius > 0) {
    ctx.beginPath();
    ctx.roundRect(dx, dy, dw, dh, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
  }

  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const swapped = rotation === 90 || rotation === 270;
  const effW = swapped ? nh : nw;
  const effH = swapped ? nw : nh;
  const scale = Math.max(dw / Math.max(1, effW), dh / Math.max(1, effH)) * zoom;

  ctx.translate(dx + dw / 2, dy + dh / 2);
  if (rotation) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  ctx.drawImage(img, (-nw * scale) / 2, (-nh * scale) / 2, nw * scale, nh * scale);
  ctx.restore();
}

// Auto-curate top diverse highlight photos from a pool
function autoCurateHighlights(pool: PhotoRecord[], maxCount: number): PhotoRecord[] {
  if (pool.length <= maxCount) return [...pool].sort((a, b) => a.dateTaken - b.dateTaken);

  // Score: starred bonus + resolution bonus
  const scored = [...pool].sort((a, b) => {
    const sa = (a.isFavorite ? 10 : 0) + Math.min(5, ((a.width || 0) * (a.height || 0)) / 4_000_000);
    const sb = (b.isFavorite ? 10 : 0) + Math.min(5, ((b.width || 0) * (b.height || 0)) / 4_000_000);
    if (sb !== sa) return sb - sa;
    return a.dateTaken - b.dateTaken;
  });

  // Spread picks across chronological buckets so trips feel diverse
  const byTime = [...scored].sort((a, b) => a.dateTaken - b.dateTaken);
  const picked: PhotoRecord[] = [];
  const step = byTime.length / maxCount;
  for (let i = 0; i < maxCount; i++) {
    const start = Math.floor(i * step);
    const end = Math.min(byTime.length, Math.floor((i + 1) * step) || start + 1);
    const slice = byTime.slice(start, end);
    slice.sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      return (b.width * b.height) - (a.width * a.height);
    });
    if (slice[0]) picked.push(slice[0]);
  }
  return picked;
}

export const CreateStudio: React.FC<CreateStudioProps> = ({
  photos,
  albums,
  people,
  facesByPhoto,
  tagsByPhoto,
  onNotify,
}) => {
  const [mode, setMode] = useState<StudioMode>('collage');
  const [sourceKey, setSourceKey] = useState<string>('all');
  const [maxPick, setMaxPick] = useState<number>(9);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Collage options
  const [layout, setLayout] = useState<CollageLayout>('grid');
  const [themeKey, setThemeKey] = useState<CollageTheme>('cream');
  const [title, setTitle] = useState('Suvadu Highlights');
  const [subtitle, setSubtitle] = useState('');
  const [gap, setGap] = useState(18);
  const [printSize, setPrintSize] = useState<1920 | 3200>(1920);
  const [savingPng, setSavingPng] = useState(false);

  // Video options
  const [videoAspect, setVideoAspect] = useState<VideoAspect>('16:9');
  const [secsPerPhoto, setSecsPerPhoto] = useState(2.5);
  const [renderingVideo, setRenderingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);

  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const years = useMemo(() => {
    const s = new Set<number>();
    for (const p of photos) {
      const y = new Date(p.dateTaken).getFullYear();
      if (y >= 1970 && y <= 2100) s.add(y);
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [photos]);

  const sourcePool = useMemo(() => {
    if (sourceKey === 'starred') return photos.filter((p) => p.isFavorite);
    if (sourceKey.startsWith('year:')) {
      const y = Number(sourceKey.slice(5));
      return photos.filter((p) => new Date(p.dateTaken).getFullYear() === y);
    }
    if (sourceKey.startsWith('person:')) {
      const pid = sourceKey.slice(7);
      return photos.filter((p) => (facesByPhoto[p.id] || []).some((f) => f.personId === pid));
    }
    if (sourceKey.startsWith('album:')) {
      const aid = sourceKey.slice(6);
      const album = albums.find((a) => a.id === aid);
      if (!album) return [];
      if (album.isSmart) {
        return photos.filter((p) => matchesSmartAlbumRules(p, album.rules, facesByPhoto, tagsByPhoto));
      }
      const set = new Set(album.photoIds);
      return photos.filter((p) => set.has(p.id));
    }
    return photos;
  }, [sourceKey, photos, albums, facesByPhoto, tagsByPhoto]);

  const runCurate = (pool: PhotoRecord[], limit: number) => {
    const curated = autoCurateHighlights(pool, limit);
    setSelectedIds(curated.map((p) => p.id));
  };

  // Auto-curate whenever source changes
  useEffect(() => {
    runCurate(sourcePool, maxPick);
  }, [sourceKey, maxPick, sourcePool.length]);

  const selectedPhotos = useMemo(() => {
    const byId = new Map(photos.map((p) => [p.id, p]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((p): p is PhotoRecord => Boolean(p));
  }, [selectedIds, photos]);

  const togglePhotoId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 16)
    );
  };

  // Render collage onto any canvas width
  const renderCollageToCanvas = async (
    canvas: HTMLCanvasElement,
    outWidth: number,
    useThumbs: boolean
  ): Promise<void> => {
    const theme = THEMES[themeKey];
    const items = selectedPhotos;
    const footerH = title.trim() || subtitle.trim() ? Math.round(outWidth * 0.085) : 0;
    const outHeight = Math.round(outWidth * (layout === 'magazine' ? 0.68 : 0.78)) + footerH;
    const pad = Math.round((gap / 1000) * outWidth) + Math.round(outWidth * 0.02);
    const cellGap = Math.round((gap / 1000) * outWidth);

    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, outWidth, outHeight);

    const imgs = await Promise.all(
      items.map((p) => loadHtmlImage(useThumbs ? thumbUrl(p.id) : photoUrl(p.id)))
    );

    const contentW = outWidth - pad * 2;
    const contentH = outHeight - footerH - pad * 2;

    if (items.length > 0) {
      if (layout === 'grid') {
        const cols = Math.ceil(Math.sqrt(items.length));
        const rows = Math.ceil(items.length / cols);
        const cellW = (contentW - cellGap * (cols - 1)) / cols;
        const cellH = (contentH - cellGap * (rows - 1)) / rows;
        items.forEach((p, idx) => {
          const img = imgs[idx];
          if (!img) return;
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const x = pad + c * (cellW + cellGap);
          const y = pad + r * (cellH + cellGap);
          drawCoverImage(ctx, img, p.rotation || 0, x, y, cellW, cellH, 1, Math.round(outWidth * 0.008));
        });
      } else if (layout === 'magazine') {
        const heroW = items.length === 1 ? contentW : Math.round(contentW * 0.6);
        if (imgs[0]) {
          drawCoverImage(ctx, imgs[0], items[0].rotation || 0, pad, pad, heroW, contentH, 1, Math.round(outWidth * 0.008));
        }
        const rest = items.slice(1, 7);
        if (rest.length > 0) {
          const rightX = pad + heroW + cellGap;
          const rightW = contentW - heroW - cellGap;
          const cols = rest.length <= 2 ? 1 : 2;
          const rows = Math.ceil(rest.length / cols);
          const cellW = (rightW - cellGap * (cols - 1)) / cols;
          const cellH = (contentH - cellGap * (rows - 1)) / rows;
          rest.forEach((p, i) => {
            const img = imgs[i + 1];
            if (!img) return;
            const r = Math.floor(i / cols);
            const c = i % cols;
            drawCoverImage(
              ctx,
              img,
              p.rotation || 0,
              rightX + c * (cellW + cellGap),
              pad + r * (cellH + cellGap),
              cellW,
              cellH,
              1,
              Math.round(outWidth * 0.008)
            );
          });
        }
      } else {
        // Polaroid scrapbook
        const cols = Math.ceil(Math.sqrt(items.length));
        const rows = Math.ceil(items.length / cols);
        const cellW = contentW / cols;
        const cellH = contentH / rows;
        items.forEach((p, idx) => {
          const img = imgs[idx];
          if (!img) return;
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const cx = pad + c * cellW + cellW / 2;
          const cy = pad + r * cellH + cellH / 2;
          const frameW = cellW * 0.82;
          const frameH = cellH * 0.84;
          const border = Math.round(frameW * 0.06);
          const bottomExtra = Math.round(frameW * 0.14);
          // Deterministic slight rotation per index
          const angle = (((idx * 37) % 11) - 5) * 0.018;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.shadowColor = 'rgba(0,0,0,0.28)';
          ctx.shadowBlur = Math.round(outWidth * 0.012);
          ctx.shadowOffsetY = Math.round(outWidth * 0.005);
          ctx.fillStyle = theme.card;
          ctx.fillRect(-frameW / 2, -frameH / 2, frameW, frameH);
          ctx.shadowColor = 'transparent';
          drawCoverImage(
            ctx,
            img,
            p.rotation || 0,
            -frameW / 2 + border,
            -frameH / 2 + border,
            frameW - border * 2,
            frameH - border - bottomExtra,
            1,
            0
          );
          ctx.restore();
        });
      }
    }

    if (footerH > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const centerY = outHeight - footerH / 2;
      if (title.trim()) {
        ctx.fillStyle = theme.fg;
        ctx.font = `600 ${Math.round(outWidth * 0.028)}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillText(title.trim(), outWidth / 2, subtitle.trim() ? centerY - outWidth * 0.011 : centerY);
      }
      if (subtitle.trim()) {
        ctx.fillStyle = theme.sub;
        ctx.font = `400 ${Math.round(outWidth * 0.015)}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillText(subtitle.trim(), outWidth / 2, centerY + outWidth * 0.017);
      }
    }
  };

  // Live preview update for collage mode
  useEffect(() => {
    if (mode !== 'collage' || !previewRef.current) return;
    void renderCollageToCanvas(previewRef.current, 960, true);
  }, [mode, selectedPhotos, layout, themeKey, title, subtitle, gap]);

  const handleSaveCollage = async () => {
    if (!window.suvadu?.saveExportFile || selectedPhotos.length === 0 || savingPng) return;
    setSavingPng(true);
    try {
      const off = document.createElement('canvas');
      await renderCollageToCanvas(off, printSize, false);
      const blob = await new Promise<Blob | null>((r) => off.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Failed to encode PNG');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const safeTitle = (title.trim() || 'suvadu_collage').replace(/[^a-z0-9_-]+/gi, '_');
      const res = await window.suvadu.saveExportFile({
        defaultName: `${safeTitle}.png`,
        filterName: 'PNG Image',
        extension: 'png',
        bytes,
      });
      if (res.ok) onNotify(`Saved collage to ${res.filePath}`);
      else if (res.error) onNotify(res.error);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save collage');
    } finally {
      setSavingPng(false);
    }
  };

  // Render smooth Ken Burns + crossfade highlight slideshow as WebM (zero ffmpeg!)
  const handleExportVideo = async () => {
    if (!window.suvadu?.saveExportFile || selectedPhotos.length === 0 || renderingVideo) return;
    const canvas = previewRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      onNotify('Video export is not supported in this runtime');
      return;
    }

    setRenderingVideo(true);
    setVideoProgress(0);

    try {
      const dims =
        videoAspect === '9:16'
          ? { w: 720, h: 1280 }
          : videoAspect === '1:1'
          ? { w: 1080, h: 1080 }
          : { w: 1280, h: 720 };

      canvas.width = dims.w;
      canvas.height = dims.h;
      const ctx = canvas.getContext('2d')!;

      const loaded: { img: HTMLImageElement; rot: 0 | 90 | 180 | 270 }[] = [];
      for (const p of selectedPhotos) {
        const img = await loadHtmlImage(photoUrl(p.id));
        if (img) loaded.push({ img, rot: p.rotation || 0 });
      }
      if (loaded.length === 0) throw new Error('No images could be loaded');

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      recorder.start();

      const fps = 24;
      const frameMs = 1000 / fps;
      const hasTitle = Boolean(title.trim());
      const titleFrames = hasTitle ? Math.round(fps * 1.6) : 0;
      const slideFrames = Math.round(fps * secsPerPhoto);
      const fadeFrames = Math.min(Math.round(fps * 0.5), Math.floor(slideFrames / 3));
      const totalFrames = titleFrames + loaded.length * slideFrames;
      let frameDone = 0;

      // Opening title card
      if (hasTitle) {
        for (let f = 0; f < titleFrames; f++) {
          const alpha = Math.min(1, f / (fps * 0.45));
          ctx.fillStyle = '#09090b';
          ctx.fillRect(0, 0, dims.w, dims.h);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#f4f4f5';
          ctx.font = `700 ${Math.round(dims.w * 0.055)}px "Segoe UI", system-ui, sans-serif`;
          ctx.fillText(title.trim(), dims.w / 2, dims.h / 2 - (subtitle.trim() ? 22 : 0));
          if (subtitle.trim()) {
            ctx.fillStyle = '#fbbf24';
            ctx.font = `400 ${Math.round(dims.w * 0.025)}px "Segoe UI", system-ui, sans-serif`;
            ctx.fillText(subtitle.trim(), dims.w / 2, dims.h / 2 + 28);
          }
          ctx.restore();
          frameDone++;
          if (frameDone % 4 === 0) setVideoProgress(Math.round((frameDone / totalFrames) * 100));
          await new Promise((r) => window.setTimeout(r, frameMs));
        }
      }

      // Photo slides with subtle Ken Burns zoom & crossfade
      for (let i = 0; i < loaded.length; i++) {
        const cur = loaded[i];
        const prev = i > 0 ? loaded[i - 1] : null;
        for (let f = 0; f < slideFrames; f++) {
          const t = f / Math.max(1, slideFrames - 1);
          const zoom = 1 + t * 0.07;

          ctx.fillStyle = '#09090b';
          ctx.fillRect(0, 0, dims.w, dims.h);

          if (prev && f < fadeFrames) {
            const fade = f / fadeFrames;
            ctx.save();
            ctx.globalAlpha = 1 - fade;
            drawCoverImage(ctx, prev.img, prev.rot, 0, 0, dims.w, dims.h, 1.07);
            ctx.restore();
            ctx.save();
            ctx.globalAlpha = fade;
            drawCoverImage(ctx, cur.img, cur.rot, 0, 0, dims.w, dims.h, zoom);
            ctx.restore();
          } else {
            drawCoverImage(ctx, cur.img, cur.rot, 0, 0, dims.w, dims.h, zoom);
          }

          frameDone++;
          if (frameDone % 4 === 0) setVideoProgress(Math.round((frameDone / totalFrames) * 100));
          await new Promise((r) => window.setTimeout(r, frameMs));
        }
      }

      recorder.stop();
      const videoBlob = await donePromise;
      const bytes = new Uint8Array(await videoBlob.arrayBuffer());
      const safeTitle = (title.trim() || 'suvadu_highlights').replace(/[^a-z0-9_-]+/gi, '_');
      const res = await window.suvadu.saveExportFile({
        defaultName: `${safeTitle}.webm`,
        filterName: 'WebM Video',
        extension: 'webm',
        bytes,
      });
      if (res.ok) onNotify(`Saved highlight video to ${res.filePath}`);
      else if (res.error) onNotify(res.error);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to export video');
    } finally {
      setRenderingVideo(false);
      setVideoProgress(0);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Wand2 className="w-4 h-4 text-amber-400" />
          <h1 className="text-[14px] font-semibold text-zinc-100">Create Studio</h1>
          <span className="text-[11px] text-zinc-500">
            Auto-curated collages &amp; highlight videos — 100% offline
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800">
          <button
            onClick={() => setMode('collage')}
            className={`px-3 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
              mode === 'collage' ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Collage PNG</span>
          </button>
          <button
            onClick={() => setMode('video')}
            className={`px-3 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
              mode === 'video' ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Highlight Video</span>
          </button>
        </div>
      </div>

      {/* Main layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Preview stage */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="flex-1 flex items-center justify-center p-6 overflow-hidden bg-zinc-950 relative">
            {selectedPhotos.length === 0 ? (
              <div className="text-center text-zinc-500 text-xs">
                Pick a source with photos to preview your creation.
              </div>
            ) : (
              <canvas
                ref={previewRef}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl border border-zinc-800/80"
              />
            )}
            {renderingVideo && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-zinc-900/95 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-3 shadow-xl">
                <span>Rendering highlight video… {videoProgress}%</span>
                <div className="w-28 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div className="h-full bg-amber-500" style={{ width: `${videoProgress}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* Curated photo strip */}
          <div className="shrink-0 h-24 bg-zinc-900/50 border-t border-zinc-800/80 px-4 py-2 flex items-center gap-2 overflow-x-auto">
            {sourcePool.slice(0, 40).map((p) => {
              const checked = selectedIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() => togglePhotoId(p.id)}
                  title={p.fileName}
                  className={`relative w-16 h-16 shrink-0 rounded-md overflow-hidden bg-zinc-950 transition-all cursor-pointer ${
                    checked ? 'ring-2 ring-amber-400 opacity-100' : 'opacity-45 hover:opacity-80'
                  }`}
                >
                  <img
                    src={thumbUrl(p.id)}
                    alt=""
                    decoding="async"
                    draggable={false}
                    className="w-full h-full object-cover"
                  />
                  {checked && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-400 text-zinc-950 flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right inspector */}
        <aside className="w-72 shrink-0 bg-zinc-900 border-l border-zinc-800/80 overflow-y-auto p-4 space-y-4 text-[12px]">
          <div className="space-y-2">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Source
            </label>
            <select
              value={sourceKey}
              onChange={(e) => setSourceKey(e.target.value)}
              className="w-full h-8 px-2 rounded-md bg-zinc-950 border border-zinc-800 text-[12px] text-zinc-200 focus:outline-none focus:border-amber-500/70"
            >
              <option value="all">All Photos ({photos.length})</option>
              <option value="starred">Starred Only</option>
              {years.map((y) => (
                <option key={y} value={`year:${y}`}>Year: {y}</option>
              ))}
              {people.filter((p) => !p.isHidden).map((p) => (
                <option key={p.id} value={`person:${p.id}`}>
                  Person: {p.name || 'Unnamed'} ({p.photoCount})
                </option>
              ))}
              {albums.map((a) => (
                <option key={a.id} value={`album:${a.id}`}>
                  Album: {a.title}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <select
                value={maxPick}
                onChange={(e) => setMaxPick(Number(e.target.value))}
                className="flex-1 h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200"
              >
                <option value={4}>4 highlights</option>
                <option value={6}>6 highlights</option>
                <option value={9}>9 highlights</option>
                <option value={12}>12 highlights</option>
              </select>
              <button
                onClick={() => runCurate(sourcePool, maxPick)}
                className="h-7 px-2.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Re-pick</span>
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-zinc-800">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Caption
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (optional)"
              className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-100"
            />
            <input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Subtitle / date (optional)"
              className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-100"
            />
          </div>

          {mode === 'collage' ? (
            <div className="space-y-3 pt-2 border-t border-zinc-800">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Layout
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['grid', 'magazine', 'polaroid'] as CollageLayout[]).map((l) => (
                    <button
                      key={l}
                      onClick={() => setLayout(l)}
                      className={`py-1.5 rounded text-[11px] capitalize border cursor-pointer ${
                        layout === l
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Theme
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(Object.keys(THEMES) as CollageTheme[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => setThemeKey(k)}
                      className={`py-1 rounded text-[10px] border cursor-pointer ${
                        themeKey === k
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {THEMES[k].label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-zinc-300">Spacing</span>
                  <span className="text-zinc-500 tabular-nums">{gap}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={gap}
                  onChange={(e) => setGap(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Export Size
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    [1920, 'HD (1920px)'],
                    [3200, 'Print (3200px)'],
                  ] as [1920 | 3200, string][]).map(([val, label]) => (
                    <button
                      key={val}
                      onClick={() => setPrintSize(val)}
                      className={`py-1.5 rounded text-[10px] border cursor-pointer ${
                        printSize === val
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={() => void handleSaveCollage()}
                disabled={selectedPhotos.length === 0 || savingPng}
                className="w-full h-9 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{savingPng ? 'Exporting…' : 'Save Collage PNG'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-zinc-800">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Aspect Ratio
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['16:9', '9:16', '1:1'] as VideoAspect[]).map((a) => (
                    <button
                      key={a}
                      onClick={() => setVideoAspect(a)}
                      className={`py-1.5 rounded text-[11px] border cursor-pointer ${
                        videoAspect === a
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-zinc-300">Per Photo</span>
                  <span className="text-zinc-500 tabular-nums">{secsPerPhoto}s</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={5}
                  step={0.5}
                  value={secsPerPhoto}
                  onChange={(e) => setSecsPerPhoto(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>

              <button
                onClick={() => void handleExportVideo()}
                disabled={selectedPhotos.length === 0 || renderingVideo}
                className="w-full h-9 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Film className="w-4 h-4" />
                <span>{renderingVideo ? `Rendering ${videoProgress}%…` : 'Export Highlight WebM'}</span>
              </button>
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                Uses smooth Ken Burns zoom and crossfades rendered locally in real time (zero external tools required).
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
