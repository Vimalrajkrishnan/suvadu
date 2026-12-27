import { PhotoRecord } from '../shared/types';
import { thumbUrl } from './utils';

const MODEL_URL = 'suvadu://model/clip/vision_model_quantized.onnx';
const LABELS_URL = 'suvadu://model/clip/clip_labels.json';
const ORT_WASM_PATHS = 'suvadu://model/ort/';
const INPUT_SIZE = 224;

// Standard OpenAI CLIP ViT-B/32 normalization constants
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073];
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711];

// Cosine similarity thresholds for curated personal photo labels
const MIN_COSINE_SIM = 0.22;
const MARGIN_FROM_TOP = 0.04;
const MAX_TAGS_PER_PHOTO = 4;

interface ClipLabelEntry {
  tag: string;
  embedding: number[];
}

interface ClipLabelsFile {
  dim: number;
  labels: ClipLabelEntry[];
}

interface OrtSessionLike {
  inputNames: string[];
  outputNames: string[];
  run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array; dispose?: () => void }>>;
}

interface OrtLike {
  env: { wasm: { wasmPaths: string; numThreads: number; proxy?: boolean } };
  InferenceSession: { create: (model: ArrayBuffer, opts?: Record<string, unknown>) => Promise<OrtSessionLike> };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => { dispose?: () => void };
}

let bundlePromise: Promise<{
  ort: OrtLike;
  session: OrtSessionLike;
  labels: ClipLabelEntry[];
}> | null = null;

export async function ensureVisionModelLoaded() {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const ortMod = await import('onnxruntime-web/wasm');
      const ort = (ortMod.default ?? ortMod) as unknown as OrtLike;
      // Single-threaded offline WASM works cleanly inside Electron sandbox without COOP/COEP
      ort.env.wasm.wasmPaths = ORT_WASM_PATHS;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;

      const [modelRes, labelsRes] = await Promise.all([
        fetch(MODEL_URL),
        fetch(LABELS_URL),
      ]);
      if (!modelRes.ok) throw new Error(`CLIP model fetch failed (${modelRes.status})`);
      if (!labelsRes.ok) throw new Error(`CLIP labels fetch failed (${labelsRes.status})`);

      const [modelBytes, labelsJson] = await Promise.all([
        modelRes.arrayBuffer(),
        labelsRes.json() as Promise<ClipLabelsFile>,
      ]);

      const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });

      return { ort, session, labels: labelsJson.labels };
    })().catch((err) => {
      bundlePromise = null;
      throw err;
    });
  }
  return bundlePromise;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function preprocessImageToClipTensor(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270
): Float32Array {
  const canvas = document.createElement('canvas');
  canvas.width = INPUT_SIZE;
  canvas.height = INPUT_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const swapped = rotation === 90 || rotation === 270;
  const effW = swapped ? nh : nw;
  const effH = swapped ? nw : nh;
  // Center-crop square cover fit (matches CLIP processor behavior)
  const scale = Math.max(INPUT_SIZE / Math.max(1, effW), INPUT_SIZE / Math.max(1, effH));

  ctx.save();
  ctx.translate(INPUT_SIZE / 2, INPUT_SIZE / 2);
  if (rotation) ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, (-nw * scale) / 2, (-nh * scale) / 2, nw * scale, nh * scale);
  ctx.restore();

  const rgba = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  const planeSize = INPUT_SIZE * INPUT_SIZE;
  const chw = new Float32Array(3 * planeSize);

  for (let i = 0; i < planeSize; i++) {
    const p = i * 4;
    chw[i] = (rgba[p] / 255 - CLIP_MEAN[0]) / CLIP_STD[0];
    chw[planeSize + i] = (rgba[p + 1] / 255 - CLIP_MEAN[1]) / CLIP_STD[1];
    chw[2 * planeSize + i] = (rgba[p + 2] / 255 - CLIP_MEAN[2]) / CLIP_STD[2];
  }

  return chw;
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

export async function tagPhotoOffline(photo: PhotoRecord): Promise<string[]> {
  if (photo.ext === '.gif' || photo.ext === '.svg' || photo.ext === '.ico') {
    return [];
  }

  const { ort, session, labels } = await ensureVisionModelLoaded();
  const img = await loadImage(thumbUrl(photo.id));
  const chw = preprocessImageToClipTensor(img, photo.rotation || 0);

  const inputName = session.inputNames[0] || 'pixel_values';
  const tensor = new ort.Tensor('float32', chw, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  let outputs: Record<string, { data: Float32Array; dispose?: () => void }> | null = null;

  try {
    outputs = await session.run({ [inputName]: tensor });
    const outKey =
      outputs.image_embeds ? 'image_embeds' : Object.keys(outputs)[0];
    const embedRaw = outputs[outKey].data;
    const imgEmbed = l2Normalize(embedRaw);

    const scored: { tag: string; sim: number }[] = [];
    for (const label of labels) {
      const te = label.embedding;
      let dot = 0;
      for (let i = 0; i < te.length; i++) {
        dot += imgEmbed[i] * te[i];
      }
      scored.push({ tag: label.tag, sim: dot });
    }
    scored.sort((a, b) => b.sim - a.sim);

    if (scored.length === 0 || scored[0].sim < MIN_COSINE_SIM) {
      return [];
    }

    const cutoff = Math.max(MIN_COSINE_SIM, scored[0].sim - MARGIN_FROM_TOP);
    return scored
      .filter((s) => s.sim >= cutoff)
      .slice(0, MAX_TAGS_PER_PHOTO)
      .map((s) => s.tag);
  } finally {
    tensor.dispose?.();
    if (outputs) {
      for (const v of Object.values(outputs)) v?.dispose?.();
    }
  }
}
