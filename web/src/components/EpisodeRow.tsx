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
import type { FoonpodClient } from '../api/client';
import type { Episode, Podcast } from '../types';
import { formatDate, formatTime, stripHtml } from '../utils/format';
import { usePlayer } from '../player/PlayerContext';
import { EpisodeAnalysisManager } from './EpisodeAnalysisManager';

export function EpisodeRow({
  client,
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
  onRefreshEpisode,
}: {
  client: FoonpodClient;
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
  onRefreshEpisode: (ep: Episode) => Promise<void>;
}) {
  const { currentEpisode, isPlaying, currentTime, playEpisode, togglePlay, seek } = usePlayer();
  const [segmentsOpen, setSegmentsOpen] = useState(false);

  const isCurrent = currentEpisode?.id === episode.id;
  const pos = isCurrent ? currentTime : (episode.playback_state?.position_sec ?? 0);
  const dur = episode.playback_state?.duration_sec || episode.duration_sec || 0;
  const played = episode.playback_state?.played ?? false;
  const progressPct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
  const remaining = dur > pos ? dur - pos : 0;

  return (
    <div
      className={`p-4 transition ${
        isCurrent
          ? 'border-l-2 border-l-indigo-500 bg-indigo-500/[0.07] hover:bg-indigo-500/[0.11] dark:bg-indigo-500/[0.08] dark:hover:bg-indigo-500/[0.12]'
          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/80'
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
              : 'bg-zinc-200/80 text-zinc-700 hover:bg-indigo-600 hover:text-white dark:bg-zinc-800 dark:text-zinc-200'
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
            className="mt-0.5 hidden h-10 w-10 shrink-0 rounded-lg bg-zinc-200 object-cover sm:block dark:bg-zinc-800"
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`truncate text-sm font-medium ${
                isCurrent
                  ? 'text-zinc-950 dark:text-white'
                  : played
                    ? 'text-zinc-500'
                    : 'text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {episode.title}
            </h3>

            {isCurrent && (
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-200">
                {isPlaying ? 'Now Playing' : 'Active in Player'}
              </span>
            )}
            {isDownloaded && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                <HardDrive className="h-2.5 w-2.5" /> Local
              </span>
            )}
            {(episode.segments?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setSegmentsOpen((v) => !v)}
                className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
              >
                {episode.segments!.length} ad skip
              </button>
            )}
            {detectStatus && (
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                {detectStatus}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-zinc-500">
            {showPodcastInfo && podcast && (
              <button
                type="button"
                onClick={() => onOpenPodcast?.(podcast)}
                className="font-medium text-indigo-600 hover:text-indigo-500 hover:underline dark:text-indigo-300/90 dark:hover:text-indigo-200"
              >
                {podcast.title}
              </button>
            )}
            <span>{formatDate(episode.published_at)}</span>
            {dur > 0 && <span>{formatTime(dur)}</span>}
            {pos > 0 && !played && (
              <span className="text-indigo-600 dark:text-indigo-400">
                At {formatTime(pos)}
                {remaining > 0 ? ` · ${formatTime(remaining)} left` : ''}
              </span>
            )}
          </div>

          {!showPodcastInfo && episode.description && (
            <p className="mt-1.5 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">
              {stripHtml(episode.description)}
            </p>
          )}

          {progressPct > 0 && !played && (
            <div className="mt-2 h-1 w-56 max-w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div style={{ width: `${progressPct}%` }} className="h-full bg-indigo-500" />
            </div>
          )}

          {segmentsOpen && (
            <EpisodeAnalysisManager
              client={client}
              episode={episode}
              podcast={podcast}
              isCurrentEpisode={isCurrent}
              onJumpTo={(sec) => {
                if (currentEpisode?.id === episode.id) {
                  seek(sec);
                } else {
                  void playEpisode(episode, podcast, sec);
                }
              }}
              onAddAdSegment={onAddAdSegment}
              onDeleteSegment={onDeleteSegment}
              onRefreshEpisode={onRefreshEpisode}
              onClose={() => setSegmentsOpen(false)}
            />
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
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!queueControls.canMoveDown}
                onClick={queueControls.onMoveDown}
                title="Move down in queue"
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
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
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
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
              className="rounded-lg p-2 text-emerald-600 hover:bg-zinc-200/80 hover:text-red-600 dark:text-emerald-400 dark:hover:bg-zinc-800 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : downloadPct !== undefined ? (
            <span className="px-2 font-mono text-xs text-indigo-600 dark:text-indigo-400">
              {downloadPct}%
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onDownload(episode)}
              title="Download locally for offline playback"
              className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
                ? 'text-indigo-600 hover:bg-zinc-200/80 dark:text-indigo-400 dark:hover:bg-zinc-800'
                : 'text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onDetectAds(episode, false)}
            title="Auto-detect ad segments"
            className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200/80 hover:text-indigo-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-300"
          >
            <Sparkles className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSegmentsOpen((v) => !v)}
            title="Transcript & Ad Manager"
            className={`rounded-lg p-2 transition ${
              segmentsOpen
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'text-zinc-500 hover:bg-zinc-200/80 hover:text-amber-600 dark:hover:bg-zinc-800 dark:hover:text-amber-300'
            }`}
          >
            <Scissors className="h-4 w-4" />
          </button>

          {queueControls && (
            <button
              type="button"
              onClick={queueControls.onRemove}
              title="Remove from queue"
              className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-200/80 hover:text-red-600 dark:hover:bg-zinc-800 dark:hover:text-red-400"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
