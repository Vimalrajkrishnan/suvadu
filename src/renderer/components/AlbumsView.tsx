import React, { useMemo, useState } from 'react';
import {
  BookImage,
  Check,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AlbumRecord,
  FaceOverlay,
  PersonSummary,
  PhotoRecord,
  SmartAlbumRules,
} from '../../shared/types';
import { matchesSmartAlbumRules } from '../searchParser';
import { thumbUrl } from '../utils';

interface AlbumsViewProps {
  albums: AlbumRecord[];
  photos: PhotoRecord[];
  facesByPhoto: Record<string, FaceOverlay[]>;
  people: PersonSummary[];
  onOpenAlbum: (albumId: string) => void;
  onCreateAlbum: (input: {
    title: string;
    description?: string;
    isSmart: boolean;
    rules?: SmartAlbumRules;
  }) => void;
  onRenameAlbum: (albumId: string, title: string) => void;
  onDeleteAlbum: (albumId: string) => void;
}

export const AlbumsView: React.FC<AlbumsViewProps> = ({
  albums,
  photos,
  facesByPhoto,
  people,
  onOpenAlbum,
  onCreateAlbum,
  onRenameAlbum,
  onDeleteAlbum,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [isSmart, setIsSmart] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  // Smart rules form state
  const [ruleQuery, setRuleQuery] = useState('');
  const [ruleYear, setRuleYear] = useState('');
  const [rulePersonId, setRulePersonId] = useState('');
  const [ruleStarred, setRuleStarred] = useState(false);
  const [ruleGps, setRuleGps] = useState<'any' | 'yes' | 'no'>('any');
  const [ruleOrientation, setRuleOrientation] = useState<'' | 'portrait' | 'landscape' | 'square' | 'panorama'>('');
  const [ruleMinSize, setRuleMinSize] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');

  const photosById = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  const albumMeta = useMemo(() => {
    const map = new Map<string, { count: number; coverId: string | null }>();
    for (const album of albums) {
      if (album.isSmart) {
        const matched = photos.filter((p) =>
          matchesSmartAlbumRules(p, album.rules, facesByPhoto)
        );
        matched.sort((a, b) => b.dateTaken - a.dateTaken);
        map.set(album.id, {
          count: matched.length,
          coverId: matched[0]?.id ?? null,
        });
      } else {
        const valid = album.photoIds.filter((id) => photosById.has(id));
        const cover =
          album.coverPhotoId && photosById.has(album.coverPhotoId)
            ? album.coverPhotoId
            : valid[0] ?? null;
        map.set(album.id, { count: valid.length, coverId: cover });
      }
    }
    return map;
  }, [albums, photos, photosById, facesByPhoto]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setIsSmart(false);
    setRuleQuery('');
    setRuleYear('');
    setRulePersonId('');
    setRuleStarred(false);
    setRuleGps('any');
    setRuleOrientation('');
    setRuleMinSize('');
    setShowCreate(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (isSmart) {
      const rules: SmartAlbumRules = {
        query: ruleQuery.trim() || undefined,
        year: ruleYear ? Number(ruleYear) : undefined,
        personId: rulePersonId || undefined,
        starredOnly: ruleStarred || undefined,
        hasGps: ruleGps === 'yes' ? true : ruleGps === 'no' ? false : undefined,
        orientation: ruleOrientation || undefined,
        minSizeMB: ruleMinSize ? Number(ruleMinSize) : undefined,
      };
      onCreateAlbum({ title: title.trim(), description, isSmart: true, rules });
    } else {
      onCreateAlbum({ title: title.trim(), description, isSmart: false });
    }
    resetForm();
  };

  const namedPeople = useMemo(
    () => people.filter((p) => !p.isHidden),
    [people]
  );

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80 px-5 py-3 flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookImage className="w-4 h-4 text-amber-400" />
            <h1 className="text-[14px] font-semibold text-zinc-100">Albums</h1>
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {albums.length} {albums.length === 1 ? 'album' : 'albums'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Create manual albums (right-click any photo to add) or dynamic Smart Albums.
          </p>
        </div>

        <button
          onClick={() => setShowCreate(true)}
          className="h-7 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Album</span>
        </button>
      </div>

      {/* Album Grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {albums.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <BookImage className="w-7 h-7 text-amber-400/90" />
            </div>
            <h2 className="text-base font-semibold text-zinc-100 mb-1.5">No albums yet</h2>
            <p className="text-[12px] text-zinc-400 max-w-sm mb-5">
              Organize trips and favorites into manual albums, or build Smart Albums that automatically stay up to date.
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[12px] font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Album</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
            {albums.map((album) => {
              const meta = albumMeta.get(album.id) || { count: 0, coverId: null };
              const isEditing = editingId === album.id;
              return (
                <div
                  key={album.id}
                  onClick={() => {
                    if (!isEditing) onOpenAlbum(album.id);
                  }}
                  className="group rounded-xl overflow-hidden bg-zinc-900/60 border border-zinc-800/80 hover:border-amber-500/50 transition-all cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-zinc-900 overflow-hidden">
                    {meta.coverId ? (
                      <img
                        src={thumbUrl(meta.coverId)}
                        alt={album.title}
                        decoding="async"
                        draggable={false}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-700">
                        <BookImage className="w-10 h-10" />
                      </div>
                    )}

                    {album.isSmart && (
                      <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-zinc-950/80 border border-amber-400/50 text-[10px] font-medium text-amber-300 flex items-center gap-1">
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>Smart</span>
                      </div>
                    )}

                    <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(album.id);
                          setNameDraft(album.title);
                        }}
                        title="Rename album"
                        className="p-1.5 rounded-md bg-zinc-950/80 hover:bg-zinc-900 text-zinc-200 hover:text-amber-300 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(`Delete album "${album.title}"? Your photo files will NOT be deleted.`)) {
                            onDeleteAlbum(album.id);
                          }
                        }}
                        title="Delete album"
                        className="p-1.5 rounded-md bg-zinc-950/80 hover:bg-zinc-900 text-zinc-200 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="p-3">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (nameDraft.trim()) onRenameAlbum(album.id, nameDraft.trim());
                          setEditingId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          onBlur={() => setEditingId(null)}
                          className="w-full h-6 px-2 rounded bg-zinc-950 border border-amber-500/70 text-[12px] text-zinc-100 focus:outline-none"
                        />
                        <button
                          type="submit"
                          onMouseDown={(e) => e.preventDefault()}
                          className="p-1 rounded bg-amber-500 text-zinc-950 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <div className="text-[13px] font-medium text-zinc-100 truncate">
                        {album.title}
                      </div>
                    )}
                    <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                      {meta.count} {meta.count === 1 ? 'photo' : 'photos'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Album Modal */}
      {showCreate && (
        <div
          onClick={resetForm}
          className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">Create Album</h2>
              <button
                type="button"
                onClick={resetForm}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Type switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-zinc-950 border border-zinc-800">
              <button
                type="button"
                onClick={() => setIsSmart(false)}
                className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  !isSmart ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Manual Album
              </button>
              <button
                type="button"
                onClick={() => setIsSmart(true)}
                className={`py-1.5 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isSmart ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Smart Album</span>
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Album Name</label>
                <input
                  autoFocus
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isSmart ? 'e.g. 2024 Starred Trips' : 'e.g. Summer Vacation'}
                  className="w-full h-8 px-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-[12px] text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Description (optional)</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short note…"
                  className="w-full h-8 px-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-[12px] text-zinc-100 focus:outline-none focus:border-amber-500/70"
                />
              </div>

              {isSmart && (
                <div className="pt-2 border-t border-zinc-800 space-y-2.5">
                  <div className="text-[11px] font-semibold text-amber-300/90">Smart Rules</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">Year</label>
                      <input
                        type="number"
                        value={ruleYear}
                        onChange={(e) => setRuleYear(e.target.value)}
                        placeholder="e.g. 2024"
                        className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-100 focus:outline-none focus:border-amber-500/70"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">Min Size (MB)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={ruleMinSize}
                        onChange={(e) => setRuleMinSize(e.target.value)}
                        placeholder="e.g. 5"
                        className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-100 focus:outline-none focus:border-amber-500/70"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">Orientation</label>
                      <select
                        value={ruleOrientation}
                        onChange={(e) => setRuleOrientation(e.target.value as typeof ruleOrientation)}
                        className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70"
                      >
                        <option value="">Any</option>
                        <option value="portrait">Portrait</option>
                        <option value="landscape">Landscape</option>
                        <option value="square">Square</option>
                        <option value="panorama">Panorama</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">Location</label>
                      <select
                        value={ruleGps}
                        onChange={(e) => setRuleGps(e.target.value as typeof ruleGps)}
                        className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70"
                      >
                        <option value="any">Any</option>
                        <option value="yes">Has GPS</option>
                        <option value="no">No GPS</option>
                      </select>
                    </div>
                  </div>
                  {namedPeople.length > 0 && (
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">Person</label>
                      <select
                        value={rulePersonId}
                        onChange={(e) => setRulePersonId(e.target.value)}
                        className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70"
                      >
                        <option value="">Anyone</option>
                        {namedPeople.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name || 'Unnamed person'} ({p.photoCount})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Search Query (optional)</label>
                    <input
                      value={ruleQuery}
                      onChange={(e) => setRuleQuery(e.target.value)}
                      placeholder="e.g. camera:Sony folder:Trip"
                      className="w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-100 focus:outline-none focus:border-amber-500/70"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ruleStarred}
                      onChange={(e) => setRuleStarred(e.target.checked)}
                      className="accent-amber-500"
                    />
                    <span>Starred photos only</span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-semibold cursor-pointer"
              >
                Create Album
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
