import { Clock, ListMusic } from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { Episode, Podcast } from '../types';
import { EpisodeRow } from '../components/EpisodeRow';
import { usePlayer } from '../player/PlayerContext';

export function QueuePage({
  client,
  queueIds,
  episodesById,
  podcastsById,
  downloadedIds,
  downloadProgress,
  detectStatusByEp,
  onUpdateQueue,
  onAddToQueue,
  onOpenPodcast,
  onDownload,
  onRemoveDownload,
  onTogglePlayed,
  onAddAdSegment,
  onDeleteSegment,
  onDetectAds,
  onRefreshEpisode,
}: {
  client: FoonpodClient;
  queueIds: string[];
  episodesById: Record<string, Episode>;
  podcastsById: Record<string, Podcast>;
  downloadedIds: Set<string>;
  downloadProgress: Record<string, number>;
  detectStatusByEp: Record<string, string>;
  onUpdateQueue: (ids: string[]) => void;
  onAddToQueue: (epId: string) => void;
  onOpenPodcast: (podcast: Podcast) => void;
  onDownload: (ep: Episode) => void;
  onRemoveDownload: (epId: string) => void;
  onTogglePlayed: (ep: Episode) => void;
  onAddAdSegment: (
    ep: Episode,
    startSec: number,
    endSec: number,
    category: string,
    label: string,
  ) => Promise<void>;
  onDeleteSegment: (epId: string, segmentId: string) => Promise<void>;
  onDetectAds: (ep: Episode, force?: boolean) => void;
  onRefreshEpisode: (ep: Episode) => Promise<void>;
}) {
  const { currentEpisode } = usePlayer();

  const queueSet = new Set(queueIds);
  const queueItems = queueIds.map((id) => episodesById[id]).filter(Boolean);

  // Episodes started & not finished (plus active player episode if not already in queue)
  const inProgressItems = Object.values(episodesById)
    .filter((ep) => {
      if (queueSet.has(ep.id)) return false;
      if (currentEpisode?.id === ep.id) return true;
      const ps = ep.playback_state;
      return Boolean(ps && !ps.played && ps.position_sec > 5);
    })
    .sort((a, b) => {
      if (currentEpisode?.id === a.id) return -1;
      if (currentEpisode?.id === b.id) return 1;
      return (b.playback_state?.updated_at ?? '').localeCompare(
        a.playback_state?.updated_at ?? '',
      );
    });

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
    <div className="space-y-8">
      {/* Up Next Queue */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">
              Up Next
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Synced playback queue across your devices
            </p>
          </div>
          {queueItems.length > 0 && (
            <button
              type="button"
              onClick={() => onUpdateQueue([])}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500"
            >
              Clear Queue
            </button>
          )}
        </div>

        {queueItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/70 px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <ListMusic className="mb-3 h-9 w-9 text-zinc-400 dark:text-zinc-600" />
            <h3 className="text-sm font-medium text-zinc-900 dark:text-zinc-200">
              Your queue is empty
            </h3>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-500">
              Add episodes from any podcast or from Continue Listening below.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900/50 dark:shadow-none">
            {queueItems.map((ep, idx) => (
              <EpisodeRow
                key={ep.id}
                client={client}
                episode={ep}
                podcast={podcastsById[ep.podcast_id] ?? null}
                showPodcastInfo
                isDownloaded={downloadedIds.has(ep.id)}
                downloadPct={downloadProgress[ep.id]}
                inQueue
                detectStatus={detectStatusByEp[ep.id]}
                queueControls={{
                  canMoveUp: idx > 0,
                  canMoveDown: idx < queueItems.length - 1,
                  onMoveUp: () => move(idx, -1),
                  onMoveDown: () => move(idx, 1),
                  onRemove: () => remove(ep.id),
                }}
                onOpenPodcast={onOpenPodcast}
                onDownload={onDownload}
                onRemoveDownload={onRemoveDownload}
                onTogglePlayed={onTogglePlayed}
                onAddAdSegment={onAddAdSegment}
                onDeleteSegment={onDeleteSegment}
                onDetectAds={onDetectAds}
                onRefreshEpisode={onRefreshEpisode}
              />
            ))}
          </div>
        )}
      </section>

      {/* Continue Listening (In Progress) */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <div>
            <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-white">
              Continue Listening
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Started episodes not yet finished ({inProgressItems.length})
            </p>
          </div>
        </div>

        {inProgressItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white/60 px-5 py-8 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/30">
            No other episodes in progress right now.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900/40 dark:shadow-none">
            {inProgressItems.map((ep) => (
              <EpisodeRow
                key={ep.id}
                client={client}
                episode={ep}
                podcast={podcastsById[ep.podcast_id] ?? null}
                showPodcastInfo
                isDownloaded={downloadedIds.has(ep.id)}
                downloadPct={downloadProgress[ep.id]}
                inQueue={false}
                detectStatus={detectStatusByEp[ep.id]}
                onOpenPodcast={onOpenPodcast}
                onDownload={onDownload}
                onRemoveDownload={onRemoveDownload}
                onTogglePlayed={onTogglePlayed}
                onAddToQueue={onAddToQueue}
                onAddAdSegment={onAddAdSegment}
                onDeleteSegment={onDeleteSegment}
                onDetectAds={onDetectAds}
                onRefreshEpisode={onRefreshEpisode}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
