package addetect

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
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
	windowDurationSec = 900.0 // 15-minute transcript windows (~5k tokens, fits Groq 8k TPM free tier)
	windowOverlapSec  = 90.0  // 90s overlap so mid-window ads aren't cut in half
)

const systemPrompt = `You are a precise podcast advertisement detector.
Given a timestamped podcast transcript where each line starts with [<start>-<end>] in seconds (e.g. [483-488] text), identify ONLY clear, full advertisement breaks:
- Paid sponsor reads ("This episode is brought to you by...", promo codes, affiliate URLs)
- Dynamically inserted third-party commercials
- Podcast network cross-promotions / trailers for OTHER podcasts (e.g. "Listen to <Other Show> on the iHeartRadio app, Apple Podcasts, or wherever you get your podcasts", "This is an iHeart Podcast")
- Standalone pre-roll (often starting right at 0s before the actual host welcomes listeners to the episode), mid-roll, or post-roll ad blocks

Do NOT mark:
- Normal podcast discussion, interviews, product reviews, security/breach news about a company, or regular intro/outro credits
- Brief passing mentions (<20 seconds) or end-of-show "thanks to our sponsors"
- Any segment that is normal episode content rather than a commercial, sponsor read, or promo for another show/membership

CRITICAL RULES FOR TIMESTAMPS:
- Every ad spans MULTIPLE transcript lines (typically 25–300 seconds). NEVER set start_sec == end_sec and NEVER mark only the single closing "Listen to..." CTA line!
- Trace BACKWARD from any closing CTA ("Listen to X...", promo URL, "we thank them...") to the VERY FIRST line where that ad/trailer/sponsor read began (e.g., 0s for a pre-roll block before the episode host says "Hello and welcome...").
- Trace FORWARD to the end timestamp of the VERY LAST line of that ad break (right before the host resumes the episode, or the end of the file for a post-roll).
- Group back-to-back pre-roll or post-roll ads/trailers into ONE single contiguous entry from the start of the first ad to the end of the last ad.

Return strict JSON with this exact schema:
{
  "ads": [
    {
      "start_sec": 0.0,
      "end_sec": 179.0,
      "category": "inserted_ad",
      "label": "Pre-roll podcast promos",
      "start_quote": "This is an iHeart Podcast",
      "end_quote": "wherever you get your podcasts",
      "confidence": 0.96
    }
  ]
}
Allowed values for "category": "host_read" (host reading a sponsor), "inserted_ad" (third-party commercial or network cross-promo trailer for another podcast), or "self_sponsor" (this podcast's own membership/Patreon/network promo).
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
	// Strip markdown code fences and any stray 's' suffix on numeric timestamps (e.g. 2848s -> 2848)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")
	content = strings.TrimSpace(content)
	content = straySecondsRe.ReplaceAllString(content, "$1$2")

	var parsed struct {
		Ads []detectedAd `json:"ads"`
	}
	if err := json.Unmarshal([]byte(content), &parsed); err != nil {
		return nil, fmt.Errorf("parse llm ads json: %w (content=%q)", err, content)
	}
	log.Printf("addetect/llm: parsed %d raw ads", len(parsed.Ads))
	return parsed.Ads, nil
}

var straySecondsRe = regexp.MustCompile(`(:\s*\d+(?:\.\d+)?)s([,\s\}])`)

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
