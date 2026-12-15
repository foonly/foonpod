import { useEffect, useMemo, useState } from 'react';
import {
  Captions,
  FastForward,
  FileText,
  HardDrive,
  History,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  Volume2,
  X,
} from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { ActivityEvent, TranscriptUtterance } from '../types';
import { usePlayer } from '../player/PlayerContext';
import { formatTime } from '../utils/format';
import { ActivityDrawer } from './ActivityDrawer';
import { TranscriptDrawer } from './TranscriptDrawer';

const RATES = [0.8, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];

export function PlayerBar({
  client,
  activityEvents,
}: {
  client: FoonpodClient;
  activityEvents: ActivityEvent[];
}) {
  const {
    currentEpisode,
    currentPodcast,
    isPlaying,
    isLocalSource,
    currentTime,
    duration,
    playbackRate,
    volume,
    skippedBanner,
    togglePlay,
    seek,
    skipBy,
    setPlaybackRate,
    setVolume,
    undoSkip,
    dismissSkipBanner,
  } = usePlayer();

  const [utterances, setUtterances] = useState<TranscriptUtterance[]>([]);
  const [showCaptions, setShowCaptions] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showActivityDrawer, setShowActivityDrawer] = useState(false);

  const episodeActivity = useMemo(() => {
    if (!currentEpisode) return [];
    return activityEvents.filter((e) => e.episode_id === currentEpisode.id);
  }, [activityEvents, currentEpisode]);

  useEffect(() => {
    setUtterances([]);
    if (!currentEpisode) return;
    let cancelled = false;
    void client
      .getTranscript(currentEpisode.id)
      .then((res) => {
        if (!cancelled && res?.utterances) {
          setUtterances(res.utterances);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, currentEpisode?.id, currentEpisode?.segments?.length]);

  useEffect(() => {
    if (!currentEpisode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      skipBy(e.key === 'ArrowLeft' ? -15 : 30);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentEpisode, skipBy]);

  const activeCaption = useMemo(() => {
    if (!showCaptions || utterances.length === 0) return '';
    for (let i = 0; i < utterances.length; i++) {
      const u = utterances[i];
      if (currentTime >= u.start_sec && currentTime <= u.end_sec + 1.5) {
        return u.text;
      }
      if (u.start_sec > currentTime) break;
    }
    return '';
  }, [showCaptions, utterances, currentTime]);

  if (!currentEpisode) {
    return (
      <footer className="flex h-20 items-center justify-center border-t border-zinc-200 bg-white/95 px-6 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/95">
        Select an episode to start listening
      </footer>
    );
  }

  const maxDur = duration || currentEpisode.duration_sec || 1;
  const pct = Math.min(100, (currentTime / maxDur) * 100);
  const nextRate = () => {
    const idx = RATES.indexOf(playbackRate);
    setPlaybackRate(RATES[(idx + 1) % RATES.length]);
  };

  return (
    <footer className="relative border-t border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
      {showDrawer && utterances.length > 0 && (
        <TranscriptDrawer
          title={currentEpisode.title}
          utterances={utterances}
          currentTime={currentTime}
          onSeek={seek}
          onClose={() => setShowDrawer(false)}
        />
      )}

      {showActivityDrawer && (
        <ActivityDrawer
          title={currentEpisode.title}
          events={episodeActivity}
          onJumpTo={(sec) => {
            seek(sec);
            setShowActivityDrawer(false);
          }}
          onClose={() => setShowActivityDrawer(false)}
        />
      )}

      {activeCaption && !showDrawer && (
        <button
          type="button"
          onClick={() => setShowDrawer(true)}
          title="Open full searchable transcript"
          className="absolute -top-14 left-1/2 max-w-2xl -translate-x-1/2 rounded-xl border border-zinc-300 bg-white/95 px-4 py-2 text-center text-sm leading-snug text-zinc-900 shadow-2xl backdrop-blur transition hover:border-indigo-500/60 dark:border-zinc-700/80 dark:bg-zinc-950/90 dark:text-zinc-100"
        >
          {activeCaption}
        </button>
      )}

      {skippedBanner && (
        <div className="absolute -top-11 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full border border-amber-500/40 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 shadow-lg dark:border-amber-500/30 dark:bg-zinc-900 dark:text-amber-200">
          <FastForward className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          <span>
            Skipped {skippedBanner.label} ({formatTime(skippedBanner.fromSec)}–{formatTime(skippedBanner.toSec)})
          </span>
          <button
            type="button"
            onClick={undoSkip}
            className="font-semibold text-amber-700 hover:underline dark:text-amber-400"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={dismissSkipBanner}
            className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Interactive progress bar with ad-segment overlays */}
      <div className="relative h-1.5 w-full bg-zinc-200 dark:bg-zinc-800">
        {(currentEpisode.segments ?? [])
          .filter((s) => s.kind === 'ad')
          .map((seg) => {
            const left = (seg.start_sec / maxDur) * 100;
            const width = Math.max(0.5, ((seg.end_sec - seg.start_sec) / maxDur) * 100);
            return (
              <div
                key={seg.id}
                title={`Ad: ${formatTime(seg.start_sec)} – ${formatTime(seg.end_sec)}`}
                style={{ left: `${left}%`, width: `${width}%` }}
                className="pointer-events-none absolute top-0 bottom-0 bg-amber-500/70"
              />
            );
          })}
        <div
          style={{ width: `${pct}%` }}
          className="pointer-events-none absolute top-0 bottom-0 left-0 bg-indigo-500"
        />
        <input
          type="range"
          min={0}
          max={maxDur}
          step={1}
          value={Math.min(currentTime, maxDur)}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek audio"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>

      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Track Info */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {currentEpisode.image_url ? (
            <img
              src={currentEpisode.image_url}
              alt=""
              className="h-12 w-12 shrink-0 rounded-lg bg-zinc-200 object-cover dark:bg-zinc-800"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-zinc-200 text-zinc-500 dark:bg-zinc-800">
              <Radio className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {currentEpisode.title}
            </div>
            <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <span className="truncate">{currentPodcast?.title || 'Podcast'}</span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  isLocalSource
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-zinc-200/80 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                }`}
              >
                {isLocalSource ? (
                  <>
                    <HardDrive className="h-2.5 w-2.5" /> Local
                  </>
                ) : (
                  'Stream'
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => skipBy(-15)}
            title="Back 15s"
            className="rounded-full p-2 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-600 text-white shadow transition hover:bg-indigo-500"
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => skipBy(30)}
            title="Forward 30s"
            className="rounded-full p-2 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <RotateCw className="h-4 w-4" />
          </button>
        </div>

        {/* Time, Speed, Subtitles, Volume */}
        <div className="hidden flex-1 items-center justify-end gap-3 md:flex">
          <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
            {formatTime(currentTime)} / {formatTime(maxDur)}
          </span>
          <button
            type="button"
            onClick={() => {
              setShowActivityDrawer((v) => !v);
              setShowDrawer(false);
            }}
            title="Playback start/stop history (jump back)"
            className={`rounded-md border p-1.5 transition ${
              showActivityDrawer
                ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300'
                : 'border-zinc-300 text-zinc-600 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-500 dark:hover:text-white'
            }`}
          >
            <History className="h-4 w-4" />
          </button>
          {utterances.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowCaptions((v) => !v)}
                title={showCaptions ? 'Hide live subtitles' : 'Show live subtitles'}
                className={`rounded-md border p-1.5 transition ${
                  showCaptions
                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'border-zinc-300 text-zinc-600 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-500 dark:hover:text-white'
                }`}
              >
                <Captions className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDrawer((v) => !v);
                  setShowActivityDrawer(false);
                }}
                title="Open searchable transcript"
                className={`rounded-md border p-1.5 transition ${
                  showDrawer
                    ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'border-zinc-300 text-zinc-600 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-500 dark:hover:text-white'
                }`}
              >
                <FileText className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={nextRate}
            className="rounded-md border border-zinc-300 px-2 py-1 font-mono text-xs text-zinc-700 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500 dark:hover:text-white"
          >
            {playbackRate}x
          </button>
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
              className="w-20 accent-indigo-600 dark:accent-indigo-500"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
