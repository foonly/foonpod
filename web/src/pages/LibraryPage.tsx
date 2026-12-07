import { Clock, Plus, Radio, RefreshCw } from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { Episode, Podcast } from '../types';
import { matchesPodcastFilter } from '../utils/episodeFilter';
import { EpisodeRow } from '../components/EpisodeRow';

const RECENT_EPISODES_LIMIT = 8;

export function LibraryPage({
  client,
  podcasts,
  podcastsById,
  episodesById,
  queueIds,
  downloadedIds,
  downloadProgress,
  detectStatusByEp,
  syncing,
  onSelectPodcast,
  onGoDiscover,
  onSyncNow,
  onDownload,
  onRemoveDownload,
  onTogglePlayed,
  onAddToQueue,
  onAddAdSegment,
  onDeleteSegment,
  onDetectAds,
  onRefreshEpisode,
}: {
  client: FoonpodClient;
  podcasts: Podcast[];
  podcastsById: Record<string, Podcast>;
  episodesById: Record<string, Episode>;
  queueIds: string[];
  downloadedIds: Set<string>;
  downloadProgress: Record<string, number>;
  detectStatusByEp: Record<string, string>;
  syncing: boolean;
  onSelectPodcast: (p: Podcast) => void;
  onGoDiscover: () => void;
  onSyncNow: () => void;
  onDownload: (ep: Episode) => void;
  onRemoveDownload: (epId: string) => void;
  onTogglePlayed: (ep: Episode) => void;
  onAddToQueue: (epId: string) => void;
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
  const queueSet = new Set(queueIds);
  const recentEpisodes = Object.values(episodesById)
    .filter((ep) => {
      const pod = podcastsById[ep.podcast_id];
      return Boolean(pod) && matchesPodcastFilter(ep.title, pod);
    })
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .slice(0, RECENT_EPISODES_LIMIT);

  return (
    <div className="space-y-8">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">
              Library
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {podcasts.length} subscribed {podcasts.length === 1 ? 'podcast' : 'podcasts'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync
            </button>
            <button
              type="button"
              onClick={onGoDiscover}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Plus className="h-4 w-4" />
              Add Podcast
            </button>
          </div>
        </div>

        {podcasts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/70 px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <Radio className="mb-3 h-10 w-10 text-zinc-400 dark:text-zinc-600" />
            <h3 className="text-base font-medium text-zinc-900 dark:text-zinc-200">
              No podcasts yet
            </h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-600 dark:text-zinc-500">
              Search the directory, paste an RSS feed URL, or import an OPML file from another player.
            </p>
            <button
              type="button"
              onClick={onGoDiscover}
              className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Discover Podcasts
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {podcasts.map((podcast) => (
              <button
                key={podcast.id}
                type="button"
                onClick={() => onSelectPodcast(podcast)}
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white p-3 text-left shadow-2xs transition hover:border-indigo-500/50 hover:bg-zinc-50 dark:border-zinc-800/80 dark:bg-zinc-900/60 dark:shadow-none dark:hover:bg-zinc-900"
              >
                <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-lg bg-zinc-200 dark:bg-zinc-800">
                  {podcast.image_url ? (
                    <img
                      src={podcast.image_url}
                      alt={podcast.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-600">
                      <Radio className="h-8 w-8" />
                    </div>
                  )}
                  {(podcast.unplayed_count ?? 0) > 0 && (
                    <span className="absolute top-2 right-2 rounded-full bg-indigo-600/90 px-2 py-0.5 text-[11px] font-semibold text-white shadow">
                      {podcast.unplayed_count}
                    </span>
                  )}
                </div>
                <div className="line-clamp-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {podcast.title}
                </div>
                <div className="mt-0.5 truncate text-xs text-zinc-500">
                  {podcast.author || 'Unknown'}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {podcasts.length > 0 && recentEpisodes.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-white">
                Recent Episodes
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Latest {recentEpisodes.length} releases from your subscribed feeds
              </p>
            </div>
          </div>

          <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900/50 dark:shadow-none">
            {recentEpisodes.map((ep) => (
              <EpisodeRow
                key={ep.id}
                client={client}
                episode={ep}
                podcast={podcastsById[ep.podcast_id] ?? null}
                showPodcastInfo
                isDownloaded={downloadedIds.has(ep.id)}
                downloadPct={downloadProgress[ep.id]}
                inQueue={queueSet.has(ep.id)}
                detectStatus={detectStatusByEp[ep.id]}
                onOpenPodcast={onSelectPodcast}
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
        </section>
      )}
    </div>
  );
}
