package addetect

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"time"
)

const (
	maxDirectUploadBytes = 24 * 1024 * 1024 // 24 MB (below Groq/OpenAI 25 MB limit)
	chunkDurationSec     = 3600             // 60 min @ 32kbps mono ~= 14.4 MB
)

type audioChunk struct {
	Path      string
	OffsetSec float64
}

// TranscribeAudio downloads (or reads from AudioCache) the episode audio, downsamples/chunks
// via ffmpeg if available, and transcribes each chunk via an OpenAI/Groq-compatible Whisper API.
func (s *Service) TranscribeAudio(ctx context.Context, episodeID, audioURL string) ([]Utterance, error) {
	if s.STTAPIKey == "" {
		return nil, fmt.Errorf("FOONPOD_STT_API_KEY is not configured")
	}

	tmpDir, err := os.MkdirTemp("", "foonpod-ad-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	var rawPath string
	if s.AudioCache != nil && episodeID != "" {
		rawPath, err = s.AudioCache.Ensure(ctx, episodeID, audioURL)
		if err != nil {
			return nil, fmt.Errorf("cache audio: %w", err)
		}
	} else {
		rawPath = filepath.Join(tmpDir, "source.audio")
		if err := s.downloadFile(ctx, audioURL, rawPath); err != nil {
			return nil, fmt.Errorf("download audio: %w", err)
		}
	}

	chunks, err := prepareAudioChunks(ctx, rawPath, tmpDir)
	if err != nil {
		return nil, err
	}

	var all []Utterance
	for _, ch := range chunks {
		utts, err := s.transcribeChunk(ctx, ch)
		if err != nil {
			return nil, err
		}
		all = append(all, utts...)
	}
	return all, nil
}

func (s *Service) downloadFile(ctx context.Context, rawURL, destPath string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Foonpod/1.0")
	resp, err := s.DownloadClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("audio download HTTP %d", resp.StatusCode)
	}
	f, err := os.Create(destPath)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(f, resp.Body)
	return err
}

func prepareAudioChunks(ctx context.Context, rawPath, tmpDir string) ([]audioChunk, error) {
	info, err := os.Stat(rawPath)
	if err != nil {
		return nil, err
	}

	ffmpegPath, ffmpegErr := exec.LookPath("ffmpeg")
	if ffmpegErr != nil {
		if info.Size() <= maxDirectUploadBytes {
			return []audioChunk{{Path: rawPath, OffsetSec: 0}}, nil
		}
		return nil, fmt.Errorf("episode is %.1f MB (>24 MB limit) and ffmpeg is not installed for downsampling", float64(info.Size())/(1024*1024))
	}

	// Downsample to 16kHz mono 32kbps MP3 and segment into 60-minute chunks (~14 MB each)
	pattern := filepath.Join(tmpDir, "chunk_%03d.mp3")
	cmd := exec.CommandContext(ctx, ffmpegPath,
		"-y", "-hide_banner", "-loglevel", "error",
		"-i", rawPath,
		"-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
		"-f", "segment", "-segment_time", fmt.Sprintf("%d", chunkDurationSec),
		"-reset_timestamps", "1",
		pattern,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		// Fallback to direct upload if ffmpeg failed on an already-small file
		if info.Size() <= maxDirectUploadBytes {
			return []audioChunk{{Path: rawPath, OffsetSec: 0}}, nil
		}
		return nil, fmt.Errorf("ffmpeg failed: %w (%s)", err, string(out))
	}

	matches, err := filepath.Glob(filepath.Join(tmpDir, "chunk_*.mp3"))
	if err != nil || len(matches) == 0 {
		return nil, fmt.Errorf("ffmpeg produced no output chunks")
	}
	sort.Strings(matches)

	chunks := make([]audioChunk, 0, len(matches))
	for i, p := range matches {
		chunks = append(chunks, audioChunk{
			Path:      p,
			OffsetSec: float64(i * chunkDurationSec),
		})
	}
	return chunks, nil
}

func (s *Service) transcribeChunk(ctx context.Context, ch audioChunk) ([]Utterance, error) {
	f, err := os.Open(ch.Path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)

	part, err := mw.CreateFormFile("file", filepath.Base(ch.Path))
	if err != nil {
		return nil, err
	}
	if _, err := io.Copy(part, f); err != nil {
		return nil, err
	}
	_ = mw.WriteField("model", s.STTModel)
	_ = mw.WriteField("response_format", "verbose_json")
	if err := mw.Close(); err != nil {
		return nil, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, s.STTAPIURL, &body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+s.STTAPIKey)
	req.Header.Set("Content-Type", mw.FormDataContentType())

	resp, err := s.APIClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("stt request failed: %w", err)
	}
	defer resp.Body.Close()

	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("stt API HTTP %d: %s", resp.StatusCode, string(rawResp))
	}

	return ParseWhisperVerboseJSON(rawResp, ch.OffsetSec)
}
