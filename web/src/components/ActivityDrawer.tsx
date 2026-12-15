import { useMemo, useState } from 'react';
import { History, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { ActivityEvent } from '../types';
import {
  formatActivitySource,
  formatDateTime,
  formatRelativeTime,
  formatTime,
} from '../utils/format';

export function ActivityDrawer({
  title,
  events,
  onJumpTo,
  onClose,
}: {
  title: string;
  events: ActivityEvent[];
  onJumpTo: (sec: number) => void;
  onClose: () => void;
}) {
  const [startsOnly, setStartsOnly] = useState(true);

  const visible = useMemo(() => {
    const filtered = startsOnly
      ? events.filter((e) => e.event_type === 'play_start')
      : events;
    return filtered;
  }, [events, startsOnly]);

  return (
    <div className="fixed right-4 bottom-24 z-40 flex h-[60vh] w-[min(28rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white/95 shadow-2xl backdrop-blur dark:border-zinc-700/80 dark:bg-zinc-950/95">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-200">
            <History className="h-3.5 w-3.5 text-violet-500" />
            Playback Activity
          </div>
          <div className="truncate text-[11px] text-zinc-500">{title}</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setStartsOnly((v) => !v)}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
              startsOnly
                ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
            title="Toggle showing only playback start markers or both starts and stops"
          >
            {startsOnly ? 'Starts only' : 'All'}
          </button>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
            aria-label="Close activity drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-xs text-zinc-500">
            <History className="mb-2 h-6 w-6 opacity-40" />
            <p>No playback markers recorded for this episode yet.</p>
          </div>
        ) : (
          <div className="space-y-1">
            {visible.map((ev) => {
              const isStart = ev.event_type === 'play_start';
              return (
                <button
                  key={ev.id}
                  onClick={() => onJumpTo(ev.position_sec)}
                  className="group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-zinc-100 dark:hover:bg-zinc-800/70"
                  title={`Jump back to ${formatTime(ev.position_sec)}`}
                >
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      isStart
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-zinc-200/70 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {isStart ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {isStart ? 'Started' : 'Stopped'} at {formatTime(ev.position_sec)}
                      </span>
                      <span className="text-[11px] text-zinc-400" title={formatDateTime(ev.occurred_at)}>
                        {formatRelativeTime(ev.occurred_at)}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      {formatActivitySource(ev.device_name, ev.platform, ev.source)} · {formatDateTime(ev.occurred_at)}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-violet-500/10 px-2 py-1 text-[11px] font-medium text-violet-600 opacity-0 transition group-hover:opacity-100 dark:text-violet-300">
                    <RotateCcw className="h-3 w-3" />
                    Jump
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
