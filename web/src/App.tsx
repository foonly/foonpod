import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Headphones,
  History,
  Library,
  ListMusic,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { ApiError, FoonpodClient } from './api/client';
import { AuthView } from './components/AuthView';
import { PlayerBar } from './components/PlayerBar';
import { ActivityPage } from './pages/ActivityPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { LibraryPage } from './pages/LibraryPage';
import { PodcastDetailPage } from './pages/PodcastDetailPage';
import { QueuePage } from './pages/QueuePage';
import { SettingsPage } from './pages/SettingsPage';
import { PlayerProvider } from './player/PlayerContext';
import {
  clearAllDownloadedAudio,
  downloadEpisodeAudio,
  listDownloadedAudioSizes,
  removeDownloadedAudio,
} from './storage/audioCache';
import {
  clearPendingActivityMatching,
  clearPendingPlaybackMatching,
  clearPendingQueueIfMatching,
  loadCachedActivityEvents,
  loadPendingActivityEvents,
  loadPendingPlayback,
  loadPendingQueue,
  loadPendingUserSettings,
  loadPrefs,
  loadSession,
  loadSyncCursor,
  mergeActivityEvents,
  pruneActivityByRetention,
  queuePendingPlayback,
  removePendingPlaybackIfMatching,
  saveCachedActivityEvents,
  savePendingQueue,
  savePendingUserSettings,
  savePrefs,
  saveSession,
  saveSyncCursor,
  type UserPrefs,
} from './storage/offlineStore';
import { applyTheme, subscribeSystemTheme } from './utils/theme';
import type { ActivityEvent, AuthSession, Episode, PlaybackState, Podcast } from './types';

type Tab = 'library' | 'queue' | 'activity' | 'discover' | 'settings';

interface RouteState {
  tab: Tab;
  podcastId: string | null;
}

function parseHashRoute(hash: string): RouteState {
  const clean = hash.replace(/^#\/?/, '').trim();
  if (!clean || clean === 'library') return { tab: 'library', podcastId: null };
  if (clean === 'queue') return { tab: 'queue', podcastId: null };
  if (clean === 'activity') return { tab: 'activity', podcastId: null };
  if (clean === 'discover') return { tab: 'discover', podcastId: null };
  if (clean === 'settings') return { tab: 'settings', podcastId: null };
  if (clean.startsWith('podcast/')) {
    const id = decodeURIComponent(clean.slice('podcast/'.length));
    if (id) return { tab: 'library', podcastId: id };
  }
  return { tab: 'library', podcastId: null };
}

function buildHashRoute(tab: Tab, podcastId: string | null): string {
  if (podcastId) return `#/podcast/${encodeURIComponent(podcastId)}`;
  return `#/${tab}`;
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const initialRoute = useMemo(() => parseHashRoute(window.location.hash), []);
  const [tab, setTab] = useState<Tab>(initialRoute.tab);
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(initialRoute.podcastId);

  const navigate = useCallback((nextTab: Tab, nextPodcastId: string | null = null) => {
    const targetHash = buildHashRoute(nextTab, nextPodcastId);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setTab(nextTab);
    setSelectedPodcastId(nextPodcastId);
  }, []);

  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, '', buildHashRoute(tab, selectedPodcastId));
    }
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      setTab(parsed.tab);
      setSelectedPodcastId(parsed.podcastId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [episodesById, setEpisodesById] = useState<Record<string, Episode>>({});
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(() =>
    loadCachedActivityEvents(loadPrefs().activityRetentionDays),
  );
  const retentionDaysRef = useRef(prefs.activityRetentionDays);
  retentionDaysRef.current = prefs.activityRetentionDays;
  const [downloadedSizes, setDownloadedSizes] = useState<Record<string, number>>({});
  const downloadedIds = useMemo(() => new Set(Object.keys(downloadedSizes)), [downloadedSizes]);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [syncing, setSyncing] = useState(false);
  const [refreshingPodcast, setRefreshingPodcast] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [detectStatusByEp, setDetectStatusByEp] = useState<Record<string, string>>({});
  const [isAdmin, setIsAdmin] = useState(false);

  const client = useMemo(() => {
    const c = new FoonpodClient();
    c.setSession(session);
    return c;
  }, [session]);

  const podcastsById = useMemo(() => {
    const map: Record<string, Podcast> = {};
    for (const p of podcasts) map[p.id] = p;
    return map;
  }, [podcasts]);

  const subscribedUrls = useMemo(() => new Set(podcasts.map((p) => p.feed_url)), [podcasts]);

  const handleSignOut = useCallback(() => {
    saveSession(null);
    setSession(null);
    setIsAdmin(false);
    setPodcasts([]);
    setEpisodesById({});
    setQueueIds([]);
    setActivityEvents([]);
    setSelectedPodcastId(null);
  }, []);

  // Load locally downloaded audio index & sizes on mount
  useEffect(() => {
    void listDownloadedAudioSizes().then(setDownloadedSizes);
  }, []);

  const syncInFlightRef = useRef(false);

  const syncWithServer = useCallback(
    async (fullRefresh = false) => {
      if (!session || syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setSyncing(true);
      try {
        const pendingPlayback = Object.values(loadPendingPlayback());
        const pendingQueue = loadPendingQueue();
        const pendingActivity = loadPendingActivityEvents();
        const pendingSettings = loadPendingUserSettings();
        const since = fullRefresh ? '' : loadSyncCursor();

        const delta = await client.sync({
          since,
          playback_updates: pendingPlayback,
          queue_update: pendingQueue,
          activity_events: pendingActivity.length > 0 ? pendingActivity : undefined,
          user_settings: pendingSettings ?? undefined,
        });

        clearPendingPlaybackMatching(pendingPlayback);
        if (pendingQueue) {
          clearPendingQueueIfMatching(pendingQueue.updated_at);
        }
        if (pendingActivity.length > 0) {
          clearPendingActivityMatching(pendingActivity.map((e) => e.id));
        }
        if (pendingSettings) {
          savePendingUserSettings(null);
        }
        saveSyncCursor(delta.server_time);
        setLastSyncedAt(delta.server_time);
        if (!loadPendingQueue()) {
          setQueueIds(delta.queue ?? []);
        }

        let effectiveRetention = retentionDaysRef.current;
        if (delta.user_settings && delta.user_settings.activity_retention_days > 0) {
          effectiveRetention = delta.user_settings.activity_retention_days;
          retentionDaysRef.current = effectiveRetention;
          setPrefs((prev) => {
            if (prev.activityRetentionDays === effectiveRetention) return prev;
            const next = { ...prev, activityRetentionDays: effectiveRetention };
            savePrefs(next);
            return next;
          });
        }

        setActivityEvents((prev) => {
          const merged = mergeActivityEvents(
            fullRefresh ? [] : prev,
            delta.activity_events ?? [],
            effectiveRetention,
          );
          saveCachedActivityEvents(merged);
          return merged;
        });

        // Refresh full subscribed list for accurate unplayed counts
        const list = await client.listPodcasts();
        setPodcasts(list);

        // Merge episodes, playback states, and segments (respecting LWW against newer local state)
        setEpisodesById((prev) => {
          const next = { ...prev };
          for (const ep of delta.episodes ?? []) {
            next[ep.id] = {
              ...next[ep.id],
              ...ep,
              playback_state: ep.playback_state ?? next[ep.id]?.playback_state,
              segments: ep.segments ?? next[ep.id]?.segments,
            };
          }
          for (const ps of delta.playback_states ?? []) {
            if (next[ps.episode_id]) {
              const existingPs = next[ps.episode_id].playback_state;
              const existingMs = existingPs?.updated_at ? Date.parse(existingPs.updated_at) : 0;
              const remoteMs = ps.updated_at ? Date.parse(ps.updated_at) : 0;
              if (!existingPs || !Number.isFinite(existingMs) || remoteMs >= existingMs) {
                next[ps.episode_id] = { ...next[ps.episode_id], playback_state: ps };
              }
            }
          }
          for (const seg of delta.segments ?? []) {
            const ep = next[seg.episode_id];
            if (ep) {
              const existing = ep.segments ?? [];
              if (!existing.some((s) => s.id === seg.id)) {
                next[seg.episode_id] = { ...ep, segments: [...existing, seg] };
              }
            }
          }
          return next;
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleSignOut();
        }
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
      }
    },
    [client, handleSignOut, session],
  );

  // Initial sync + periodic background sync + window focus / visibility sync
  useEffect(() => {
    if (!session) return;
    if (window.location.hash.startsWith('#/invite/')) {
      window.history.replaceState(null, '', '#/library');
    }
    void client
      .me()
      .then((res) => setIsAdmin(Boolean(res.is_admin)))
      .catch(() => {});
    void syncWithServer(true);
    const interval = window.setInterval(() => void syncWithServer(false), 60_000);
    const onFocus = () => void syncWithServer(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncWithServer(false);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [session, syncWithServer]);

  // Fetch episodes whenever a podcast is opened
  useEffect(() => {
    if (!session || !selectedPodcastId) return;
    void client.listEpisodes(selectedPodcastId).then((eps) => {
      setEpisodesById((prev) => {
        const next = { ...prev };
        for (const ep of eps) {
          next[ep.id] = ep;
        }
        return next;
      });
    });
  }, [client, selectedPodcastId, session]);

  const handleRemoveDownload = useCallback(async (epId: string) => {
    await removeDownloadedAudio(epId);
    setDownloadedSizes((prev) => {
      const next = { ...prev };
      delete next[epId];
      return next;
    });
  }, []);

  const queueIdsRef = useRef(queueIds);
  queueIdsRef.current = queueIds;

  const handleUpdateQueue = useCallback(
    (nextIds: string[]) => {
      queueIdsRef.current = nextIds;
      setQueueIds(nextIds);
      savePendingQueue(nextIds);
      void syncWithServer(false);
    },
    [syncWithServer],
  );

  const handleAddToQueue = useCallback(
    (epId: string) => {
      if (queueIds.includes(epId)) return;
      handleUpdateQueue([...queueIds, epId]);
    },
    [handleUpdateQueue, queueIds],
  );

  const handleProgressSync = useCallback(
    (state: PlaybackState, immediate = false) => {
      setEpisodesById((prev) => {
        const ep = prev[state.episode_id];
        if (!ep) return prev;
        return { ...prev, [state.episode_id]: { ...ep, playback_state: state } };
      });
      if (state.played && prefs.autoDeletePlayed && downloadedIds.has(state.episode_id)) {
        void handleRemoveDownload(state.episode_id);
      }
      if (state.played && queueIdsRef.current.includes(state.episode_id)) {
        handleUpdateQueue(queueIdsRef.current.filter((id) => id !== state.episode_id));
        return;
      }
      if (immediate && session) {
        void client
          .updateEpisodeState(state.episode_id, {
            position_sec: state.position_sec,
            duration_sec: state.duration_sec,
            played: state.played,
            updated_at: state.updated_at,
          })
          .then((res) => {
            removePendingPlaybackIfMatching(state.episode_id, state.updated_at);
            if (!res.applied && res.playback_state) {
              const serverPs = res.playback_state;
              setEpisodesById((prev) => {
                const ep = prev[serverPs.episode_id];
                if (!ep) return prev;
                return { ...prev, [serverPs.episode_id]: { ...ep, playback_state: serverPs } };
              });
            }
          })
          .catch(() => {
            // Remains in offline outbox until next sync
          });
      }
    },
    [client, downloadedIds, handleRemoveDownload, handleUpdateQueue, prefs.autoDeletePlayed, session],
  );

  const handleEpisodeEnded = useCallback(
    (ep: Episode) => {
      if (queueIdsRef.current.includes(ep.id)) {
        handleUpdateQueue(queueIdsRef.current.filter((id) => id !== ep.id));
      }
    },
    [handleUpdateQueue],
  );

  const handleDownload = useCallback(
    async (ep: Episode) => {
      setDownloadProgress((p) => ({ ...p, [ep.id]: 1 }));
      try {
        const size = await downloadEpisodeAudio(ep, client, (pct) => {
          setDownloadProgress((p) => ({ ...p, [ep.id]: pct }));
        });
        setDownloadedSizes((prev) => ({ ...prev, [ep.id]: size }));
      } finally {
        setDownloadProgress((p) => {
          const next = { ...p };
          delete next[ep.id];
          return next;
        });
      }
    },
    [client],
  );

  const handleTogglePlayed = useCallback(
    (ep: Episode) => {
      const nextPlayed = !(ep.playback_state?.played ?? false);
      const state: PlaybackState = {
        episode_id: ep.id,
        position_sec: nextPlayed ? ep.duration_sec : 0,
        duration_sec: ep.duration_sec,
        played: nextPlayed,
        updated_at: new Date().toISOString(),
      };
      queuePendingPlayback(state);
      handleProgressSync(state, true);
    },
    [handleProgressSync],
  );

  const handleAddAdSegment = useCallback(
    async (ep: Episode, startSec: number, endSec: number, category: string, label: string) => {
      const created = await client.createSegment(ep.id, {
        start_sec: startSec,
        end_sec: endSec,
        kind: 'ad',
        category,
        label,
      });
      setEpisodesById((prev) => {
        const cur = prev[ep.id];
        if (!cur) return prev;
        return {
          ...prev,
          [ep.id]: { ...cur, segments: [...(cur.segments ?? []), created] },
        };
      });
    },
    [client],
  );

  const handleDeleteSegment = useCallback(
    async (epId: string, segmentId: string) => {
      await client.deleteSegment(segmentId);
      setEpisodesById((prev) => {
        const cur = prev[epId];
        if (!cur) return prev;
        return {
          ...prev,
          [epId]: {
            ...cur,
            segments: (cur.segments ?? []).filter((s) => s.id !== segmentId),
          },
        };
      });
    },
    [client],
  );

  const handleDetectAds = useCallback(
    async (ep: Episode, force = false) => {
      setDetectStatusByEp((m) => ({
        ...m,
        [ep.id]: force ? 'Re-detecting ads...' : 'Detecting ads...',
      }));
      try {
        const initial = await client.triggerAdDetect(ep.id, force);
        if (!force && initial.job?.status === 'completed') {
          setDetectStatusByEp((m) => ({
            ...m,
            [ep.id]: `Found ${initial.job.segments_found} ads`,
          }));
          const targetPodId = selectedPodcastId || ep.podcast_id;
          if (targetPodId) {
            const eps = await client.listEpisodes(targetPodId);
            setEpisodesById((prev) => {
              const next = { ...prev };
              for (const item of eps) next[item.id] = item;
              return next;
            });
          }
          return;
        }
        // Poll job status until completed or failed
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          const res = await client.getAdDetectStatus(ep.id);
          const status = res.job?.status;
          if (status === 'completed') {
            setDetectStatusByEp((m) => ({
              ...m,
              [ep.id]: `Found ${res.job?.segments_found ?? 0} ads`,
            }));
            const targetPodId = selectedPodcastId || ep.podcast_id;
            if (targetPodId) {
              const eps = await client.listEpisodes(targetPodId);
              setEpisodesById((prev) => {
                const next = { ...prev };
                for (const item of eps) next[item.id] = item;
                return next;
              });
            }
            return;
          }
          if (status === 'failed') {
            setDetectStatusByEp((m) => ({
              ...m,
              [ep.id]: `Failed: ${res.job?.error || 'error'}`,
            }));
            return;
          }
        }
      } catch (err) {
        setDetectStatusByEp((m) => ({
          ...m,
          [ep.id]: err instanceof Error ? err.message : 'Ad detect error',
        }));
      }
    },
    [client, selectedPodcastId],
  );

  const handleRefreshEpisode = useCallback(
    async (ep: Episode) => {
      const targetPodId = ep.podcast_id || selectedPodcastId;
      if (!targetPodId) return;
      const eps = await client.listEpisodes(targetPodId);
      setEpisodesById((prev) => {
        const next = { ...prev };
        for (const item of eps) next[item.id] = item;
        return next;
      });
    },
    [client, selectedPodcastId],
  );

  const handleActivityEvent = useCallback(
    (ev: ActivityEvent) => {
      setActivityEvents((prev) => {
        const merged = mergeActivityEvents(prev, [ev], retentionDaysRef.current);
        saveCachedActivityEvents(merged);
        return merged;
      });
      void client
        .createActivity([ev])
        .then(() => {
          clearPendingActivityMatching([ev.id]);
        })
        .catch(() => {
          // Stays queued in outbox until next sync
        });
    },
    [client],
  );

  const handleUpdateRetentionDays = useCallback(
    (days: number) => {
      const clamped = Math.max(1, Math.min(3650, Math.round(days)));
      retentionDaysRef.current = clamped;
      setPrefs((prev) => {
        const next = { ...prev, activityRetentionDays: clamped };
        savePrefs(next);
        return next;
      });
      setActivityEvents((prev) => {
        const pruned = pruneActivityByRetention(prev, clamped);
        saveCachedActivityEvents(pruned);
        return pruned;
      });
      const payload = {
        activity_retention_days: clamped,
        updated_at: new Date().toISOString(),
      };
      savePendingUserSettings(payload);
      void client
        .updateSettings(payload)
        .then(() => {
          savePendingUserSettings(null);
        })
        .catch(() => {
          // Stays pending until next sync
        });
    },
    [client],
  );

  const handleClearActivity = useCallback(() => {
    setActivityEvents([]);
    saveCachedActivityEvents([]);
    void client.clearActivity().catch(() => {});
  }, [client]);

  const handleUpdatePrefs = useCallback((next: UserPrefs) => {
    setPrefs(next);
    savePrefs(next);
  }, []);

  useEffect(() => {
    applyTheme(prefs.theme);
    if (prefs.theme !== 'system') return;
    return subscribeSystemTheme(() => applyTheme('system'));
  }, [prefs.theme]);

  if (!session) {
    return (
      <AuthView
        onAuthenticated={(s) => {
          saveSession(s);
          setSession(s);
        }}
      />
    );
  }

  const selectedPodcast = selectedPodcastId ? podcastsById[selectedPodcastId] ?? null : null;
  const selectedEpisodes = selectedPodcastId
    ? Object.values(episodesById)
        .filter((e) => e.podcast_id === selectedPodcastId)
        .sort((a, b) => b.published_at.localeCompare(a.published_at))
    : [];

  return (
    <PlayerProvider
      client={client}
      episodesById={episodesById}
      autoSkipAds={prefs.autoSkipAds}
      skipCategories={prefs.skipCategories}
      adSkipSound={prefs.adSkipSound}
      initialRate={prefs.playbackRate}
      onPlaybackRateChange={(rate) => handleUpdatePrefs({ ...prefs, playbackRate: rate })}
      onProgressSync={handleProgressSync}
      onEpisodeEnded={handleEpisodeEnded}
      onActivityEvent={handleActivityEvent}
    >
      <div className="flex h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Sidebar */}
          <aside className="hidden w-56 shrink-0 flex-col border-r border-zinc-200 bg-white p-4 md:flex dark:border-zinc-800/80 dark:bg-zinc-950">
            <div className="mb-6 flex items-center gap-2.5 px-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Headphones className="h-4 w-4" />
              </div>
              <span className="text-base font-semibold tracking-tight text-zinc-900 dark:text-white">
                Foonpod
              </span>
            </div>

            <nav className="space-y-1">
              {(
                [
                  { id: 'library', label: 'Library', icon: Library },
                  { id: 'queue', label: `Up Next (${queueIds.length})`, icon: ListMusic },
                  { id: 'activity', label: 'Activity', icon: History },
                  { id: 'discover', label: 'Discover', icon: Compass },
                  { id: 'settings', label: 'Settings', icon: Settings },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id && !selectedPodcast;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id, null)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-600/15 dark:text-indigo-300'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="mt-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-zinc-800/80 dark:bg-zinc-900/50 dark:text-zinc-400">
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-900 dark:text-zinc-200">
                  {session.user.username}
                </span>
                <button
                  type="button"
                  onClick={() => void syncWithServer(false)}
                  title="Sync now"
                  className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                {lastSyncedAt
                  ? `Synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
                  : 'Syncing...'}
              </div>
            </div>
          </aside>

          {/* Main Content */}
          <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            {/* Mobile Nav */}
            <div className="mb-5 flex items-center gap-2 overflow-x-auto pb-1 md:hidden">
              {(['library', 'queue', 'activity', 'discover', 'settings'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => navigate(t, null)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                    tab === t && !selectedPodcast
                      ? 'bg-indigo-600 text-white'
                      : 'bg-zinc-200/80 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="mx-auto max-w-6xl">
              {selectedPodcast ? (
                <PodcastDetailPage
                  client={client}
                  podcast={selectedPodcast}
                  episodes={selectedEpisodes}
                  downloadedIds={downloadedIds}
                  downloadProgress={downloadProgress}
                  queueIds={queueIds}
                  refreshing={refreshingPodcast}
                  onBack={() => navigate('library', null)}
                  onRefresh={async () => {
                    setRefreshingPodcast(true);
                    try {
                      await client.refreshPodcast(selectedPodcast.id);
                      const eps = await client.listEpisodes(selectedPodcast.id);
                      setEpisodesById((prev) => {
                        const next = { ...prev };
                        for (const ep of eps) next[ep.id] = ep;
                        return next;
                      });
                    } finally {
                      setRefreshingPodcast(false);
                    }
                  }}
                  onUnsubscribe={async () => {
                    await client.unsubscribePodcast(selectedPodcast.id);
                    navigate('library', null);
                    await syncWithServer(true);
                  }}
                  onUpdateFilters={async (includeFilter, excludeFilter) => {
                    const updated = await client.updatePodcastFilters(selectedPodcast.id, {
                      include_filter: includeFilter,
                      exclude_filter: excludeFilter,
                    });
                    setPodcasts((prev) =>
                      prev.map((p) =>
                        p.id === selectedPodcast.id
                          ? {
                              ...p,
                              include_filter: updated.include_filter,
                              exclude_filter: updated.exclude_filter,
                            }
                          : p,
                      ),
                    );
                    const refreshed = await client.listPodcasts();
                    setPodcasts(refreshed);
                  }}
                  onDownload={(ep) => void handleDownload(ep)}
                  onRemoveDownload={(id) => void handleRemoveDownload(id)}
                  onTogglePlayed={handleTogglePlayed}
                  onAddToQueue={handleAddToQueue}
                  onAddAdSegment={handleAddAdSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onDetectAds={(ep, force) => void handleDetectAds(ep, force)}
                  onRefreshEpisode={handleRefreshEpisode}
                  detectStatusByEp={detectStatusByEp}
                />
              ) : tab === 'library' ? (
                <LibraryPage
                  client={client}
                  podcasts={podcasts}
                  podcastsById={podcastsById}
                  episodesById={episodesById}
                  queueIds={queueIds}
                  downloadedIds={downloadedIds}
                  downloadProgress={downloadProgress}
                  detectStatusByEp={detectStatusByEp}
                  syncing={syncing}
                  onSelectPodcast={(p) => navigate('library', p.id)}
                  onGoDiscover={() => navigate('discover', null)}
                  onSyncNow={() => void syncWithServer(false)}
                  onDownload={(ep) => void handleDownload(ep)}
                  onRemoveDownload={(id) => void handleRemoveDownload(id)}
                  onTogglePlayed={handleTogglePlayed}
                  onAddToQueue={handleAddToQueue}
                  onAddAdSegment={handleAddAdSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onDetectAds={(ep, force) => void handleDetectAds(ep, force)}
                  onRefreshEpisode={handleRefreshEpisode}
                />
              ) : tab === 'queue' ? (
                <QueuePage
                  client={client}
                  queueIds={queueIds}
                  episodesById={episodesById}
                  podcastsById={podcastsById}
                  downloadedIds={downloadedIds}
                  downloadProgress={downloadProgress}
                  detectStatusByEp={detectStatusByEp}
                  onUpdateQueue={handleUpdateQueue}
                  onAddToQueue={handleAddToQueue}
                  onOpenPodcast={(p) => navigate('library', p.id)}
                  onDownload={(ep) => void handleDownload(ep)}
                  onRemoveDownload={(id) => void handleRemoveDownload(id)}
                  onTogglePlayed={handleTogglePlayed}
                  onAddAdSegment={handleAddAdSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onDetectAds={(ep, force) => void handleDetectAds(ep, force)}
                  onRefreshEpisode={handleRefreshEpisode}
                />
              ) : tab === 'activity' ? (
                <ActivityPage
                  events={activityEvents}
                  episodesById={episodesById}
                  podcastsById={podcastsById}
                  retentionDays={prefs.activityRetentionDays}
                  onClearActivity={handleClearActivity}
                />
              ) : tab === 'discover' ? (
                <DiscoverPage
                  client={client}
                  subscribedUrls={subscribedUrls}
                  onSubscribed={() => syncWithServer(true)}
                />
              ) : (
                <SettingsPage
                  session={session}
                  isAdmin={isAdmin}
                  client={client}
                  prefs={prefs}
                  downloadedEpisodes={Array.from(downloadedIds)
                    .map((id) => episodesById[id])
                    .filter(Boolean)}
                  downloadedSizes={downloadedSizes}
                  podcastsById={podcastsById}
                  lastSyncedAt={lastSyncedAt}
                  onUpdatePrefs={handleUpdatePrefs}
                  onUpdateRetentionDays={handleUpdateRetentionDays}
                  onRemoveDownload={(id) => void handleRemoveDownload(id)}
                  onExportOPML={async () => {
                    const xml = await client.exportOPML();
                    const blob = new Blob([xml], { type: 'application/xml' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'foonpod-subscriptions.opml';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  onClearDownloads={async () => {
                    await clearAllDownloadedAudio();
                    setDownloadedSizes({});
                  }}
                  onSignOut={handleSignOut}
                />
              )}
            </div>
          </main>
        </div>

        <PlayerBar client={client} activityEvents={activityEvents} />
      </div>
    </PlayerProvider>
  );
}
export default App;
