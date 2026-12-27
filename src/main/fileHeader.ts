import fs from 'fs';

/**
 * Safely reads the leading header bytes of a file and ALWAYS closes the FileHandle.
 * Prevents exifr's internal FsReader from leaking file descriptors ([DEP0137]) on Windows.
 */
export async function readFileHeader(filePath: string, maxBytes = 131072): Promise<Buffer | null> {
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const stat = await fh.stat();
    if (!stat.isFile() || stat.size === 0) return null;

    const length = Math.min(stat.size, maxBytes);
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await fh.read(buffer, 0, length, 0);
    return bytesRead > 0 ? buffer.subarray(0, bytesRead) : null;
  } catch {
    return null;
  } finally {
    if (fh) {
      await fh.close().catch(() => {});
    }
  }
}
