CREATE TABLE IF NOT EXISTS episode_transcripts (
    episode_id TEXT PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
    utterances_json TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'whisper',
    created_at TEXT NOT NULL
);
