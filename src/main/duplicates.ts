import fs from 'fs';
import crypto from 'crypto';
import { DuplicateGroup } from '../shared/types';
import { libraryStore } from './store';

/**
 * Computes SHA-1 hash of a file using explicit stream cleanup (zero FD leaks).
 */
function hashFileSha1(filePath: string): Promise<string | null> {
  return new Promise((resolve) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', () => {
      stream.destroy();
      resolve(null);
    });
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Finds exact byte-for-byte duplicate photos fast by bucketing on fileSize first.
 * Only files sharing an identical size are hashed.
 */
export async function findExactDuplicates(): Promise<DuplicateGroup[]> {
  const photos = libraryStore.getSnapshot().photos;
  const bySize = new Map<number, typeof photos>();

  for (const p of photos) {
    if (!p.fileSize || p.fileSize <= 0) continue;
    let bucket = bySize.get(p.fileSize);
    if (!bucket) {
      bucket = [];
      bySize.set(p.fileSize, bucket);
    }
    bucket.push(p);
  }

  const groups: DuplicateGroup[] = [];

  for (const bucket of bySize.values()) {
    if (bucket.length < 2) continue;

    const byHash = new Map<string, string[]>();
    for (const p of bucket) {
      const digest = await hashFileSha1(p.filePath);
      if (!digest) continue;
      let list = byHash.get(digest);
      if (!list) {
        list = [];
        byHash.set(digest, list);
      }
      list.push(p.id);
    }

    for (const [digest, ids] of byHash.entries()) {
      if (ids.length >= 2) {
        groups.push({
          id: `exact_${digest.slice(0, 12)}`,
          kind: 'exact',
          photoIds: ids,
        });
      }
    }
  }

  return groups;
}
