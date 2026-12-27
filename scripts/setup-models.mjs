import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const modelsDir = path.join(root, 'public', 'models');
const clipDir = path.join(modelsDir, 'clip');
const ortDir = path.join(modelsDir, 'ort');

const CLIP_VISION_URL =
  'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model_quantized.onnx';

async function downloadFile(url, dest) {
  console.log(`Downloading ${path.basename(dest)}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`Saved ${dest} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

function copyIfExists(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.copyFileSync(src, dest);
  return true;
}

async function main() {
  fs.mkdirSync(clipDir, { recursive: true });
  fs.mkdirSync(ortDir, { recursive: true });

  // 1. Copy face-api offline models if missing
  const faceSrc = path.join(root, 'node_modules', '@vladmandic', 'face-api', 'model');
  const faceFiles = [
    'ssd_mobilenetv1_model-weights_manifest.json',
    'ssd_mobilenetv1_model.bin',
    'face_landmark_68_tiny_model-weights_manifest.json',
    'face_landmark_68_tiny_model.bin',
    'face_recognition_model-weights_manifest.json',
    'face_recognition_model.bin',
  ];
  for (const name of faceFiles) {
    const dest = path.join(modelsDir, name);
    if (!fs.existsSync(dest)) {
      if (copyIfExists(path.join(faceSrc, name), dest)) {
        console.log(`Copied ${name}`);
      }
    }
  }

  // 2. Copy ONNX Runtime Web WASM binaries from node_modules
  const ortSrc = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
  for (const name of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
    const dest = path.join(ortDir, name);
    if (!fs.existsSync(dest)) {
      if (copyIfExists(path.join(ortSrc, name), dest)) {
        console.log(`Copied ${name}`);
      }
    }
  }

  // 3. Download quantized CLIP ViT-B/32 vision encoder (~85 MB)
  const clipVisionDest = path.join(clipDir, 'vision_model_quantized.onnx');
  if (!fs.existsSync(clipVisionDest)) {
    await downloadFile(CLIP_VISION_URL, clipVisionDest);
  } else {
    console.log('CLIP vision_model_quantized.onnx already present.');
  }

  console.log('All offline AI models are ready.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
