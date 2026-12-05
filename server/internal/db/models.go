package db

type User struct {
	ID           string `json:"id"`
	Username     string `json:"username"`
	PasswordHash string `json:"-"`
	CreatedAt    string `json:"created_at"`
}

type Device struct {
	ID         string `json:"id"`
	UserID     string `json:"user_id"`
	Name       string `json:"name"`
	Platform   string `json:"platform"`
	LastSeenAt string `json:"last_seen_at"`
	CreatedAt  string `json:"created_at"`
}

type Podcast struct {
	ID             string  `json:"id"`
	FeedURL        string  `json:"feed_url"`
	Title          string  `json:"title"`
	Author         string  `json:"author"`
	Description    string  `json:"description"`
	ImageURL       string  `json:"image_url"`
	ETag           string  `json:"-"`
	LastModified   string  `json:"-"`
	LastFetchedAt  *string `json:"last_fetched_at"`
	SubscribedAt   string  `json:"subscribed_at,omitempty"`
	UnsubscribedAt *string `json:"unsubscribed_at,omitempty"`
	UpdatedAt      string  `json:"updated_at,omitempty"`
	EpisodeCount   int     `json:"episode_count,omitempty"`
	UnplayedCount  int     `json:"unplayed_count,omitempty"`
}

type Episode struct {
	ID            string           `json:"id"`
	PodcastID     string           `json:"podcast_id"`
	GUID          string           `json:"guid"`
	Title         string           `json:"title"`
	Description   string           `json:"description"`
	AudioURL      string           `json:"audio_url"`
	AudioMIME     string           `json:"audio_mime"`
	AudioBytes    int64            `json:"audio_bytes"`
	DurationSec   int              `json:"duration_sec"`
	ImageURL      string           `json:"image_url"`
	PublishedAt   string           `json:"published_at"`
	CreatedAt     string           `json:"created_at"`
	PlaybackState *PlaybackState   `json:"playback_state,omitempty"`
	Segments      []EpisodeSegment `json:"segments,omitempty"`
}

type PlaybackState struct {
	EpisodeID         string  `json:"episode_id"`
	PositionSec       float64 `json:"position_sec"`
	DurationSec       float64 `json:"duration_sec"`
	Played            bool    `json:"played"`
	UpdatedAt         string  `json:"updated_at"`
	UpdatedByDeviceID string  `json:"updated_by_device_id"`
}

type EpisodeSegment struct {
	ID         string  `json:"id"`
	EpisodeID  string  `json:"episode_id"`
	StartSec   float64 `json:"start_sec"`
	EndSec     float64 `json:"end_sec"`
	Kind       string  `json:"kind"`
	Label      string  `json:"label"`
	Source     string  `json:"source"`
	Confidence float64 `json:"confidence"`
	CreatedAt  string  `json:"created_at"`
}
