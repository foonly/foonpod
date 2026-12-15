import type { ActivityEvent, AuthSession, PlaybackState, UserSettings } from '../types';

const SESSION_KEY = 'foonpod:session';
const CURSOR_KEY = 'foonpod:sync_cursor';
const OUTBOX_PLAYBACK_KEY = 'foonpod:outbox_playback';
const OUTBOX_QUEUE_KEY = 'foonpod:outbox_queue';
const OUTBOX_ACTIVITY_KEY = 'foonpod:outbox_activity';
const CACHE_ACTIVITY_KEY = 'foonpod:activity_events';
const OUTBOX_SETTINGS_KEY = 'foonpod:outbox_settings';
const PREFS_KEY = 'foonpod:prefs';

export type ThemeMode = 'system' | 'dark' | 'light';

export interface SkipCategories {
  host_read: boolean;
  inserted_ad: boolean;
  self_sponsor: boolean;
}

export interface UserPrefs {
  autoSkipAds: boolean;
  skipCategories: SkipCategories;
  adSkipSound: boolean;
  autoDeletePlayed: boolean;
  playbackRate: number;
  theme: ThemeMode;
  activityRetentionDays: number;
}

const DEFAULT_PREFS: UserPrefs = {
  autoSkipAds: true,
  skipCategories: {
    host_read: true,
    inserted_ad: true,
    self_sponsor: true,
  },
  adSkipSound: true,
  autoDeletePlayed: true,
  playbackRate: 1.0,
  theme: 'system',
  activityRetentionDays: 30,
};

export function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null) {
  if (!session) {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(CURSOR_KEY);
    localStorage.removeItem(OUTBOX_ACTIVITY_KEY);
    localStorage.removeItem(CACHE_ACTIVITY_KEY);
    localStorage.removeItem(OUTBOX_SETTINGS_KEY);
    return;
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function loadSyncCursor(): string {
  return localStorage.getItem(CURSOR_KEY) ?? '';
}

export function saveSyncCursor(cursor: string) {
  localStorage.setItem(CURSOR_KEY, cursor);
}

export function loadPendingPlayback(): Record<string, PlaybackState> {
  try {
    const raw = localStorage.getItem(OUTBOX_PLAYBACK_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PlaybackState>) : {};
  } catch {
    return {};
  }
}

export function queuePendingPlayback(state: PlaybackState) {
  const map = loadPendingPlayback();
  map[state.episode_id] = state;
  localStorage.setItem(OUTBOX_PLAYBACK_KEY, JSON.stringify(map));
}

export function clearPendingPlayback() {
  localStorage.removeItem(OUTBOX_PLAYBACK_KEY);
}

export function removePendingPlaybackIfMatching(episodeId: string, updatedAt: string) {
  const map = loadPendingPlayback();
  if (map[episodeId]?.updated_at !== updatedAt) return;
  delete map[episodeId];
  if (Object.keys(map).length === 0) {
    localStorage.removeItem(OUTBOX_PLAYBACK_KEY);
  } else {
    localStorage.setItem(OUTBOX_PLAYBACK_KEY, JSON.stringify(map));
  }
}

export function clearPendingPlaybackMatching(sent: PlaybackState[]) {
  if (sent.length === 0) return;
  const map = loadPendingPlayback();
  let changed = false;
  for (const item of sent) {
    if (map[item.episode_id]?.updated_at === item.updated_at) {
      delete map[item.episode_id];
      changed = true;
    }
  }
  if (!changed) return;
  if (Object.keys(map).length === 0) {
    localStorage.removeItem(OUTBOX_PLAYBACK_KEY);
  } else {
    localStorage.setItem(OUTBOX_PLAYBACK_KEY, JSON.stringify(map));
  }
}

export function loadPendingQueue(): { episode_ids: string[]; updated_at: string } | null {
  try {
    const raw = localStorage.getItem(OUTBOX_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as { episode_ids: string[]; updated_at: string }) : null;
  } catch {
    return null;
  }
}

export function savePendingQueue(episodeIds: string[]) {
  localStorage.setItem(
    OUTBOX_QUEUE_KEY,
    JSON.stringify({ episode_ids: episodeIds, updated_at: new Date().toISOString() }),
  );
}

export function clearPendingQueue() {
  localStorage.removeItem(OUTBOX_QUEUE_KEY);
}

export function clearPendingQueueIfMatching(updatedAt: string) {
  const cur = loadPendingQueue();
  if (cur && cur.updated_at === updatedAt) {
    localStorage.removeItem(OUTBOX_QUEUE_KEY);
  }
}

export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    const theme: ThemeMode =
      parsed.theme === 'dark' || parsed.theme === 'light' || parsed.theme === 'system'
        ? parsed.theme
        : DEFAULT_PREFS.theme;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      theme,
      skipCategories: {
        ...DEFAULT_PREFS.skipCategories,
        ...(parsed.skipCategories ?? {}),
      },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: UserPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export function loadPendingActivityEvents(): ActivityEvent[] {
  try {
    const raw = localStorage.getItem(OUTBOX_ACTIVITY_KEY);
    return raw ? (JSON.parse(raw) as ActivityEvent[]) : [];
  } catch {
    return [];
  }
}

export function queuePendingActivityEvent(event: ActivityEvent) {
  const list = loadPendingActivityEvents();
  if (!list.some((e) => e.id === event.id)) {
    list.push(event);
    localStorage.setItem(OUTBOX_ACTIVITY_KEY, JSON.stringify(list.slice(-500)));
  }
}

export function clearPendingActivityMatching(sentIds: string[]) {
  if (sentIds.length === 0) return;
  const sentSet = new Set(sentIds);
  const remaining = loadPendingActivityEvents().filter((e) => !sentSet.has(e.id));
  if (remaining.length === 0) {
    localStorage.removeItem(OUTBOX_ACTIVITY_KEY);
  } else {
    localStorage.setItem(OUTBOX_ACTIVITY_KEY, JSON.stringify(remaining));
  }
}

export function pruneActivityByRetention(events: ActivityEvent[], retentionDays: number): ActivityEvent[] {
  const days = Math.max(1, retentionDays || 30);
  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
  return events.filter((e) => {
    const ts = Date.parse(e.occurred_at);
    return !Number.isFinite(ts) || ts >= cutoffMs;
  });
}

export function mergeActivityEvents(
  existing: ActivityEvent[],
  incoming: ActivityEvent[],
  retentionDays: number,
): ActivityEvent[] {
  const map = new Map<string, ActivityEvent>();
  for (const ev of existing) map.set(ev.id, ev);
  for (const ev of incoming) map.set(ev.id, ev);
  const pruned = pruneActivityByRetention(Array.from(map.values()), retentionDays);
  pruned.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  return pruned.slice(0, 1000);
}

export function loadCachedActivityEvents(retentionDays = 30): ActivityEvent[] {
  try {
    const raw = localStorage.getItem(CACHE_ACTIVITY_KEY);
    const parsed = raw ? (JSON.parse(raw) as ActivityEvent[]) : [];
    return pruneActivityByRetention(parsed, retentionDays);
  } catch {
    return [];
  }
}

export function saveCachedActivityEvents(events: ActivityEvent[]) {
  if (events.length === 0) {
    localStorage.removeItem(CACHE_ACTIVITY_KEY);
  } else {
    localStorage.setItem(CACHE_ACTIVITY_KEY, JSON.stringify(events.slice(0, 1000)));
  }
}

export function loadPendingUserSettings(): UserSettings | null {
  try {
    const raw = localStorage.getItem(OUTBOX_SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as UserSettings) : null;
  } catch {
    return null;
  }
}

export function savePendingUserSettings(settings: UserSettings | null) {
  if (!settings) {
    localStorage.removeItem(OUTBOX_SETTINGS_KEY);
  } else {
    localStorage.setItem(OUTBOX_SETTINGS_KEY, JSON.stringify(settings));
  }
}
