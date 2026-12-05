package addetect

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/foonpod/foonpod/server/internal/db"
)

const (
	minConfidence     = 0.75
	minAdDurationSec  = 20.0
	maxAdDurationSec  = 360.0
	mergeGapSec       = 15.0
	windowDurationSec = 1800.0 // 30-minute transcript windows
	windowOverlapSec  = 120.0  // 2-minute overlap so mid-window ads aren't cut in half
)

const systemPrompt = `You are a precise podcast advertisement detector.
Given a timestamped podcast transcript formatted as [MM:SS] text, identify ONLY clear advertisement breaks:
- Paid sponsor reads ("This episode is brought to you by...", promo codes, affiliate URLs)
- Dynamically inserted third-party commercials
- Standalone pre-roll, mid-roll, or post-roll ad blocks

Do NOT mark normal podcast discussion, editorial mentions, interviews, or intro music unless it is an explicit paid ad/sponsor pitch.
Return strict JSON with this exact schema:
{
  "ads": [
    {
      "start_sec": 42.0,
      "end_sec": 108.5,
      "category": "host_read",
      "label": "Squarespace sponsor read",
      "confidence": 0.95
    }
  ]
}
Allowed values for "category": "host_read" (host reading a paid sponsor), "inserted_ad" (dynamically inserted third-party commercial), or "self_sponsor" (podcast's own membership/network promo).
If there are no ads, return {"ads": []}.`

type detectedAd struct {
	StartSec   float64 `json:"start_sec"`
	EndSec     float64 `json:"end_sec"`
	Category   string  `json:"category"`
	Label      string  `json:"label"`
	StartQuote string  `json:"start_quote"`
	EndQuote   string  `json:"end_quote"`
	Confidence float64 `json:"confidence"`
}

func (s *Service) ClassifyAds(ctx context.Context, episodeTitle string, utterances []Utterance) ([]db.EpisodeSegment, error) {
	if s.LLMAPIKey == "" {
		return nil, fmt.Errorf("FOONPOD_LLM_API_KEY is not configured")
	}
	if len(utterances) == 0 {
		return nil, nil
	}

	windows := splitUtteranceWindows(utterances, windowDurationSec, windowOverlapSec)
	var rawAds []detectedAd
	for _, win := range windows {
		ads, err := s.classifyWindow(ctx, episodeTitle, win)
		if err != nil {
			return nil, err
		}
		rawAds = append(rawAds, ads...)
	}

	return ValidateAndMergeAds(rawAds), nil
}

func splitUtteranceWindows(utterances []Utterance, windowSec, overlapSec float64) [][]Utterance {
	if len(utterances) == 0 {
		return nil
	}
	maxEnd := utterances[len(utterances)-1].EndSec
	if maxEnd <= windowSec {
		return [][]Utterance{utterances}
	}

	var windows [][]Utterance
	step := windowSec - overlapSec
	for start := 0.0; start < maxEnd; start += step {
		end := start + windowSec
		var win []Utterance
		for _, u := range utterances {
			if u.EndSec >= start && u.StartSec <= end {
				win = append(win, u)
			}
		}
		if len(win) > 0 {
			windows = append(windows, win)
		}
		if end >= maxEnd {
			break
		}
	}
	return windows
}

func (s *Service) classifyWindow(ctx context.Context, episodeTitle string, utterances []Utterance) ([]detectedAd, error) {
	userPrompt := fmt.Sprintf("Episode: %s\n\nTranscript:\n%s", episodeTitle, FormatTimestampedLines(utterances))

	reqBody := map[string]any{
		"model":       s.LLMModel,
		"temperature": 0.0,
		"response_format": map[string]string{
			"type": "json_object",
		},
		"messages": []map[string]string{
			{"role": "system", "content": systemPrompt},
			{"role": "user", "content": userPrompt},
		},
	}
	encoded, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, s.LLMAPIURL, bytes.NewReader(encoded))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+s.LLMAPIKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.APIClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("llm request failed: %w", err)
	}
	defer resp.Body.Close()

	rawResp, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("llm API HTTP %d: %s", resp.StatusCode, string(rawResp))
	}

	var chatResp struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(rawResp, &chatResp); err != nil {
		return nil, fmt.Errorf("decode llm response: %w", err)
	}
	if len(chatResp.Choices) == 0 {
		return nil, nil
	}

	content := strings.TrimSpace(chatResp.Choices[0].Message.Content)
	// Strip markdown code fences if a provider wrapped the JSON
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")
	content = strings.TrimSpace(content)

	var parsed struct {
		Ads []detectedAd `json:"ads"`
	}
	if err := json.Unmarshal([]byte(content), &parsed); err != nil {
		return nil, fmt.Errorf("parse llm ads json: %w (content=%q)", err, content)
	}
	return parsed.Ads, nil
}

// ValidateAndMergeAds applies confidence/duration guardrails and merges overlapping or adjacent spans.
func ValidateAndMergeAds(raw []detectedAd) []db.EpisodeSegment {
	var valid []detectedAd
	for _, a := range raw {
		dur := a.EndSec - a.StartSec
		if a.StartSec < 0 || dur < minAdDurationSec || dur > maxAdDurationSec {
			continue
		}
		if a.Confidence < minConfidence {
			continue
		}
		valid = append(valid, a)
	}
	if len(valid) == 0 {
		return nil
	}

	sort.Slice(valid, func(i, j int) bool {
		return valid[i].StartSec < valid[j].StartSec
	})

	merged := []detectedAd{valid[0]}
	for _, cur := range valid[1:] {
		last := &merged[len(merged)-1]
		if cur.StartSec <= last.EndSec+mergeGapSec {
			if cur.EndSec > last.EndSec {
				last.EndSec = cur.EndSec
				if cur.EndQuote != "" {
					last.EndQuote = cur.EndQuote
				}
			}
			if cur.Confidence > last.Confidence {
				last.Confidence = cur.Confidence
			}
			if last.Label == "" && cur.Label != "" {
				last.Label = cur.Label
			}
			if last.Category == "" && cur.Category != "" {
				last.Category = cur.Category
			}
		} else {
			merged = append(merged, cur)
		}
	}

	out := make([]db.EpisodeSegment, 0, len(merged))
	for _, m := range merged {
		label := strings.TrimSpace(m.Label)
		if label == "" {
			label = "Detected ad"
		}
		out = append(out, db.EpisodeSegment{
			StartSec:   m.StartSec,
			EndSec:     m.EndSec,
			Kind:       "ad",
			Category:   normalizeCategory(m.Category),
			Label:      label,
			StartQuote: strings.TrimSpace(m.StartQuote),
			EndQuote:   strings.TrimSpace(m.EndQuote),
			Source:     "auto",
			Confidence: m.Confidence,
		})
	}
	return out
}

func normalizeCategory(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "host_read", "host-read", "sponsor":
		return "host_read"
	case "inserted_ad", "inserted-ad", "dynamic_ad", "commercial":
		return "inserted_ad"
	case "self_sponsor", "self-sponsor", "self_promo", "promo":
		return "self_sponsor"
	default:
		return "host_read"
	}
}
