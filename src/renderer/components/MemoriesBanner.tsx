import React, { useMemo, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { PhotoRecord } from '../../shared/types';
import { thumbUrl } from '../utils';

interface MemoriesBannerProps {
  photos: PhotoRecord[];
  onOpenMemory: (photoId: string, groupPhotos: PhotoRecord[]) => void;
}

interface MemoryGroup {
  year: number;
  yearsAgo: number;
  isExactDay: boolean;
  photos: PhotoRecord[];
}

export const MemoriesBanner: React.FC<MemoriesBannerProps> = ({
  photos,
  onOpenMemory,
}) => {
  const [dismissed, setDismissed] = useState(false);

  const { groups, exactMatch } = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curDay = now.getDate();

    const exactByYear = new Map<number, PhotoRecord[]>();
    const nearByYear = new Map<number, PhotoRecord[]>();

    for (const p of photos) {
      if (!p.dateTaken) continue;
      const d = new Date(p.dateTaken);
      if (isNaN(d.getTime())) continue;
      const y = d.getFullYear();
      if (y >= curYear) continue;

      if (d.getMonth() === curMonth && d.getDate() === curDay) {
        let list = exactByYear.get(y);
        if (!list) {
          list = [];
          exactByYear.set(y, list);
        }
        list.push(p);
      } else {
        // Fallback within ±2 days (ignoring year)
        const normalized = new Date(curYear, d.getMonth(), d.getDate());
        const diffDays = Math.abs(
          Math.round((normalized.getTime() - new Date(curYear, curMonth, curDay).getTime()) / 86400000)
        );
        if (diffDays <= 2) {
          let list = nearByYear.get(y);
          if (!list) {
            list = [];
            nearByYear.set(y, list);
          }
          list.push(p);
        }
      }
    }

    const useExact = exactByYear.size > 0;
    const source = useExact ? exactByYear : nearByYear;

    const result: MemoryGroup[] = Array.from(source.entries())
      .map(([year, list]) => ({
        year,
        yearsAgo: curYear - year,
        isExactDay: useExact,
        photos: list.sort((a, b) => b.dateTaken - a.dateTaken),
      }))
      .sort((a, b) => b.year - a.year)
      .slice(0, 6);

    return { groups: result, exactMatch: useExact };
  }, [photos]);

  if (dismissed || groups.length === 0) return null;

  return (
    <section className="shrink-0 px-5 pt-3 pb-2 bg-zinc-950 border-b border-zinc-900">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300/90 uppercase tracking-wider">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{exactMatch ? 'On This Day' : 'Around This Day'}</span>
        </div>
        <button
          onClick={() => setDismissed(true)}
          title="Hide memories for this session"
          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-500 hover:text-zinc-300 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
        {groups.map((grp) => {
          const cover = grp.photos[0];
          const label =
            grp.yearsAgo === 1 ? '1 year ago' : `${grp.yearsAgo} years ago`;
          return (
            <button
              key={grp.year}
              onClick={() => onOpenMemory(cover.id, grp.photos)}
              className="group relative w-40 h-24 shrink-0 rounded-xl overflow-hidden bg-zinc-900 ring-1 ring-zinc-800 hover:ring-amber-400/70 transition-all text-left cursor-pointer"
            >
              <img
                src={thumbUrl(cover.id)}
                alt={label}
                decoding="async"
                draggable={false}
                style={
                  cover.rotation ? { transform: `rotate(${cover.rotation}deg)` } : undefined
                }
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent flex flex-col justify-end p-2.5">
                <span className="text-[12px] font-semibold text-zinc-100 leading-tight">
                  {label}
                </span>
                <span className="text-[10px] text-zinc-400 tabular-nums">
                  {grp.year} • {grp.photos.length}{' '}
                  {grp.photos.length === 1 ? 'photo' : 'photos'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
