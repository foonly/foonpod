ALTER TABLE episode_segments ADD COLUMN category TEXT NOT NULL DEFAULT 'host_read';
ALTER TABLE episode_segments ADD COLUMN start_quote TEXT NOT NULL DEFAULT '';
ALTER TABLE episode_segments ADD COLUMN end_quote TEXT NOT NULL DEFAULT '';
