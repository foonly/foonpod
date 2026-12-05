import { ArrowDown, ArrowUp, ListMusic, Play, Trash2 } from 'lucide-react';
import type { Episode, Podcast } from '../types';
import { formatTime } from '../utils/format';
import { usePlayer } from '../player/PlayerContext';

export function QueuePage({
  queueIds,
  episodesById,
  podcastsById,
  onUpdateQueue,
}: {
  queueIds: string[];
  episodesById: Record<string, Episode>;
  podcastsById: Record<string, Podcast>;
  onUpdateQueue: (ids: string[]) => void;
}) {
  const { playEpisode } = usePlayer();

  const items = queueIds.map((id) => episodesById[id]).filter(Boolean);

  function move(index: number, dir: -1 | 1) {
    const next = [...queueIds];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onUpdateQueue(next);
  }

  function remove(id: string) {
    onUpdateQueue(queueIds.filter((q) => q !== id));
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">Up Next</h2>
          <p className="text-sm text-zinc-400">Synced playback queue across your devices</p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => onUpdateQueue([])}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
          >
            Clear Queue
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
          <ListMusic className="mb-3 h-10 w-10 text-zinc-600" />
          <h3 className="text-base font-medium text-zinc-200">Your queue is empty</h3>
          <p className="mt-1 text-sm text-zinc-500">
            Add episodes from any podcast to build a synced Up Next playlist.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50">
          {items.map((ep, idx) => {
            const pod = podcastsById[ep.podcast_id];
            return (
              <div key={ep.id} className="flex items-center gap-3 p-3.5 hover:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => void playEpisode(ep, pod ?? null)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-200 hover:bg-indigo-600 hover:text-white"
                >
                  <Play className="ml-0.5 h-4 w-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-zinc-100">{ep.title}</div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span className="truncate">{pod?.title || 'Podcast'}</span>
                    {ep.duration_sec > 0 && <span>· {formatTime(ep.duration_sec)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => move(idx, 1)}
                    className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(ep.id)}
                    className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
