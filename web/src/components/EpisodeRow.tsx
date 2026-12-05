import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  HardDrive,
  ListPlus,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Episode, Podcast } from '../types';
import { formatDate, formatTime, stripHtml } from '../utils/format';
import { usePlayer } from '../player/PlayerContext';

function categoryMeta(cat?: string) {
  switch (cat) {
    case 'inserted_ad':
      return { label: 'Inserted ad', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' };
    case 'self_sponsor':
      return { label: 'Self-sponsor', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' };
    default:
      return { label: 'Host-read', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
  }
}

export function EpisodeRow({
  episode,
  podcast,
  showPodcastInfo = false,
  isDownloaded,
  downloadPct,
  inQueue,
  detectStatus,
  queueControls,
  onOpenPodcast,
  onDownload,
  onRemoveDownload,
  onTogglePlayed,
  onAddToQueue,
  onAddAdSegment,
  onDeleteSegment,
  onDetectAds,
}: {
  episode: Episode;
  podcast: Podcast | null;
  showPodcastInfo?: boolean;
  isDownloaded: boolean;
  downloadPct?: number;
  inQueue: boolean;
  detectStatus?: string;
  queueControls?: {
    canMoveUp: boolean;
    canMoveDown: boolean;
    onMoveUp: () => void;
    onMoveDown: () => void;
    onRemove: () => void;
  };
  onOpenPodcast?: (podcast: Podcast) => void;
  onDownload: (ep: Episode) => void;
  onRemoveDownload: (epId: string) => void;
  onTogglePlayed: (ep: Episode) => void;
  onAddToQueue?: (epId: string) => void;
  onAddAdSegment: (
    ep: Episode,
    startSec: number,
    endSec: number,
    category: string,
    label: string,
  ) => Promise<void>;
  onDeleteSegment: (epId: string, segmentId: string) => Promise<void>;
  onDetectAds: (ep: Episode, force?: boolean) => void;
}) {
  const { currentEpisode, isPlaying, currentTime, playEpisode, togglePlay, seek } = usePlayer();
  const [segmentsOpen, setSegmentsOpen] = useState(false);
  const [segStart, setSegStart] = useState('0');
  const [segEnd, setSegEnd] = useState('45');
  const [segCategory, setSegCategory] = useState<'host_read' | 'inserted_ad' | 'self_sponsor'>(
    'host_read',
  );
  const [segLabel, setSegLabel] = useState('Sponsor ad');

  const isCurrent = currentEpisode?.id === episode.id;
  const pos = isCurrent ? currentTime : (episode.playback_state?.position_sec ?? 0);
  const dur = episode.playback_state?.duration_sec || episode.duration_sec || 0;
  const played = episode.playback_state?.played ?? false;
  const progressPct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
  const remaining = dur > pos ? dur - pos : 0;

  async function handleSaveSegment() {
    const start = Number(segStart);
    const end = Number(segEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    await onAddAdSegment(episode, start, end, segCategory, segLabel.trim() || 'Ad');
  }

  return (
    <div
      className={`p-4 transition ${
        isCurrent
          ? 'border-l-2 border-l-indigo-500 bg-indigo-500/[0.08] hover:bg-indigo-500/[0.12]'
          : 'hover:bg-zinc-900/80'
      }`}
    >
      <div className="flex items-start gap-3.5">
        {/* Play / Pause Button */}
        <button
          type="button"
          onClick={() => (isCurrent ? togglePlay() : void playEpisode(episode, podcast))}
          className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
            isCurrent
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
              : 'bg-zinc-800 text-zinc-200 hover:bg-indigo-600 hover:text-white'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="h-4 w-4" />
          ) : (
            <Play className="ml-0.5 h-4 w-4" />
          )}
        </button>

        {/* Optional Podcast Artwork (for Up Next / Continue Listening) */}
        {showPodcastInfo && (episode.image_url || podcast?.image_url) && (
          <img
            src={episode.image_url || podcast?.image_url}
            alt=""
            className="mt-0.5 hidden h-10 w-10 shrink-0 rounded-lg bg-zinc-800 object-cover sm:block"
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`truncate text-sm font-medium ${
                isCurrent
                  ? 'text-white'
                  : played
                    ? 'text-zinc-500'
                    : 'text-zinc-100'
              }`}
            >
              {episode.title}
            </h3>

            {isCurrent && (
              <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                {isPlaying ? 'Now Playing' : 'Active in Player'}
              </span>
            )}
            {isDownloaded && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                <HardDrive className="h-2.5 w-2.5" /> Local
              </span>
            )}
            {(episode.segments?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setSegmentsOpen((v) => !v)}
                className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25"
              >
                {episode.segments!.length} ad skip
              </button>
            )}
            {detectStatus && (
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                {detectStatus}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-zinc-500">
            {showPodcastInfo && podcast && (
              <button
                type="button"
                onClick={() => onOpenPodcast?.(podcast)}
                className="font-medium text-indigo-300/90 hover:text-indigo-200 hover:underline"
              >
                {podcast.title}
              </button>
            )}
            <span>{formatDate(episode.published_at)}</span>
            {dur > 0 && <span>{formatTime(dur)}</span>}
            {pos > 0 && !played && (
              <span className="text-indigo-400">
                At {formatTime(pos)}
                {remaining > 0 ? ` · ${formatTime(remaining)} left` : ''}
              </span>
            )}
          </div>

          {!showPodcastInfo && episode.description && (
            <p className="mt-1.5 line-clamp-2 text-xs text-zinc-400">
              {stripHtml(episode.description)}
            </p>
          )}

          {progressPct > 0 && !played && (
            <div className="mt-2 h-1 w-56 max-w-full overflow-hidden rounded-full bg-zinc-800">
              <div style={{ width: `${progressPct}%` }} className="h-full bg-indigo-500" />
            </div>
          )}

          {segmentsOpen && (
            <div className="mt-3 space-y-3 rounded-xl border border-zinc-700/80 bg-zinc-950/90 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-zinc-200">
                  Ad Segments ({episode.segments?.length ?? 0})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDetectAds(episode, true)}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/25"
                  >
                    <Sparkles className="h-3 w-3" />
                    Re-detect Ads (Force)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSegmentsOpen(false)}
                    className="text-zinc-400 hover:text-zinc-200"
                  >
                    Close
                  </button>
                </div>
              </div>

              {(episode.segments?.length ?? 0) === 0 ? (
                <div className="text-zinc-500">
                  No segments marked yet. Click Re-detect Ads or add one manually below.
                </div>
              ) : (
                <div className="space-y-2">
                  {(episode.segments ?? []).map((seg) => {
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
                                if (currentEpisode?.id === episode.id) {
                                  seek(seg.start_sec);
                                } else {
                                  void playEpisode(episode, podcast, seg.start_sec);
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
                          onClick={() => void onDeleteSegment(episode.id, seg.id)}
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
                  onClick={() => void handleSaveSegment()}
                  className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500"
                >
                  Add
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Episode Action Buttons */}
        <div className="flex shrink-0 items-center gap-0.5">
          {queueControls ? (
            <>
              <button
                type="button"
                disabled={!queueControls.canMoveUp}
                onClick={queueControls.onMoveUp}
                title="Move up in queue"
                className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!queueControls.canMoveDown}
                onClick={queueControls.onMoveDown}
                title="Move down in queue"
                className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </>
          ) : (
            onAddToQueue && (
              <button
                type="button"
                onClick={() => onAddToQueue(episode.id)}
                title={inQueue ? 'In Queue' : 'Add to Queue'}
                className={`rounded-lg p-2 transition ${
                  inQueue
                    ? 'text-indigo-400'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                }`}
              >
                <ListPlus className="h-4 w-4" />
              </button>
            )
          )}

          {isDownloaded ? (
            <button
              type="button"
              onClick={() => onRemoveDownload(episode.id)}
              title="Delete local download"
              className="rounded-lg p-2 text-emerald-400 hover:bg-zinc-800 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : downloadPct !== undefined ? (
            <span className="px-2 font-mono text-xs text-indigo-400">{downloadPct}%</span>
          ) : (
            <button
              type="button"
              onClick={() => onDownload(episode)}
              title="Download locally for offline playback"
              className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Download className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onTogglePlayed(episode)}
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
            onClick={() => onDetectAds(episode, false)}
            title="Auto-detect ad segments"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-indigo-300"
          >
            <Sparkles className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSegmentsOpen((v) => !v)}
            title="Manage ad segments"
            className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-amber-300"
          >
            <Scissors className="h-4 w-4" />
          </button>

          {queueControls && (
            <button
              type="button"
              onClick={queueControls.onRemove}
              title="Remove from queue"
              className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
