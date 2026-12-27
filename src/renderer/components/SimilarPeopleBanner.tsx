import React, { useEffect, useMemo, useState } from 'react';
import { Cake, Check, GitMerge, User, X } from 'lucide-react';
import { PersonSummary, PhotoRecord, SimilarPersonSuggestion } from '../../shared/types';
import { calculateAgeAt, faceUrl } from '../utils';

interface SimilarPeopleBannerProps {
  person: PersonSummary;
  allPeople: PersonSummary[];
  personPhotos: PhotoRecord[];
  selectedAgeYear: number | null;
  onSelectAgeYear: (year: number | null) => void;
  onSetDob: (personId: string, dob: string | null) => Promise<void>;
  onMerge: (targetPersonId: string, sourcePersonId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SimilarPeopleBanner: React.FC<SimilarPeopleBannerProps> = ({
  person,
  allPeople,
  personPhotos,
  selectedAgeYear,
  onSelectAgeYear,
  onSetDob,
  onMerge,
  onNotify,
}) => {
  const [suggestions, setSuggestions] = useState<SimilarPersonSuggestion[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [editingDob, setEditingDob] = useState(false);
  const [dobDraft, setDobDraft] = useState(person.dob || '');

  useEffect(() => {
    setDobDraft(person.dob || '');
    setEditingDob(false);
  }, [person.id, person.dob]);

  const currentAge = useMemo(
    () => (person.dob ? calculateAgeAt(person.dob, Date.now()) : null),
    [person.dob]
  );

  const ageBuckets = useMemo(() => {
    if (!person.dob) return [];
    const counts = new Map<number, number>();
    for (const p of personPhotos) {
      const age = calculateAgeAt(person.dob, p.dateTaken);
      if (!age) continue;
      counts.set(age.years, (counts.get(age.years) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([years, count]) => ({ years, count }));
  }, [person.dob, personPhotos]);

  const loadSuggestions = async () => {
    if (!window.suvadu?.getSimilarPeople) return;
    try {
      const list = await window.suvadu.getSimilarPeople(person.id);
      setSuggestions(list);
    } catch {
      setSuggestions([]);
    }
  };

  useEffect(() => {
    void loadSuggestions();
  }, [person.id, person.faceCount]);

  const manualCandidates = useMemo(() => {
    const suggestedIds = new Set(suggestions.map((s) => s.person.id));
    return allPeople
      .filter((p) => p.id !== person.id && !p.isHidden && !suggestedIds.has(p.id))
      .sort((a, b) => b.photoCount - a.photoCount);
  }, [allPeople, person.id, suggestions]);

  const handleConfirmSame = async (source: PersonSummary) => {
    setBusyId(source.id);
    try {
      await onMerge(person.id, source.id);
      setSuggestions((prev) => prev.filter((s) => s.person.id !== source.id));
      onNotify(
        `Merged ${source.photoCount} photo${source.photoCount === 1 ? '' : 's'} into ${person.name || 'this person'}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (source: PersonSummary) => {
    setBusyId(source.id);
    try {
      await window.suvadu?.dismissSimilarPair?.(person.id, source.id);
      setSuggestions((prev) => prev.filter((s) => s.person.id !== source.id));
    } finally {
      setBusyId(null);
    }
  };

  const formattedDob = useMemo(() => {
    if (!person.dob) return '';
    const d = new Date(`${person.dob}T00:00:00`);
    return isNaN(d.getTime())
      ? person.dob
      : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }, [person.dob]);

  return (
    <section className="shrink-0 bg-zinc-900/50 border-b border-zinc-800/80 px-4 py-2.5 space-y-2">
      {/* Person header bar: DOB + Age + Manual Merge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {person.coverFaceId ? (
            <img
              src={faceUrl(person.coverFaceId)}
              alt=""
              className="w-6 h-6 rounded-full object-cover ring-1 ring-amber-400/60 shrink-0"
            />
          ) : (
            <div className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center shrink-0">
              <User className="w-3.5 h-3.5 text-zinc-500" />
            </div>
          )}

          {/* DOB / Exact Age control */}
          {editingDob ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onSetDob(person.id, dobDraft || null);
                setEditingDob(false);
              }}
              className="flex items-center gap-1.5"
            >
              <Cake className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <input
                type="date"
                value={dobDraft}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDobDraft(e.target.value)}
                className="h-6 px-1.5 rounded bg-zinc-950 border border-amber-500/60 text-[11px] text-zinc-100 focus:outline-none"
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[10px] font-semibold cursor-pointer"
              >
                Save
              </button>
              {person.dob && (
                <button
                  type="button"
                  onClick={() => {
                    void onSetDob(person.id, null);
                    onSelectAgeYear(null);
                    setEditingDob(false);
                  }}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 text-[10px] cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingDob(false)}
                className="p-0.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <button
              onClick={() => setEditingDob(true)}
              title={person.dob ? 'Edit date of birth' : 'Add date of birth to see exact age in every photo'}
              className="h-6 px-2 rounded-md bg-zinc-950/70 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 hover:text-amber-300 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Cake className="w-3 h-3 text-amber-400/90" />
              <span>
                {person.dob
                  ? `Born ${formattedDob}${currentAge ? ` • ${currentAge.label}` : ''}`
                  : 'Add Date of Birth'}
              </span>
            </button>
          )}

          {suggestions.length > 0 && (
            <span className="text-[11px] text-zinc-400 truncate">
              • Same person? ({suggestions.length} suggested)
            </span>
          )}
        </div>

        {manualCandidates.length > 0 && (
          <button
            onClick={() => setShowManual((v) => !v)}
            className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <GitMerge className="w-3 h-3 text-amber-400" />
            <span>{showManual ? 'Hide Manual Merge' : 'Merge Another…'}</span>
          </button>
        )}
      </div>

      {/* Age timeline filter chips when DOB is set */}
      {ageBuckets.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            onClick={() => onSelectAgeYear(null)}
            className={`px-2 py-0.5 rounded-full text-[10px] font-medium border whitespace-nowrap cursor-pointer ${
              selectedAgeYear === null
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            All ages
          </button>
          {ageBuckets.map((b) => (
            <button
              key={b.years}
              onClick={() => onSelectAgeYear(selectedAgeYear === b.years ? null : b.years)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-medium border whitespace-nowrap cursor-pointer tabular-nums ${
                selectedAgeYear === b.years
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {b.years === 0 ? 'Under 1' : `Age ${b.years}`} ({b.count})
            </button>
          ))}
        </div>
      )}

      {/* Auto-suggested similar face clusters */}
      {suggestions.length > 0 && (
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
          {suggestions.map(({ person: cand, matchPct }) => {
            const isBusy = busyId === cand.id;
            return (
              <div
                key={cand.id}
                className="shrink-0 flex items-center gap-2.5 rounded-xl bg-zinc-950/90 border border-zinc-800 hover:border-zinc-700 p-2 pr-2.5"
              >
                <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 ring-1 ring-zinc-700 shrink-0">
                  {cand.coverFaceId ? (
                    <img
                      src={faceUrl(cand.coverFaceId)}
                      alt={cand.name || 'Unnamed'}
                      decoding="async"
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-500">
                      <User className="w-5 h-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-medium text-zinc-100 truncate max-w-[110px]">
                    {cand.name || 'Unnamed'}
                  </div>
                  <div className="text-[10px] text-zinc-400 tabular-nums">
                    {cand.photoCount} {cand.photoCount === 1 ? 'photo' : 'photos'} •{' '}
                    <span className="text-amber-300">{matchPct}%</span>
                  </div>
                  <div className="flex items-center gap-1 pt-0.5">
                    <button
                      disabled={isBusy}
                      onClick={() => void handleConfirmSame(cand)}
                      title="Same person — merge photos"
                      className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3 stroke-[2.5]" />
                      <span>Same</span>
                    </button>
                    <button
                      disabled={isBusy}
                      onClick={() => void handleDismiss(cand)}
                      title="Different person — don't ask again"
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-300 text-[10px] flex items-center gap-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>No</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual picker to merge ANY other person */}
      {showManual && manualCandidates.length > 0 && (
        <div className="mt-2 pt-2 border-t border-zinc-800/80 flex items-center gap-2 overflow-x-auto pb-1">
          {manualCandidates.slice(0, 30).map((cand) => (
            <button
              key={cand.id}
              disabled={busyId === cand.id}
              onClick={() => void handleConfirmSame(cand)}
              title={`Merge ${cand.name || 'Unnamed'} (${cand.photoCount} photos) into ${person.name || 'this person'}`}
              className="shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-full bg-zinc-950 hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/50 text-[11px] text-zinc-300 hover:text-amber-200 cursor-pointer transition-colors"
            >
              {cand.coverFaceId ? (
                <img
                  src={faceUrl(cand.coverFaceId)}
                  alt=""
                  className="w-5 h-5 rounded-full object-cover"
                />
              ) : (
                <User className="w-4 h-4 text-zinc-500" />
              )}
              <span className="truncate max-w-[90px]">{cand.name || 'Unnamed'}</span>
              <span className="text-[10px] text-zinc-500 tabular-nums">{cand.photoCount}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
