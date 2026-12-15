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
	IncludeFilter  string  `json:"include_filter"`
	ExcludeFilter  string  `json:"exclude_filter"`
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
	ImageURL       string           `json:"image_url"`
	TranscriptURL  string           `json:"transcript_url,omitempty"`
	TranscriptType string           `json:"transcript_type,omitempty"`
	PublishedAt    string           `json:"published_at"`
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
	Category   string  `json:"category"` // 'host_read' | 'inserted_ad' | 'self_sponsor' | 'intro' | 'outro' | 'chapter'
	Label      string  `json:"label"`
	StartQuote string  `json:"start_quote,omitempty"`
	EndQuote   string  `json:"end_quote,omitempty"`
	Source     string  `json:"source"`
	Confidence float64 `json:"confidence"`
	CreatedAt  string  `json:"created_at"`
}

type AdDetectionJob struct {
	EpisodeID     string `json:"episode_id"`
	Mode          string `json:"mode"`
	Status        string `json:"status"`
	Error         string `json:"error,omitempty"`
	SegmentsFound int    `json:"segments_found"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type TranscriptUtterance struct {
	StartSec float64 `json:"start_sec"`
	EndSec   float64 `json:"end_sec"`
	Text     string  `json:"text"`
}

type EpisodeTranscript struct {
	EpisodeID  string                `json:"episode_id"`
	Source     string                `json:"source"`
	Utterances []TranscriptUtterance `json:"utterances"`
	CreatedAt  string                `json:"created_at"`
}

type Invite struct {
	Code           string  `json:"code"`
	CreatedByID    string  `json:"created_by_user_id"`
	Note           string  `json:"note"`
	UsedByUserID   *string `json:"used_by_user_id,omitempty"`
	UsedByUsername string  `json:"used_by_username,omitempty"`
	UsedAt         *string `json:"used_at,omitempty"`
	CreatedAt      string  `json:"created_at"`
}

const DefaultActivityRetentionDays = 30

type UserSettings struct {
	ActivityRetentionDays int    `json:"activity_retention_days"`
	UpdatedAt             string `json:"updated_at"`
}

type ActivityEvent struct {
	ID           string  `json:"id"`
	EpisodeID    string  `json:"episode_id"`
	PodcastID    string  `json:"podcast_id,omitempty"`
	EpisodeTitle string  `json:"episode_title,omitempty"`
	PodcastTitle string  `json:"podcast_title,omitempty"`
	EventType    string  `json:"event_type"` // 'play_start' | 'play_stop'
	PositionSec  float64 `json:"position_sec"`
	OccurredAt   string  `json:"occurred_at"`
	DeviceID     string  `json:"device_id,omitempty"`
	DeviceName   string  `json:"device_name,omitempty"`
	Platform     string  `json:"platform,omitempty"`
	Source       string  `json:"source,omitempty"`
	CreatedAt    string  `json:"created_at,omitempty"`
}
