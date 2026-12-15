import { useMemo, useState } from 'react';
import { History, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';
import { usePlayer } from '../player/PlayerContext';
import type { ActivityEvent, Episode, Podcast } from '../types';
import {
  formatActivitySource,
  formatDateTime,
  formatRelativeTime,
  formatTime,
} from '../utils/format';

export function ActivityPage({
  events,
  episodesById,
  podcastsById,
  retentionDays,
  onClearActivity,
}: {
  events: ActivityEvent[];
  episodesById: Record<string, Episode>;
  podcastsById: Record<string, Podcast>;
  retentionDays: number;
  onClearActivity: () => void;
}) {
  const { playEpisode } = usePlayer();
  const [startsOnly, setStartsOnly] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const visible = useMemo(() => {
    return startsOnly
      ? events.filter((e) => e.event_type === 'play_start')
      : events;
  }, [events, startsOnly]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-white">
            <History className="h-6 w-6 text-violet-500" />
            Playback Activity
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Jump back to where playback started on any device. Automatically deleted after {retentionDays}{' '}
            {retentionDays === 1 ? 'day' : 'days'}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
            <button
              onClick={() => setStartsOnly(true)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                startsOnly
                  ? 'bg-violet-600 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              }`}
            >
              Starts only
            </button>
            <button
              onClick={() => setStartsOnly(false)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                !startsOnly
                  ? 'bg-violet-600 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white'
              }`}
            >
              Start &amp; Stop
            </button>
          </div>

          {events.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    onClearActivity();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                >
                  Confirm clear
                </button>
                <button
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:border-red-300 hover:text-red-600 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-red-800 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
          <History className="mx-auto mb-3 h-8 w-8 opacity-40" />
          <p className="font-medium text-zinc-700 dark:text-zinc-300">No playback activity yet</p>
          <p className="mt-1 text-xs">
            Every time you start or stop an episode on web or Android, a marker will appear here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60">
          {visible.map((ev) => {
            const ep = episodesById[ev.episode_id];
            const pod = ep ? podcastsById[ep.podcast_id] : ev.podcast_id ? podcastsById[ev.podcast_id] : undefined;
            const epTitle = ep?.title || ev.episode_title || 'Unknown episode';
            const podTitle = pod?.title || ev.podcast_title || '';
            const isStart = ev.event_type === 'play_start';
            const canJump = Boolean(ep);

            return (
              <div
                key={ev.id}
                className="flex items-center gap-3 px-4 py-3 transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    isStart
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-zinc-200/70 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {isStart ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4" />}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {epTitle}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {podTitle && <span className="truncate">{podTitle}</span>}
                    {podTitle && <span>·</span>}
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {isStart ? 'Started' : 'Stopped'} at {formatTime(ev.position_sec)}
                    </span>
                    <span>·</span>
                    <span>{formatActivitySource(ev.device_name, ev.platform, ev.source)}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    {formatDateTime(ev.occurred_at)} ({formatRelativeTime(ev.occurred_at)})
                  </div>
                </div>

                {canJump && ep ? (
                  <button
                    onClick={() => void playEpisode(ep, pod ?? null, ev.position_sec)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-violet-500"
                    title={`Play ${epTitle} from ${formatTime(ev.position_sec)}`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Jump to {formatTime(ev.position_sec)}
                  </button>
                ) : (
                  <span className="shrink-0 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] text-zinc-400 dark:border-zinc-800">
                    Episode unavailable
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
