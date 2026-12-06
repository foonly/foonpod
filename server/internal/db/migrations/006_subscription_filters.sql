ALTER TABLE subscriptions ADD COLUMN include_filter TEXT NOT NULL DEFAULT '';
ALTER TABLE subscriptions ADD COLUMN exclude_filter TEXT NOT NULL DEFAULT '';
