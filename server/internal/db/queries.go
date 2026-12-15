package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

var ErrNotFound = errors.New("not found")

func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM users`).Scan(&n)
	return n, err
}

func (s *Store) CreateUser(ctx context.Context, username, passwordHash string) (User, error) {
	u := User{
		ID:           uuid.NewString(),
		Username:     strings.TrimSpace(username),
		PasswordHash: passwordHash,
		CreatedAt:    NowUTC(),
	}
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)`,
		u.ID, u.Username, u.PasswordHash, u.CreatedAt,
	)
	return u, err
}

func (s *Store) GetUserByUsername(ctx context.Context, username string) (User, error) {
	var u User
	err := s.DB.QueryRowContext(ctx,
		`SELECT id, username, password_hash, created_at FROM users WHERE username = ?`,
		strings.TrimSpace(username),
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrNotFound
	}
	return u, err
}

func (s *Store) CreateDevice(ctx context.Context, userID, name, platform, tokenHash string) (Device, error) {
	now := NowUTC()
	d := Device{
		ID:         uuid.NewString(),
		UserID:     userID,
		Name:       name,
		Platform:   platform,
		LastSeenAt: now,
		CreatedAt:  now,
	}
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO devices (id, user_id, name, platform, token_hash, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		d.ID, d.UserID, d.Name, d.Platform, tokenHash, d.LastSeenAt, d.CreatedAt,
	)
	return d, err
}

func (s *Store) AuthenticateToken(ctx context.Context, tokenHash string) (User, Device, error) {
	var u User
	var d Device
	err := s.DB.QueryRowContext(ctx, `
		SELECT u.id, u.username, u.created_at, d.id, d.user_id, d.name, d.platform, d.last_seen_at, d.created_at
		FROM devices d
		JOIN users u ON u.id = d.user_id
		WHERE d.token_hash = ?
	`, tokenHash).Scan(
		&u.ID, &u.Username, &u.CreatedAt,
		&d.ID, &d.UserID, &d.Name, &d.Platform, &d.LastSeenAt, &d.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return u, d, ErrNotFound
	}
	if err != nil {
		return u, d, err
	}
	_, _ = s.DB.ExecContext(ctx, `UPDATE devices SET last_seen_at = ? WHERE id = ?`, NowUTC(), d.ID)
	return u, d, nil
}

func (s *Store) UpsertPodcast(ctx context.Context, p Podcast) (Podcast, error) {
	now := NowUTC()
	var existingID string
	err := s.DB.QueryRowContext(ctx, `SELECT id FROM podcasts WHERE feed_url = ?`, p.FeedURL).Scan(&existingID)
	if err == nil {
		p.ID = existingID
		_, err = s.DB.ExecContext(ctx, `
			UPDATE podcasts
			SET title = ?, author = ?, description = ?, image_url = ?, etag = ?, last_modified = ?, last_fetched_at = ?
			WHERE id = ?
		`, p.Title, p.Author, p.Description, p.ImageURL, p.ETag, p.LastModified, now, p.ID)
		p.LastFetchedAt = &now
		return p, err
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return p, err
	}

	if p.ID == "" {
		p.ID = uuid.NewString()
	}
	p.LastFetchedAt = &now
	_, err = s.DB.ExecContext(ctx, `
		INSERT INTO podcasts (id, feed_url, title, author, description, image_url, etag, last_modified, last_fetched_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, p.ID, p.FeedURL, p.Title, p.Author, p.Description, p.ImageURL, p.ETag, p.LastModified, now, now)
	return p, err
}

func (s *Store) Subscribe(ctx context.Context, userID, podcastID string) error {
	now := NowUTC()
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO subscriptions (user_id, podcast_id, subscribed_at, unsubscribed_at, updated_at)
		VALUES (?, ?, ?, NULL, ?)
		ON CONFLICT(user_id, podcast_id) DO UPDATE SET
			unsubscribed_at = NULL,
			updated_at = excluded.updated_at
	`, userID, podcastID, now, now)
	return err
}

func (s *Store) Unsubscribe(ctx context.Context, userID, podcastID string) error {
	now := NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		UPDATE subscriptions SET unsubscribed_at = ?, updated_at = ?
		WHERE user_id = ? AND podcast_id = ? AND unsubscribed_at IS NULL
	`, now, now, userID, podcastID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) GetPodcast(ctx context.Context, podcastID string) (Podcast, error) {
	var p Podcast
	err := s.DB.QueryRowContext(ctx, `
		SELECT id, feed_url, title, author, description, image_url, etag, last_modified, last_fetched_at
		FROM podcasts WHERE id = ?
	`, podcastID).Scan(
		&p.ID, &p.FeedURL, &p.Title, &p.Author, &p.Description, &p.ImageURL, &p.ETag, &p.LastModified, &p.LastFetchedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	return p, err
}

func splitFilterTerms(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == '\n' || r == '\r'
	})
	var terms []string
	for _, p := range parts {
		if t := strings.ToLower(strings.TrimSpace(p)); t != "" {
			terms = append(terms, t)
		}
	}
	return terms
}

// MatchesEpisodeFilter reports whether an episode title passes a subscription's
// optional include and exclude string filters (comma- or newline-separated, case-insensitive).
func MatchesEpisodeFilter(title, includeFilter, excludeFilter string) bool {
	inc := splitFilterTerms(includeFilter)
	exc := splitFilterTerms(excludeFilter)
	if len(inc) == 0 && len(exc) == 0 {
		return true
	}
	lower := strings.ToLower(title)
	if len(inc) > 0 {
		matched := false
		for _, term := range inc {
			if strings.Contains(lower, term) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	for _, term := range exc {
		if strings.Contains(lower, term) {
			return false
		}
	}
	return true
}

func (s *Store) UpdateSubscriptionFilters(ctx context.Context, userID, podcastID, includeFilter, excludeFilter string) error {
	now := NowUTC()
	res, err := s.DB.ExecContext(ctx, `
		UPDATE subscriptions
		SET include_filter = ?, exclude_filter = ?, updated_at = ?
		WHERE user_id = ? AND podcast_id = ? AND unsubscribed_at IS NULL
	`, strings.TrimSpace(includeFilter), strings.TrimSpace(excludeFilter), now, userID, podcastID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) ListSubscribedPodcasts(ctx context.Context, userID string) ([]Podcast, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT p.id, p.feed_url, p.title, p.author, p.description, p.image_url, p.last_fetched_at,
		       s.subscribed_at, s.unsubscribed_at, s.updated_at,
		       s.include_filter, s.exclude_filter,
		       (SELECT COUNT(1) FROM episodes e WHERE e.podcast_id = p.id) AS episode_count,
		       (SELECT COUNT(1) FROM episodes e
		        LEFT JOIN playback_states ps ON ps.episode_id = e.id AND ps.user_id = s.user_id
		        WHERE e.podcast_id = p.id AND COALESCE(ps.played, 0) = 0) AS unplayed_count
		FROM subscriptions s
		JOIN podcasts p ON p.id = s.podcast_id
		WHERE s.user_id = ? AND s.unsubscribed_at IS NULL
		ORDER BY p.title COLLATE NOCASE ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []Podcast{}
	for rows.Next() {
		var p Podcast
		if err := rows.Scan(
			&p.ID, &p.FeedURL, &p.Title, &p.Author, &p.Description, &p.ImageURL, &p.LastFetchedAt,
			&p.SubscribedAt, &p.UnsubscribedAt, &p.UpdatedAt,
			&p.IncludeFilter, &p.ExcludeFilter,
			&p.EpisodeCount, &p.UnplayedCount,
		); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Recompute counts for subscriptions that have episode filters configured
	for i := range out {
		if strings.TrimSpace(out[i].IncludeFilter) == "" && strings.TrimSpace(out[i].ExcludeFilter) == "" {
			continue
		}
		epRows, err := s.DB.QueryContext(ctx, `
			SELECT e.title, COALESCE(ps.played, 0)
			FROM episodes e
			LEFT JOIN playback_states ps ON ps.episode_id = e.id AND ps.user_id = ?
			WHERE e.podcast_id = ?
		`, userID, out[i].ID)
		if err != nil {
			return nil, err
		}
		total, unplayed := 0, 0
		for epRows.Next() {
			var title string
			var played int
			if err := epRows.Scan(&title, &played); err != nil {
				epRows.Close()
				return nil, err
			}
			if MatchesEpisodeFilter(title, out[i].IncludeFilter, out[i].ExcludeFilter) {
				total++
				if played == 0 {
					unplayed++
				}
			}
		}
		epRows.Close()
		out[i].EpisodeCount = total
		out[i].UnplayedCount = unplayed
	}
	return out, nil
}

func (s *Store) ListAllPodcastsForPolling(ctx context.Context) ([]Podcast, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT DISTINCT p.id, p.feed_url, p.title, p.author, p.description, p.image_url, p.etag, p.last_modified, p.last_fetched_at
		FROM podcasts p
		JOIN subscriptions s ON s.podcast_id = p.id
		WHERE s.unsubscribed_at IS NULL
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Podcast
	for rows.Next() {
		var p Podcast
		if err := rows.Scan(&p.ID, &p.FeedURL, &p.Title, &p.Author, &p.Description, &p.ImageURL, &p.ETag, &p.LastModified, &p.LastFetchedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) UpsertEpisodes(ctx context.Context, podcastID string, episodes []Episode) (int, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO episodes (id, podcast_id, guid, title, description, audio_url, audio_mime, audio_bytes, duration_sec, image_url, transcript_url, transcript_type, published_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(podcast_id, guid) DO UPDATE SET
			title = excluded.title,
			description = excluded.description,
			audio_url = excluded.audio_url,
			audio_mime = excluded.audio_mime,
			audio_bytes = CASE WHEN excluded.audio_bytes > 0 THEN excluded.audio_bytes ELSE episodes.audio_bytes END,
			duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE episodes.duration_sec END,
			image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE episodes.image_url END,
			transcript_url = CASE WHEN excluded.transcript_url != '' THEN excluded.transcript_url ELSE episodes.transcript_url END,
			transcript_type = CASE WHEN excluded.transcript_type != '' THEN excluded.transcript_type ELSE episodes.transcript_type END,
			published_at = excluded.published_at
	`)
	if err != nil {
		return 0, err
	}
	defer stmt.Close()

	now := NowUTC()
	count := 0
	for _, ep := range episodes {
		if ep.AudioURL == "" || ep.GUID == "" {
			continue
		}
		id := ep.ID
		if id == "" {
			id = uuid.NewString()
		}
		if _, err := stmt.ExecContext(ctx,
			id, podcastID, ep.GUID, ep.Title, ep.Description,
			ep.AudioURL, ep.AudioMIME, ep.AudioBytes, ep.DurationSec,
			ep.ImageURL, ep.TranscriptURL, ep.TranscriptType, ep.PublishedAt, now,
		); err != nil {
			return count, err
		}
		count++
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return count, nil
}

func (s *Store) ListPodcastEpisodes(ctx context.Context, userID, podcastID string, limit, offset int) ([]Episode, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	rows, err := s.DB.QueryContext(ctx, `
		SELECT e.id, e.podcast_id, e.guid, e.title, e.description, e.audio_url, e.audio_mime,
		       e.audio_bytes, e.duration_sec, e.image_url, e.published_at, e.created_at,
		       ps.position_sec, ps.duration_sec, ps.played, ps.updated_at, ps.updated_by_device_id
		FROM episodes e
		LEFT JOIN playback_states ps ON ps.episode_id = e.id AND ps.user_id = ?
		WHERE e.podcast_id = ?
		ORDER BY e.published_at DESC
		LIMIT ? OFFSET ?
	`, userID, podcastID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []Episode{}
	for rows.Next() {
		var ep Episode
		var pos, dur sql.NullFloat64
		var played sql.NullInt64
		var psUpdated, psDevice sql.NullString
		if err := rows.Scan(
			&ep.ID, &ep.PodcastID, &ep.GUID, &ep.Title, &ep.Description, &ep.AudioURL, &ep.AudioMIME,
			&ep.AudioBytes, &ep.DurationSec, &ep.ImageURL, &ep.PublishedAt, &ep.CreatedAt,
			&pos, &dur, &played, &psUpdated, &psDevice,
		); err != nil {
			return nil, err
		}
		if psUpdated.Valid {
			ep.PlaybackState = &PlaybackState{
				EpisodeID:         ep.ID,
				PositionSec:       pos.Float64,
				DurationSec:       dur.Float64,
				Played:            played.Int64 == 1,
				UpdatedAt:         psUpdated.String,
				UpdatedByDeviceID: psDevice.String,
			}
		}
		out = append(out, ep)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Attach segments for returned episodes
	for i := range out {
		segs, err := s.ListSegments(ctx, out[i].ID)
		if err != nil {
			return nil, err
		}
		if len(segs) > 0 {
			out[i].Segments = segs
		}
	}
	return out, nil
}

func (s *Store) GetEpisode(ctx context.Context, episodeID string) (Episode, error) {
	var ep Episode
	err := s.DB.QueryRowContext(ctx, `
		SELECT id, podcast_id, guid, title, description, audio_url, audio_mime, audio_bytes, duration_sec, image_url, transcript_url, transcript_type, published_at, created_at
		FROM episodes WHERE id = ?
	`, episodeID).Scan(
		&ep.ID, &ep.PodcastID, &ep.GUID, &ep.Title, &ep.Description, &ep.AudioURL,
		&ep.AudioMIME, &ep.AudioBytes, &ep.DurationSec, &ep.ImageURL, &ep.TranscriptURL, &ep.TranscriptType, &ep.PublishedAt, &ep.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return ep, ErrNotFound
	}
	return ep, err
}

func (s *Store) UpsertPlaybackStateLWW(ctx context.Context, userID, deviceID string, ps PlaybackState) (PlaybackState, bool, error) {
	if ps.UpdatedAt == "" {
		ps.UpdatedAt = NowUTC()
	}
	incomingTime, err := parseTimestamp(ps.UpdatedAt)
	if err != nil {
		return ps, false, fmt.Errorf("invalid updated_at: %w", err)
	}
	ps.UpdatedAt = incomingTime.UTC().Format(time.RFC3339Nano)
	ps.UpdatedByDeviceID = deviceID

	var existingUpdated string
	var existingPos, existingDur float64
	var existingPlayed int
	var existingDevice string
	err = s.DB.QueryRowContext(ctx, `
		SELECT position_sec, duration_sec, played, updated_at, updated_by_device_id
		FROM playback_states
		WHERE user_id = ? AND episode_id = ?
	`, userID, ps.EpisodeID).Scan(&existingPos, &existingDur, &existingPlayed, &existingUpdated, &existingDevice)

	if err == nil {
		existingTime, parseErr := parseTimestamp(existingUpdated)
		if parseErr == nil && incomingTime.Before(existingTime) {
			return PlaybackState{
				EpisodeID:         ps.EpisodeID,
				PositionSec:       existingPos,
				DurationSec:       existingDur,
				Played:            existingPlayed == 1,
				UpdatedAt:         existingUpdated,
				UpdatedByDeviceID: existingDevice,
			}, false, nil
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return ps, false, err
	}

	playedInt := 0
	if ps.Played {
		playedInt = 1
	}

	_, err = s.DB.ExecContext(ctx, `
		INSERT INTO playback_states (user_id, episode_id, position_sec, duration_sec, played, updated_at, updated_by_device_id)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, episode_id) DO UPDATE SET
			position_sec = excluded.position_sec,
			duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE playback_states.duration_sec END,
			played = excluded.played,
			updated_at = excluded.updated_at,
			updated_by_device_id = excluded.updated_by_device_id
	`, userID, ps.EpisodeID, ps.PositionSec, ps.DurationSec, playedInt, ps.UpdatedAt, deviceID)
	if err != nil {
		return ps, false, err
	}

	if ps.Played {
		if err := s.removeEpisodeFromQueueIfNotNewer(ctx, userID, ps.EpisodeID, incomingTime, ps.UpdatedAt); err != nil {
			return ps, true, err
		}
	}
	return ps, true, nil
}

func (s *Store) removeEpisodeFromQueueIfNotNewer(ctx context.Context, userID, episodeID string, incomingTime time.Time, normalizedTS string) error {
	var existingUpdated string
	err := s.DB.QueryRowContext(ctx, `SELECT updated_at FROM queue_meta WHERE user_id = ?`, userID).Scan(&existingUpdated)
	if err == nil {
		if existingTime, parseErr := parseTimestamp(existingUpdated); parseErr == nil && incomingTime.Before(existingTime) {
			return nil
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}

	res, err := s.DB.ExecContext(ctx, `DELETE FROM queue_items WHERE user_id = ? AND episode_id = ?`, userID, episodeID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		_, err = s.DB.ExecContext(ctx, `
			INSERT INTO queue_meta (user_id, updated_at) VALUES (?, ?)
			ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at
		`, userID, normalizedTS)
		return err
	}
	return nil
}

func (s *Store) GetQueue(ctx context.Context, userID string) ([]string, string, error) {
	var updatedAt string
	err := s.DB.QueryRowContext(ctx, `SELECT updated_at FROM queue_meta WHERE user_id = ?`, userID).Scan(&updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		updatedAt = ""
	} else if err != nil {
		return nil, "", err
	}

	rows, err := s.DB.QueryContext(ctx, `
		SELECT episode_id FROM queue_items
		WHERE user_id = ?
		ORDER BY position ASC
	`, userID)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()

	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, "", err
		}
		ids = append(ids, id)
	}
	return ids, updatedAt, rows.Err()
}

func (s *Store) ReplaceQueueLWW(ctx context.Context, userID string, episodeIDs []string, updatedAt string) ([]string, bool, error) {
	if updatedAt == "" {
		updatedAt = NowUTC()
	}
	incomingTime, err := parseTimestamp(updatedAt)
	if err != nil {
		return nil, false, fmt.Errorf("invalid queue updated_at: %w", err)
	}
	normalized := incomingTime.UTC().Format(time.RFC3339Nano)

	var existingUpdated string
	err = s.DB.QueryRowContext(ctx, `SELECT updated_at FROM queue_meta WHERE user_id = ?`, userID).Scan(&existingUpdated)
	if err == nil {
		if existingTime, parseErr := parseTimestamp(existingUpdated); parseErr == nil && incomingTime.Before(existingTime) {
			current, _, qErr := s.GetQueue(ctx, userID)
			return current, false, qErr
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, false, err
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `DELETE FROM queue_items WHERE user_id = ?`, userID); err != nil {
		return nil, false, err
	}

	seen := map[string]bool{}
	deduped := make([]string, 0, len(episodeIDs))
	pos := 0
	for _, epID := range episodeIDs {
		if epID == "" || seen[epID] {
			continue
		}
		seen[epID] = true
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO queue_items (user_id, episode_id, position, updated_at) VALUES (?, ?, ?, ?)`,
			userID, epID, pos, normalized,
		); err != nil {
			// Skip unknown episode IDs gracefully rather than failing entire sync
			continue
		}
		deduped = append(deduped, epID)
		pos++
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO queue_meta (user_id, updated_at) VALUES (?, ?)
		ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at
	`, userID, normalized); err != nil {
		return nil, false, err
	}

	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	return deduped, true, nil
}

func (s *Store) ListSegments(ctx context.Context, episodeID string) ([]EpisodeSegment, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, episode_id, start_sec, end_sec, kind, category, label, start_quote, end_quote, source, confidence, created_at
		FROM episode_segments
		WHERE episode_id = ?
		ORDER BY start_sec ASC
	`, episodeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []EpisodeSegment{}
	for rows.Next() {
		var seg EpisodeSegment
		if err := rows.Scan(&seg.ID, &seg.EpisodeID, &seg.StartSec, &seg.EndSec, &seg.Kind, &seg.Category, &seg.Label, &seg.StartQuote, &seg.EndQuote, &seg.Source, &seg.Confidence, &seg.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, seg)
	}
	return out, rows.Err()
}

func (s *Store) CreateSegment(ctx context.Context, seg EpisodeSegment) (EpisodeSegment, error) {
	if seg.ID == "" {
		seg.ID = uuid.NewString()
	}
	if seg.CreatedAt == "" {
		seg.CreatedAt = NowUTC()
	}
	if seg.Source == "" {
		seg.Source = "manual"
	}
	if seg.Category == "" {
		seg.Category = "host_read"
	}
	if seg.Confidence == 0 {
		seg.Confidence = 1.0
	}
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO episode_segments (id, episode_id, start_sec, end_sec, kind, category, label, start_quote, end_quote, source, confidence, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, seg.ID, seg.EpisodeID, seg.StartSec, seg.EndSec, seg.Kind, seg.Category, seg.Label, seg.StartQuote, seg.EndQuote, seg.Source, seg.Confidence, seg.CreatedAt)
	return seg, err
}

func (s *Store) UpdateSegment(ctx context.Context, seg EpisodeSegment) (EpisodeSegment, error) {
	if seg.Category == "" {
		seg.Category = "host_read"
	}
	res, err := s.DB.ExecContext(ctx, `
		UPDATE episode_segments
		SET start_sec = ?, end_sec = ?, kind = ?, category = ?, label = ?
		WHERE id = ?
	`, seg.StartSec, seg.EndSec, seg.Kind, seg.Category, seg.Label, seg.ID)
	if err != nil {
		return seg, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return seg, ErrNotFound
	}
	return seg, nil
}

func (s *Store) DeleteSegment(ctx context.Context, segmentID string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM episode_segments WHERE id = ?`, segmentID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) ReplaceAutoSegments(ctx context.Context, episodeID string, segments []EpisodeSegment) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Preserve manual & chapter segments; replace only previous auto-detected ad segments
	if _, err := tx.ExecContext(ctx, `DELETE FROM episode_segments WHERE episode_id = ? AND source = 'auto'`, episodeID); err != nil {
		return err
	}
	now := NowUTC()
	for _, seg := range segments {
		id := seg.ID
		if id == "" {
			id = uuid.NewString()
		}
		cat := seg.Category
		if cat == "" {
			cat = "host_read"
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO episode_segments (id, episode_id, start_sec, end_sec, kind, category, label, start_quote, end_quote, source, confidence, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?)
		`, id, episodeID, seg.StartSec, seg.EndSec, seg.Kind, cat, seg.Label, seg.StartQuote, seg.EndQuote, seg.Confidence, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) EnqueueAdJob(ctx context.Context, episodeID, mode string, force bool) (AdDetectionJob, error) {
	if mode == "" {
		mode = "full"
	}
	now := NowUTC()
	existing, err := s.GetAdJob(ctx, episodeID)
	if err == nil && !force {
		if existing.Status == "pending" || existing.Status == "running" || (existing.Status == "completed" && existing.Mode == mode) {
			return existing, nil
		}
	}
	job := AdDetectionJob{
		EpisodeID: episodeID,
		Mode:      mode,
		Status:    "pending",
		CreatedAt: now,
		UpdatedAt: now,
	}
	_, err = s.DB.ExecContext(ctx, `
		INSERT INTO ad_detection_jobs (episode_id, mode, status, error, segments_found, created_at, updated_at)
		VALUES (?, ?, 'pending', '', 0, ?, ?)
		ON CONFLICT(episode_id) DO UPDATE SET
			mode = excluded.mode,
			status = 'pending',
			error = '',
			segments_found = 0,
			updated_at = excluded.updated_at
	`, episodeID, mode, now, now)
	return job, err
}

func (s *Store) GetAdJob(ctx context.Context, episodeID string) (AdDetectionJob, error) {
	var j AdDetectionJob
	err := s.DB.QueryRowContext(ctx, `
		SELECT episode_id, mode, status, error, segments_found, created_at, updated_at
		FROM ad_detection_jobs WHERE episode_id = ?
	`, episodeID).Scan(&j.EpisodeID, &j.Mode, &j.Status, &j.Error, &j.SegmentsFound, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return j, ErrNotFound
	}
	return j, err
}

func (s *Store) ClaimNextAdJob(ctx context.Context) (AdDetectionJob, error) {
	var j AdDetectionJob
	err := s.DB.QueryRowContext(ctx, `
		SELECT episode_id, mode, status, error, segments_found, created_at, updated_at
		FROM ad_detection_jobs
		WHERE status = 'pending'
		ORDER BY created_at ASC
		LIMIT 1
	`).Scan(&j.EpisodeID, &j.Mode, &j.Status, &j.Error, &j.SegmentsFound, &j.CreatedAt, &j.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return j, ErrNotFound
	}
	if err != nil {
		return j, err
	}
	now := NowUTC()
	j.Status = "running"
	j.UpdatedAt = now
	_, err = s.DB.ExecContext(ctx, `UPDATE ad_detection_jobs SET status = 'running', updated_at = ? WHERE episode_id = ?`, now, j.EpisodeID)
	return j, err
}

func (s *Store) FinishAdJob(ctx context.Context, episodeID, status, errMsg string, segmentsFound int) error {
	_, err := s.DB.ExecContext(ctx, `
		UPDATE ad_detection_jobs
		SET status = ?, error = ?, segments_found = ?, updated_at = ?
		WHERE episode_id = ?
	`, status, errMsg, segmentsFound, NowUTC(), episodeID)
	return err
}

func (s *Store) SaveTranscript(ctx context.Context, episodeID, source string, utterances []TranscriptUtterance) error {
	raw, err := json.Marshal(utterances)
	if err != nil {
		return err
	}
	if source == "" {
		source = "whisper"
	}
	_, err = s.DB.ExecContext(ctx, `
		INSERT INTO episode_transcripts (episode_id, utterances_json, source, created_at)
		VALUES (?, ?, ?, ?)
		ON CONFLICT(episode_id) DO UPDATE SET
			utterances_json = excluded.utterances_json,
			source = excluded.source,
			created_at = excluded.created_at
	`, episodeID, string(raw), source, NowUTC())
	return err
}

func (s *Store) GetTranscript(ctx context.Context, episodeID string) (EpisodeTranscript, error) {
	var t EpisodeTranscript
	var raw string
	err := s.DB.QueryRowContext(ctx, `
		SELECT episode_id, utterances_json, source, created_at
		FROM episode_transcripts
		WHERE episode_id = ?
	`, episodeID).Scan(&t.EpisodeID, &raw, &t.Source, &t.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return t, ErrNotFound
	}
	if err != nil {
		return t, err
	}
	if err := json.Unmarshal([]byte(raw), &t.Utterances); err != nil {
		return t, err
	}
	return t, nil
}

func (s *Store) UpdateEpisodeDuration(ctx context.Context, episodeID string, durationSec float64) error {
	rounded := int(durationSec + 0.5)
	if rounded <= 0 {
		return nil
	}
	_, err := s.DB.ExecContext(ctx, `UPDATE episodes SET duration_sec = ? WHERE id = ?`, rounded, episodeID)
	return err
}

func (s *Store) IsAdminUser(ctx context.Context, userID string) (bool, error) {
	var firstID string
	err := s.DB.QueryRowContext(ctx, `SELECT id FROM users ORDER BY created_at ASC LIMIT 1`).Scan(&firstID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return firstID == userID, nil
}

func (s *Store) CreateInvite(ctx context.Context, code, createdByID, note string) (Invite, error) {
	inv := Invite{
		Code:        strings.TrimSpace(code),
		CreatedByID: createdByID,
		Note:        strings.TrimSpace(note),
		CreatedAt:   NowUTC(),
	}
	_, err := s.DB.ExecContext(ctx, `
		INSERT INTO invites (code, created_by_user_id, note, created_at)
		VALUES (?, ?, ?, ?)
	`, inv.Code, inv.CreatedByID, inv.Note, inv.CreatedAt)
	return inv, err
}

func (s *Store) ListInvites(ctx context.Context) ([]Invite, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT i.code, i.created_by_user_id, i.note, i.used_by_user_id, COALESCE(u.username, ''), i.used_at, i.created_at
		FROM invites i
		LEFT JOIN users u ON u.id = i.used_by_user_id
		ORDER BY i.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []Invite{}
	for rows.Next() {
		var inv Invite
		if err := rows.Scan(&inv.Code, &inv.CreatedByID, &inv.Note, &inv.UsedByUserID, &inv.UsedByUsername, &inv.UsedAt, &inv.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, inv)
	}
	return out, rows.Err()
}

func (s *Store) DeleteInvite(ctx context.Context, code string) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM invites WHERE code = ? AND used_at IS NULL`, strings.TrimSpace(code))
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CheckUnusedInvite(ctx context.Context, code string) (bool, error) {
	var n int
	err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM invites WHERE code = ? AND used_at IS NULL`, strings.TrimSpace(code)).Scan(&n)
	return n > 0, err
}

func (s *Store) MarkInviteUsed(ctx context.Context, code, userID string) error {
	res, err := s.DB.ExecContext(ctx, `
		UPDATE invites SET used_by_user_id = ?, used_at = ?
		WHERE code = ? AND used_at IS NULL
	`, userID, NowUTC(), strings.TrimSpace(code))
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return errors.New("invite code already used or invalid")
	}
	return nil
}

type SyncDeltaResult struct {
	ServerTime     string           `json:"server_time"`
	Podcasts       []Podcast        `json:"podcasts"`
	Episodes       []Episode        `json:"episodes"`
	PlaybackStates []PlaybackState  `json:"playback_states"`
	Queue          []string         `json:"queue"`
	QueueUpdatedAt string           `json:"queue_updated_at"`
	Segments       []EpisodeSegment `json:"segments"`
	ActivityEvents []ActivityEvent  `json:"activity_events"`
	UserSettings   *UserSettings    `json:"user_settings,omitempty"`
}

func (s *Store) QuerySyncDelta(ctx context.Context, userID, since string) (SyncDeltaResult, error) {
	res := SyncDeltaResult{
		ServerTime:     NowUTC(),
		Podcasts:       []Podcast{},
		Episodes:       []Episode{},
		PlaybackStates: []PlaybackState{},
		Queue:          []string{},
		Segments:       []EpisodeSegment{},
		ActivityEvents: []ActivityEvent{},
	}

	// Podcasts (subscriptions modified since cursor, including soft-unsubscribed)
	pRows, err := s.DB.QueryContext(ctx, `
		SELECT p.id, p.feed_url, p.title, p.author, p.description, p.image_url, p.last_fetched_at,
		       s.subscribed_at, s.unsubscribed_at, s.updated_at,
		       s.include_filter, s.exclude_filter
		FROM subscriptions s
		JOIN podcasts p ON p.id = s.podcast_id
		WHERE s.user_id = ? AND (? = '' OR s.updated_at > ?)
	`, userID, since, since)
	if err != nil {
		return res, err
	}
	for pRows.Next() {
		var p Podcast
		if err := pRows.Scan(
			&p.ID, &p.FeedURL, &p.Title, &p.Author, &p.Description, &p.ImageURL, &p.LastFetchedAt,
			&p.SubscribedAt, &p.UnsubscribedAt, &p.UpdatedAt,
			&p.IncludeFilter, &p.ExcludeFilter,
		); err != nil {
			pRows.Close()
			return res, err
		}
		res.Podcasts = append(res.Podcasts, p)
	}
	pRows.Close()

	// Episodes created since cursor for subscribed podcasts
	eRows, err := s.DB.QueryContext(ctx, `
		SELECT e.id, e.podcast_id, e.guid, e.title, e.description, e.audio_url, e.audio_mime,
		       e.audio_bytes, e.duration_sec, e.image_url, e.published_at, e.created_at
		FROM episodes e
		JOIN subscriptions s ON s.podcast_id = e.podcast_id AND s.user_id = ? AND s.unsubscribed_at IS NULL
		WHERE (? = '' OR e.created_at > ? OR s.updated_at > ?)
		ORDER BY e.published_at DESC
		LIMIT 1000
	`, userID, since, since, since)
	if err != nil {
		return res, err
	}
	for eRows.Next() {
		var ep Episode
		if err := eRows.Scan(
			&ep.ID, &ep.PodcastID, &ep.GUID, &ep.Title, &ep.Description, &ep.AudioURL, &ep.AudioMIME,
			&ep.AudioBytes, &ep.DurationSec, &ep.ImageURL, &ep.PublishedAt, &ep.CreatedAt,
		); err != nil {
			eRows.Close()
			return res, err
		}
		res.Episodes = append(res.Episodes, ep)
	}
	eRows.Close()

	// Playback states updated since cursor
	psRows, err := s.DB.QueryContext(ctx, `
		SELECT episode_id, position_sec, duration_sec, played, updated_at, updated_by_device_id
		FROM playback_states
		WHERE user_id = ? AND (? = '' OR updated_at > ?)
	`, userID, since, since)
	if err != nil {
		return res, err
	}
	for psRows.Next() {
		var ps PlaybackState
		var played int
		if err := psRows.Scan(&ps.EpisodeID, &ps.PositionSec, &ps.DurationSec, &played, &ps.UpdatedAt, &ps.UpdatedByDeviceID); err != nil {
			psRows.Close()
			return res, err
		}
		ps.Played = played == 1
		res.PlaybackStates = append(res.PlaybackStates, ps)
	}
	psRows.Close()

	// Current queue
	queue, qUpdated, err := s.GetQueue(ctx, userID)
	if err != nil {
		return res, err
	}
	res.Queue = queue
	res.QueueUpdatedAt = qUpdated

	// Segments added since cursor for subscribed podcasts
	segRows, err := s.DB.QueryContext(ctx, `
		SELECT seg.id, seg.episode_id, seg.start_sec, seg.end_sec, seg.kind, seg.category, seg.label, seg.start_quote, seg.end_quote, seg.source, seg.confidence, seg.created_at
		FROM episode_segments seg
		JOIN episodes e ON e.id = seg.episode_id
		JOIN subscriptions s ON s.podcast_id = e.podcast_id AND s.user_id = ? AND s.unsubscribed_at IS NULL
		WHERE (? = '' OR seg.created_at > ?)
		ORDER BY seg.start_sec ASC
	`, userID, since, since)
	if err != nil {
		return res, err
	}
	for segRows.Next() {
		var seg EpisodeSegment
		if err := segRows.Scan(&seg.ID, &seg.EpisodeID, &seg.StartSec, &seg.EndSec, &seg.Kind, &seg.Category, &seg.Label, &seg.StartQuote, &seg.EndQuote, &seg.Source, &seg.Confidence, &seg.CreatedAt); err != nil {
			segRows.Close()
			return res, err
		}
		res.Segments = append(res.Segments, seg)
	}
	segRows.Close()

	// User settings & activity events within retention window
	settings, err := s.GetUserSettings(ctx, userID)
	if err != nil {
		return res, err
	}
	res.UserSettings = &settings

	cutoff := time.Now().UTC().AddDate(0, 0, -settings.ActivityRetentionDays).Format(time.RFC3339Nano)
	actRows, err := s.DB.QueryContext(ctx, `
		SELECT id, episode_id, podcast_id, episode_title, podcast_title, event_type,
		       position_sec, occurred_at, device_id, device_name, platform, source, created_at
		FROM activity_events
		WHERE user_id = ? AND occurred_at >= ? AND (? = '' OR created_at > ?)
		ORDER BY occurred_at DESC
		LIMIT 1000
	`, userID, cutoff, since, since)
	if err != nil {
		return res, err
	}
	for actRows.Next() {
		var ev ActivityEvent
		if err := actRows.Scan(
			&ev.ID, &ev.EpisodeID, &ev.PodcastID, &ev.EpisodeTitle, &ev.PodcastTitle, &ev.EventType,
			&ev.PositionSec, &ev.OccurredAt, &ev.DeviceID, &ev.DeviceName, &ev.Platform, &ev.Source, &ev.CreatedAt,
		); err != nil {
			actRows.Close()
			return res, err
		}
		res.ActivityEvents = append(res.ActivityEvents, ev)
	}
	actRows.Close()

	return res, nil
}

func (s *Store) GetUserSettings(ctx context.Context, userID string) (UserSettings, error) {
	var st UserSettings
	err := s.DB.QueryRowContext(ctx, `
		SELECT activity_retention_days, updated_at
		FROM user_settings
		WHERE user_id = ?
	`, userID).Scan(&st.ActivityRetentionDays, &st.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return UserSettings{
			ActivityRetentionDays: DefaultActivityRetentionDays,
			UpdatedAt:             "",
		}, nil
	}
	if err != nil {
		return st, err
	}
	if st.ActivityRetentionDays <= 0 {
		st.ActivityRetentionDays = DefaultActivityRetentionDays
	}
	return st, nil
}

func (s *Store) UpsertUserSettings(ctx context.Context, userID string, incoming UserSettings) (UserSettings, bool, error) {
	if incoming.ActivityRetentionDays < 1 || incoming.ActivityRetentionDays > 3650 {
		return UserSettings{}, false, errors.New("activity_retention_days must be between 1 and 3650")
	}
	if incoming.UpdatedAt == "" {
		incoming.UpdatedAt = NowUTC()
	}
	incomingTime, err := parseTimestamp(incoming.UpdatedAt)
	if err != nil {
		return UserSettings{}, false, fmt.Errorf("invalid updated_at: %w", err)
	}
	incoming.UpdatedAt = incomingTime.UTC().Format(time.RFC3339Nano)

	existing, err := s.GetUserSettings(ctx, userID)
	if err != nil {
		return UserSettings{}, false, err
	}
	if existing.UpdatedAt != "" {
		if existingTime, parseErr := parseTimestamp(existing.UpdatedAt); parseErr == nil && incomingTime.Before(existingTime) {
			return existing, false, nil
		}
	}

	_, err = s.DB.ExecContext(ctx, `
		INSERT INTO user_settings (user_id, activity_retention_days, updated_at)
		VALUES (?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			activity_retention_days = excluded.activity_retention_days,
			updated_at = excluded.updated_at
	`, userID, incoming.ActivityRetentionDays, incoming.UpdatedAt)
	if err != nil {
		return UserSettings{}, false, err
	}

	// Prune events that are now outside the user's retention window
	_, _ = s.PruneUserActivityEvents(ctx, userID, incoming.ActivityRetentionDays)
	return incoming, true, nil
}

func (s *Store) InsertActivityEvents(ctx context.Context, userID string, dev Device, events []ActivityEvent) (int, error) {
	if len(events) == 0 {
		return 0, nil
	}
	settings, err := s.GetUserSettings(ctx, userID)
	if err != nil {
		return 0, err
	}
	cutoffTime := time.Now().UTC().AddDate(0, 0, -settings.ActivityRetentionDays)
	now := NowUTC()

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback() }()

	inserted := 0
	for _, ev := range events {
		epID := strings.TrimSpace(ev.EpisodeID)
		evType := strings.TrimSpace(ev.EventType)
		if epID == "" || evType == "" {
			continue
		}
		if ev.ID == "" {
			ev.ID = uuid.NewString()
		}
		if ev.OccurredAt == "" {
			ev.OccurredAt = now
		}
		occTime, parseErr := parseTimestamp(ev.OccurredAt)
		if parseErr != nil {
			occTime = time.Now().UTC()
		}
		if occTime.Before(cutoffTime) {
			continue
		}
		occStr := occTime.UTC().Format(time.RFC3339Nano)

		pos := ev.PositionSec
		if pos < 0 {
			pos = 0
		}

		devID := strings.TrimSpace(ev.DeviceID)
		if devID == "" {
			devID = dev.ID
		}
		devName := strings.TrimSpace(ev.DeviceName)
		if devName == "" {
			devName = dev.Name
		}
		platform := strings.TrimSpace(ev.Platform)
		if platform == "" {
			platform = dev.Platform
		}
		source := strings.TrimSpace(ev.Source)
		if source == "" {
			source = platform
		}

		podID := strings.TrimSpace(ev.PodcastID)
		epTitle := strings.TrimSpace(ev.EpisodeTitle)
		podTitle := strings.TrimSpace(ev.PodcastTitle)
		if epTitle == "" || podTitle == "" || podID == "" {
			var dbPodID, dbEpTitle, dbPodTitle string
			if qErr := tx.QueryRowContext(ctx, `
				SELECT e.podcast_id, e.title, p.title
				FROM episodes e
				JOIN podcasts p ON p.id = e.podcast_id
				WHERE e.id = ?
			`, epID).Scan(&dbPodID, &dbEpTitle, &dbPodTitle); qErr == nil {
				if podID == "" {
					podID = dbPodID
				}
				if epTitle == "" {
					epTitle = dbEpTitle
				}
				if podTitle == "" {
					podTitle = dbPodTitle
				}
			}
		}

		res, execErr := tx.ExecContext(ctx, `
			INSERT OR IGNORE INTO activity_events (
				id, user_id, episode_id, podcast_id, episode_title, podcast_title,
				event_type, position_sec, occurred_at, device_id, device_name, platform, source, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, ev.ID, userID, epID, podID, epTitle, podTitle, evType, pos, occStr, devID, devName, platform, source, now)
		if execErr != nil {
			return inserted, execErr
		}
		if n, _ := res.RowsAffected(); n > 0 {
			inserted++
		}
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return inserted, nil
}

func (s *Store) ListActivityEvents(ctx context.Context, userID, episodeID string, limit int) ([]ActivityEvent, error) {
	if limit <= 0 || limit > 1000 {
		limit = 200
	}
	settings, err := s.GetUserSettings(ctx, userID)
	if err != nil {
		return nil, err
	}
	cutoff := time.Now().UTC().AddDate(0, 0, -settings.ActivityRetentionDays).Format(time.RFC3339Nano)

	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, episode_id, podcast_id, episode_title, podcast_title, event_type,
		       position_sec, occurred_at, device_id, device_name, platform, source, created_at
		FROM activity_events
		WHERE user_id = ? AND occurred_at >= ? AND (? = '' OR episode_id = ?)
		ORDER BY occurred_at DESC
		LIMIT ?
	`, userID, cutoff, strings.TrimSpace(episodeID), strings.TrimSpace(episodeID), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ActivityEvent{}
	for rows.Next() {
		var ev ActivityEvent
		if err := rows.Scan(
			&ev.ID, &ev.EpisodeID, &ev.PodcastID, &ev.EpisodeTitle, &ev.PodcastTitle, &ev.EventType,
			&ev.PositionSec, &ev.OccurredAt, &ev.DeviceID, &ev.DeviceName, &ev.Platform, &ev.Source, &ev.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, rows.Err()
}

func (s *Store) DeleteUserActivityEvents(ctx context.Context, userID string) (int64, error) {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM activity_events WHERE user_id = ?`, userID)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *Store) PruneUserActivityEvents(ctx context.Context, userID string, retentionDays int) (int64, error) {
	if retentionDays <= 0 {
		retentionDays = DefaultActivityRetentionDays
	}
	cutoff := time.Now().UTC().AddDate(0, 0, -retentionDays).Format(time.RFC3339Nano)
	res, err := s.DB.ExecContext(ctx, `DELETE FROM activity_events WHERE user_id = ? AND occurred_at < ?`, userID, cutoff)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *Store) PruneExpiredActivityEvents(ctx context.Context) (int64, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT u.id, COALESCE(us.activity_retention_days, ?)
		FROM users u
		LEFT JOIN user_settings us ON us.user_id = u.id
	`, DefaultActivityRetentionDays)
	if err != nil {
		return 0, err
	}
	type userRet struct {
		userID string
		days   int
	}
	var users []userRet
	for rows.Next() {
		var ur userRet
		if err := rows.Scan(&ur.userID, &ur.days); err != nil {
			rows.Close()
			return 0, err
		}
		users = append(users, ur)
	}
	rows.Close()

	var total int64
	for _, ur := range users {
		n, err := s.PruneUserActivityEvents(ctx, ur.userID, ur.days)
		if err != nil {
			return total, err
		}
		total += n
	}
	return total, nil
}

func parseTimestamp(s string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t, nil
	}
	return time.Parse(time.RFC3339, s)
}
