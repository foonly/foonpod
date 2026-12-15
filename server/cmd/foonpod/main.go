package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/foonpod/foonpod/server/internal/addetect"
	"github.com/foonpod/foonpod/server/internal/audiocache"
	"github.com/foonpod/foonpod/server/internal/auth"
	"github.com/foonpod/foonpod/server/internal/config"
	"github.com/foonpod/foonpod/server/internal/db"
	"github.com/foonpod/foonpod/server/internal/feed"
	"github.com/foonpod/foonpod/server/internal/httpapi"
	"github.com/foonpod/foonpod/server/internal/version"
	"github.com/foonpod/foonpod/server/internal/webui"
)

func main() {
	cfg := config.Load()

	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("failed to open database %q: %v", cfg.DBPath, err)
	}
	defer store.Close()

	authSvc := &auth.Service{
		Store:             store,
		AllowRegistration: cfg.AllowRegistration,
	}
	if err := authSvc.BootstrapAdmin(context.Background(), cfg.AdminUser, cfg.AdminPassword); err != nil {
		log.Fatalf("failed to bootstrap admin user: %v", err)
	}

	audioCache, err := audiocache.New(cfg.AudioCacheDir, int64(cfg.AudioCacheMaxMB)*1024*1024, nil)
	if err != nil {
		log.Fatalf("failed to initialize audio cache: %v", err)
	}
	if audioCache != nil {
		audioCache.OnCached = func(epID, path string) {
			if dur, err := audiocache.ProbeDurationSec(context.Background(), path); err == nil && dur > 0 {
				_ = store.UpdateEpisodeDuration(context.Background(), epID, dur)
			}
		}
		count, totalBytes := audioCache.Stats()
		log.Printf("audiocache: enabled (dir=%s, max=%d MB, cached=%d files / %.1f MB)",
			cfg.AudioCacheDir, cfg.AudioCacheMaxMB, count, float64(totalBytes)/(1024*1024))
	}

	feedSvc := feed.NewService(store)
	adDetectSvc := addetect.NewService(store, cfg)
	adDetectSvc.AudioCache = audioCache

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	feedSvc.StartPoller(ctx, cfg.PollInterval)
	adDetectSvc.StartWorker(ctx)

	// Periodically prune expired playback activity events according to each user's retention setting.
	go func() {
		if n, err := store.PruneExpiredActivityEvents(ctx); err == nil && n > 0 {
			log.Printf("activity: pruned %d expired events on startup", n)
		}
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if n, err := store.PruneExpiredActivityEvents(ctx); err == nil && n > 0 {
					log.Printf("activity: pruned %d expired events", n)
				}
			}
		}
	}()

	apiServer := &httpapi.Server{
		Store:       store,
		Auth:        authSvc,
		Feed:        feedSvc,
		AdDetect:    adDetectSvc,
		AudioCache:  audioCache,
		CORSOrigins: cfg.CORSOrigins,
		StaticDir:   cfg.StaticDir,
		EmbeddedFS:  webui.DistFS(),
	}

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           apiServer.Router(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("foonpod v%s listening on %s (db=%s, poll=%s)", version.Version, cfg.Addr, cfg.DBPath, cfg.PollInterval)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down foonpod server...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
