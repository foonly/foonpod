package addetect

import (
	"fmt"

	"github.com/foonpod/foonpod/server/internal/db"
)

const (
	sanityOvershootToleranceSec = 15.0  // flag if transcript/ad extends >15s past episode end
	sanityEarlyEndThresholdSec  = 180.0 // flag if transcript ends >3m before episode end
	sanityMinEpisodeDurationSec = 300.0 // only apply early-end check to episodes >5m long
)

type TranscriptSanity struct {
	Status           string   `json:"status"` // "ok" | "suspicious" | "unknown"
	Warnings         []string `json:"warnings"`
	AudioDurationSec float64  `json:"audio_duration_sec"`
	DurationSource   string   `json:"duration_source"` // "cached_file" | "rss" | "unknown"
	TranscriptEndSec float64  `json:"transcript_end_sec"`
	UtteranceCount   int      `json:"utterance_count"`
}

// CheckTranscriptSanity compares transcript and ad segment timestamps against the
// episode's audio duration (preferring the actual cached audio file duration).
func CheckTranscriptSanity(
	audioDurSec float64,
	durationSource string,
	utterances []db.TranscriptUtterance,
	segments []db.EpisodeSegment,
) TranscriptSanity {
	if durationSource == "" {
		if audioDurSec > 0 {
			durationSource = "rss"
		} else {
			durationSource = "unknown"
		}
	}

	var maxUttEnd float64
	for _, u := range utterances {
		if u.EndSec > maxUttEnd {
			maxUttEnd = u.EndSec
		}
	}

	res := TranscriptSanity{
		Status:           "unknown",
		Warnings:         []string{},
		AudioDurationSec: audioDurSec,
		DurationSource:   durationSource,
		TranscriptEndSec: maxUttEnd,
		UtteranceCount:   len(utterances),
	}

	if len(utterances) == 0 || audioDurSec <= 0 {
		return res
	}

	if maxUttEnd > audioDurSec+sanityOvershootToleranceSec {
		res.Warnings = append(res.Warnings, fmt.Sprintf(
			"Transcript extends past the episode length (ends at %s vs episode %s).",
			formatClock(maxUttEnd), formatClock(audioDurSec),
		))
	}

	if audioDurSec > sanityMinEpisodeDurationSec && (audioDurSec-maxUttEnd) > sanityEarlyEndThresholdSec {
		gap := audioDurSec - maxUttEnd
		res.Warnings = append(res.Warnings, fmt.Sprintf(
			"Transcript ends %s before the end of the episode (%s vs %s).",
			formatGap(gap), formatClock(maxUttEnd), formatClock(audioDurSec),
		))
	}

	var maxSegEnd float64
	for _, seg := range segments {
		if seg.EndSec > maxSegEnd {
			maxSegEnd = seg.EndSec
		}
	}
	if maxSegEnd > audioDurSec+sanityOvershootToleranceSec {
		res.Warnings = append(res.Warnings, fmt.Sprintf(
			"One or more ad segments extend past the episode length (%s vs %s).",
			formatClock(maxSegEnd), formatClock(audioDurSec),
		))
	}

	if len(res.Warnings) > 0 {
		res.Status = "suspicious"
	} else {
		res.Status = "ok"
	}
	return res
}

func formatClock(sec float64) string {
	s := int(sec + 0.5)
	if s < 0 {
		s = 0
	}
	h := s / 3600
	m := (s % 3600) / 60
	rem := s % 60
	if h > 0 {
		return fmt.Sprintf("%d:%02d:%02d", h, m, rem)
	}
	return fmt.Sprintf("%d:%02d", m, rem)
}

func formatGap(sec float64) string {
	s := int(sec + 0.5)
	m := s / 60
	rem := s % 60
	if m > 0 {
		return fmt.Sprintf("%dm %02ds", m, rem)
	}
	return fmt.Sprintf("%ds", rem)
}
