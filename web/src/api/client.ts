import type {
  ActivityEvent,
  AdDetectMode,
  AdDetectionJob,
  AuthSession,
  Episode,
  EpisodeAnalysisStatus,
  EpisodeSegment,
  Invite,
  PlaybackState,
  Podcast,
  SearchResult,
  SyncResponse,
  UserSettings,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class FoonpodClient {
  private baseUrl: string;
  private token: string | null;

  constructor(baseUrl = '', token: string | null = null) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  setSession(session: AuthSession | null) {
    this.baseUrl = (session?.serverUrl ?? '').replace(/\/+$/, '');
    this.token = session?.token ?? null;
  }

  streamUrl(episodeId: string): string {
    const tokenParam = this.token ? `?token=${encodeURIComponent(this.token)}` : '';
    return `${this.baseUrl}/api/v1/episodes/${encodeURIComponent(episodeId)}/stream${tokenParam}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const msg =
        typeof data === 'object' && data !== null && 'error' in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status}`;
      throw new ApiError(res.status, msg);
    }
    return data as T;
  }

  async authStatus(): Promise<{ needs_setup: boolean; allow_registration: boolean }> {
    return this.request('/api/v1/auth/status');
  }

  async register(username: string, password: string, deviceName: string, inviteCode = '') {
    return this.request<{ token: string; device_id: string; user: AuthSession['user'] }>(
      '/api/v1/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          device_name: deviceName,
          platform: 'web',
          invite_code: inviteCode,
        }),
      },
    );
  }

  async login(username: string, password: string, deviceName: string) {
    return this.request<{ token: string; device_id: string; user: AuthSession['user'] }>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password, device_name: deviceName, platform: 'web' }),
      },
    );
  }

  async me(): Promise<{ user: AuthSession['user']; is_admin: boolean }> {
    return this.request('/api/v1/auth/me');
  }

  async listInvites(): Promise<Invite[]> {
    const res = await this.request<{ invites: Invite[] }>('/api/v1/invites');
    return res.invites ?? [];
  }

  async createInvite(note: string): Promise<Invite> {
    const res = await this.request<{ invite: Invite }>('/api/v1/invites', {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
    return res.invite;
  }

  async deleteInvite(code: string): Promise<void> {
    await this.request(`/api/v1/invites/${encodeURIComponent(code)}`, { method: 'DELETE' });
  }

  async listPodcasts(): Promise<Podcast[]> {
    const res = await this.request<{ podcasts: Podcast[] }>('/api/v1/podcasts');
    return res.podcasts ?? [];
  }

  async subscribePodcast(feedUrl: string): Promise<{ podcast: Podcast; episodes_found: number }> {
    return this.request('/api/v1/podcasts', {
      method: 'POST',
      body: JSON.stringify({ feed_url: feedUrl }),
    });
  }

  async unsubscribePodcast(podcastId: string): Promise<void> {
    await this.request(`/api/v1/podcasts/${encodeURIComponent(podcastId)}`, { method: 'DELETE' });
  }

  async updatePodcastFilters(
    podcastId: string,
    filters: { include_filter: string; exclude_filter: string },
  ): Promise<{ include_filter: string; exclude_filter: string }> {
    return this.request(`/api/v1/podcasts/${encodeURIComponent(podcastId)}/filters`, {
      method: 'PUT',
      body: JSON.stringify(filters),
    });
  }

  async refreshPodcast(podcastId: string): Promise<{ not_modified: boolean; episodes_found: number }> {
    return this.request(`/api/v1/podcasts/${encodeURIComponent(podcastId)}/refresh`, {
      method: 'POST',
    });
  }

  async listEpisodes(podcastId: string, limit = 150, offset = 0): Promise<Episode[]> {
    const res = await this.request<{ episodes: Episode[] }>(
      `/api/v1/podcasts/${encodeURIComponent(podcastId)}/episodes?limit=${limit}&offset=${offset}`,
    );
    return res.episodes ?? [];
  }

  async searchPodcasts(query: string): Promise<SearchResult[]> {
    const res = await this.request<{ results: SearchResult[] }>(
      `/api/v1/search?q=${encodeURIComponent(query)}`,
    );
    return res.results ?? [];
  }

  async importOPML(xmlText: string): Promise<{ total: number; imported: number; failed?: string[] }> {
    return this.request('/api/v1/opml/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: xmlText,
    });
  }

  async exportOPML(): Promise<string> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.baseUrl}/api/v1/opml/export`, { headers });
    if (!res.ok) throw new ApiError(res.status, 'Failed to export OPML');
    return res.text();
  }

  async sync(payload: {
    since?: string;
    playback_updates?: PlaybackState[];
    queue_update?: { episode_ids: string[]; updated_at: string } | null;
    activity_events?: ActivityEvent[];
    user_settings?: UserSettings | null;
  }): Promise<SyncResponse> {
    return this.request('/api/v1/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listActivity(episodeId?: string, limit = 200): Promise<ActivityEvent[]> {
    const params = new URLSearchParams();
    if (episodeId) params.set('episode_id', episodeId);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    const res = await this.request<{ events: ActivityEvent[] }>(
      `/api/v1/activity${qs ? `?${qs}` : ''}`,
    );
    return res.events ?? [];
  }

  async createActivity(
    events: ActivityEvent[],
    options?: { keepalive?: boolean },
  ): Promise<{ inserted: number }> {
    return this.request('/api/v1/activity', {
      method: 'POST',
      body: JSON.stringify({ events }),
      keepalive: options?.keepalive,
    });
  }

  async clearActivity(): Promise<{ deleted: number }> {
    return this.request('/api/v1/activity', { method: 'DELETE' });
  }

  async getSettings(): Promise<UserSettings> {
    return this.request('/api/v1/settings');
  }

  async updateSettings(settings: UserSettings): Promise<{ applied: boolean; settings: UserSettings }> {
    return this.request('/api/v1/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  }

  async updateEpisodeState(
    episodeId: string,
    state: Omit<PlaybackState, 'episode_id'>,
    options?: { keepalive?: boolean },
  ) {
    return this.request<{ applied: boolean; playback_state: PlaybackState }>(
      `/api/v1/episodes/${encodeURIComponent(episodeId)}/state`,
      {
        method: 'PUT',
        body: JSON.stringify(state),
        keepalive: options?.keepalive,
      },
    );
  }

  async createSegment(
    episodeId: string,
    segment: { start_sec: number; end_sec: number; kind: string; category?: string; label: string },
  ): Promise<EpisodeSegment> {
    const res = await this.request<{ segment: EpisodeSegment }>(
      `/api/v1/episodes/${encodeURIComponent(episodeId)}/segments`,
      {
        method: 'POST',
        body: JSON.stringify({ ...segment, source: 'manual', confidence: 1.0 }),
      },
    );
    return res.segment;
  }

  async deleteSegment(segmentId: string): Promise<void> {
    await this.request(`/api/v1/segments/${encodeURIComponent(segmentId)}`, { method: 'DELETE' });
  }

  async triggerAdDetect(
    episodeId: string,
    force = false,
    mode: AdDetectMode = 'full',
  ): Promise<{ job: AdDetectionJob }> {
    const params = new URLSearchParams();
    if (force) params.set('force', 'true');
    if (mode !== 'full') params.set('mode', mode);
    const qs = params.toString();
    return this.request(
      `/api/v1/episodes/${encodeURIComponent(episodeId)}/detect-ads${qs ? `?${qs}` : ''}`,
      { method: 'POST' },
    );
  }

  async getAdDetectStatus(episodeId: string): Promise<EpisodeAnalysisStatus> {
    return this.request(`/api/v1/episodes/${encodeURIComponent(episodeId)}/detect-ads`);
  }

  async getTranscript(episodeId: string): Promise<import('../types').EpisodeTranscript | null> {
    try {
      return await this.request(`/api/v1/episodes/${encodeURIComponent(episodeId)}/transcript`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }
}
