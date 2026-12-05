import { useState } from 'react';
import { ArrowLeft, RefreshCw, Trash2 } from 'lucide-react';
import type { Episode, Podcast } from '../types';
import { stripHtml } from '../utils/format';
import { EpisodeRow } from '../components/EpisodeRow';

export function PodcastDetailPage({
  podcast,
  episodes,
  downloadedIds,
  downloadProgress,
  queueIds,
  refreshing,
  onBack,
  onRefresh,
  onUnsubscribe,
  onDownload,
  onRemoveDownload,
  onTogglePlayed,
  onAddToQueue,
  onAddAdSegment,
  onDeleteSegment,
  onDetectAds,
  detectStatusByEp,
}: {
  podcast: Podcast;
  episodes: Episode[];
  downloadedIds: Set<string>;
  downloadProgress: Record<string, number>;
  queueIds: string[];
  refreshing: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onUnsubscribe: () => void;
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
  detectStatusByEp: Record<string, string>;
}) {
  const [filter, setFilter] = useState<'all' | 'unplayed' | 'downloaded'>('all');

  const filtered = episodes.filter((ep) => {
    if (filter === 'unplayed') return !ep.playback_state?.played;
    if (filter === 'downloaded') return downloadedIds.has(ep.id);
    return true;
  });

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Library
      </button>

      {/* Podcast Header */}
      <div className="flex flex-col gap-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 sm:flex-row">
        {podcast.image_url && (
          <img
            src={podcast.image_url}
            alt={podcast.title}
            className="h-32 w-32 shrink-0 rounded-xl bg-zinc-800 object-cover shadow-lg"
          />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="text-2xl font-semibold text-white">{podcast.title}</h2>
          <p className="text-sm text-indigo-300">{podcast.author}</p>
          <p className="line-clamp-3 text-xs leading-relaxed text-zinc-400">
            {stripHtml(podcast.description)}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Feed
            </button>
            <button
              type="button"
              onClick={onUnsubscribe}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Unsubscribe
            </button>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2">
        {(['all', 'unplayed', 'downloaded'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
              filter === tab
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            {tab}
          </button>
        ))}
        <span className="ml-auto text-xs text-zinc-500">{filtered.length} episodes</span>
      </div>

      {/* Episodes */}
      <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/40">
        {filtered.map((ep) => (
          <EpisodeRow
            key={ep.id}
            episode={ep}
            podcast={podcast}
            isDownloaded={downloadedIds.has(ep.id)}
            downloadPct={downloadProgress[ep.id]}
            inQueue={queueIds.includes(ep.id)}
            detectStatus={detectStatusByEp[ep.id]}
            onDownload={onDownload}
            onRemoveDownload={onRemoveDownload}
            onTogglePlayed={onTogglePlayed}
            onAddToQueue={onAddToQueue}
            onAddAdSegment={onAddAdSegment}
            onDeleteSegment={onDeleteSegment}
            onDetectAds={onDetectAds}
          />
        ))}
      </div>
    </div>
  );
}
