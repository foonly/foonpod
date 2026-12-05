package addetect

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
)

type Utterance struct {
	StartSec float64
	EndSec   float64
	Text     string
}

var srtTimeRe = regexp.MustCompile(`(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{3})\s*-->\s*(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{3})`)

// ParseSRTOrVTT parses both SubRip (.srt) and WebVTT (.vtt) transcripts into utterances.
func ParseSRTOrVTT(r io.Reader) ([]Utterance, error) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)

	var out []Utterance
	var cur *Utterance
	var textLines []string

	flush := func() {
		if cur != nil && len(textLines) > 0 {
			cur.Text = strings.TrimSpace(strings.Join(textLines, " "))
			if cur.Text != "" {
				out = append(out, *cur)
			}
		}
		cur = nil
		textLines = nil
	}

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			flush()
			continue
		}
		if strings.HasPrefix(line, "WEBVTT") || strings.HasPrefix(line, "NOTE") {
			continue
		}
		if m := srtTimeRe.FindStringSubmatch(line); m != nil {
			flush()
			start := parseHMSms(m[1], m[2], m[3], m[4])
			end := parseHMSms(m[5], m[6], m[7], m[8])
			cur = &Utterance{StartSec: start, EndSec: end}
			continue
		}
		if cur != nil {
			// Strip simple VTT/HTML speaker tags
			clean := stripTags(line)
			if clean != "" {
				textLines = append(textLines, clean)
			}
		}
	}
	flush()
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func parseHMSms(hPart, mPart, sPart, msPart string) float64 {
	h := 0
	if hPart != "" {
		h, _ = strconv.Atoi(strings.TrimSuffix(hPart, ":"))
	}
	m, _ := strconv.Atoi(mPart)
	s, _ := strconv.Atoi(sPart)
	ms, _ := strconv.Atoi(msPart)
	return float64(h*3600+m*60+s) + float64(ms)/1000.0
}

var htmlTagRe = regexp.MustCompile(`<[^>]+>`)

func stripTags(s string) string {
	return strings.TrimSpace(htmlTagRe.ReplaceAllString(s, ""))
}

// ParseWhisperVerboseJSON parses OpenAI/Groq Whisper verbose_json output with an optional chunk offset.
func ParseWhisperVerboseJSON(data []byte, offsetSec float64) ([]Utterance, error) {
	var payload struct {
		Segments []struct {
			Start float64 `json:"start"`
			End   float64 `json:"end"`
			Text  string  `json:"text"`
		} `json:"segments"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, fmt.Errorf("decode whisper json: %w", err)
	}
	out := make([]Utterance, 0, len(payload.Segments))
	for _, s := range payload.Segments {
		txt := strings.TrimSpace(s.Text)
		if txt == "" {
			continue
		}
		out = append(out, Utterance{
			StartSec: s.Start + offsetSec,
			EndSec:   s.End + offsetSec,
			Text:     txt,
		})
	}
	return out, nil
}

// FormatTimestampedLines formats utterances compactly as "[<start>-<end>] text" (in integer seconds) so the LLM can copy exact numbers without arithmetic.
func FormatTimestampedLines(utterances []Utterance) string {
	var b strings.Builder
	for _, u := range utterances {
		fmt.Fprintf(&b, "[%d-%d] %s\n", int(u.StartSec), int(u.EndSec), u.Text)
	}
	return b.String()
}
