import { useEffect, useState } from 'react';
import { ArrowLeft, Filter, RefreshCw, Trash2 } from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { Episode, Podcast } from '../types';
import { stripHtml } from '../utils/format';
import { hasPodcastFilter, matchesPodcastFilter } from '../utils/episodeFilter';
import { EpisodeRow } from '../components/EpisodeRow';

function SubscriptionFilterPanel({
  podcastId,
  initialInclude,
  initialExclude,
  filterActive,
  onSave,
}: {
  podcastId: string;
  initialInclude: string;
  initialExclude: string;
  filterActive: boolean;
  onSave: (includeFilter: string, excludeFilter: string) => Promise<void>;
}) {
  const [includeDraft, setIncludeDraft] = useState(initialInclude);
  const [excludeDraft, setExcludeDraft] = useState(initialExclude);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setIncludeDraft(initialInclude);
    setExcludeDraft(initialExclude);
  }, [podcastId, initialInclude, initialExclude]);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(includeDraft.trim(), excludeDraft.trim());
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setIncludeDraft('');
    setExcludeDraft('');
    setSaving(true);
    try {
      await onSave('', '');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-950/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-zinc-900 dark:text-zinc-200">
          Subscription Episode Filters
        </span>
        <span className="text-[11px] text-zinc-500">
          Comma-separated, case-insensitive title matches
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-zinc-600 dark:text-zinc-400">
            Only show episodes matching
          </span>
          <input
            type="text"
            value={includeDraft}
            onChange={(e) => setIncludeDraft(e.target.value)}
            placeholder="e.g. Full Episode, Q&A"
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder-zinc-500"
          />
        </label>
        <label className="space-y-1">
          <span className="block text-zinc-600 dark:text-zinc-400">Hide episodes matching</span>
          <input
            type="text"
            value={excludeDraft}
            onChange={(e) => setExcludeDraft(e.target.value)}
            placeholder="e.g. Trailer, Bonus, Rebroadcast"
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder-zinc-500"
          />
        </label>
      </div>
      <div className="flex items-center justify-end gap-2">
        {(filterActive || includeDraft || excludeDraft) && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleClear()}
            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500"
          >
            Clear
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Filter'}
        </button>
      </div>
    </div>
  );
}

export function PodcastDetailPage({
  client,
  podcast,
  episodes,
  downloadedIds,
  downloadProgress,
  queueIds,
  refreshing,
  onBack,
  onRefresh,
  onUnsubscribe,
  onUpdateFilters,
  onDownload,
  onRemoveDownload,
  onTogglePlayed,
  onAddToQueue,
  onAddAdSegment,
  onDeleteSegment,
  onDetectAds,
  onRefreshEpisode,
  detectStatusByEp,
}: {
  client: FoonpodClient;
  podcast: Podcast;
  episodes: Episode[];
  downloadedIds: Set<string>;
  downloadProgress: Record<string, number>;
  queueIds: string[];
  refreshing: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onUnsubscribe: () => void;
  onUpdateFilters: (includeFilter: string, excludeFilter: string) => Promise<void>;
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
  detectStatusByEp: Record<string, string>;
}) {
  const [filter, setFilter] = useState<'all' | 'unplayed' | 'downloaded'>('all');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);

  useEffect(() => {
    setShowHidden(false);
  }, [podcast.id, podcast.include_filter, podcast.exclude_filter]);

  const filterActive = hasPodcastFilter(podcast);
  const matchingSubscriptionFilter = episodes.filter((ep) =>
    matchesPodcastFilter(ep.title, podcast),
  );
  const hiddenCount = episodes.length - matchingSubscriptionFilter.length;
  const visiblePool = showHidden ? episodes : matchingSubscriptionFilter;

  const filtered = visiblePool.filter((ep) => {
    if (filter === 'unplayed') return !ep.playback_state?.played;
    if (filter === 'downloaded') return downloadedIds.has(ep.id);
    return true;
  });

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Library
      </button>

      {/* Podcast Header */}
      <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="flex flex-col gap-5 sm:flex-row">
          {podcast.image_url && (
            <img
              src={podcast.image_url}
              alt={podcast.title}
              className="h-32 w-32 shrink-0 rounded-xl bg-zinc-200 object-cover shadow-lg dark:bg-zinc-800"
            />
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="text-2xl font-semibold text-zinc-900 dark:text-white">
              {podcast.title}
            </h2>
            <p className="text-sm text-indigo-600 dark:text-indigo-300">{podcast.author}</p>
            <p className="line-clamp-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              {stripHtml(podcast.description)}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh Feed
              </button>
              <button
                type="button"
                onClick={() => setFilterPanelOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  filterActive
                    ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/20 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25'
                    : 'border-zinc-300 bg-white text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-500'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                Episode Filter
                {filterActive && (
                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold dark:bg-indigo-500/30">
                    Active
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onUnsubscribe}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-500/20 dark:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Unsubscribe
              </button>
            </div>
          </div>
        </div>

        {filterPanelOpen && (
          <SubscriptionFilterPanel
            podcastId={podcast.id}
            initialInclude={podcast.include_filter ?? ''}
            initialExclude={podcast.exclude_filter ?? ''}
            filterActive={filterActive}
            onSave={onUpdateFilters}
          />
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'unplayed', 'downloaded'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
              filter === tab
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-200/80 text-zinc-700 hover:bg-zinc-200 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            {tab}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 text-xs text-zinc-500">
          <span>{filtered.length} episodes</span>
          {hiddenCount > 0 && (
            <>
              <span>·</span>
              <button
                type="button"
                onClick={() => setShowHidden((v) => !v)}
                className="text-indigo-600 hover:text-indigo-500 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                {showHidden ? 'Apply filter' : `${hiddenCount} hidden by filter`}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Episodes */}
      <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xs dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900/40 dark:shadow-none">
        {filtered.map((ep) => (
          <EpisodeRow
            key={ep.id}
            client={client}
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
            onRefreshEpisode={onRefreshEpisode}
          />
        ))}
      </div>
    </div>
  );
}
