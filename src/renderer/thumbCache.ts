// Asynchronous, non-blocking thumbnail cache generator running on Chromium's
// multi-threaded image decoder. Never blocks the Electron main thread.
const THUMB_MAX_EDGE = 320;
const MAX_CONCURRENT = 2;

const queued = new Set<string>();
const completed = new Set<string>();
const queue: Array<{ id: string; img: HTMLImageElement }> = [];
let running = 0;

function drainQueue(): void {
  while (running < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    queued.delete(job.id);
    if (completed.has(job.id)) continue;

    running++;
    void processJob(job.id, job.img).finally(() => {
      running--;
      drainQueue();
    });
  }
}

async function processJob(id: string, img: HTMLImageElement): Promise<void> {
  if (!window.suvadu?.saveThumb) return;
  try {
    // Ensure image is fully decoded (prevents half-gray PNG / progressive JPEG thumbnails)
    if (typeof img.decode === 'function') {
      await img.decode();
    }
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (!nw || !nh) return;

    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(nw, nh));
    const tw = Math.max(1, Math.round(nw * scale));
    const th = Math.max(1, Math.round(nh * scale));

    let blob: Blob | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(tw, th);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, tw, th);
      blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, tw, th);
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.78)
      );
    }

    if (blob && blob.size > 0) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await window.suvadu.saveThumb(id, bytes);
      completed.add(id);
    }
  } catch {
    // Best-effort background cache; never disturb UI
  }
}

export function maybeCacheThumbnail(id: string, img: HTMLImageElement, ext: string): void {
  if (completed.has(id) || queued.has(id)) return;
  if (ext === '.gif' || ext === '.svg' || ext === '.ico') return;
  // Already served as a small cached thumbnail
  if (img.naturalWidth <= 420 && img.naturalHeight <= 420) {
    completed.add(id);
    return;
  }
  queued.add(id);
  queue.push({ id, img });
  drainQueue();
}
