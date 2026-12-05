package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/foonpod/foonpod/server/internal/addetect"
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

	feedSvc := feed.NewService(store)
	adDetectSvc := addetect.NewService(store, cfg)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	feedSvc.StartPoller(ctx, cfg.PollInterval)
	adDetectSvc.StartWorker(ctx)

	apiServer := &httpapi.Server{
		Store:       store,
		Auth:        authSvc,
		Feed:        feedSvc,
		AdDetect:    adDetectSvc,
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
