import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  HardDrive,
  ListPlus,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Episode, Podcast } from '../types';
import { formatDate, formatTime, stripHtml } from '../utils/format';
import { usePlayer } from '../player/PlayerContext';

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
  const { currentEpisode, isPlaying, playEpisode, togglePlay, seek } = usePlayer();
  const [filter, setFilter] = useState<'all' | 'unplayed' | 'downloaded'>('all');
  const [segmentEpId, setSegmentEpId] = useState<string | null>(null);
  const [segStart, setSegStart] = useState('0');
  const [segEnd, setSegEnd] = useState('45');
  const [segCategory, setSegCategory] = useState<'host_read' | 'inserted_ad' | 'self_sponsor'>('host_read');
  const [segLabel, setSegLabel] = useState('Sponsor ad');

  const categoryMeta = (cat?: string) => {
    switch (cat) {
      case 'inserted_ad':
        return { label: 'Inserted ad', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' };
      case 'self_sponsor':
        return { label: 'Self-sponsor', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' };
      default:
        return { label: 'Host-read', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    }
  };

  const filtered = episodes.filter((ep) => {
    if (filter === 'unplayed') return !ep.playback_state?.played;
    if (filter === 'downloaded') return downloadedIds.has(ep.id);
    return true;
  });

  async function handleSaveSegment(ep: Episode) {
    const start = Number(segStart);
    const end = Number(segEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    await onAddAdSegment(ep, start, end, segCategory, segLabel.trim() || 'Ad');
  }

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
        {filtered.map((ep) => {
          const isCurrent = currentEpisode?.id === ep.id;
          const isDownloaded = downloadedIds.has(ep.id);
          const dlPct = downloadProgress[ep.id];
          const inQueue = queueIds.includes(ep.id);
          const pos = ep.playback_state?.position_sec ?? 0;
          const dur = ep.playback_state?.duration_sec || ep.duration_sec || 0;
          const played = ep.playback_state?.played ?? false;
          const progressPct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;

          return (
            <div key={ep.id} className="p-4 transition hover:bg-zinc-900/80">
              <div className="flex items-start gap-3.5">
                <button
                  type="button"
                  onClick={() => (isCurrent ? togglePlay() : void playEpisode(ep, podcast))}
                  className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                    isCurrent
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-800 text-zinc-200 hover:bg-indigo-600 hover:text-white'
                  }`}
                >
                  <Play className="ml-0.5 h-4 w-4" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3
                      className={`truncate text-sm font-medium ${
                        played ? 'text-zinc-500' : 'text-zinc-100'
                      }`}
                    >
                      {ep.title}
                    </h3>
                    {isCurrent && isPlaying && (
                      <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                        Playing
                      </span>
                    )}
                    {isDownloaded && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        <HardDrive className="h-2.5 w-2.5" /> Local
                      </span>
                    )}
                    {(ep.segments?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setSegmentEpId(segmentEpId === ep.id ? null : ep.id)}
                        className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25"
                      >
                        {ep.segments!.length} ad skip
                      </button>
                    )}
                    {detectStatusByEp[ep.id] && (
                      <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                        {detectStatusByEp[ep.id]}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                    <span>{formatDate(ep.published_at)}</span>
                    {dur > 0 && <span>{formatTime(dur)}</span>}
                    {pos > 0 && !played && (
                      <span className="text-indigo-400">Resume at {formatTime(pos)}</span>
                    )}
                  </div>

                  {ep.description && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-zinc-400">
                      {stripHtml(ep.description)}
                    </p>
                  )}

                  {progressPct > 0 && !played && (
                    <div className="mt-2 h-1 w-48 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        style={{ width: `${progressPct}%` }}
                        className="h-full bg-indigo-500"
                      />
                    </div>
                  )}

                  {segmentEpId === ep.id && (
                    <div className="mt-3 space-y-3 rounded-xl border border-zinc-700/80 bg-zinc-950/90 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-zinc-200">
                          Ad Segments ({ep.segments?.length ?? 0})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onDetectAds(ep, true)}
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/25"
                          >
                            <Sparkles className="h-3 w-3" />
                            Re-detect Ads (Force)
                          </button>
                          <button
                            type="button"
                            onClick={() => setSegmentEpId(null)}
                            className="text-zinc-400 hover:text-zinc-200"
                          >
                            Close
                          </button>
                        </div>
                      </div>

                      {(ep.segments?.length ?? 0) === 0 ? (
                        <div className="text-zinc-500">
                          No segments marked yet. Click Re-detect Ads or add one manually below.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {(ep.segments ?? []).map((seg) => {
                            const meta = categoryMeta(seg.category);
                            const durSec = Math.max(0, seg.end_sec - seg.start_sec);
                            return (
                              <div
                                key={seg.id}
                                className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (currentEpisode?.id === ep.id) {
                                          seek(seg.start_sec);
                                        } else {
                                          void playEpisode(ep, podcast, seg.start_sec);
                                        }
                                      }}
                                      title="Jump to start of segment"
                                      className="font-mono text-indigo-300 hover:underline"
                                    >
                                      {formatTime(seg.start_sec)} – {formatTime(seg.end_sec)}
                                    </button>
                                    <span className="text-zinc-500">({formatTime(durSec)})</span>
                                    <span
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.cls}`}
                                    >
                                      {meta.label}
                                    </span>
                                    <span className="font-medium text-zinc-200">{seg.label}</span>
                                    <span className="text-[10px] text-zinc-500">
                                      {seg.source} · {Math.round(seg.confidence * 100)}%
                                    </span>
                                  </div>
                                  {(seg.start_quote || seg.end_quote) && (
                                    <div className="truncate text-[11px] italic text-zinc-400">
                                      {seg.start_quote ? `"${seg.start_quote}"` : ''}
                                      {seg.start_quote && seg.end_quote ? ' … ' : ''}
                                      {seg.end_quote ? `"${seg.end_quote}"` : ''}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteSegment(ep.id, seg.id)}
                                  title="Delete segment"
                                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-2.5">
                        <span className="text-zinc-400">Add manual (sec):</span>
                        <input
                          type="number"
                          min={0}
                          value={segStart}
                          onChange={(e) => setSegStart(e.target.value)}
                          className="w-20 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
                          placeholder="Start"
                        />
                        <span className="text-zinc-500">to</span>
                        <input
                          type="number"
                          min={1}
                          value={segEnd}
                          onChange={(e) => setSegEnd(e.target.value)}
                          className="w-20 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
                          placeholder="End"
                        />
                        <select
                          value={segCategory}
                          onChange={(e) =>
                            setSegCategory(e.target.value as 'host_read' | 'inserted_ad' | 'self_sponsor')
                          }
                          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
                        >
                          <option value="host_read">Host-read</option>
                          <option value="inserted_ad">Inserted ad</option>
                          <option value="self_sponsor">Self-sponsor</option>
                        </select>
                        <input
                          type="text"
                          value={segLabel}
                          onChange={(e) => setSegLabel(e.target.value)}
                          className="w-36 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
                          placeholder="Label"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveSegment(ep)}
                          className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Episode Action Buttons */}
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAddToQueue(ep.id)}
                    title={inQueue ? 'In Queue' : 'Add to Queue'}
                    className={`rounded-lg p-2 transition ${
                      inQueue
                        ? 'text-indigo-400'
                        : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                    }`}
                  >
                    <ListPlus className="h-4 w-4" />
                  </button>

                  {isDownloaded ? (
                    <button
                      type="button"
                      onClick={() => onRemoveDownload(ep.id)}
                      title="Delete local download"
                      className="rounded-lg p-2 text-emerald-400 hover:bg-zinc-800 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : dlPct !== undefined ? (
                    <span className="px-2 font-mono text-xs text-indigo-400">{dlPct}%</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDownload(ep)}
                      title="Download locally for offline playback"
                      className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onTogglePlayed(ep)}
                    title={played ? 'Mark as unplayed' : 'Mark as played'}
                    className={`rounded-lg p-2 transition ${
                      played
                        ? 'text-indigo-400 hover:bg-zinc-800'
                        : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDetectAds(ep)}
                    title="Auto-detect ad segments"
                    className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-indigo-300"
                  >
                    <Sparkles className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSegmentEpId(segmentEpId === ep.id ? null : ep.id)}
                    title="Mark ad skip segment manually"
                    className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-amber-300"
                  >
                    <Scissors className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
