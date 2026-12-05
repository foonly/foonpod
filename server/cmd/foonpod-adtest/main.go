package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"github.com/foonpod/foonpod/server/internal/addetect"
	"github.com/foonpod/foonpod/server/internal/config"
	"github.com/foonpod/foonpod/server/internal/db"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintf(os.Stderr, "Usage: FOONPOD_GEMINI_API_KEY=... go run ./cmd/foonpod-adtest <audio-url> [title]\n")
		os.Exit(1)
	}
	audioURL := os.Args[1]
	title := "Test Episode"
	if len(os.Args) >= 3 {
		title = os.Args[2]
	}

	cfg := config.Load()
	svc := addetect.NewService(nil, cfg)
	if !svc.IsConfigured() {
		log.Fatal("set FOONPOD_GEMINI_API_KEY (or FOONPOD_STT_API_KEY) in the environment")
	}

	ep := db.Episode{
		Title:     title,
		AudioURL:  audioURL,
		AudioMIME: "audio/mpeg",
	}

	segs, err := svc.AnalyzeAudioWithGemini(context.Background(), ep)
	if err != nil {
		log.Fatalf("ad detection failed: %v", err)
	}

	fmt.Printf("\n=== Final Merged Ad Segments (%d) ===\n", len(segs))
	for i, s := range segs {
		fmt.Printf("%d. %s - %s (%.0fs - %.0fs) | %s (conf=%.2f)\n",
			i+1, fmtHMS(s.StartSec), fmtHMS(s.EndSec), s.StartSec, s.EndSec, s.Label, s.Confidence)
	}
}

func fmtHMS(sec float64) string {
	t := int(sec)
	return fmt.Sprintf("%02d:%02d:%02d", t/3600, (t%3600)/60, t%60)
}
