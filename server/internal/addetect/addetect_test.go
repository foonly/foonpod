package addetect

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/foonpod/foonpod/server/internal/config"
	"github.com/foonpod/foonpod/server/internal/db"
)

func TestParseSRTOrVTT(t *testing.T) {
	vtt := `WEBVTT

00:00:01.000 --> 00:00:05.500
<v Host>Welcome to the show!</v>

00:00:30.000 --> 00:01:15.250
This episode is brought to you by Acme Cloud.
Use code FOONPOD for 20% off.
`
	utts, err := ParseSRTOrVTT(strings.NewReader(vtt))
	if err != nil {
		t.Fatalf("ParseSRTOrVTT failed: %v", err)
	}
	if len(utts) != 2 {
		t.Fatalf("expected 2 utterances, got %d", len(utts))
	}
	if utts[0].StartSec != 1.0 || utts[0].Text != "Welcome to the show!" {
		t.Fatalf("unexpected first utterance: %+v", utts[0])
	}
	if utts[1].StartSec != 30.0 || utts[1].EndSec != 75.25 {
		t.Fatalf("unexpected second utterance timing: %+v", utts[1])
	}
}

func TestParseWhisperVerboseJSONWithOffset(t *testing.T) {
	raw := `{"segments":[{"start":12.5,"end":18.0,"text":" Hello world "}]}`
	utts, err := ParseWhisperVerboseJSON([]byte(raw), 3600.0)
	if err != nil {
		t.Fatalf("ParseWhisperVerboseJSON failed: %v", err)
	}
	if len(utts) != 1 || utts[0].StartSec != 3612.5 || utts[0].EndSec != 3618.0 || utts[0].Text != "Hello world" {
		t.Fatalf("unexpected whisper utterance: %+v", utts)
	}
}

func TestValidateAndMergeAds(t *testing.T) {
	raw := []detectedAd{
		{StartSec: 10, EndSec: 15, Label: "too short", Confidence: 0.99},
		{StartSec: 20, EndSec: 60, Label: "low conf", Confidence: 0.4},
		{StartSec: 100, EndSec: 140, Label: "Sponsor A", Confidence: 0.92},
		{StartSec: 143, EndSec: 185, Label: "Sponsor A cont", Confidence: 0.95},
		{StartSec: 500, EndSec: 1000, Label: "too long", Confidence: 0.99},
	}
	segs := ValidateAndMergeAds(raw)
	if len(segs) != 1 {
		t.Fatalf("expected 1 merged valid ad segment, got %d: %+v", len(segs), segs)
	}
	if segs[0].StartSec != 100 || segs[0].EndSec != 185 || segs[0].Confidence != 0.95 {
		t.Fatalf("unexpected merged segment: %+v", segs[0])
	}
}

func TestAnalyzeEpisodeWithRSSTranscriptAndMockLLM(t *testing.T) {
	store, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer store.Close()

	mockSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/transcript.vtt":
			_, _ = w.Write([]byte("WEBVTT\n\n00:00:30.000 --> 00:01:20.000\nThis episode is sponsored by TestCo.\n"))
		case "/v1/chat/completions":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{
					{
						"message": map[string]string{
							"content": `{"ads":[{"start_sec":30,"end_sec":80,"label":"TestCo sponsor","confidence":0.95}]}`,
						},
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockSrv.Close()

	pod, err := store.UpsertPodcast(context.Background(), db.Podcast{
		FeedURL: "https://example.com/feed.xml",
		Title:   "Pod",
	})
	if err != nil {
		t.Fatalf("upsert podcast: %v", err)
	}
	_, err = store.UpsertEpisodes(context.Background(), pod.ID, []db.Episode{
		{
			ID:             "ep-ad-test",
			GUID:           "g-1",
			Title:          "Ep 1",
			AudioURL:       "https://example.com/ep1.mp3",
			TranscriptURL:  mockSrv.URL + "/transcript.vtt",
			TranscriptType: "text/vtt",
			PublishedAt:    db.NowUTC(),
		},
	})
	if err != nil {
		t.Fatalf("upsert episode: %v", err)
	}

	// Add a manual segment that must survive auto-detection replacement
	_, err = store.CreateSegment(context.Background(), db.EpisodeSegment{
		EpisodeID: "ep-ad-test",
		StartSec:  5,
		EndSec:    20,
		Kind:      "intro",
		Label:     "Manual intro",
		Source:    "manual",
	})
	if err != nil {
		t.Fatalf("create manual segment: %v", err)
	}

	svc := NewService(store, config.Config{
		LLMAPIURL: mockSrv.URL + "/v1/chat/completions",
		LLMAPIKey: "test-key",
		LLMModel:  "test-model",
	})

	segs, err := svc.AnalyzeEpisode(context.Background(), "ep-ad-test")
	if err != nil {
		t.Fatalf("AnalyzeEpisode failed: %v", err)
	}
	if len(segs) != 1 || segs[0].Label != "TestCo sponsor" {
		t.Fatalf("unexpected detected segments: %+v", segs)
	}

	if err := store.ReplaceAutoSegments(context.Background(), "ep-ad-test", segs); err != nil {
		t.Fatalf("ReplaceAutoSegments failed: %v", err)
	}

	allSegs, err := store.ListSegments(context.Background(), "ep-ad-test")
	if err != nil {
		t.Fatalf("ListSegments failed: %v", err)
	}
	if len(allSegs) != 2 {
		t.Fatalf("expected 2 segments (1 manual + 1 auto), got %d: %+v", len(allSegs), allSegs)
	}
}

func TestCheckTranscriptSanity(t *testing.T) {
	okRes := CheckTranscriptSanity(
		3600,
		"cached_file",
		[]db.TranscriptUtterance{{StartSec: 0, EndSec: 3550, Text: "done"}},
		[]db.EpisodeSegment{{StartSec: 100, EndSec: 200}},
	)
	if okRes.Status != "ok" || len(okRes.Warnings) != 0 {
		t.Fatalf("expected ok sanity, got %+v", okRes)
	}

	overshoot := CheckTranscriptSanity(
		3600,
		"cached_file",
		[]db.TranscriptUtterance{{StartSec: 0, EndSec: 3720, Text: "too long"}},
		nil,
	)
	if overshoot.Status != "suspicious" || len(overshoot.Warnings) == 0 {
		t.Fatalf("expected suspicious on overshoot, got %+v", overshoot)
	}

	earlyEnd := CheckTranscriptSanity(
		3600,
		"cached_file",
		[]db.TranscriptUtterance{{StartSec: 0, EndSec: 3200, Text: "cut off early"}},
		nil,
	)
	if earlyEnd.Status != "suspicious" || len(earlyEnd.Warnings) == 0 {
		t.Fatalf("expected suspicious on early end, got %+v", earlyEnd)
	}
}
