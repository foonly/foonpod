package main

import (
	"bufio"
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/foonpod/foonpod/server/internal/addetect"
	"github.com/foonpod/foonpod/server/internal/config"
	"github.com/foonpod/foonpod/server/internal/db"
)

func main() {
	transcriptOut := flag.String("transcript", "", "Optional file path to save the timestamped transcript (Groq/STT mode)")
	fromTranscript := flag.String("from-transcript", "", "Re-run LLM classification directly on a saved transcript file (skips STT)")
	flag.Parse()

	if flag.NArg() < 1 && *fromTranscript == "" {
		fmt.Fprintf(os.Stderr, "Usage: FOONPOD_STT_API_KEY=... go run ./cmd/foonpod-adtest [-transcript out.txt] [-from-transcript in.txt] <audio-url> [title]\n")
		os.Exit(1)
	}
	audioURL := ""
	if flag.NArg() >= 1 {
		audioURL = flag.Arg(0)
	}
	title := "Test Episode"
	if flag.NArg() >= 2 {
		title = flag.Arg(1)
	}

	cfg := config.Load()
	svc := addetect.NewService(nil, cfg)
	if !svc.IsConfigured() {
		log.Fatal("set FOONPOD_STT_API_KEY (Groq/OpenAI) or FOONPOD_GEMINI_API_KEY in the environment")
	}

	ctx := context.Background()
	ep := db.Episode{
		Title:     title,
		AudioURL:  audioURL,
		AudioMIME: "audio/mpeg",
	}

	var segs []db.EpisodeSegment
	var err error
	if *fromTranscript != "" {
		utts, rErr := loadSavedTranscript(*fromTranscript)
		if rErr != nil {
			log.Fatalf("load transcript: %v", rErr)
		}
		log.Printf("Loaded %d utterances from %s; classifying with LLM (%s)...", len(utts), *fromTranscript, svc.LLMModel)
		segs, err = svc.ClassifyAds(ctx, ep.Title, utts)
	} else if svc.GeminiAPIKey != "" {
		log.Printf("Using Gemini native audio (%s)...", svc.GeminiModel)
		segs, err = svc.AnalyzeAudioWithGemini(ctx, ep)
	} else {
		log.Printf("Using Whisper STT (%s) + LLM (%s)...", svc.STTModel, svc.LLMModel)
		utts, tErr := svc.TranscribeAudio(ctx, "", ep.AudioURL)
		if tErr != nil {
			log.Fatalf("transcription failed: %v", tErr)
		}
		log.Printf("Transcribed %d utterances", len(utts))
		if *transcriptOut != "" {
			if wErr := os.WriteFile(*transcriptOut, []byte(addetect.FormatTimestampedLines(utts)), 0644); wErr != nil {
				log.Printf("warning: failed to write transcript: %v", wErr)
			} else {
				log.Printf("Saved timestamped transcript to %s", *transcriptOut)
			}
		}
		segs, err = svc.ClassifyAds(ctx, ep.Title, utts)
	}
	if err != nil {
		log.Fatalf("ad detection failed: %v", err)
	}

	fmt.Printf("\n=== Final Merged Ad Segments (%d) ===\n", len(segs))
	for i, s := range segs {
		fmt.Printf("%d. %s - %s (%.0fs - %.0fs) [%s] | %s (conf=%.2f)\n",
			i+1, fmtHMS(s.StartSec), fmtHMS(s.EndSec), s.StartSec, s.EndSec, s.Category, s.Label, s.Confidence)
		if s.StartQuote != "" || s.EndQuote != "" {
			fmt.Printf("   %q ... %q\n", s.StartQuote, s.EndQuote)
		}
	}
}

func fmtHMS(sec float64) string {
	t := int(sec)
	return fmt.Sprintf("%02d:%02d:%02d", t/3600, (t%3600)/60, t%60)
}

var savedLineRe = regexp.MustCompile(`^\[(\d+)s?(?:-(\d+)s?)?\]\s*(.*)$`)

func loadSavedTranscript(path string) ([]addetect.Utterance, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var out []addetect.Utterance
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		m := savedLineRe.FindStringSubmatch(strings.TrimSpace(sc.Text()))
		if m == nil {
			continue
		}
		startSec, _ := strconv.ParseFloat(m[1], 64)
		endSec := startSec + 5
		if m[2] != "" {
			endSec, _ = strconv.ParseFloat(m[2], 64)
		}
		out = append(out, addetect.Utterance{StartSec: startSec, EndSec: endSec, Text: m[3]})
	}
	return out, sc.Err()
}
