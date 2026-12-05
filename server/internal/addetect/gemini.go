package addetect

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/foonpod/foonpod/server/internal/db"
)

const geminiAudioPrompt = `Listen carefully to this podcast episode and identify ONLY clear advertisement breaks:
- Paid sponsor reads ("This episode is brought to you by...", promo codes, affiliate URLs)
- Dynamically inserted third-party commercials (often preceded/followed by a music stinger, jingle, or voice/volume change)
- Standalone pre-roll, mid-roll, or post-roll ad blocks

Do NOT mark normal podcast discussion, interviews, news commentary, or regular intro/outro theme music unless it is an explicit paid advertisement or sponsor pitch.

Return strict JSON with exact timestamps in seconds:
{
  "ads": [
    {
      "start_sec": 42.0,
      "end_sec": 108.5,
      "label": "Squarespace sponsor read",
      "confidence": 0.95
    }
  ]
}
If there are no ads, return {"ads": []}.`

type geminiFileMeta struct {
	Name     string `json:"name"`
	URI      string `json:"uri"`
	State    string `json:"state"`
	MIMEType string `json:"mimeType"`
}

// AnalyzeAudioWithGemini downloads (and optionally downsamples) the episode audio,
// uploads it to the Gemini Files API, asks Gemini to return ad timestamp ranges,
// and cleans up both the remote Gemini file and local temp files.
func (s *Service) AnalyzeAudioWithGemini(ctx context.Context, ep db.Episode) ([]db.EpisodeSegment, error) {
	if s.GeminiAPIKey == "" {
		return nil, fmt.Errorf("FOONPOD_GEMINI_API_KEY is not configured")
	}

	tmpDir, err := os.MkdirTemp("", "foonpod-gemini-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	rawPath := filepath.Join(tmpDir, "source.audio")
	if err := s.downloadFile(ctx, ep.AudioURL, rawPath); err != nil {
		return nil, fmt.Errorf("download audio: %w", err)
	}

	uploadPath, mimeType := downsampleForGemini(ctx, rawPath, tmpDir, ep.AudioMIME)

	uploaded, err := s.geminiUploadFile(ctx, uploadPath, mimeType, ep.Title)
	if err != nil {
		return nil, err
	}
	defer s.geminiDeleteFile(context.Background(), uploaded.Name)

	if uploaded.State == "PROCESSING" {
		if err := s.geminiWaitActive(ctx, uploaded.Name); err != nil {
			return nil, err
		}
	}

	ads, err := s.geminiGenerateAds(ctx, ep.Title, uploaded.URI, uploaded.MIMEType)
	if err != nil {
		return nil, err
	}
	return ValidateAndMergeAds(ads), nil
}

func downsampleForGemini(ctx context.Context, rawPath, tmpDir, fallbackMIME string) (string, string) {
	if fallbackMIME == "" {
		fallbackMIME = "audio/mpeg"
	}
	ffmpegPath, err := exec.LookPath("ffmpeg")
	if err != nil {
		return rawPath, fallbackMIME
	}
	outPath := filepath.Join(tmpDir, "compressed.mp3")
	cmd := exec.CommandContext(ctx, ffmpegPath,
		"-y", "-hide_banner", "-loglevel", "error",
		"-i", rawPath,
		"-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
		outPath,
	)
	if err := cmd.Run(); err != nil {
		return rawPath, fallbackMIME
	}
	return outPath, "audio/mpeg"
}

func (s *Service) geminiBaseURL() string {
	return strings.TrimRight(s.GeminiAPIURL, "/")
}

func (s *Service) geminiUploadFile(ctx context.Context, filePath, mimeType, displayName string) (geminiFileMeta, error) {
	info, err := os.Stat(filePath)
	if err != nil {
		return geminiFileMeta{}, err
	}

	// Step 1: Start resumable upload
	startURL := fmt.Sprintf("%s/upload/v1beta/files?key=%s", s.geminiBaseURL(), url.QueryEscape(s.GeminiAPIKey))
	metaBody, _ := json.Marshal(map[string]any{
		"file": map[string]string{"display_name": displayName},
	})
	startReq, err := http.NewRequestWithContext(ctx, http.MethodPost, startURL, bytes.NewReader(metaBody))
	if err != nil {
		return geminiFileMeta{}, err
	}
	startReq.Header.Set("X-Goog-Upload-Protocol", "resumable")
	startReq.Header.Set("X-Goog-Upload-Command", "start")
	startReq.Header.Set("X-Goog-Upload-Header-Content-Length", fmt.Sprintf("%d", info.Size()))
	startReq.Header.Set("X-Goog-Upload-Header-Content-Type", mimeType)
	startReq.Header.Set("Content-Type", "application/json")

	startResp, err := s.APIClient.Do(startReq)
	if err != nil {
		return geminiFileMeta{}, fmt.Errorf("gemini upload start: %w", err)
	}
	startRaw, _ := io.ReadAll(startResp.Body)
	startResp.Body.Close()
	if startResp.StatusCode < 200 || startResp.StatusCode >= 300 {
		return geminiFileMeta{}, fmt.Errorf("gemini upload start HTTP %d: %s", startResp.StatusCode, string(startRaw))
	}

	uploadURL := startResp.Header.Get("X-Goog-Upload-URL")
	if uploadURL == "" {
		return geminiFileMeta{}, fmt.Errorf("gemini upload missing X-Goog-Upload-URL header")
	}

	// Step 2: Stream file bytes to uploadURL
	f, err := os.Open(filePath)
	if err != nil {
		return geminiFileMeta{}, err
	}
	defer f.Close()

	upReq, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, f)
	if err != nil {
		return geminiFileMeta{}, err
	}
	upReq.ContentLength = info.Size()
	upReq.Header.Set("X-Goog-Upload-Offset", "0")
	upReq.Header.Set("X-Goog-Upload-Command", "upload, finalize")

	upResp, err := s.APIClient.Do(upReq)
	if err != nil {
		return geminiFileMeta{}, fmt.Errorf("gemini upload bytes: %w", err)
	}
	upRaw, _ := io.ReadAll(upResp.Body)
	upResp.Body.Close()
	if upResp.StatusCode < 200 || upResp.StatusCode >= 300 {
		return geminiFileMeta{}, fmt.Errorf("gemini upload bytes HTTP %d: %s", upResp.StatusCode, string(upRaw))
	}

	var parsed struct {
		File geminiFileMeta `json:"file"`
	}
	if err := json.Unmarshal(upRaw, &parsed); err != nil {
		return geminiFileMeta{}, fmt.Errorf("decode gemini upload response: %w", err)
	}
	if parsed.File.MIMEType == "" {
		parsed.File.MIMEType = mimeType
	}
	return parsed.File, nil
}

func (s *Service) geminiWaitActive(ctx context.Context, fileName string) error {
	statusURL := fmt.Sprintf("%s/v1beta/%s?key=%s", s.geminiBaseURL(), strings.TrimPrefix(fileName, "/"), url.QueryEscape(s.GeminiAPIKey))
	for i := 0; i < 60; i++ {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, statusURL, nil)
		if err != nil {
			return err
		}
		resp, err := s.APIClient.Do(req)
		if err != nil {
			continue
		}
		raw, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		var meta geminiFileMeta
		if json.Unmarshal(raw, &meta) == nil {
			switch meta.State {
			case "ACTIVE":
				return nil
			case "FAILED":
				return fmt.Errorf("gemini file processing failed")
			}
		}
	}
	return fmt.Errorf("timed out waiting for gemini file to become ACTIVE")
}

func (s *Service) geminiGenerateAds(ctx context.Context, episodeTitle, fileURI, mimeType string) ([]detectedAd, error) {
	genURL := fmt.Sprintf("%s/v1beta/models/%s:generateContent?key=%s",
		s.geminiBaseURL(), url.PathEscape(s.GeminiModel), url.QueryEscape(s.GeminiAPIKey))

	payload := map[string]any{
		"contents": []map[string]any{
			{
				"parts": []map[string]any{
					{
						"file_data": map[string]string{
							"mime_type": mimeType,
							"file_uri":  fileURI,
						},
					},
					{
						"text": fmt.Sprintf("Episode title: %s\n\n%s", episodeTitle, geminiAudioPrompt),
					},
				},
			},
		},
		"generationConfig": map[string]any{
			"temperature":      0.0,
			"responseMimeType": "application/json",
		},
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, genURL, bytes.NewReader(encoded))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.APIClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("gemini generateContent: %w", err)
	}
	defer resp.Body.Close()

	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("gemini API HTTP %d: %s", resp.StatusCode, string(rawResp))
	}

	var genResp struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(rawResp, &genResp); err != nil {
		return nil, fmt.Errorf("decode gemini response: %w", err)
	}
	if len(genResp.Candidates) == 0 || len(genResp.Candidates[0].Content.Parts) == 0 {
		return nil, nil
	}

	content := strings.TrimSpace(genResp.Candidates[0].Content.Parts[0].Text)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")
	content = strings.TrimSpace(content)

	var parsed struct {
		Ads []detectedAd `json:"ads"`
	}
	if err := json.Unmarshal([]byte(content), &parsed); err != nil {
		return nil, fmt.Errorf("parse gemini ads json: %w (content=%q)", err, content)
	}
	return parsed.Ads, nil
}

func (s *Service) geminiDeleteFile(ctx context.Context, fileName string) {
	if fileName == "" {
		return
	}
	delURL := fmt.Sprintf("%s/v1beta/%s?key=%s", s.geminiBaseURL(), strings.TrimPrefix(fileName, "/"), url.QueryEscape(s.GeminiAPIKey))
	reqCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodDelete, delURL, nil)
	if err != nil {
		return
	}
	if resp, err := s.APIClient.Do(req); err == nil {
		resp.Body.Close()
	}
}
