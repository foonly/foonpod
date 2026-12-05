package addetect

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/foonpod/foonpod/server/internal/audiocache"
	"github.com/foonpod/foonpod/server/internal/config"
	"github.com/foonpod/foonpod/server/internal/db"
)

type Service struct {
	Store          *db.Store
	AudioCache     *audiocache.Cache
	GeminiAPIURL   string
	GeminiAPIKey   string
	GeminiModel    string
	STTAPIURL      string
	STTAPIKey      string
	STTModel       string
	LLMAPIURL      string
	LLMAPIKey      string
	LLMModel       string
	AutoQueue      bool
	AutoNew        bool
	APIClient      *http.Client
	DownloadClient *http.Client

	wakeCh chan struct{}
}

func NewService(store *db.Store, cfg config.Config) *Service {
	return &Service{
		Store:          store,
		GeminiAPIURL:   cfg.GeminiAPIURL,
		GeminiAPIKey:   cfg.GeminiAPIKey,
		GeminiModel:    cfg.GeminiModel,
		STTAPIURL:      cfg.STTAPIURL,
		STTAPIKey:      cfg.STTAPIKey,
		STTModel:       cfg.STTModel,
		LLMAPIURL:      cfg.LLMAPIURL,
		LLMAPIKey:      cfg.LLMAPIKey,
		LLMModel:       cfg.LLMModel,
		AutoQueue:      cfg.AdDetectAutoQueue,
		AutoNew:        cfg.AdDetectAutoNew,
		APIClient:      &http.Client{Timeout: 5 * time.Minute},
		DownloadClient: &http.Client{Timeout: 5 * time.Minute},
		wakeCh:         make(chan struct{}, 1),
	}
}

func (s *Service) IsConfigured() bool {
	return s.GeminiAPIKey != "" || s.LLMAPIKey != ""
}

func (s *Service) Enqueue(ctx context.Context, episodeID string, force bool) (db.AdDetectionJob, error) {
	if !s.IsConfigured() {
		return db.AdDetectionJob{}, errors.New("ad detection API keys are not configured (set FOONPOD_GEMINI_API_KEY or FOONPOD_STT_API_KEY)")
	}
	job, err := s.Store.EnqueueAdJob(ctx, episodeID, force)
	if err != nil {
		return job, err
	}
	select {
	case s.wakeCh <- struct{}{}:
	default:
	}
	return job, nil
}

func (s *Service) StartWorker(ctx context.Context) {
	if !s.IsConfigured() {
		log.Println("addetect: disabled (FOONPOD_GEMINI_API_KEY / FOONPOD_STT_API_KEY not set)")
		return
	}
	if s.GeminiAPIKey != "" {
		log.Printf("addetect: worker started (provider=gemini, model=%s, auto_queue=%v)", s.GeminiModel, s.AutoQueue)
	} else {
		log.Printf("addetect: worker started (stt=%s, llm=%s, auto_queue=%v)", s.STTModel, s.LLMModel, s.AutoQueue)
	}
	go func() {
		ticker := time.NewTicker(10 * time.Second)
		defer ticker.Stop()
		for {
			s.processNext(ctx)
			select {
			case <-ctx.Done():
				return
			case <-s.wakeCh:
			case <-ticker.C:
			}
		}
	}()
}

func (s *Service) processNext(ctx context.Context) {
	for {
		if ctx.Err() != nil {
			return
		}
		job, err := s.Store.ClaimNextAdJob(ctx)
		if errors.Is(err, db.ErrNotFound) {
			return
		}
		if err != nil {
			log.Printf("addetect: claim job error: %v", err)
			return
		}

		segments, err := s.AnalyzeEpisode(ctx, job.EpisodeID)
		if err != nil {
			log.Printf("addetect: episode %s failed: %v", job.EpisodeID, err)
			_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "failed", err.Error(), 0)
			continue
		}

		if err := s.Store.ReplaceAutoSegments(ctx, job.EpisodeID, segments); err != nil {
			log.Printf("addetect: save segments for %s failed: %v", job.EpisodeID, err)
			_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "failed", err.Error(), 0)
			continue
		}

		_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "completed", "", len(segments))
		log.Printf("addetect: episode %s complete (%d ad segments found)", job.EpisodeID, len(segments))
	}
}

func (s *Service) AnalyzeEpisode(ctx context.Context, episodeID string) ([]db.EpisodeSegment, error) {
	ep, err := s.Store.GetEpisode(ctx, episodeID)
	if err != nil {
		return nil, err
	}

	// Native Gemini direct audio analysis (single-step, hears jingles & voice transitions)
	if s.GeminiAPIKey != "" {
		return s.AnalyzeAudioWithGemini(ctx, ep)
	}

	var utterances []Utterance
	transcriptSource := ""

	// Stage 0a: Reuse previously saved Whisper transcript (saves STT cost on re-detect).
	// Skip cached "rss" transcripts when Whisper STT is configured, because RSS transcripts
	// are generated from pre-DAI masters and miss dynamically inserted ads.
	if existing, err := s.Store.GetTranscript(ctx, ep.ID); err == nil && len(existing.Utterances) > 0 {
		if existing.Source == "whisper" || s.STTAPIKey == "" {
			utterances = make([]Utterance, 0, len(existing.Utterances))
			for _, u := range existing.Utterances {
				utterances = append(utterances, Utterance{StartSec: u.StartSec, EndSec: u.EndSec, Text: u.Text})
			}
			transcriptSource = existing.Source
		}
	}

	// Stage 0b: Use Podcasting 2.0 RSS transcript only when Whisper STT is not configured
	if len(utterances) == 0 && s.STTAPIKey == "" && ep.TranscriptURL != "" {
		if utts, err := s.fetchRSSTranscript(ctx, ep.TranscriptURL); err == nil && len(utts) > 0 {
			utterances = utts
			transcriptSource = "rss"
		}
	}

	// Stage 1: Cloud Whisper transcription of the actual audio stream
	if len(utterances) == 0 {
		utts, err := s.TranscribeAudio(ctx, ep.ID, ep.AudioURL)
		if err != nil {
			return nil, err
		}
		utterances = utts
		transcriptSource = "whisper"
	}

	// Persist transcript for Web subtitles & future re-detection
	if len(utterances) > 0 && transcriptSource != "" {
		dbUtts := make([]db.TranscriptUtterance, 0, len(utterances))
		for _, u := range utterances {
			dbUtts = append(dbUtts, db.TranscriptUtterance{
				StartSec: u.StartSec,
				EndSec:   u.EndSec,
				Text:     u.Text,
			})
		}
		_ = s.Store.SaveTranscript(ctx, ep.ID, transcriptSource, dbUtts)
	}

	// Stage 2: Classify ad boundaries with LLM
	return s.ClassifyAds(ctx, ep.Title, utterances)
}

func (s *Service) fetchRSSTranscript(ctx context.Context, transcriptURL string) ([]Utterance, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, transcriptURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Foonpod/1.0")
	resp, err := s.DownloadClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("transcript HTTP %d", resp.StatusCode)
	}
	return ParseSRTOrVTT(resp.Body)
}
