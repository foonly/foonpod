import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { TranscriptUtterance } from '../types';
import { formatTime } from '../utils/format';

export function TranscriptDrawer({
  title,
  utterances,
  currentTime,
  onSeek,
  onClose,
}: {
  title: string;
  utterances: TranscriptUtterance[];
  currentTime: number;
  onSeek: (sec: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < utterances.length; i++) {
      if (currentTime >= utterances[i].start_sec && currentTime <= utterances[i].end_sec + 1.0) {
        idx = i;
        break;
      }
      if (currentTime >= utterances[i].start_sec) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [utterances, currentTime]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return utterances.map((u, idx) => ({ u, idx }));
    return utterances
      .map((u, idx) => ({ u, idx }))
      .filter(({ u }) => u.text.toLowerCase().includes(q));
  }, [utterances, query]);

  useEffect(() => {
    if (!query && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIndex, query]);

  return (
    <div className="fixed right-4 bottom-24 z-40 flex h-[60vh] w-[min(28rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white/95 shadow-2xl backdrop-blur dark:border-zinc-700/80 dark:bg-zinc-950/95">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-200">
            Transcript
          </div>
          <div className="truncate text-[11px] text-zinc-500">{title}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transcript..."
            className="w-full rounded-lg border border-zinc-300 bg-zinc-50 py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder-zinc-500"
          />
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">No matching lines</div>
        ) : (
          filtered.map(({ u, idx }) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${idx}-${u.start_sec}`}
                ref={isActive ? activeRef : null}
                type="button"
                onClick={() => onSeek(u.start_sec)}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                  isActive
                    ? 'bg-indigo-50 text-zinc-900 ring-1 ring-indigo-500/40 dark:bg-indigo-600/20 dark:text-zinc-100'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <span className="mt-0.5 shrink-0 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                  {formatTime(u.start_sec)}
                </span>
                <span className="leading-relaxed">{u.text}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
