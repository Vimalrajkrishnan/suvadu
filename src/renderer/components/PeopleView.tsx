import React, { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  GitMerge,
  Pencil,
  RotateCcw,
  ScanFace,
  Search,
  User,
  Users,
  X,
} from 'lucide-react';
import { FaceScanProgress, PersonSummary } from '../../shared/types';
import { faceUrl } from '../utils';

interface PeopleViewProps {
  people: PersonSummary[];
  totalPhotos: number;
  scannedPhotosCount: number;
  totalFaces: number;
  scanProgress: FaceScanProgress | null;
  onStartScan: (rescanAll: boolean) => void;
  onCancelScan: () => void;
  onResetFaces: () => void;
  onSelectPerson: (personId: string) => void;
  onRenamePerson: (personId: string, name: string) => void;
  onMergePeople: (targetPersonId: string, sourcePersonId: string) => void;
  onSetHidden: (personId: string, hidden: boolean) => void;
}

type PeopleTab = 'all' | 'named' | 'unnamed' | 'hidden';

export const PeopleView: React.FC<PeopleViewProps> = ({
  people,
  totalPhotos,
  scannedPhotosCount,
  totalFaces,
  scanProgress,
  onStartScan,
  onCancelScan,
  onResetFaces,
  onSelectPerson,
  onRenamePerson,
  onMergePeople,
  onSetHidden,
}) => {
  const [tab, setTab] = useState<PeopleTab>('all');
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [mergeSource, setMergeSource] = useState<PersonSummary | null>(null);

  const isScanning = Boolean(scanProgress?.isScanning);
  const unscannedCount = Math.max(0, totalPhotos - scannedPhotosCount);

  const counts = useMemo(() => {
    let named = 0;
    let unnamed = 0;
    let hidden = 0;
    for (const p of people) {
      if (p.isHidden) hidden++;
      else if (p.name) named++;
      else unnamed++;
    }
    return { all: named + unnamed, named, unnamed, hidden };
  }, [people]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter((p) => {
      if (tab === 'hidden' ? !p.isHidden : p.isHidden) return false;
      if (tab === 'named' && !p.name) return false;
      if (tab === 'unnamed' && p.name) return false;
      if (q && !(p.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [people, tab, query]);

  const startEdit = (person: PersonSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(person.id);
    setNameDraft(person.name);
  };

  const commitEdit = (personId: string) => {
    onRenamePerson(personId, nameDraft.trim());
    setEditingId(null);
  };

  const pct =
    scanProgress && scanProgress.total > 0
      ? Math.min(100, Math.round((scanProgress.processed / scanProgress.total) * 100))
      : 0;

  return (
    <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden">
      {/* Header toolbar */}
      <div className="shrink-0 bg-zinc-900/40 border-b border-zinc-800/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-400" />
            <h1 className="text-[14px] font-semibold text-zinc-100">People</h1>
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {counts.all} {counts.all === 1 ? 'person' : 'people'} • {totalFaces} faces •{' '}
              {scannedPhotosCount}/{totalPhotos} scanned
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            100% offline face detection &amp; clustering. Click any face to view their photos.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-44">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter people…"
              className="w-full h-7 pl-8 pr-6 rounded-md bg-zinc-950/70 border border-zinc-800 text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500/70"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {isScanning ? (
            <button
              onClick={onCancelScan}
              className="h-7 px-3 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-amber-400" />
              <span>Stop</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => onStartScan(unscannedCount === 0)}
                disabled={totalPhotos === 0}
                className="h-7 px-3 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ScanFace className="w-3.5 h-3.5" />
                <span>
                  {scannedPhotosCount === 0
                    ? 'Scan Faces'
                    : unscannedCount > 0
                    ? `Scan New (${unscannedCount})`
                    : 'Rescan All'}
                </span>
              </button>
              {totalFaces > 0 && (
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        'Clear all detected faces and people labels? Your photo files will not be touched.'
                      )
                    ) {
                      onResetFaces();
                    }
                  }}
                  title="Clear face index and rescan fresh"
                  className="h-7 w-7 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Live scan progress strip */}
      {isScanning && scanProgress && (
        <div className="shrink-0 bg-amber-500/10 border-b border-amber-500/20 px-5 py-2 flex items-center gap-3 text-[11px]">
          <ScanFace className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
          <span className="text-zinc-200 truncate max-w-[260px]">
            {scanProgress.currentFile || 'Loading offline face models…'}
          </span>
          <span className="text-amber-300 tabular-nums shrink-0">
            {scanProgress.processed}/{scanProgress.total}
          </span>
          <span className="text-zinc-400 tabular-nums shrink-0">
            • {scanProgress.facesFound} faces found
          </span>
          <div className="flex-1 max-w-xs h-1.5 rounded-full bg-zinc-800 overflow-hidden ml-auto">
            <div
              className="h-full bg-amber-500 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      {people.length > 0 && (
        <div className="shrink-0 px-5 pt-3 flex items-center gap-1 border-b border-zinc-900">
          {([
            ['all', `All (${counts.all})`],
            ['named', `Named (${counts.named})`],
            ['unnamed', `Unnamed (${counts.unnamed})`],
            ['hidden', `Hidden (${counts.hidden})`],
          ] as [PeopleTab, string][]).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                tab === id
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Merge mode banner */}
      {mergeSource && (
        <div className="shrink-0 bg-sky-500/10 border-b border-sky-500/30 px-5 py-2 flex items-center justify-between text-[12px]">
          <div className="flex items-center gap-2 text-sky-200">
            <GitMerge className="w-4 h-4 text-sky-400" />
            <span>
              Click another person to merge{' '}
              <strong className="text-white">{mergeSource.name || 'Unnamed person'}</strong>{' '}
              into them.
            </span>
          </div>
          <button
            onClick={() => setMergeSource(null)}
            className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <ScanFace className="w-7 h-7 text-amber-400/90" />
            </div>
            <h2 className="text-base font-semibold text-zinc-100 mb-1.5">
              {people.length === 0 ? 'No faces scanned yet' : 'No matching people'}
            </h2>
            <p className="text-[12px] text-zinc-400 max-w-sm mb-5 leading-relaxed">
              {people.length === 0
                ? 'Run an offline scan to detect faces and automatically group the same person across your library. Models are bundled locally — nothing ever leaves your PC.'
                : 'Try switching tabs or clearing your filter.'}
            </p>
            {people.length === 0 && totalPhotos > 0 && !isScanning && (
              <button
                onClick={() => onStartScan(false)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[12px] font-semibold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <ScanFace className="w-4 h-4" />
                <span>Scan Library for Faces</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-4">
            {filtered.map((person) => {
              const isMergeSource = mergeSource?.id === person.id;
              const isEditing = editingId === person.id;

              return (
                <div
                  key={person.id}
                  onClick={() => {
                    if (mergeSource) {
                      if (mergeSource.id !== person.id) {
                        onMergePeople(person.id, mergeSource.id);
                      }
                      setMergeSource(null);
                    } else if (!isEditing) {
                      onSelectPerson(person.id);
                    }
                  }}
                  className={`group rounded-xl p-3 flex flex-col items-center gap-2.5 bg-zinc-900/60 border transition-all cursor-pointer ${
                    isMergeSource
                      ? 'border-sky-400 ring-2 ring-sky-400/40'
                      : mergeSource
                      ? 'border-zinc-700 hover:border-sky-400'
                      : 'border-zinc-800/80 hover:border-amber-500/50 hover:bg-zinc-900'
                  }`}
                >
                  {/* Circular face avatar */}
                  <div className="relative w-24 h-24 rounded-full overflow-hidden bg-zinc-800 ring-2 ring-zinc-700/70 group-hover:ring-amber-400/60 transition-all">
                    {person.coverFaceId ? (
                      <img
                        src={faceUrl(person.coverFaceId)}
                        alt={person.name || 'Unnamed person'}
                        decoding="async"
                        draggable={false}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-500">
                        <User className="w-9 h-9" />
                      </div>
                    )}

                    {/* Quick hover actions */}
                    {!mergeSource && (
                      <div className="absolute inset-x-0 bottom-0 bg-zinc-950/75 py-1 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={(e) => startEdit(person, e)}
                          title="Rename"
                          className="p-1 rounded hover:bg-zinc-800 text-zinc-200 hover:text-amber-400 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMergeSource(person);
                          }}
                          title="Merge with another person"
                          className="p-1 rounded hover:bg-zinc-800 text-zinc-200 hover:text-sky-400 cursor-pointer"
                        >
                          <GitMerge className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSetHidden(person.id, !person.isHidden);
                          }}
                          title={person.isHidden ? 'Unhide person' : 'Hide person'}
                          className="p-1 rounded hover:bg-zinc-800 text-zinc-200 hover:text-zinc-100 cursor-pointer"
                        >
                          {person.isHidden ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Name / Inline rename */}
                  <div className="w-full text-center min-w-0">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          commitEdit(person.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          onBlur={() => commitEdit(person.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingId(null);
                            }
                          }}
                          placeholder="Enter name…"
                          className="w-full h-6 px-2 rounded bg-zinc-950 border border-amber-500/70 text-[11px] text-zinc-100 text-center focus:outline-none"
                        />
                        <button
                          type="submit"
                          onMouseDown={(e) => e.preventDefault()}
                          className="p-1 rounded bg-amber-500 text-zinc-950 cursor-pointer shrink-0"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <button
                        onClick={(e) => {
                          if (!person.name) {
                            startEdit(person, e);
                          }
                        }}
                        className={`text-[12px] font-medium truncate max-w-full ${
                          person.name
                            ? 'text-zinc-100'
                            : 'text-amber-400/90 hover:text-amber-300'
                        }`}
                      >
                        {person.name || 'Add name'}
                      </button>
                    )}

                    <div className="text-[10px] text-zinc-500 tabular-nums mt-0.5">
                      {person.photoCount} {person.photoCount === 1 ? 'photo' : 'photos'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
