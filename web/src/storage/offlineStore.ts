import type { AuthSession, PlaybackState } from '../types';

const SESSION_KEY = 'foonpod:session';
const CURSOR_KEY = 'foonpod:sync_cursor';
const OUTBOX_PLAYBACK_KEY = 'foonpod:outbox_playback';
const OUTBOX_QUEUE_KEY = 'foonpod:outbox_queue';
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
