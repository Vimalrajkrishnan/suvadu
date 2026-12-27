import React from 'react';
import { X } from 'lucide-react';
import { FaceScanProgress, PhotoRecord, ScanProgress, TagScanProgress } from '../../shared/types';
import { formatBytes, formatDateShort } from '../utils';

interface StatusBarProps {
  totalCount: number;
  visibleCount: number;
  selectedPhoto: PhotoRecord | null;
  scanProgress: ScanProgress | null;
  faceScanProgress?: FaceScanProgress | null;
  tagScanProgress?: TagScanProgress | null;
  toastMessage: string | null;
  onCancelScan: () => void;
  onCancelFaceScan?: () => void;
  onCancelTagScan?: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  totalCount,
  visibleCount,
  selectedPhoto,
  scanProgress,
  faceScanProgress,
  tagScanProgress,
  toastMessage,
  onCancelScan,
  onCancelFaceScan,
  onCancelTagScan,
}) => {
  const isScanning = Boolean(scanProgress?.isScanning);
  const isFaceScanning = Boolean(faceScanProgress?.isScanning);
  const isTagScanning = Boolean(tagScanProgress?.isScanning);
  const pct =
    scanProgress && scanProgress.discovered > 0
      ? Math.min(100, Math.round((scanProgress.processed / scanProgress.discovered) * 100))
      : 0;
  const tagPct =
    tagScanProgress && tagScanProgress.total > 0
      ? Math.min(100, Math.round((tagScanProgress.processed / tagScanProgress.total) * 100))
      : 0;
  const facePct =
    faceScanProgress && faceScanProgress.total > 0
      ? Math.min(100, Math.round((faceScanProgress.processed / faceScanProgress.total) * 100))
      : 0;

  return (
    <footer className="h-7 shrink-0 bg-zinc-900 border-t border-zinc-800/80 px-3 flex items-center justify-between text-[11px] text-zinc-400 gap-4">
      <div className="flex items-center gap-3 min-w-0 truncate">
        <span className="tabular-nums shrink-0">
          {visibleCount === totalCount
            ? `${totalCount} photos`
            : `${visibleCount} of ${totalCount} photos`}
        </span>

        {selectedPhoto && (
          <>
            <span className="text-zinc-700">|</span>
            <span className="text-zinc-200 truncate max-w-[240px]">
              {selectedPhoto.fileName}
            </span>
            {selectedPhoto.width > 0 && selectedPhoto.height > 0 && (
              <span className="tabular-nums shrink-0 text-zinc-500">
                {selectedPhoto.width}×{selectedPhoto.height}
              </span>
            )}
            <span className="tabular-nums shrink-0 text-zinc-500">
              {formatBytes(selectedPhoto.fileSize)}
            </span>
            <span className="shrink-0 text-zinc-500 hidden md:inline">
              {formatDateShort(selectedPhoto.dateTaken)}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isScanning && scanProgress ? (
          <div className="flex items-center gap-2">
            <span className="text-zinc-300 truncate max-w-[220px]">
              Scanning: {scanProgress.currentFile || '…'}
            </span>
            <span className="tabular-nums text-amber-400">
              {scanProgress.processed}/{scanProgress.discovered}
            </span>
            <div className="w-24 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <button
              onClick={onCancelScan}
              title="Cancel scan"
              className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : isTagScanning && tagScanProgress ? (
          <div className="flex items-center gap-2">
            <span className="text-zinc-300 truncate max-w-[220px]">
              Tagging: {tagScanProgress.currentFile || '…'}
            </span>
            <span className="tabular-nums text-amber-400">
              {tagScanProgress.processed}/{tagScanProgress.total}
            </span>
            <div className="w-24 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${tagPct}%` }}
              />
            </div>
            {onCancelTagScan && (
              <button
                onClick={onCancelTagScan}
                title="Stop visual tagging"
                className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : isFaceScanning && faceScanProgress ? (
          <div className="flex items-center gap-2">
            <span className="text-zinc-300 truncate max-w-[220px]">
              Faces: {faceScanProgress.currentFile || '…'}
            </span>
            <span className="tabular-nums text-amber-400">
              {faceScanProgress.processed}/{faceScanProgress.total}
            </span>
            <div className="w-24 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${facePct}%` }}
              />
            </div>
            {onCancelFaceScan && (
              <button
                onClick={onCancelFaceScan}
                title="Stop face scan"
                className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ) : toastMessage ? (
          <span className="text-amber-300">{toastMessage}</span>
        ) : (
          <span className="text-zinc-600 hidden sm:inline">
            Double-click or Enter to view • Arrow keys navigate
          </span>
        )}
      </div>
    </footer>
  );
};
