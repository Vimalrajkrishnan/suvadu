import { DetectedFaceInput, PhotoRecord } from '../shared/types';
import { photoUrl } from './utils';

type FaceApiModule = typeof import('@vladmandic/face-api');

const MODEL_BASE_URL = 'suvadu://model/';
const MAX_DETECT_EDGE = 720;
const MIN_CONFIDENCE = 0.55;
const AVATAR_SIZE = 160;
const AVATAR_PAD_RATIO = 0.35;

let faceapiPromise: Promise<FaceApiModule> | null = null;
let modelsLoadedPromise: Promise<void> | null = null;

async function ensureFaceApi(): Promise<FaceApiModule> {
  if (!faceapiPromise) {
    faceapiPromise = import('@vladmandic/face-api');
  }
  return faceapiPromise;
}

export async function ensureFaceModelsLoaded(): Promise<FaceApiModule> {
  const faceapi = await ensureFaceApi();
  if (!modelsLoadedPromise) {
    modelsLoadedPromise = (async () => {
      // Explicitly initialize TF.js backend (GPU WebGL first, fallback to CPU)
      // Avoids '@vladmandic/face-api' defaulting to uninitialized 'wasm' backend.
      const tf = (faceapi as unknown as {
        tf: { setBackend: (b: string) => Promise<boolean>; ready: () => Promise<void> };
      }).tf;
      try {
        const ok = await tf.setBackend('webgl');
        if (!ok) await tf.setBackend('cpu');
      } catch {
        await tf.setBackend('cpu');
      }
      await tf.ready();

      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_BASE_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_BASE_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_BASE_URL),
      ]);
    })().catch((err) => {
      modelsLoadedPromise = null;
      throw err;
    });
  }
  await modelsLoadedPromise;
  return faceapi;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = src;
  });
}

function renderUprightCanvas(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  maxEdge: number
): HTMLCanvasElement {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const swapped = rotation === 90 || rotation === 270;
  const srcW = swapped ? nh : nw;
  const srcH = swapped ? nw : nh;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const dw = Math.max(1, Math.round(srcW * scale));
  const dh = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(dw / 2, dh / 2);
  if (rotation) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  const drawW = swapped ? dh : dw;
  const drawH = swapped ? dw : dh;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return canvas;
}

async function cropFaceAvatarBytes(
  sourceCanvas: HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number }
): Promise<Uint8Array> {
  const padX = box.width * AVATAR_PAD_RATIO;
  const padY = box.height * AVATAR_PAD_RATIO;

  // Square crop centered on face with padding
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const side = Math.max(box.width + padX * 2, box.height + padY * 2);

  let sx = cx - side / 2;
  let sy = cy - side / 2;
  let sw = side;
  let sh = side;

  if (sx < 0) sx = 0;
  if (sy < 0) sy = 0;
  if (sx + sw > sourceCanvas.width) sw = sourceCanvas.width - sx;
  if (sy + sh > sourceCanvas.height) sh = sourceCanvas.height - sy;

  const out = document.createElement('canvas');
  out.width = AVATAR_SIZE;
  out.height = AVATAR_SIZE;
  const ctx = out.getContext('2d');
  if (!ctx) return new Uint8Array(0);

  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);

  // Preserve aspect ratio when crop hits image edge
  const cropScale = Math.max(AVATAR_SIZE / Math.max(1, sw), AVATAR_SIZE / Math.max(1, sh));
  const dw = sw * cropScale;
  const dh = sh * cropScale;
  const dx = (AVATAR_SIZE - dw) / 2;
  const dy = (AVATAR_SIZE - dh) / 2;

  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, dx, dy, dw, dh);

  const blob = await new Promise<Blob | null>((resolve) =>
    out.toBlob(resolve, 'image/jpeg', 0.84)
  );
  if (!blob) return new Uint8Array(0);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function detectFacesInPhoto(photo: PhotoRecord): Promise<DetectedFaceInput[]> {
  if (photo.ext === '.gif' || photo.ext === '.svg' || photo.ext === '.ico') {
    return [];
  }

  const faceapi = await ensureFaceModelsLoaded();
  const img = await loadImage(photoUrl(photo.id));
  if (!img.naturalWidth || !img.naturalHeight) return [];

  const canvas = renderUprightCanvas(img, photo.rotation || 0, MAX_DETECT_EDGE);
  const options = new faceapi.SsdMobilenetv1Options({
    minConfidence: MIN_CONFIDENCE,
    maxResults: 24,
  });

  const detections = await faceapi
    .detectAllFaces(canvas, options)
    .withFaceLandmarks(true)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) {
    return [];
  }

  const cw = canvas.width;
  const ch = canvas.height;
  const results: DetectedFaceInput[] = [];

  for (const det of detections) {
    const b = det.detection.box;
    // Skip tiny noisy detections
    if (b.width < 22 || b.height < 22) continue;

    const nx = Math.max(0, Math.min(1, b.x / cw));
    const ny = Math.max(0, Math.min(1, b.y / ch));
    const nw = Math.max(0, Math.min(1 - nx, b.width / cw));
    const nh = Math.max(0, Math.min(1 - ny, b.height / ch));

    const thumbBytes = await cropFaceAvatarBytes(canvas, {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
    });

    results.push({
      box: { x: nx, y: ny, w: nw, h: nh },
      score: det.detection.score,
      descriptor: Array.from(det.descriptor),
      thumbBytes,
    });
  }

  return results;
}
