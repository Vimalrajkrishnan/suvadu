import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eye,
  FlipHorizontal2,
  Redo2,
  RotateCcw,
  RotateCw,
  Sliders,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { PhotoRecord } from '../../shared/types';
import { photoUrl } from '../utils';

interface PhotoEditorProps {
  photo: PhotoRecord;
  onClose: () => void;
  onSaved: (newPhoto: PhotoRecord) => void;
}

type CropAspect = 'full' | '1:1' | '4:3' | '3:2' | '16:9';

interface EditState {
  brightness: number; // 50..150
  contrast: number;   // 50..150
  saturation: number; // 0..200
  warmth: number;     // -50..50
  grayscale: number;  // 0..100
  straighten: number; // -15..15 degrees
  rotation: number;   // 0 | 90 | 180 | 270
  flipH: boolean;
  crop: CropAspect;
}

const DEFAULT_STATE: EditState = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  grayscale: 0,
  straighten: 0,
  rotation: 0,
  flipH: false,
  crop: 'full',
};

const PRESETS: { id: string; label: string; patch: Partial<EditState> }[] = [
  { id: 'orig', label: 'Original', patch: { brightness: 100, contrast: 100, saturation: 100, warmth: 0, grayscale: 0 } },
  { id: 'vivid', label: 'Vivid', patch: { brightness: 104, contrast: 112, saturation: 135, warmth: 6, grayscale: 0 } },
  { id: 'warm', label: 'Warm', patch: { brightness: 103, contrast: 106, saturation: 112, warmth: 24, grayscale: 0 } },
  { id: 'cool', label: 'Cool', patch: { brightness: 102, contrast: 106, saturation: 105, warmth: -22, grayscale: 0 } },
  { id: 'bw', label: 'B&W', patch: { brightness: 102, contrast: 118, saturation: 0, warmth: 0, grayscale: 100 } },
  { id: 'fade', label: 'Fade', patch: { brightness: 108, contrast: 88, saturation: 82, warmth: 8, grayscale: 0 } },
  { id: 'crisp', label: 'Crisp', patch: { brightness: 102, contrast: 122, saturation: 114, warmth: -4, grayscale: 0 } },
];

const CROPS: { id: CropAspect; label: string; ratio: number | null }[] = [
  { id: 'full', label: 'Full', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

function buildFilterString(s: EditState): string {
  const sepia = s.warmth > 0 ? s.warmth * 0.65 : 0;
  const hue = s.warmth < 0 ? s.warmth * 0.5 : 0;
  return `brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturation}%) sepia(${sepia}%) hue-rotate(${hue}deg) grayscale(${s.grayscale}%)`;
}

function drawEditedCanvas(
  img: HTMLImageElement,
  state: EditState,
  maxEdge: number | null
): HTMLCanvasElement {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const totalRot = ((state.rotation % 360) + 360) % 360;
  const swapped = totalRot === 90 || totalRot === 270;
  const baseW = swapped ? nh : nw;
  const baseH = swapped ? nw : nh;

  // Apply centered aspect crop
  const cropRatio = CROPS.find((c) => c.id === state.crop)?.ratio ?? null;
  let cropW = baseW;
  let cropH = baseH;
  if (cropRatio) {
    if (baseW / baseH > cropRatio) {
      cropW = Math.round(baseH * cropRatio);
    } else {
      cropH = Math.round(baseW / cropRatio);
    }
  }

  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(cropW, cropH)) : 1;
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.filter = buildFilterString(state);
  ctx.translate(outW / 2, outH / 2);

  // Subtle auto-zoom when straightening so rotated corners never show empty triangles
  const rad = (Math.abs(state.straighten) * Math.PI) / 180;
  const straightenScale = rad > 0.001 ? 1 + Math.sin(rad) * 1.15 : 1;
  ctx.scale(state.flipH ? -straightenScale : straightenScale, straightenScale);
  ctx.rotate(((totalRot + state.straighten) * Math.PI) / 180);

  const drawW = nw * scale;
  const drawH = nh * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

export const PhotoEditor: React.FC<PhotoEditorProps> = ({
  photo,
  onClose,
  onSaved,
}) => {
  const initialState: EditState = useMemo(
    () => ({ ...DEFAULT_STATE, rotation: photo.rotation || 0 }),
    [photo.rotation]
  );

  const [history, setHistory] = useState<EditState[]>([initialState]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const state = history[historyIdx];

  const [showBefore, setShowBefore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const commit = (patch: Partial<EditState>) => {
    const next = { ...state, ...patch };
    const nextHist = history.slice(0, historyIdx + 1);
    nextHist.push(next);
    setHistory(nextHist);
    setHistoryIdx(nextHist.length - 1);
  };

  // Load original image once
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      setImgLoaded(true);
    };
    img.onerror = () => setErrorMsg('Could not load original image for editing.');
    img.src = photoUrl(photo.id);
  }, [photo.id]);

  // Render preview canvas whenever state changes
  useEffect(() => {
    const img = imgRef.current;
    const dst = previewCanvasRef.current;
    if (!img || !dst || !imgLoaded) return;

    const renderState = showBefore ? initialState : state;
    const rendered = drawEditedCanvas(img, renderState, 1280);
    dst.width = rendered.width;
    dst.height = rendered.height;
    const ctx = dst.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, dst.width, dst.height);
      ctx.drawImage(rendered, 0, 0);
    }
  }, [state, showBefore, imgLoaded, initialState]);

  const handleSaveCopy = async () => {
    const img = imgRef.current;
    if (!img || !window.suvadu?.saveEditedCopy || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const fullCanvas = drawEditedCanvas(img, state, null);
      const blob = await new Promise<Blob | null>((resolve) =>
        fullCanvas.toBlob(resolve, 'image/jpeg', 0.92)
      );
      if (!blob) {
        setErrorMsg('Failed to encode edited JPEG.');
        return;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const res = await window.suvadu.saveEditedCopy(photo.id, bytes);
      if (res.ok && res.photo) {
        onSaved(res.photo);
      } else {
        setErrorMsg(res.error || 'Could not save edited copy.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const canUndo = historyIdx > 0;
  const canRedo = historyIdx < history.length - 1;

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col">
      {/* Top editor bar */}
      <div className="h-12 shrink-0 bg-zinc-900 border-b border-zinc-800/80 px-3 pr-[144px] flex items-center justify-between gap-3 app-drag">
        <div className="flex items-center gap-2 min-w-0 app-no-drag">
          <button
            onClick={onClose}
            className="h-7 px-2 rounded-md hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 text-[12px] flex items-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cancel</span>
          </button>
          <span className="text-zinc-700">|</span>
          <span className="text-[12px] font-medium text-zinc-200 truncate max-w-[260px]">
            Edit: {photo.fileName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 app-no-drag">
          <button
            disabled={!canUndo}
            onClick={() => setHistoryIdx((i) => Math.max(0, i - 1))}
            title="Undo"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            disabled={!canRedo}
            onClick={() => setHistoryIdx((i) => Math.min(history.length - 1, i + 1))}
            title="Redo"
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowBefore((v) => !v)}
            title="Compare before/after"
            className={`h-7 px-2.5 rounded-md text-[11px] flex items-center gap-1 border transition-colors cursor-pointer ${
              showBefore
                ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                : 'bg-zinc-800/70 border-zinc-700 text-zinc-300 hover:text-zinc-100'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showBefore ? 'Original' : 'Compare'}</span>
          </button>
          <button
            onClick={() => void handleSaveCopy()}
            disabled={!imgLoaded || saving}
            className="h-7 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : 'Save Copy'}</span>
          </button>
        </div>
      </div>

      {/* Main editor workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Live Canvas Preview */}
        <div className="flex-1 flex items-center justify-center p-6 bg-zinc-950 overflow-hidden relative">
          {errorMsg ? (
            <p className="text-xs text-red-400">{errorMsg}</p>
          ) : !imgLoaded ? (
            <p className="text-xs text-zinc-500">Loading photo…</p>
          ) : (
            <canvas
              ref={previewCanvasRef}
              className="max-w-full max-h-full object-contain rounded shadow-2xl"
            />
          )}
          {showBefore && imgLoaded && (
            <span className="absolute top-4 left-4 px-2.5 py-1 rounded bg-zinc-900/90 border border-sky-500/40 text-[11px] text-sky-300">
              Showing Original
            </span>
          )}
        </div>

        {/* Side controls */}
        <aside className="w-72 shrink-0 bg-zinc-900 border-l border-zinc-800/80 overflow-y-auto p-4 space-y-5">
          {/* Auto-Enhance */}
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                commit({ brightness: 106, contrast: 112, saturation: 118, warmth: 4, grayscale: 0 })
              }
              className="flex-1 h-8 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto-Enhance</span>
            </button>
            <button
              onClick={() => commit({ ...DEFAULT_STATE, rotation: photo.rotation || 0 })}
              className="h-8 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] cursor-pointer"
            >
              Reset
            </button>
          </div>

          {/* Presets */}
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Presets
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => commit(p.patch)}
                  className="py-1.5 px-1 rounded-md bg-zinc-950/70 hover:bg-zinc-800 border border-zinc-800 text-[10px] text-zinc-300 hover:text-amber-300 cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Light & Color sliders */}
          <div className="space-y-3 pt-2 border-t border-zinc-800">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <Sliders className="w-3 h-3" />
              <span>Light &amp; Color</span>
            </div>

            {([
              ['Brightness', 'brightness', 50, 150, '%'],
              ['Contrast', 'contrast', 50, 150, '%'],
              ['Saturation', 'saturation', 0, 200, '%'],
              ['Warmth', 'warmth', -50, 50, ''],
            ] as [string, keyof EditState, number, number, string][]).map(
              ([label, key, min, max, unit]) => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-300">{label}</span>
                    <span className="text-zinc-500 tabular-nums">
                      {state[key]}{unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={Number(state[key])}
                    onChange={(e) => commit({ [key]: Number(e.target.value) } as Partial<EditState>)}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>
              )
            )}
          </div>

          {/* Crop & Straighten */}
          <div className="space-y-3 pt-2 border-t border-zinc-800">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <Crop className="w-3 h-3" />
              <span>Crop &amp; Straighten</span>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {CROPS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => commit({ crop: c.id })}
                  className={`py-1 rounded text-[10px] border cursor-pointer ${
                    state.crop === c.id
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-300">Straighten</span>
                <span className="text-zinc-500 tabular-nums">{state.straighten}°</span>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={state.straighten}
                onChange={(e) => commit({ straighten: Number(e.target.value) })}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                onClick={() => commit({ rotation: (state.rotation - 90 + 360) % 360 })}
                className="py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Left</span>
              </button>
              <button
                onClick={() => commit({ rotation: (state.rotation + 90) % 360 })}
                className="py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Right</span>
              </button>
              <button
                onClick={() => commit({ flipH: !state.flipH })}
                className={`py-1.5 rounded-md text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                  state.flipH
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>Flip</span>
              </button>
            </div>
          </div>

          <p className="text-[10px] text-zinc-500 leading-relaxed pt-2 border-t border-zinc-800">
            Saves as a new <span className="text-zinc-300">_edited.jpg</span> copy beside the original. Your original file is never modified.
          </p>
        </aside>
      </div>
    </div>
  );
};
