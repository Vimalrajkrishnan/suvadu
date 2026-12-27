import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Search,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GroupMode, SortField, SortOrder } from '../../shared/types';
import { QuickChip } from '../searchParser';

interface ToolbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  quickChip: QuickChip;
  onQuickChipChange: (chip: QuickChip) => void;
  sortField: SortField;
  sortOrder: SortOrder;
  onSortFieldChange: (field: SortField) => void;
  onToggleSortOrder: () => void;
  groupMode: GroupMode;
  onGroupModeChange: (mode: GroupMode) => void;
  favoritesOnly: boolean;
  onToggleFavoritesOnly: () => void;
  thumbSize: number;
  onThumbSizeChange: (size: number) => void;
  heading: string;
  resultCount: number;
  showChips?: boolean;
  onBack?: () => void;
  backLabel?: string;
}

const CHIPS: { id: QuickChip; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'starred', label: 'Starred' },
  { id: 'screenshots', label: 'Screenshots' },
  { id: 'portraits', label: 'Portraits' },
  { id: 'panoramas', label: 'Panoramas' },
  { id: 'gps', label: 'Has GPS' },
  { id: 'nogps', label: 'No GPS' },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  searchQuery,
  onSearchChange,
  quickChip,
  onQuickChipChange,
  sortField,
  sortOrder,
  onSortFieldChange,
  onToggleSortOrder,
  groupMode,
  onGroupModeChange,
  favoritesOnly,
  onToggleFavoritesOnly,
  thumbSize,
  onThumbSizeChange,
  heading,
  resultCount,
  showChips = true,
  onBack,
  backLabel,
}) => {
  return (
    <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80">
      <div className="h-11 px-4 flex items-center justify-between gap-3">
        {/* Current view heading + contextual back button */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          {onBack && (
            <button
              onClick={onBack}
              title={backLabel ? `Back to ${backLabel} (Alt+←)` : 'Back (Alt+←)'}
              className="h-7 px-2 rounded-md bg-zinc-800/70 hover:bg-zinc-700 text-zinc-200 hover:text-amber-300 text-[11px] font-medium flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel || 'Back'}</span>
            </button>
          )}
          <h1 className="text-[13px] font-semibold text-zinc-100 truncate">
            {heading}
          </h1>
          <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
            {resultCount} {resultCount === 1 ? 'photo' : 'photos'}
          </span>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Smart search */}
          <div className="relative w-52 lg:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              title="Try: 2024, starred, gps, nogps, portrait, screenshot, large, person:Name, camera:Sony"
              placeholder="Search or 2024, gps, person:…"
              className="w-full h-7 pl-8 pr-7 rounded-md bg-zinc-950/70 border border-zinc-800 text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Favorites toggle */}
          <button
            onClick={onToggleFavoritesOnly}
            title="Filter starred photos"
            className={`h-7 px-2 rounded-md border text-[11px] flex items-center gap-1 transition-colors cursor-pointer ${
              favoritesOnly
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                : 'bg-zinc-950/50 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
          </button>

          {/* Group mode */}
          <select
            value={groupMode}
            onChange={(e) => onGroupModeChange(e.target.value as GroupMode)}
            title="Group photos by"
            className="h-7 px-2 rounded-md bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70 cursor-pointer"
          >
            <option value="month">Group: Month</option>
            <option value="folder">Group: Folder</option>
            <option value="none">Group: None</option>
          </select>

          {/* Sort */}
          <div className="flex items-center">
            <select
              value={sortField}
              onChange={(e) => onSortFieldChange(e.target.value as SortField)}
              title="Sort photos by"
              className="h-7 px-2 rounded-l-md bg-zinc-950/70 border border-zinc-800 border-r-0 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70 cursor-pointer"
            >
              <option value="dateTaken">Date Taken</option>
              <option value="dateModified">Date Modified</option>
              <option value="fileName">Name</option>
              <option value="fileSize">Size</option>
            </select>
            <button
              onClick={onToggleSortOrder}
              title={sortOrder === 'desc' ? 'Descending (click to reverse)' : 'Ascending (click to reverse)'}
              className="h-7 w-7 rounded-r-md bg-zinc-950/70 border border-zinc-800 text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              {sortOrder === 'desc' ? (
                <ArrowDown className="w-3 h-3" />
              ) : (
                <ArrowUp className="w-3 h-3" />
              )}
            </button>
          </div>

          {/* Zoom slider */}
          <div className="hidden md:flex items-center gap-1.5 pl-1">
            <ZoomOut className="w-3.5 h-3.5 text-zinc-500" />
            <input
              type="range"
              min={96}
              max={300}
              step={8}
              value={thumbSize}
              onChange={(e) => onThumbSizeChange(Number(e.target.value))}
              aria-label="Thumbnail size"
              className="w-20 accent-amber-500 cursor-pointer"
            />
            <ZoomIn className="w-3.5 h-3.5 text-zinc-500" />
          </div>
        </div>
      </div>

      {/* Quick filter chips */}
      {showChips && (
        <div className="px-4 pb-2 flex items-center gap-1.5 overflow-x-auto">
          {CHIPS.map((c) => {
            const active = quickChip === c.id;
            return (
              <button
                key={c.id}
                onClick={() => onQuickChipChange(c.id)}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-zinc-950/50 border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
