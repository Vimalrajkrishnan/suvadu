<p align="center">
  <img src="build/icon.png" alt="Suvadu logo" width="96" height="96" />
</p>

# Suvadu — Offline Photo Viewer & Organizer

> A lightweight, privacy-first Windows desktop photo manager inspired by classic **Google Picasa** and **Google Photos** — built with Electron, React, TypeScript, and Vite.

All indexing, face recognition, visual object tagging, duplicate detection, collage creation, and editing run **100% locally on your PC** with zero cloud uploads.

---

## Features

* **Fast Picasa-Style Photo Viewing**
  * Virtualized photo grid (`@tanstack/react-virtual`) with smooth thumbnail zoom slider (`96px–300px`), Month / Folder / Flat grouping, and floating **Timeline Scrubber Rail**.
  * Nested watched folder tree with drag-and-drop folder import and incremental header-only EXIF scanning (no leaked file handles).
  * Custom `suvadu://` streaming protocol + disk-cached thumbnails with strict JPEG integrity validation.
  * Fullscreen viewer with bottom **filmstrip**, wheel zoom/pan, **slideshow** (`Space`), EXIF/location drawer (`I`), non-destructive rotation (`L`/`R`), Recycle Bin delete (`Delete`), and keyboard/mouse navigation (`←`/`→`, `Alt+←`, `Esc`).
* **Offline Face Detection & People Recognition**
  * Lazy-loaded `@vladmandic/face-api` (`SSD MobileNet v1` + `68-point tiny landmarks` + `128-D ResNet` embeddings).
  * Automatic centroid clustering, inline renaming, 1-click merge, hide/unhide, and interactive face bounding boxes inside the viewer (`T`).
* **Hybrid World Map & Geo Heatmap**
  * **100% offline** Natural Earth vector world map by default with Canvas radial density heatmap and interactive cluster pins.
  * Optional **Street (Online)** toggle using free OpenStreetMap tiles (no API key required) styled dark.
  * Clickable GPS coordinates in the viewer Details drawer jump straight to that location on the map or open OpenStreetMap in your browser.
* **Offline Visual / Object Search (CLIP ViT-B/32)**
  * Quantized CLIP vision encoder running locally via `onnxruntime-web/wasm` with 42 curated family/scene label embeddings (`family`, `child`, `traditional dress`, `temple`, `beach`, `handwriting`, `school`, `car`, `bike`, `food`, `wedding`, etc.).
  * Search naturally (`2024`, `starred`, `gps`, `nogps`, `portrait`, `panorama`, `screenshot`, `large`, `person:Name`, `camera:Sony`, `tag:beach`) + one-click filter chips.
* **Google Photos Extras**
  * **"On This Day" Memories** banner at the top of All Photos.
  * **Custom Albums & Smart Albums** (rule-based dynamic albums).
  * **Duplicate & Similar Photo Finder**: fast size-bucketed SHA-1 exact match + perceptual 8×8 dHash burst match, `KEEP` swap, and bulk Recycle Bin cleanup.
  * **Quick Non-Destructive Editor (`E`)**: Auto-Enhance, presets, light/color sliders, aspect-ratio crop, straighten, rotate/flip, before/after compare — saves `*_edited.jpg` beside the original.
  * **Create Studio**: Auto-curated printable **PNG Collages** (Grid / Magazine / Polaroid) and **WebM Highlight Videos** (Ken Burns zoom + crossfade, zero ffmpeg).

---

## Tech Stack

* **Desktop**: Electron 28 (strict `sandbox: true`, `contextIsolation: true`, `webSecurity: true`, CSP)
* **Frontend**: React 18, TypeScript 5, Tailwind CSS 3, Lucide Icons, `@tanstack/react-virtual`
* **Metadata & Maps**: `exifr` (bounded header reader), Leaflet, `world-atlas`, `topojson-client`
* **Offline AI**: `@vladmandic/face-api` (Face detection/recognition), `onnxruntime-web/wasm` + CLIP ViT-B/32 (`vision_model_quantized.onnx` + precomputed `clip_labels.json`)
* **Storage**: Crash-safe atomic JSON stores + disk thumbnail caches under `%APPDATA%\suvadu\`

---

## Getting Started (Development)

```powershell
# 1. Install dependencies
npm install

# 2. Download large offline AI model binaries (CLIP ViT-B/32 + ORT WASM)
npm run setup-models

# 3. Start in development mode
npm run dev
```

### Build Windows Installer & Portable EXE

```powershell
npm run dist:win
```

Outputs to `release/`:
* `Suvadu-Setup-2.0.0.exe` (NSIS installer with Desktop & Start Menu shortcuts)
* `Suvadu-2.0.0-Portable.exe` (standalone zero-install executable)

---

## Keyboard Shortcuts

| Context | Key | Action |
|---|---|---|
| Global | `Alt+←` / Mouse Back | Navigate back |
| Grid | Arrow keys / `Enter` | Move selection / Open viewer |
| Viewer | `←` / `→` | Previous / Next photo |
| Viewer | `Space` | Start / Pause slideshow |
| Viewer | `+` / `-` / `0` / Wheel | Zoom in / out / reset |
| Viewer | `S` or `F` | Toggle star (favorite) |
| Viewer | `L` / `R` | Rotate left / right |
| Viewer | `T` | Toggle face tags |
| Viewer | `I` | Toggle EXIF & location drawer |
| Viewer | `E` | Open photo editor |
| Viewer | `Delete` | Move to Recycle Bin |
| Viewer | `F11` / `Esc` | Fullscreen / Close |

---

## License

MIT
