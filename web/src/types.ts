export interface User {
  id: string;
  username: string;
  created_at: string;
}

export interface Device {
  id: string;
  user_id: string;
  name: string;
  platform: string;
  last_seen_at: string;
}

export interface AuthSession {
  token: string;
  deviceId: string;
  user: User;
  serverUrl: string; // empty string = same origin
}

export interface Podcast {
  id: string;
  feed_url: string;
  title: string;
  author: string;
  description: string;
  image_url: string;
  last_fetched_at: string | null;
  subscribed_at?: string;
  unsubscribed_at?: string | null;
  updated_at?: string;
  include_filter?: string;
  exclude_filter?: string;
  episode_count?: number;
  unplayed_count?: number;
}

export interface PlaybackState {
  episode_id: string;
  position_sec: number;
  duration_sec: number;
  played: boolean;
  updated_at: string;
  updated_by_device_id?: string;
}

export type AdCategory = 'host_read' | 'inserted_ad' | 'self_sponsor';

export interface EpisodeSegment {
  id: string;
  episode_id: string;
  start_sec: number;
  end_sec: number;
  kind: 'ad' | 'intro' | 'outro' | 'chapter' | string;
  category?: AdCategory | string;
  label: string;
  start_quote?: string;
  end_quote?: string;
  source: string;
  confidence: number;
  created_at: string;
}

export interface Episode {
  id: string;
  podcast_id: string;
  guid: string;
  title: string;
  description: string;
  audio_url: string;
  audio_mime: string;
  audio_bytes: number;
  duration_sec: number;
  image_url: string;
  published_at: string;
  created_at: string;
  playback_state?: PlaybackState;
  segments?: EpisodeSegment[];
}

export interface SearchResult {
  feed_url: string;
  title: string;
  author: string;
  artwork_url: string;
  genre: string;
}

export interface UserSettings {
  activity_retention_days: number;
  updated_at?: string;
}

export type ActivityEventType = 'play_start' | 'play_stop' | string;

export interface ActivityEvent {
  id: string;
  episode_id: string;
  podcast_id?: string;
  episode_title?: string;
  podcast_title?: string;
  event_type: ActivityEventType;
  position_sec: number;
  occurred_at: string;
  device_id?: string;
  device_name?: string;
  platform?: string;
  source?: string;
  created_at?: string;
}

export interface SyncResponse {
  server_time: string;
  podcasts: Podcast[];
  episodes: Episode[];
  playback_states: PlaybackState[];
  queue: string[];
  queue_updated_at: string;
  segments: EpisodeSegment[];
  activity_events?: ActivityEvent[];
  user_settings?: UserSettings;
}

export interface TranscriptUtterance {
  start_sec: number;
  end_sec: number;
  text: string;
}

export interface EpisodeTranscript {
  episode_id: string;
  source: string;
  utterances: TranscriptUtterance[];
  created_at: string;
}

export interface Invite {
  code: string;
  created_by_user_id: string;
  note: string;
  used_by_user_id?: string | null;
  used_by_username?: string;
  used_at?: string | null;
  created_at: string;
}

export type AdDetectMode = 'full' | 'transcribe' | 'classify';

export interface AdDetectionJob {
  episode_id: string;
  mode: AdDetectMode | string;
  status: 'pending' | 'running' | 'completed' | 'failed' | string;
  error?: string;
  segments_found: number;
  created_at?: string;
  updated_at?: string;
}

export interface TranscriptSummary {
  exists: boolean;
  source: string;
  utterance_count: number;
  end_sec: number;
  created_at: string;
}

export interface TranscriptSanity {
  status: 'ok' | 'suspicious' | 'unknown';
  warnings: string[];
  audio_duration_sec: number;
  duration_source: 'cached_file' | 'rss' | 'unknown' | string;
  transcript_end_sec: number;
  utterance_count: number;
}

export interface EpisodeAnalysisStatus {
  configured: boolean;
  stt_configured: boolean;
  llm_configured: boolean;
  job: AdDetectionJob | null;
  transcript: TranscriptSummary;
  audio_cached: boolean;
  audio_duration_sec: number;
  duration_source: 'cached_file' | 'rss' | 'unknown' | string;
  sanity: TranscriptSanity;
}
