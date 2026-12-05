package addetect

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/foonpod/foonpod/server/internal/db"
)

const (
	geminiChunkLenSec  = 900 // 15-minute clips (~3.6 MB @ 32kbps mono)
	geminiChunkStepSec = 720 // 12-minute step -> 3-minute overlap so boundary ads aren't split
)

const geminiAudioPrompt = `Listen carefully to this podcast audio clip and identify ONLY clear, full advertisement breaks:
- Paid sponsor reads ("This episode is brought to you by...", promo codes, affiliate URLs)
- Dynamically inserted third-party commercials (often preceded/followed by a music stinger, jingle, or voice/volume change)
- Standalone pre-roll, mid-roll, or post-roll ad blocks

Do NOT mark:
- Normal podcast discussion, interviews, news commentary, product reviews, security/breach news about a company, or regular intro/outro theme music
- Brief passing mentions (<20 seconds) or end-of-show "thanks to our sponsors" credits
- A host casually mentioning their own website/project during normal discussion
- Any segment that lacks an explicit commercial pitch, sponsor URL/promo code, or third-party commercial break

IMPORTANT:
- Host-read sponsor segments often last 2 to 5 minutes and may include casual banter before the closing URL/thank-you. Trace BACKWARD from any promo URL/call-to-action to the sponsor intro ("This episode is brought to you by...", "Let's take a break to thank...") and trace FORWARD all the way past the closing URL / "we thank them for their support" until the host returns to the regular show.
- Return ONE single contiguous entry per ad break covering the entire read from start to finish — NEVER split one sponsor read into multiple short fragments or report the same ad twice.
- Timestamps MUST be relative to the start of THIS audio clip in "MM:SS" format (starting from "00:00").
- Quote the exact first few spoken words ("start_quote") and last few spoken words ("end_quote") of each ad break so the timestamps are tightly anchored to the speech.

Return strict JSON:
{
  "ads": [
    {
      "start_time": "04:12",
      "end_time": "05:48",
      "category": "host_read",
      "label": "Bitwarden sponsor read",
      "start_quote": "This episode is brought to you by Bitwarden",
      "end_quote": "go to bitwarden.com/twit to get started",
      "confidence": 0.96
    }
  ]
}
Classify each ad's "category" as one of:
- "host_read": the podcast host(s) reading a paid sponsor ad
- "inserted_ad": a dynamically inserted third-party commercial (different voice/audio/language/jingle)
- "self_sponsor": the podcast's own membership, Patreon, Club, or sister-show promo
If there are no ads in this clip, return {"ads": []}.`

type geminiFileMeta struct {
	Name     string `json:"name"`
	URI      string `json:"uri"`
	State    string `json:"state"`
	MIMEType string `json:"mimeType"`
}

type geminiDetectedAd struct {
	StartTime  string  `json:"start_time"`
	EndTime    string  `json:"end_time"`
	StartSec   float64 `json:"start_sec"`
	EndSec     float64 `json:"end_sec"`
	Category   string  `json:"category"`
	Label      string  `json:"label"`
	StartQuote string  `json:"start_quote"`
	EndQuote   string  `json:"end_quote"`
	Confidence float64 `json:"confidence"`
}

// AnalyzeAudioWithGemini downloads the episode audio, splits it into 20-minute chunks via ffmpeg
// (for tight timestamp accuracy on multi-hour podcasts), uploads each chunk to the Gemini Files API,
// and merges all detected ad segments with their chunk offsets.
func (s *Service) AnalyzeAudioWithGemini(ctx context.Context, ep db.Episode) ([]db.EpisodeSegment, error) {
	if s.GeminiAPIKey == "" {
		return nil, fmt.Errorf("FOONPOD_GEMINI_API_KEY is not configured")
	}

	tmpDir, err := os.MkdirTemp("", "foonpod-gemini-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	var rawPath string
	if s.AudioCache != nil && ep.ID != "" {
		var err error
		rawPath, err = s.AudioCache.Ensure(ctx, ep.ID, ep.AudioURL)
		if err != nil {
			return nil, fmt.Errorf("cache audio: %w", err)
		}
	} else {
		rawPath = filepath.Join(tmpDir, "source.audio")
		if err := s.downloadFile(ctx, ep.AudioURL, rawPath); err != nil {
			return nil, fmt.Errorf("download audio: %w", err)
		}
	}

	chunks, mimeType := prepareGeminiChunks(ctx, rawPath, tmpDir, ep.AudioMIME)

	var allAds []detectedAd
	for i, ch := range chunks {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		uploaded, err := s.geminiUploadFile(ctx, ch.Path, mimeType, fmt.Sprintf("%s (part %d)", ep.Title, i+1))
		if err != nil {
			return nil, err
		}

		if uploaded.State == "PROCESSING" {
			err = s.geminiWaitActive(ctx, uploaded.Name)
		}
		var chunkAds []geminiDetectedAd
		if err == nil {
			chunkAds, err = s.geminiGenerateAds(ctx, ep.Title, uploaded.URI, uploaded.MIMEType)
		}
		s.geminiDeleteFile(context.Background(), uploaded.Name)
		if err != nil {
			return nil, err
		}

		for _, a := range chunkAds {
			startRel := parseFlexibleSec(a.StartTime, a.StartSec)
			endRel := parseFlexibleSec(a.EndTime, a.EndSec)
			if endRel <= startRel {
				continue
			}
			absStart := startRel + ch.OffsetSec
			absEnd := endRel + ch.OffsetSec
			log.Printf("addetect/gemini: chunk %d (+%ds): [%s-%s] -> abs %.0fs-%.0fs %q (conf=%.2f) start=%q end=%q",
				i, int(ch.OffsetSec), a.StartTime, a.EndTime, absStart, absEnd, a.Label, a.Confidence, a.StartQuote, a.EndQuote)
			allAds = append(allAds, detectedAd{
				StartSec:   absStart,
				EndSec:     absEnd,
				Category:   a.Category,
				Label:      a.Label,
				StartQuote: a.StartQuote,
				EndQuote:   a.EndQuote,
				Confidence: a.Confidence,
			})
		}
	}

	return ValidateAndMergeAds(allAds), nil
}

func prepareGeminiChunks(ctx context.Context, rawPath, tmpDir, fallbackMIME string) ([]audioChunk, string) {
	if fallbackMIME == "" {
		fallbackMIME = "audio/mpeg"
	}
	ffmpegPath, err := exec.LookPath("ffmpeg")
	if err != nil {
		return []audioChunk{{Path: rawPath, OffsetSec: 0}}, fallbackMIME
	}

	// Step 1: Downsample once to compact 16kHz mono 32kbps MP3
	compressedPath := filepath.Join(tmpDir, "compressed.mp3")
	cmd := exec.CommandContext(ctx, ffmpegPath,
		"-y", "-hide_banner", "-loglevel", "error",
		"-i", rawPath,
		"-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
		compressedPath,
	)
	if err := cmd.Run(); err != nil {
		return []audioChunk{{Path: rawPath, OffsetSec: 0}}, fallbackMIME
	}

	// Step 2: Determine duration via ffprobe; if short or ffprobe missing, send single file
	totalSec := probeDurationSec(ctx, compressedPath)
	if totalSec <= float64(geminiChunkLenSec) {
		return []audioChunk{{Path: compressedPath, OffsetSec: 0}}, "audio/mpeg"
	}

	// Step 3: Stream-copy overlapping chunks (fast, zero re-encoding)
	var chunks []audioChunk
	idx := 0
	for start := 0; float64(start) < totalSec; start += geminiChunkStepSec {
		outPath := filepath.Join(tmpDir, fmt.Sprintf("gchunk_%03d.mp3", idx))
		sliceCmd := exec.CommandContext(ctx, ffmpegPath,
			"-y", "-hide_banner", "-loglevel", "error",
			"-ss", fmt.Sprintf("%d", start),
			"-t", fmt.Sprintf("%d", geminiChunkLenSec),
			"-i", compressedPath,
			"-c", "copy",
			outPath,
		)
		if err := sliceCmd.Run(); err != nil {
			break
		}
		chunks = append(chunks, audioChunk{
			Path:      outPath,
			OffsetSec: float64(start),
		})
		idx++
		if float64(start+geminiChunkLenSec) >= totalSec {
			break
		}
	}
	if len(chunks) == 0 {
		return []audioChunk{{Path: compressedPath, OffsetSec: 0}}, "audio/mpeg"
	}
	return chunks, "audio/mpeg"
}

func probeDurationSec(ctx context.Context, path string) float64 {
	ffprobePath, err := exec.LookPath("ffprobe")
	if err != nil {
		return 0
	}
	out, err := exec.CommandContext(ctx, ffprobePath,
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		path,
	).Output()
	if err != nil {
		return 0
	}
	sec, _ := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	return sec
}

func parseFlexibleSec(timeStr string, fallbackSec float64) float64 {
	timeStr = strings.TrimSpace(timeStr)
	if timeStr == "" {
		return fallbackSec
	}
	if v, err := strconv.ParseFloat(timeStr, 64); err == nil {
		return v
	}
	parts := strings.Split(timeStr, ":")
	total := 0.0
	for i, p := range parts {
		p = strings.TrimSpace(p)
		if i == len(parts)-1 {
			v, err := strconv.ParseFloat(p, 64)
			if err != nil {
				return fallbackSec
			}
			total = total*60 + v
		} else {
			v, err := strconv.Atoi(p)
			if err != nil {
				return fallbackSec
			}
			total = total*60 + float64(v)
		}
	}
	return total
}

func (s *Service) geminiBaseURL() string {
	return strings.TrimRight(s.GeminiAPIURL, "/")
}

func (s *Service) geminiUploadFile(ctx context.Context, filePath, mimeType, displayName string) (geminiFileMeta, error) {
	info, err := os.Stat(filePath)
	if err != nil {
		return geminiFileMeta{}, err
	}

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

func (s *Service) geminiGenerateAds(ctx context.Context, episodeTitle, fileURI, mimeType string) ([]geminiDetectedAd, error) {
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
		Ads []geminiDetectedAd `json:"ads"`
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
