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

func (s *Service) HasSTT() bool {
	return s.STTAPIKey != ""
}

func (s *Service) HasLLM() bool {
	return s.LLMAPIKey != ""
}

func (s *Service) IsConfigured() bool {
	return s.LLMAPIKey != "" || s.STTAPIKey != ""
}

func (s *Service) Enqueue(ctx context.Context, episodeID string, force bool) (db.AdDetectionJob, error) {
	return s.EnqueueMode(ctx, episodeID, "full", force)
}

func (s *Service) EnqueueMode(ctx context.Context, episodeID, mode string, force bool) (db.AdDetectionJob, error) {
	if !s.IsConfigured() {
		return db.AdDetectionJob{}, errors.New("ad detection API keys are not configured (set FOONPOD_STT_API_KEY / FOONPOD_LLM_API_KEY)")
	}
	if mode == "" {
		mode = "full"
	}
	job, err := s.Store.EnqueueAdJob(ctx, episodeID, mode, force)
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
		log.Println("addetect: disabled (FOONPOD_STT_API_KEY / FOONPOD_LLM_API_KEY not set)")
		return
	}
	log.Printf("addetect: worker started (stt=%s, llm=%s, auto_queue=%v)", s.STTModel, s.LLMModel, s.AutoQueue)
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

		switch job.Mode {
		case "transcribe":
			if _, err := s.TranscribeAndSaveEpisode(ctx, job.EpisodeID); err != nil {
				log.Printf("addetect: transcribe %s failed: %v", job.EpisodeID, err)
				_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "failed", err.Error(), 0)
				continue
			}
			segs, _ := s.Store.ListSegments(ctx, job.EpisodeID)
			_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "completed", "", len(segs))
			log.Printf("addetect: episode %s transcription complete", job.EpisodeID)

		case "classify":
			segments, err := s.ClassifySavedEpisode(ctx, job.EpisodeID)
			if err != nil {
				log.Printf("addetect: classify %s failed: %v", job.EpisodeID, err)
				_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "failed", err.Error(), 0)
				continue
			}
			if err := s.Store.ReplaceAutoSegments(ctx, job.EpisodeID, segments); err != nil {
				log.Printf("addetect: save segments for %s failed: %v", job.EpisodeID, err)
				_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "failed", err.Error(), 0)
				continue
			}
			_ = s.Store.FinishAdJob(ctx, job.EpisodeID, "completed", "", len(segments))
			log.Printf("addetect: episode %s classify complete (%d ad segments found)", job.EpisodeID, len(segments))

		default: // "full"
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
}

// TranscribeAndSaveEpisode force-transcribes the episode audio via Whisper (using the
// cached audio file when available), updates episodes.duration_sec from the file, and saves
// the transcript without modifying existing ad segments.
func (s *Service) TranscribeAndSaveEpisode(ctx context.Context, episodeID string) ([]Utterance, error) {
	ep, err := s.Store.GetEpisode(ctx, episodeID)
	if err != nil {
		return nil, err
	}
	utts, err := s.TranscribeAudio(ctx, ep.ID, ep.AudioURL)
	if err != nil {
		return nil, err
	}
	if err := s.saveUtterances(ctx, ep.ID, "whisper", utts); err != nil {
		return nil, err
	}
	return utts, nil
}

// ClassifySavedEpisode runs LLM ad detection on the episode's already-saved transcript.
func (s *Service) ClassifySavedEpisode(ctx context.Context, episodeID string) ([]db.EpisodeSegment, error) {
	ep, err := s.Store.GetEpisode(ctx, episodeID)
	if err != nil {
		return nil, err
	}
	existing, err := s.Store.GetTranscript(ctx, ep.ID)
	if err != nil || len(existing.Utterances) == 0 {
		return nil, errors.New("no saved transcript found for this episode; run transcription first")
	}
	utterances := make([]Utterance, 0, len(existing.Utterances))
	for _, u := range existing.Utterances {
		utterances = append(utterances, Utterance{StartSec: u.StartSec, EndSec: u.EndSec, Text: u.Text})
	}
	return s.ClassifyAds(ctx, ep.Title, utterances)
}

func (s *Service) saveUtterances(ctx context.Context, episodeID, source string, utterances []Utterance) error {
	if len(utterances) == 0 || source == "" {
		return nil
	}
	dbUtts := make([]db.TranscriptUtterance, 0, len(utterances))
	for _, u := range utterances {
		dbUtts = append(dbUtts, db.TranscriptUtterance{
			StartSec: u.StartSec,
			EndSec:   u.EndSec,
			Text:     u.Text,
		})
	}
	return s.Store.SaveTranscript(ctx, episodeID, source, dbUtts)
}

func (s *Service) AnalyzeEpisode(ctx context.Context, episodeID string) ([]db.EpisodeSegment, error) {
	ep, err := s.Store.GetEpisode(ctx, episodeID)
	if err != nil {
		return nil, err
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
	_ = s.saveUtterances(ctx, ep.ID, transcriptSource, utterances)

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
