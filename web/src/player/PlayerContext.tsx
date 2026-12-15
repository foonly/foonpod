import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ActivityEvent, Episode, EpisodeSegment, PlaybackState, Podcast } from '../types';
import type { FoonpodClient } from '../api/client';
import { getCachedAudioObjectUrl } from '../storage/audioCache';
import {
  queuePendingActivityEvent,
  queuePendingPlayback,
  type SkipCategories,
} from '../storage/offlineStore';
import { playAdSkipChime } from '../utils/adSkipSound';

function newEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface SkippedBanner {
  label: string;
  fromSec: number;
  toSec: number;
}

interface PlayerContextValue {
  currentEpisode: Episode | null;
  currentPodcast: Podcast | null;
  isPlaying: boolean;
  isLocalSource: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  volume: number;
  skippedBanner: SkippedBanner | null;
  playEpisode: (episode: Episode, podcast?: Podcast | null, startAt?: number) => Promise<void>;
  togglePlay: () => void;
  seek: (seconds: number) => void;
  skipBy: (delta: number) => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (vol: number) => void;
  undoSkip: () => void;
  dismissSkipBanner: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({
  client,
  episodesById,
  autoSkipAds,
  skipCategories,
  adSkipSound,
  initialRate,
  onPlaybackRateChange,
  onProgressSync,
  onEpisodeEnded,
  onActivityEvent,
  children,
}: {
  client: FoonpodClient;
  episodesById: Record<string, Episode>;
  autoSkipAds: boolean;
  skipCategories: SkipCategories;
  adSkipSound: boolean;
  initialRate: number;
  onPlaybackRateChange: (rate: number) => void;
  onProgressSync: (state: PlaybackState, immediate?: boolean) => void;
  onEpisodeEnded: (episode: Episode) => void;
  onActivityEvent: (event: ActivityEvent) => void;
  children: React.ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const lastReportedRef = useRef<number>(0);
  const reportTickCountRef = useRef<number>(0);
  const lastStateUpdatedAtRef = useRef<string>('');
  const skippedIdsRef = useRef<Set<string>>(new Set());
  const isActivelyPlayingRef = useRef<boolean>(false);
  const pendingStartPosRef = useRef<number | null>(null);

  const [currentEpisode, setCurrentEpisode] = useState<Episode | null>(null);
  const [currentPodcast, setCurrentPodcast] = useState<Podcast | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLocalSource, setIsLocalSource] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(initialRate);
  const [volume, setVolumeState] = useState(1);
  const [skippedBanner, setSkippedBanner] = useState<SkippedBanner | null>(null);

  const episodeRef = useRef<Episode | null>(null);
  episodeRef.current = currentEpisode;

  const podcastRef = useRef<Podcast | null>(null);
  podcastRef.current = currentPodcast;

  const autoSkipRef = useRef(autoSkipAds);
  autoSkipRef.current = autoSkipAds;

  const skipCategoriesRef = useRef(skipCategories);
  skipCategoriesRef.current = skipCategories;

  const adSkipSoundRef = useRef(adSkipSound);
  adSkipSoundRef.current = adSkipSound;

  const onProgressSyncRef = useRef(onProgressSync);
  onProgressSyncRef.current = onProgressSync;

  const onEpisodeEndedRef = useRef(onEpisodeEnded);
  onEpisodeEndedRef.current = onEpisodeEnded;

  const onActivityEventRef = useRef(onActivityEvent);
  onActivityEventRef.current = onActivityEvent;

  const emitActivity = useCallback(
    (eventType: 'play_start' | 'play_stop', positionSec: number, epOverride?: Episode, podOverride?: Podcast | null) => {
      const ep = epOverride ?? episodeRef.current;
      if (!ep) return;
      const pod = podOverride !== undefined ? podOverride : podcastRef.current;
      const ev: ActivityEvent = {
        id: newEventId(),
        episode_id: ep.id,
        podcast_id: ep.podcast_id,
        episode_title: ep.title,
        podcast_title: pod?.title ?? '',
        event_type: eventType,
        position_sec: Math.max(0, Math.round(positionSec * 10) / 10),
        occurred_at: new Date().toISOString(),
        platform: 'web',
        source: 'web',
      };
      queuePendingActivityEvent(ev);
      onActivityEventRef.current(ev);
    },
    [],
  );

  const reportProgress = useCallback((played = false, immediate = false) => {
    const ep = episodeRef.current;
    const audio = audioRef.current;
    if (!ep || !audio) return;
    const pos = played ? audio.duration || ep.duration_sec || audio.currentTime : audio.currentTime;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : ep.duration_sec;
    const state: PlaybackState = {
      episode_id: ep.id,
      position_sec: Math.max(0, Math.round(pos * 10) / 10),
      duration_sec: Math.max(0, Math.round(dur * 10) / 10),
      played,
      updated_at: new Date().toISOString(),
    };
    lastStateUpdatedAtRef.current = state.updated_at;
    queuePendingPlayback(state);
    onProgressSyncRef.current(state, immediate);
  }, []);

  const playEpisode = useCallback(
    async (episode: Episode, podcast: Podcast | null = null, startAt?: number) => {
      const audio = audioRef.current;
      if (!audio) return;

      // Save previous episode position before switching; mark as played if within 3 minutes of end
      if (episodeRef.current && episodeRef.current.id !== episode.id) {
        const prevEp = episodeRef.current;
        const prevPod = podcastRef.current;
        const prevDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : prevEp.duration_sec;
        const prevPos = audio.currentTime;
        if (isActivelyPlayingRef.current) {
          isActivelyPlayingRef.current = false;
          emitActivity('play_stop', prevPos, prevEp, prevPod);
        }
        const nearEnd =
          prevDur > 0 && prevPos >= prevDur * 0.5 && prevDur - prevPos <= 180;
        reportProgress(nearEnd, true);
        if (nearEnd) {
          onEpisodeEndedRef.current(prevEp);
        }
      }

      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      skippedIdsRef.current.clear();
      setSkippedBanner(null);
      lastStateUpdatedAtRef.current = episode.playback_state?.updated_at ?? '';
      setCurrentEpisode(episode);
      setCurrentPodcast(podcast);

      const resumePos =
        startAt !== undefined
          ? startAt
          : episode.playback_state && !episode.playback_state.played
            ? episode.playback_state.position_sec
            : 0;
      pendingStartPosRef.current = resumePos;
      isActivelyPlayingRef.current = false;

      const localUrl = await getCachedAudioObjectUrl(episode.id);
      if (localUrl) {
        objectUrlRef.current = localUrl;
        audio.src = localUrl;
        setIsLocalSource(true);
      } else {
        // Prefer server pass-through stream so DAI audio matches server transcript & ad timestamps
        audio.src = client.streamUrl(episode.id);
        setIsLocalSource(false);
      }

      audio.playbackRate = playbackRate;
      audio.volume = volume;
      setDuration(episode.duration_sec || 0);
      setCurrentTime(resumePos);

      const onLoaded = () => {
        if (resumePos > 0 && Number.isFinite(audio.duration) && resumePos < audio.duration - 2) {
          audio.currentTime = resumePos;
        }
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
        audio.removeEventListener('loadedmetadata', onLoaded);
      };
      audio.addEventListener('loadedmetadata', onLoaded);

      try {
        await audio.play();
      } catch {
        // Fallback to direct publisher audio_url if proxy stream failed
        if (!localUrl && audio.src !== episode.audio_url) {
          audio.src = episode.audio_url;
          await audio.play().catch(() => {});
        }
      }
    },
    [client, emitActivity, playbackRate, reportProgress, volume],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !episodeRef.current) return;
    if (audio.paused) {
      void audio.play();
    } else {
      audio.pause();
    }
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const clamped = Math.max(0, Math.min(seconds, audio.duration || seconds));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      reportProgress(false, true);
    },
    [reportProgress],
  );

  const skipBy = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      seek(audio.currentTime + delta);
    },
    [seek],
  );

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      if (audioRef.current) {
        audioRef.current.playbackRate = rate;
      }
      onPlaybackRateChange(rate);
    },
    [onPlaybackRateChange],
  );

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const undoSkip = useCallback(() => {
    if (!skippedBanner) return;
    seek(skippedBanner.fromSec);
    setSkippedBanner(null);
  }, [seek, skippedBanner]);

  const dismissSkipBanner = useCallback(() => setSkippedBanner(null), []);

  // Sync paused audio element & metadata when a newer remote playback_state arrives from another device
  useEffect(() => {
    if (!currentEpisode) return;
    const latest = episodesById[currentEpisode.id];
    if (!latest) return;

    setCurrentEpisode((prev) => (prev && prev.id === latest.id ? latest : prev));

    const remotePs = latest.playback_state;
    const audio = audioRef.current;
    if (!remotePs || !audio || !audio.paused) return;

    const remoteMs = Date.parse(remotePs.updated_at);
    const localMs = lastStateUpdatedAtRef.current ? Date.parse(lastStateUpdatedAtRef.current) : 0;
    if (Number.isFinite(remoteMs) && remoteMs > localMs) {
      const targetPos = remotePs.played ? 0 : remotePs.position_sec;
      lastStateUpdatedAtRef.current = remotePs.updated_at;
      if (Math.abs(audio.currentTime - targetPos) > 1.5) {
        audio.currentTime =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.min(targetPos, audio.duration)
            : targetPos;
        setCurrentTime(targetPos);
      }
    }
  }, [episodesById, currentEpisode?.id]);

  // Wire up <audio> element events
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const handlePlay = () => {
      setIsPlaying(true);
      if (!isActivelyPlayingRef.current) {
        isActivelyPlayingRef.current = true;
        const startPos = pendingStartPosRef.current ?? audio.currentTime;
        pendingStartPosRef.current = null;
        emitActivity('play_start', startPos);
      }
    };
    const handlePause = () => {
      setIsPlaying(false);
      if (isActivelyPlayingRef.current) {
        isActivelyPlayingRef.current = false;
        emitActivity('play_stop', audio.currentTime);
      }
      reportProgress(false, true);
    };
    const handleEnded = () => {
      setIsPlaying(false);
      if (isActivelyPlayingRef.current) {
        isActivelyPlayingRef.current = false;
        const endPos =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : audio.currentTime;
        emitActivity('play_stop', endPos);
      }
      reportProgress(true, true);
      if (episodeRef.current) {
        onEpisodeEndedRef.current(episodeRef.current);
      }
    };
    const handleTimeUpdate = () => {
      const t = audio.currentTime;
      setCurrentTime(t);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }

      // Check ad segments for auto-skip (respecting per-category toggles)
      const ep = episodeRef.current;
      if (autoSkipRef.current && ep?.segments && ep.segments.length > 0) {
        const cats = skipCategoriesRef.current;
        const hit: EpisodeSegment | undefined = ep.segments.find((seg) => {
          if (seg.kind !== 'ad') return false;
          const cat = seg.category || 'host_read';
          const catAllowed =
            cat === 'host_read'
              ? cats.host_read
              : cat === 'inserted_ad'
                ? cats.inserted_ad
                : cat === 'self_sponsor'
                  ? cats.self_sponsor
                  : true;
          return (
            catAllowed &&
            t >= seg.start_sec &&
            t < seg.end_sec - 0.5 &&
            !skippedIdsRef.current.has(seg.id)
          );
        });
        if (hit) {
          skippedIdsRef.current.add(hit.id);
          audio.currentTime = hit.end_sec;
          setCurrentTime(hit.end_sec);
          if (adSkipSoundRef.current) {
            playAdSkipChime(audio.volume);
          }
          setSkippedBanner({
            label: hit.label || 'Ad segment',
            fromSec: hit.start_sec,
            toSec: hit.end_sec,
          });
        }
      }

      // Periodic progress sync: local outbox every 15s, direct server push every 30s
      const now = Date.now();
      if (now - lastReportedRef.current >= 15000) {
        lastReportedRef.current = now;
        reportTickCountRef.current += 1;
        const immediate = reportTickCountRef.current % 2 === 0;
        reportProgress(false, immediate);
      }
    };

    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('timeupdate', handleTimeUpdate);

    return () => {
      audio.pause();
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, [emitActivity, reportProgress]);

  // Flush current playback position with keepalive when closing or hiding the tab
  useEffect(() => {
    const flushOnHide = () => {
      const ep = episodeRef.current;
      const audio = audioRef.current;
      if (!ep || !audio || audio.paused) return;
      const pos = Math.max(0, Math.round(audio.currentTime * 10) / 10);
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 10) / 10
          : ep.duration_sec;
      const state: PlaybackState = {
        episode_id: ep.id,
        position_sec: pos,
        duration_sec: Math.max(0, dur),
        played: false,
        updated_at: new Date().toISOString(),
      };
      lastStateUpdatedAtRef.current = state.updated_at;
      queuePendingPlayback(state);
      void client
        .updateEpisodeState(
          ep.id,
          {
            position_sec: state.position_sec,
            duration_sec: state.duration_sec,
            played: state.played,
            updated_at: state.updated_at,
          },
          { keepalive: true },
        )
        .catch(() => {});
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnHide();
      }
    };
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushOnHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [client]);

  // Linux desktop / browser Media Session API integration (MPRIS / media keys)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentEpisode) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentEpisode.title,
      artist: currentPodcast?.title || 'Foonpod',
      album: currentPodcast?.author || '',
      artwork: currentEpisode.image_url
        ? [{ src: currentEpisode.image_url, sizes: '512x512', type: 'image/jpeg' }]
        : [],
    });
    navigator.mediaSession.setActionHandler('play', () => void audioRef.current?.play());
    navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
    navigator.mediaSession.setActionHandler('seekbackward', () => skipBy(-15));
    navigator.mediaSession.setActionHandler('seekforward', () => skipBy(30));
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime !== undefined) seek(details.seekTime);
    });
  }, [currentEpisode, currentPodcast, seek, skipBy]);

  return (
    <PlayerContext.Provider
      value={{
        currentEpisode,
        currentPodcast,
        isPlaying,
        isLocalSource,
        currentTime,
        duration,
        playbackRate,
        volume,
        skippedBanner,
        playEpisode,
        togglePlay,
        seek,
        skipBy,
        setPlaybackRate,
        setVolume,
        undoSkip,
        dismissSkipBanner,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}
