ALTER TABLE episodes ADD COLUMN transcript_url TEXT NOT NULL DEFAULT '';
ALTER TABLE episodes ADD COLUMN transcript_type TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS ad_detection_jobs (
    episode_id TEXT PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
    status TEXT NOT NULL, -- 'pending' | 'running' | 'completed' | 'failed'
    error TEXT NOT NULL DEFAULT '',
    segments_found INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ad_jobs_status ON ad_detection_jobs(status, created_at);
