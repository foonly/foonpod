CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    activity_retention_days INTEGER NOT NULL DEFAULT 30,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    episode_id TEXT NOT NULL,
    podcast_id TEXT NOT NULL DEFAULT '',
    episode_title TEXT NOT NULL DEFAULT '',
    podcast_title TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    position_sec REAL NOT NULL DEFAULT 0,
    occurred_at TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    device_name TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_user_created ON activity_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_user_occurred ON activity_events(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_user_episode ON activity_events(user_id, episode_id, occurred_at DESC);
