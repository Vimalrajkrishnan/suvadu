import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { app, net, protocol } from 'electron';
import { libraryStore } from './store';
import { getOrCreateThumb } from './thumbnails';
import { faceStore } from './faceStore';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.tiff': 'image/tiff',
  '.tif': 'image/tiff',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

export function registerSuvaduScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'suvadu',
      privileges: {
        secure: true,
        standard: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

async function streamOriginalFile(filePath: string): Promise<Response> {
  try {
    // Check file exists quickly
    await fs.promises.access(filePath, fs.constants.R_OK);
  } catch {
    return new Response('File not found', { status: 404 });
  }

  try {
    const fileUrl = pathToFileURL(filePath).href;
    const res = await net.fetch(fileUrl);
    const ext = path.extname(filePath).toLowerCase();
    const headers = new Headers(res.headers);
    if (MIME_BY_EXT[ext]) {
      headers.set('Content-Type', MIME_BY_EXT[ext]);
    }
    headers.set('Cache-Control', 'private, max-age=3600');
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(res.body, {
      status: res.status,
      headers,
    });
  } catch {
    return new Response('Failed to read image', { status: 500 });
  }
}

export function installSuvaduProtocolHandler(): void {
  protocol.handle('suvadu', async (request) => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Invalid URL', { status: 400 });
    }

    const kind = url.hostname; // 'photo' | 'thumb' | 'face' | 'model'
    const rawSegment = url.pathname.replace(/^\/+/, '').split('/')[0];

    // Serve offline ML models for Phase 2 (face-api) and Phase 5 (mobilenet)
    if (kind === 'model') {
      const relParts = url.pathname
        .replace(/^\/+/, '')
        .split('/')
        .filter((seg) => seg && seg !== '.' && seg !== '..');
      if (
        relParts.length === 0 ||
        relParts.length > 2 ||
        !relParts.every((seg) => /^[a-z0-9._-]+$/i.test(seg))
      ) {
        return new Response('Invalid model file', { status: 400 });
      }
      const candidates = [
        path.join(process.resourcesPath, 'models', ...relParts),
        path.join(app.getAppPath(), 'dist', 'models', ...relParts),
        path.join(app.getAppPath(), 'public', 'models', ...relParts),
        path.join(__dirname, '../models', ...relParts),
      ];
      const lastPart = relParts[relParts.length - 1];
      for (const candidate of candidates) {
        try {
          const buf = await fs.promises.readFile(candidate);
          const contentType = lastPart.endsWith('.json')
            ? 'application/json'
            : lastPart.endsWith('.wasm')
            ? 'application/wasm'
            : lastPart.endsWith('.mjs') || lastPart.endsWith('.js')
            ? 'application/javascript'
            : 'application/octet-stream';
          return new Response(new Uint8Array(buf), {
            status: 200,
            headers: {
              'Content-Type': contentType,
              'Cache-Control': 'public, max-age=31536000',
              'Access-Control-Allow-Origin': '*',
            },
          });
        } catch {
          // Try next path
        }
      }
      return new Response('Model not found', { status: 404 });
    }

    // Serve cropped face avatars
    if (kind === 'face') {
      const safeFaceId = rawSegment.replace(/[^a-z0-9_]/gi, '');
      if (!safeFaceId) return new Response('Missing face ID', { status: 400 });
      try {
        const buf = await fs.promises.readFile(faceStore.getFaceThumbPath(safeFaceId));
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            'Content-Type': 'image/jpeg',
            'Cache-Control': 'private, max-age=86400',
            'Access-Control-Allow-Origin': '*',
          },
        });
      } catch {
        return new Response('Face thumbnail not found', { status: 404 });
      }
    }

    const photoId = rawSegment.replace(/[^a-f0-9]/gi, '');

    if (!photoId) {
      return new Response('Missing photo ID', { status: 400 });
    }

    const record = libraryStore.getPhoto(photoId);
    if (!record) {
      return new Response('Unknown photo ID', { status: 404 });
    }

    if (kind === 'thumb') {
      try {
        const thumbBuf = await getOrCreateThumb(record.id, record.filePath);
        if (thumbBuf) {
          return new Response(new Uint8Array(thumbBuf), {
            status: 200,
            headers: {
              'Content-Type': 'image/jpeg',
              'Cache-Control': 'private, max-age=86400',
              'Access-Control-Allow-Origin': '*',
            },
          });
        }
      } catch {
        // Fall through cleanly to streaming original
      }
      return streamOriginalFile(record.filePath);
    }

    if (kind === 'photo') {
      return streamOriginalFile(record.filePath);
    }

    return new Response('Unknown resource type', { status: 404 });
  });
}
