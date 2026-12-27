import React from 'react';
import { ArrowLeft, FolderPlus, RefreshCw } from 'lucide-react';

interface TitleBarProps {
  isScanning: boolean;
  hasFolders: boolean;
  canGoBack: boolean;
  backLabel?: string;
  onGoBack: () => void;
  onAddFolder: () => void;
  onRescanAll: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  isScanning,
  hasFolders,
  canGoBack,
  backLabel,
  onGoBack,
  onAddFolder,
  onRescanAll,
}) => {
  return (
    <header className="h-10 shrink-0 bg-zinc-900 border-b border-zinc-800/80 flex items-center justify-between pl-3 pr-[144px] app-drag">
      {/* Brand mark + Back button */}
      <div className="flex items-center gap-2 min-w-0">
        {canGoBack && (
          <button
            onClick={onGoBack}
            title={backLabel ? `Back to ${backLabel} (Alt+←)` : 'Go back (Alt+←)'}
            className="app-no-drag h-6.5 px-2 py-1 rounded-md text-[11px] font-medium text-zinc-200 hover:text-amber-300 hover:bg-zinc-800 flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{backLabel ? backLabel : 'Back'}</span>
          </button>
        )}
        <div className="w-5 h-5 rounded-md bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-sm shrink-0">
          <div className="w-2.5 h-2.5 rounded-[2px] border-[1.5px] border-zinc-950" />
        </div>
        <span className="text-[13px] font-semibold tracking-tight text-zinc-100 shrink-0">
          Suvadu
        </span>
        <span className="text-[11px] text-zinc-500 hidden md:inline shrink-0">
          Photo Viewer
        </span>
      </div>

      {/* Quick actions */}
      <div className="flex items-center gap-1.5 app-no-drag">
        {hasFolders && (
          <button
            onClick={onRescanAll}
            disabled={isScanning}
            title="Scan watched folders for new or deleted photo files (does not re-run AI tagging)"
            className="h-6.5 px-2 py-1 rounded-md text-[11px] font-medium text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin text-amber-400' : ''}`} />
            <span>Rescan Folders</span>
          </button>
        )}
        <button
          onClick={onAddFolder}
          title="Add a folder to library"
          className="h-6.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Add Folder</span>
        </button>
      </div>
    </header>
  );
};
