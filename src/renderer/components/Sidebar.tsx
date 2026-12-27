import React, { useMemo, useState } from 'react';
import {
  BookImage,
  ChevronDown,
  ChevronRight,
  CopyCheck,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  Globe,
  Images,
  Monitor,
  RefreshCw,
  ScanSearch,
  Star,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { PhotoRecord, SystemPaths } from '../../shared/types';
import { buildFolderTree, FolderTreeNode } from '../utils';

export type SidebarFilter =
  | { type: 'all' }
  | { type: 'favorites' }
  | { type: 'people' }
  | { type: 'person'; id: string }
  | { type: 'explore' }
  | { type: 'create' }
  | { type: 'albums' }
  | { type: 'album'; id: string }
  | { type: 'duplicates' }
  | { type: 'map' }
  | { type: 'folder'; path: string };

interface SidebarProps {
  watchedFolders: string[];
  photos: PhotoRecord[];
  favoritesCount: number;
  peopleCount: number;
  tagsCount: number;
  albumsCount: number;
  geotaggedCount: number;
  filter: SidebarFilter;
  onSelectFilter: (filter: SidebarFilter) => void;
  systemPaths: SystemPaths | null;
  onQuickAddFolder: (folderPath: string) => void;
  onRescanFolder: (folderPath: string) => void;
  onRemoveFolder: (folderPath: string) => void;
  onRevealFolder: (folderPath: string) => void;
  isScanning: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  watchedFolders,
  photos,
  favoritesCount,
  peopleCount,
  tagsCount,
  albumsCount,
  geotaggedCount,
  filter,
  onSelectFilter,
  systemPaths,
  onQuickAddFolder,
  onRescanFolder,
  onRemoveFolder,
  onRevealFolder,
  isScanning,
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const tree = useMemo(
    () => buildFolderTree(watchedFolders, photos),
    [watchedFolders, photos]
  );

  const toggleExpand = (folderPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const key = folderPath.toLowerCase();
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const watchedSet = useMemo(
    () => new Set(watchedFolders.map((f) => f.toLowerCase())),
    [watchedFolders]
  );

  const renderNode = (node: FolderTreeNode, depth: number, isRoot: boolean) => {
    const key = node.path.toLowerCase();
    const hasChildren = node.children.length > 0;
    // Auto-expand root watched folders until toggled? Better: expand roots by default when depth === 0
    const isOpen = isRoot ? !expanded.has(`closed:${key}`) : expanded.has(key);
    const isSelected =
      filter.type === 'folder' && filter.path.toLowerCase() === key;

    const handleToggle = (e: React.MouseEvent) => {
      e.stopPropagation();
      setExpanded((prev) => {
        const next = new Set(prev);
        const flagKey = isRoot ? `closed:${key}` : key;
        if (next.has(flagKey)) next.delete(flagKey);
        else next.add(flagKey);
        return next;
      });
    };

    return (
      <div key={node.path}>
        <div
          onClick={() => onSelectFilter({ type: 'folder', path: node.path })}
          title={node.path}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className={`group flex items-center gap-1 pr-2 py-1.5 rounded-md text-[12px] cursor-pointer transition-colors ${
            isSelected
              ? 'bg-amber-500/15 text-amber-300 font-medium'
              : 'text-zinc-300 hover:bg-zinc-800/70'
          }`}
        >
          {hasChildren ? (
            <button
              onClick={handleToggle}
              className="p-0.5 rounded hover:bg-zinc-700/60 text-zinc-500 hover:text-zinc-200 shrink-0"
              aria-label={isOpen ? 'Collapse folder' : 'Expand folder'}
            >
              {isOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}

          {isSelected ? (
            <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Folder className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-400 shrink-0" />
          )}

          <span className="truncate flex-1">{node.name}</span>

          {isRoot && (
            <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRescanFolder(node.path);
                }}
                disabled={isScanning}
                title="Rescan folder"
                className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRevealFolder(node.path);
                }}
                title="Open in Explorer"
                className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100"
              >
                <ExternalLink className="w-3 h-3" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveFolder(node.path);
                }}
                title="Remove from library (keeps files on disk)"
                className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400 hover:text-red-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}

          <span
            className={`text-[10px] tabular-nums shrink-0 ${
              isRoot ? 'group-hover:hidden' : ''
            } ${isSelected ? 'text-amber-300/80' : 'text-zinc-500'}`}
          >
            {node.count}
          </span>
        </div>

        {hasChildren && isOpen && (
          <div>{node.children.map((child) => renderNode(child, depth + 1, false))}</div>
        )}
      </div>
    );
  };

  // Unused helper suppression removed
  void toggleExpand;

  const quickShortcuts = systemPaths
    ? [
        { label: 'Pictures', path: systemPaths.pictures, Icon: Images },
        { label: 'Downloads', path: systemPaths.downloads, Icon: Download },
        { label: 'Desktop', path: systemPaths.desktop, Icon: Monitor },
      ].filter((s) => !watchedSet.has(s.path.toLowerCase()))
    : [];

  return (
    <aside className="w-60 shrink-0 bg-zinc-900/60 border-r border-zinc-800/80 flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Library */}
        <div className="space-y-0.5">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Library
          </div>
          <button
            onClick={() => onSelectFilter({ type: 'all' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'all'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Images className="w-3.5 h-3.5" />
              <span>All Photos</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {photos.length}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'favorites' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'favorites'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Star className={`w-3.5 h-3.5 ${favoritesCount > 0 ? 'text-amber-400' : ''}`} />
              <span>Starred</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {favoritesCount}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'people' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'people' || filter.type === 'person'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5" />
              <span>People</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {peopleCount}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'map' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'map'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5" />
              <span>World Map</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {geotaggedCount}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'albums' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'albums' || filter.type === 'album'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <BookImage className="w-3.5 h-3.5" />
              <span>Albums</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {albumsCount}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'duplicates' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'duplicates'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <CopyCheck className="w-3.5 h-3.5" />
              <span>Duplicates</span>
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'explore' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'explore'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <ScanSearch className="w-3.5 h-3.5" />
              <span>Explore Tags</span>
            </span>
            <span className="text-[10px] tabular-nums text-zinc-500">
              {tagsCount}
            </span>
          </button>

          <button
            onClick={() => onSelectFilter({ type: 'create' })}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              filter.type === 'create'
                ? 'bg-amber-500/15 text-amber-300 font-medium'
                : 'text-zinc-300 hover:bg-zinc-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Wand2 className="w-3.5 h-3.5" />
              <span>Create Studio</span>
            </span>
          </button>
        </div>

        {/* Watched Folders Tree */}
        <div className="space-y-0.5">
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Folders
          </div>
          {tree.length === 0 ? (
            <p className="px-2 py-2 text-[11px] text-zinc-500 leading-relaxed">
              No folders added yet. Click <span className="text-zinc-300">Add Folder</span> or drag a folder here.
            </p>
          ) : (
            <div className="space-y-0.5">
              {tree.map((root) => renderNode(root, 0, true))}
            </div>
          )}
        </div>

        {/* Quick Add Shortcuts */}
        {quickShortcuts.length > 0 && (
          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Quick Add
            </div>
            {quickShortcuts.map(({ label, path, Icon }) => (
              <button
                key={path}
                onClick={() => onQuickAddFolder(path)}
                title={`Add and scan ${path}`}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </span>
                <span className="text-[10px] text-zinc-600">+</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
