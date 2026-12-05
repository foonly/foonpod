CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY,
    created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    used_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
);
