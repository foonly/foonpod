import { Plus, Radio, RefreshCw } from 'lucide-react';
import type { Podcast } from '../types';

export function LibraryPage({
  podcasts,
  syncing,
  onSelectPodcast,
  onGoDiscover,
  onSyncNow,
}: {
  podcasts: Podcast[];
  syncing: boolean;
  onSelectPodcast: (p: Podcast) => void;
  onGoDiscover: () => void;
  onSyncNow: () => void;
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">Library</h2>
          <p className="text-sm text-zinc-400">
            {podcasts.length} subscribed {podcasts.length === 1 ? 'podcast' : 'podcasts'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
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
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
          <Radio className="mb-3 h-10 w-10 text-zinc-600" />
          <h3 className="text-base font-medium text-zinc-200">No podcasts yet</h3>
          <p className="mt-1 max-w-sm text-sm text-zinc-500">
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
              className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3 text-left transition hover:border-indigo-500/50 hover:bg-zinc-900"
            >
              <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-lg bg-zinc-800">
                {podcast.image_url ? (
                  <img
                    src={podcast.image_url}
                    alt={podcast.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Radio className="h-8 w-8" />
                  </div>
                )}
                {(podcast.unplayed_count ?? 0) > 0 && (
                  <span className="absolute top-2 right-2 rounded-full bg-indigo-600/90 px-2 py-0.5 text-[11px] font-semibold text-white shadow">
                    {podcast.unplayed_count}
                  </span>
                )}
              </div>
              <div className="line-clamp-2 text-sm font-medium text-zinc-100">{podcast.title}</div>
              <div className="mt-0.5 truncate text-xs text-zinc-500">{podcast.author || 'Unknown'}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
