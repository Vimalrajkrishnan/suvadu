import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const JavaScriptObfuscator = require('javascript-obfuscator');
const bytenode = require('bytenode');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const distAssetsDir = path.join(distDir, 'assets');
const distElectronDir = path.join(rootDir, 'dist-electron');
const mainJsPath = path.join(distElectronDir, 'main', 'index.js');
const mainJscPath = path.join(distElectronDir, 'main', 'index.jsc');
const preloadJsPath = path.join(distElectronDir, 'preload', 'index.js');
const electronPath = require('electron');

function deleteSourceMaps(dir) {
  let removed = 0;
  if (!fs.existsSync(dir)) return removed;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed += deleteSourceMaps(fullPath);
    } else if (entry.name.endsWith('.map')) {
      fs.unlinkSync(fullPath);
      removed += 1;
    }
  }
  return removed;
}

function obfuscateFile(filePath, options) {
  const original = fs.readFileSync(filePath, 'utf8');
  const result = JavaScriptObfuscator.obfuscate(original, options);
  const code = result.getObfuscatedCode();
  fs.writeFileSync(filePath, code, 'utf8');
  console.log(
    `[harden] Obfuscated ${path.relative(rootDir, filePath)} (${(original.length / 1024).toFixed(1)} KB -> ${(code.length / 1024).toFixed(1)} KB)`
  );
}

// 1. Strip any stale or emitted source maps from dist/ and dist-electron/
const mapsRemoved = deleteSourceMaps(distDir) + deleteSourceMaps(distElectronDir);
console.log(`[harden] Removed ${mapsRemoved} source map file(s).`);

// 2. Obfuscate our renderer app bundles (skip vendor ML/WASM chunks)
const assetFiles = fs.readdirSync(distAssetsDir);
const rendererTargets = assetFiles.filter((name) => {
  if (!name.endsWith('.js')) return false;
  if (name.startsWith('face-api')) return false;
  if (name.startsWith('ort.')) return false;
  return name.startsWith('index-') || name.startsWith('MapView-');
});

for (const name of rendererTargets) {
  const isMainBundle = name.startsWith('index-');
  obfuscateFile(path.join(distAssetsDir, name), {
    compact: true,
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayThreshold: isMainBundle ? 0.75 : 0.5,
    splitStrings: isMainBundle,
    splitStringsChunkLength: 10,
    controlFlowFlattening: isMainBundle,
    controlFlowFlatteningThreshold: isMainBundle ? 0.25 : 0,
    deadCodeInjection: false,
    // Keep selfDefending false so strict CSP/Electron runtime stays stable
    selfDefending: false,
    disableConsoleOutput: isMainBundle,
    sourceMap: false,
    target: 'browser',
  });
}

// 3. Obfuscate preload IPC bridge (CommonJS)
obfuscateFile(preloadJsPath, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  stringArray: true,
  stringArrayEncoding: ['rc4'],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 1,
  splitStrings: true,
  splitStringsChunkLength: 8,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.5,
  selfDefending: false,
  sourceMap: false,
  target: 'node',
});

// 4. Lightly obfuscate main process strings BEFORE compiling to V8 bytecode,
//    so even raw `strings index.jsc` reveals no readable IPC/path/logic strings.
obfuscateFile(mainJsPath, {
  compact: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  stringArray: true,
  stringArrayEncoding: ['rc4'],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 0.85,
  splitStrings: true,
  splitStringsChunkLength: 8,
  controlFlowFlattening: false,
  selfDefending: false,
  disableConsoleOutput: false,
  sourceMap: false,
  target: 'node',
});

// 5. Compile main process to V8 binary bytecode using Electron's exact V8 engine
console.log(`[harden] Compiling main process to V8 bytecode using ${electronPath} ...`);
await bytenode.compileFile({
  filename: mainJsPath,
  output: mainJscPath,
  compileAsModule: true,
  electron: true,
  electronMain: true,
  electronPath,
});

if (!fs.existsSync(mainJscPath) || fs.statSync(mainJscPath).size === 0) {
  throw new Error('[harden] Failed to generate non-empty dist-electron/main/index.jsc');
}

// Replace readable/obfuscated main JS with minimal 2-line bytecode loader
const loaderCode = `"use strict";\nrequire("bytenode");\nrequire("./index.jsc");\n`;
fs.writeFileSync(mainJsPath, loaderCode, 'utf8');
console.log(
  `[harden] Replaced main/index.js with bytecode loader -> main/index.jsc (${(fs.statSync(mainJscPath).size / 1024).toFixed(1)} KB)`
);

// 6. Final guarantee: zero .map files anywhere in dist/ or dist-electron/
const trailingMaps = deleteSourceMaps(distDir) + deleteSourceMaps(distElectronDir);
if (trailingMaps > 0) {
  throw new Error(`[harden] Unexpected ${trailingMaps} trailing source map file(s) found.`);
}

console.log('[harden] Build hardening complete.');
