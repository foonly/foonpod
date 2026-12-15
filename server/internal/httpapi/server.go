package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/foonpod/foonpod/server/internal/addetect"
	"github.com/foonpod/foonpod/server/internal/audiocache"
	"github.com/foonpod/foonpod/server/internal/auth"
	"github.com/foonpod/foonpod/server/internal/db"
	"github.com/foonpod/foonpod/server/internal/feed"
	"github.com/foonpod/foonpod/server/internal/version"
)

type ctxKey string

const (
	ctxUserKey   ctxKey = "user"
	ctxDeviceKey ctxKey = "device"
)

type Server struct {
	Store       *db.Store
	Auth        *auth.Service
	Feed        *feed.Service
	AdDetect    *addetect.Service
	AudioCache  *audiocache.Cache
	CORSOrigins string
	StaticDir   string
	EmbeddedFS  fs.FS
	ProxyClient *http.Client
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)
	r.Use(s.corsMiddleware)

	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/health", s.handleHealth)
		r.Get("/auth/status", s.handleAuthStatus)
		r.Post("/auth/register", s.handleRegister)
		r.Post("/auth/login", s.handleLogin)

		r.Group(func(r chi.Router) {
			r.Use(s.authMiddleware)

			r.Get("/auth/me", s.handleMe)
			r.Get("/invites", s.handleListInvites)
			r.Post("/invites", s.handleCreateInvite)
			r.Delete("/invites/{code}", s.handleDeleteInvite)

			r.Get("/podcasts", s.handleListPodcasts)
			r.Post("/podcasts", s.handleSubscribePodcast)
			r.Delete("/podcasts/{id}", s.handleUnsubscribePodcast)
			r.Put("/podcasts/{id}/filters", s.handleUpdatePodcastFilters)
			r.Post("/podcasts/{id}/refresh", s.handleRefreshPodcast)
			r.Get("/podcasts/{id}/episodes", s.handleListEpisodes)

			r.Get("/search", s.handleSearch)
			r.Post("/opml/import", s.handleOPMLImport)
			r.Get("/opml/export", s.handleOPMLExport)

			r.Post("/sync", s.handleSync)
			r.Put("/episodes/{id}/state", s.handleUpdateEpisodeState)
			r.Get("/episodes/{id}/stream", s.handleStreamEpisode)
			r.Get("/episodes/{id}/segments", s.handleListSegments)
			r.Post("/episodes/{id}/segments", s.handleCreateSegment)
			r.Get("/episodes/{id}/transcript", s.handleGetTranscript)
			r.Put("/segments/{id}", s.handleUpdateSegment)
			r.Delete("/segments/{id}", s.handleDeleteSegment)
			r.Post("/episodes/{id}/detect-ads", s.handleTriggerAdDetect)
			r.Get("/episodes/{id}/detect-ads", s.handleGetAdDetectStatus)

			r.Get("/queue", s.handleGetQueue)
			r.Put("/queue", s.handleReplaceQueue)

			r.Get("/activity", s.handleListActivity)
			r.Post("/activity", s.handleCreateActivity)
			r.Delete("/activity", s.handleClearActivity)
			r.Get("/settings", s.handleGetSettings)
			r.Put("/settings", s.handleUpdateSettings)
		})
	})

	// Serve SPA web client (from FOONPOD_STATIC_DIR or embedded dist)
	r.Get("/*", s.handleStaticSPA)
	r.Head("/*", s.handleStaticSPA)

	return r
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	origin := s.CORSOrigins
	if origin == "" {
		origin = "*"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Range")
		w.Header().Set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawToken := ""
		if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
			rawToken = strings.TrimSpace(strings.TrimPrefix(h, "Bearer "))
		} else if q := r.URL.Query().Get("token"); q != "" {
			rawToken = strings.TrimSpace(q)
		}
		if rawToken == "" {
			writeError(w, http.StatusUnauthorized, "missing bearer token")
			return
		}

		user, dev, err := s.Store.AuthenticateToken(r.Context(), auth.HashToken(rawToken))
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid token")
			return
		}
		ctx := context.WithValue(r.Context(), ctxUserKey, user)
		ctx = context.WithValue(ctx, ctxDeviceKey, dev)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func currentUser(ctx context.Context) db.User {
	u, _ := ctx.Value(ctxUserKey).(db.User)
	return u
}

func currentDevice(ctx context.Context) db.Device {
	d, _ := ctx.Value(ctxDeviceKey).(db.Device)
	return d
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":      "ok",
		"version":     version.Version,
		"server_time": db.NowUTC(),
	})
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	count, err := s.Store.CountUsers(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"needs_setup":        count == 0,
		"allow_registration": count == 0 || s.Auth.AllowRegistration,
	})
}

type authPayload struct {
	Username   string `json:"username"`
	Password   string `json:"password"`
	DeviceName string `json:"device_name"`
	Platform   string `json:"platform"`
	InviteCode string `json:"invite_code"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req authPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	user, dev, token, err := s.Auth.Register(r.Context(), req.Username, req.Password, req.DeviceName, req.Platform, req.InviteCode)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":     token,
		"device_id": dev.ID,
		"user":      user,
	})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req authPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	user, dev, token, err := s.Auth.Login(r.Context(), req.Username, req.Password, req.DeviceName, req.Platform)
	if err != nil {
		writeError(w, http.StatusUnauthorized, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":     token,
		"device_id": dev.ID,
		"user":      user,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	isAdmin, _ := s.Store.IsAdminUser(r.Context(), u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":     u,
		"device":   currentDevice(r.Context()),
		"is_admin": isAdmin,
	})
}

func (s *Server) handleListInvites(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	isAdmin, err := s.Store.IsAdminUser(r.Context(), u.ID)
	if err != nil || !isAdmin {
		writeError(w, http.StatusForbidden, "admin only")
		return
	}
	invites, err := s.Store.ListInvites(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invites": invites})
}

func (s *Server) handleCreateInvite(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	isAdmin, err := s.Store.IsAdminUser(r.Context(), u.ID)
	if err != nil || !isAdmin {
		writeError(w, http.StatusForbidden, "admin only")
		return
	}
	var req struct {
		Note string `json:"note"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)

	code, err := auth.GenerateInviteCode()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	inv, err := s.Store.CreateInvite(r.Context(), code, u.ID, req.Note)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"invite": inv})
}

func (s *Server) handleDeleteInvite(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	isAdmin, err := s.Store.IsAdminUser(r.Context(), u.ID)
	if err != nil || !isAdmin {
		writeError(w, http.StatusForbidden, "admin only")
		return
	}
	code := chi.URLParam(r, "code")
	if err := s.Store.DeleteInvite(r.Context(), code); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "invite not found or already used")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleListPodcasts(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	podcasts, err := s.Store.ListSubscribedPodcasts(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"podcasts": podcasts})
}

func (s *Server) handleSubscribePodcast(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	var req struct {
		FeedURL string `json:"feed_url"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.FeedURL) == "" {
		writeError(w, http.StatusBadRequest, "feed_url is required")
		return
	}

	podcast, epCount, _, err := s.Feed.FetchAndUpsert(r.Context(), strings.TrimSpace(req.FeedURL), "", "")
	if err != nil {
		writeError(w, http.StatusBadGateway, "failed to fetch feed: "+err.Error())
		return
	}
	if err := s.Store.Subscribe(r.Context(), u.ID, podcast.ID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	podcast.EpisodeCount = epCount
	writeJSON(w, http.StatusCreated, map[string]any{
		"podcast":        podcast,
		"episodes_found": epCount,
	})
}

func (s *Server) handleUnsubscribePodcast(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	id := chi.URLParam(r, "id")
	if err := s.Store.Unsubscribe(r.Context(), u.ID, id); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "subscription not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpdatePodcastFilters(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	id := chi.URLParam(r, "id")
	var req struct {
		IncludeFilter string `json:"include_filter"`
		ExcludeFilter string `json:"exclude_filter"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	inc := strings.TrimSpace(req.IncludeFilter)
	exc := strings.TrimSpace(req.ExcludeFilter)
	if err := s.Store.UpdateSubscriptionFilters(r.Context(), u.ID, id, inc, exc); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "subscription not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"include_filter": inc,
		"exclude_filter": exc,
	})
}

func (s *Server) handleRefreshPodcast(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	p, err := s.Store.GetPodcast(r.Context(), id)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "podcast not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	updated, epCount, notMod, err := s.Feed.FetchAndUpsert(r.Context(), p.FeedURL, p.ETag, p.LastModified)
	if err != nil {
		writeError(w, http.StatusBadGateway, "refresh failed: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"not_modified":   notMod,
		"podcast":        updated,
		"episodes_found": epCount,
	})
}

func (s *Server) handleListEpisodes(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	id := chi.URLParam(r, "id")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))

	episodes, err := s.Store.ListPodcastEpisodes(r.Context(), u.ID, id, limit, offset)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"episodes": episodes})
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	results, err := s.Feed.SearchITunes(r.Context(), q)
	if err != nil {
		writeError(w, http.StatusBadGateway, "search failed: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": results})
}

func (s *Server) handleOPMLImport(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	urls, err := feed.ParseOPML(io.LimitReader(r.Body, 5<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid OPML: "+err.Error())
		return
	}

	imported := 0
	var failed []string
	for _, feedURL := range urls {
		p, _, _, err := s.Feed.FetchAndUpsert(r.Context(), feedURL, "", "")
		if err != nil {
			failed = append(failed, feedURL)
			continue
		}
		if err := s.Store.Subscribe(r.Context(), u.ID, p.ID); err != nil {
			failed = append(failed, feedURL)
			continue
		}
		imported++
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"total":    len(urls),
		"imported": imported,
		"failed":   failed,
	})
}

func (s *Server) handleOPMLExport(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	podcasts, err := s.Store.ListSubscribedPodcasts(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	data, err := feed.ExportOPML(podcasts)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="foonpod-subscriptions.opml"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

type syncRequest struct {
	Since           string             `json:"since"`
	PlaybackUpdates []db.PlaybackState `json:"playback_updates"`
	QueueUpdate     *struct {
		EpisodeIDs []string `json:"episode_ids"`
		UpdatedAt  string   `json:"updated_at"`
	} `json:"queue_update"`
	ActivityEvents []db.ActivityEvent `json:"activity_events"`
	UserSettings   *db.UserSettings   `json:"user_settings"`
}

func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	dev := currentDevice(r.Context())

	var req syncRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}

	for _, ps := range req.PlaybackUpdates {
		if ps.EpisodeID == "" {
			continue
		}
		if _, _, err := s.Store.UpsertPlaybackStateLWW(r.Context(), u.ID, dev.ID, ps); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	if req.QueueUpdate != nil {
		if savedIDs, applied, err := s.Store.ReplaceQueueLWW(r.Context(), u.ID, req.QueueUpdate.EpisodeIDs, req.QueueUpdate.UpdatedAt); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		} else if applied {
			s.autoEnqueueQueuedEpisodes(r.Context(), savedIDs)
		}
	}

	if req.UserSettings != nil {
		if _, _, err := s.Store.UpsertUserSettings(r.Context(), u.ID, *req.UserSettings); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	if len(req.ActivityEvents) > 0 {
		if _, err := s.Store.InsertActivityEvents(r.Context(), u.ID, dev, req.ActivityEvents); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	delta, err := s.Store.QuerySyncDelta(r.Context(), u.ID, req.Since)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, delta)
}

func (s *Server) handleUpdateEpisodeState(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	dev := currentDevice(r.Context())
	epID := chi.URLParam(r, "id")

	var ps db.PlaybackState
	if err := json.NewDecoder(r.Body).Decode(&ps); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	ps.EpisodeID = epID

	saved, applied, err := s.Store.UpsertPlaybackStateLWW(r.Context(), u.ID, dev.ID, ps)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"applied":        applied,
		"playback_state": saved,
	})
}

func (s *Server) handleGetQueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	ids, updatedAt, err := s.Store.GetQueue(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"episode_ids": ids,
		"updated_at":  updatedAt,
	})
}

func (s *Server) handleReplaceQueue(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	var req struct {
		EpisodeIDs []string `json:"episode_ids"`
		UpdatedAt  string   `json:"updated_at"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	ids, applied, err := s.Store.ReplaceQueueLWW(r.Context(), u.ID, req.EpisodeIDs, req.UpdatedAt)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if applied {
		s.autoEnqueueQueuedEpisodes(r.Context(), ids)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"applied":     applied,
		"episode_ids": ids,
	})
}

func (s *Server) handleListActivity(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	episodeID := r.URL.Query().Get("episode_id")
	limit := 200
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = n
		}
	}
	events, err := s.Store.ListActivityEvents(r.Context(), u.ID, episodeID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"events": events,
	})
}

func (s *Server) handleCreateActivity(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	dev := currentDevice(r.Context())
	var req struct {
		Events []db.ActivityEvent `json:"events"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	inserted, err := s.Store.InsertActivityEvents(r.Context(), u.ID, dev, req.Events)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"inserted": inserted,
	})
}

func (s *Server) handleClearActivity(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	deleted, err := s.Store.DeleteUserActivityEvents(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"deleted": deleted,
	})
}

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	settings, err := s.Store.GetUserSettings(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r.Context())
	var req db.UserSettings
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	saved, applied, err := s.Store.UpsertUserSettings(r.Context(), u.ID, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"applied":  applied,
		"settings": saved,
	})
}

func (s *Server) autoEnqueueQueuedEpisodes(ctx context.Context, episodeIDs []string) {
	if s.AdDetect == nil || !s.AdDetect.IsConfigured() || !s.AdDetect.AutoQueue {
		return
	}
	for _, epID := range episodeIDs {
		_, _ = s.AdDetect.Enqueue(ctx, epID, false)
	}
}

func (s *Server) handleTriggerAdDetect(w http.ResponseWriter, r *http.Request) {
	if s.AdDetect == nil || !s.AdDetect.IsConfigured() {
		writeError(w, http.StatusServiceUnavailable, "ad detection is not configured on the server (set FOONPOD_STT_API_KEY)")
		return
	}
	epID := chi.URLParam(r, "id")
	if _, err := s.Store.GetEpisode(r.Context(), epID); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "episode not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	mode := r.URL.Query().Get("mode")
	if mode == "" {
		mode = "full"
	}
	switch mode {
	case "transcribe":
		if !s.AdDetect.HasSTT() {
			writeError(w, http.StatusServiceUnavailable, "transcription STT is not configured (set FOONPOD_STT_API_KEY)")
			return
		}
	case "classify":
		if !s.AdDetect.HasLLM() {
			writeError(w, http.StatusServiceUnavailable, "ad classification LLM is not configured (set FOONPOD_LLM_API_KEY)")
			return
		}
	case "full":
		// ok
	default:
		writeError(w, http.StatusBadRequest, "invalid mode (expected transcribe, classify, or full)")
		return
	}
	force := r.URL.Query().Get("force") == "true"
	job, err := s.AdDetect.EnqueueMode(r.Context(), epID, mode, force)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"job": job})
}

func (s *Server) handleGetAdDetectStatus(w http.ResponseWriter, r *http.Request) {
	epID := chi.URLParam(r, "id")
	ep, err := s.Store.GetEpisode(r.Context(), epID)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "episode not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var jobPtr *db.AdDetectionJob
	if job, err := s.Store.GetAdJob(r.Context(), epID); err == nil {
		jobPtr = &job
	}

	// Prefer true duration probed from the cached audio file over RSS metadata
	audioCached := false
	audioDurSec := float64(ep.DurationSec)
	durationSource := "unknown"
	if audioDurSec > 0 {
		durationSource = "rss"
	}
	if s.AudioCache != nil {
		if _, ok := s.AudioCache.PathIfCached(epID); ok {
			audioCached = true
			if probed, ok := s.AudioCache.CachedDurationSec(r.Context(), epID); ok && probed > 0 {
				audioDurSec = probed
				durationSource = "cached_file"
				epDur := float64(ep.DurationSec)
				if probed-epDur > 1.0 || epDur-probed > 1.0 {
					_ = s.Store.UpdateEpisodeDuration(r.Context(), epID, probed)
				}
			}
		}
	}

	var utterances []db.TranscriptUtterance
	transcriptSummary := map[string]any{
		"exists":          false,
		"source":          "",
		"utterance_count": 0,
		"end_sec":         0.0,
		"created_at":      "",
	}
	if tr, err := s.Store.GetTranscript(r.Context(), epID); err == nil && len(tr.Utterances) > 0 {
		utterances = tr.Utterances
		var maxEnd float64
		for _, u := range tr.Utterances {
			if u.EndSec > maxEnd {
				maxEnd = u.EndSec
			}
		}
		transcriptSummary = map[string]any{
			"exists":          true,
			"source":          tr.Source,
			"utterance_count": len(tr.Utterances),
			"end_sec":         maxEnd,
			"created_at":      tr.CreatedAt,
		}
	}

	segs, _ := s.Store.ListSegments(r.Context(), epID)
	sanity := addetect.CheckTranscriptSanity(audioDurSec, durationSource, utterances, segs)

	writeJSON(w, http.StatusOK, map[string]any{
		"configured":         s.AdDetect != nil && s.AdDetect.IsConfigured(),
		"stt_configured":     s.AdDetect != nil && s.AdDetect.HasSTT(),
		"llm_configured":     s.AdDetect != nil && s.AdDetect.HasLLM(),
		"job":                jobPtr,
		"transcript":         transcriptSummary,
		"audio_cached":       audioCached,
		"audio_duration_sec": audioDurSec,
		"duration_source":    durationSource,
		"sanity":             sanity,
	})
}

func (s *Server) handleGetTranscript(w http.ResponseWriter, r *http.Request) {
	epID := chi.URLParam(r, "id")
	t, err := s.Store.GetTranscript(r.Context(), epID)
	if errors.Is(err, db.ErrNotFound) {
		writeError(w, http.StatusNotFound, "transcript not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (s *Server) handleListSegments(w http.ResponseWriter, r *http.Request) {
	epID := chi.URLParam(r, "id")
	segs, err := s.Store.ListSegments(r.Context(), epID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"segments": segs})
}

func (s *Server) handleCreateSegment(w http.ResponseWriter, r *http.Request) {
	epID := chi.URLParam(r, "id")
	if _, err := s.Store.GetEpisode(r.Context(), epID); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "episode not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var seg db.EpisodeSegment
	if err := json.NewDecoder(r.Body).Decode(&seg); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	seg.EpisodeID = epID
	if seg.EndSec <= seg.StartSec || seg.StartSec < 0 {
		writeError(w, http.StatusBadRequest, "invalid segment time range")
		return
	}
	if seg.Kind == "" {
		seg.Kind = "ad"
	}

	saved, err := s.Store.CreateSegment(r.Context(), seg)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"segment": saved})
}

func (s *Server) handleUpdateSegment(w http.ResponseWriter, r *http.Request) {
	segID := chi.URLParam(r, "id")
	var seg db.EpisodeSegment
	if err := json.NewDecoder(r.Body).Decode(&seg); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	seg.ID = segID
	if seg.EndSec <= seg.StartSec || seg.StartSec < 0 {
		writeError(w, http.StatusBadRequest, "invalid segment time range")
		return
	}
	if seg.Kind == "" {
		seg.Kind = "ad"
	}
	updated, err := s.Store.UpdateSegment(r.Context(), seg)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "segment not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"segment": updated})
}

func (s *Server) handleDeleteSegment(w http.ResponseWriter, r *http.Request) {
	segID := chi.URLParam(r, "id")
	if err := s.Store.DeleteSegment(r.Context(), segID); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "segment not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleStreamEpisode(w http.ResponseWriter, r *http.Request) {
	epID := chi.URLParam(r, "id")
	ep, err := s.Store.GetEpisode(r.Context(), epID)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "episode not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if s.AudioCache != nil {
		cachedPath, err := s.AudioCache.Ensure(r.Context(), ep.ID, ep.AudioURL)
		if err != nil {
			if errors.Is(err, context.Canceled) {
				return
			}
			writeError(w, http.StatusBadGateway, err.Error())
			return
		}
		f, err := os.Open(cachedPath)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to open cached audio")
			return
		}
		defer f.Close()
		stat, err := f.Stat()
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to stat cached audio")
			return
		}
		contentType := ep.AudioMIME
		if contentType == "" {
			contentType = "audio/mpeg"
		}
		w.Header().Set("Content-Type", contentType)
		http.ServeContent(w, r, ep.ID+".audio", stat.ModTime(), f)
		return
	}

	client := s.ProxyClient
	if client == nil {
		client = &http.Client{Timeout: 0} // streaming download
	}

	upReq, err := http.NewRequestWithContext(r.Context(), http.MethodGet, ep.AudioURL, nil)
	if err != nil {
		writeError(w, http.StatusBadGateway, "invalid audio URL")
		return
	}
	upReq.Header.Set("User-Agent", "Foonpod/1.0")
	if rng := r.Header.Get("Range"); rng != "" {
		upReq.Header.Set("Range", rng)
	}

	resp, err := client.Do(upReq)
	if err != nil {
		writeError(w, http.StatusBadGateway, "upstream audio error: "+err.Error())
		return
	}
	defer resp.Body.Close()

	for _, hdr := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"} {
		if v := resp.Header.Get(hdr); v != "" {
			w.Header().Set(hdr, v)
		}
	}
	if w.Header().Get("Content-Type") == "" && ep.AudioMIME != "" {
		w.Header().Set("Content-Type", ep.AudioMIME)
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func (s *Server) handleStaticSPA(w http.ResponseWriter, r *http.Request) {
	var fsys fs.FS
	if s.StaticDir != "" {
		fsys = os.DirFS(s.StaticDir)
	} else if s.EmbeddedFS != nil {
		fsys = s.EmbeddedFS
	}
	if fsys == nil {
		http.NotFound(w, r)
		return
	}

	clean := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if clean == "" {
		clean = "index.html"
	}

	if f, err := fsys.Open(clean); err == nil {
		stat, statErr := f.Stat()
		_ = f.Close()
		if statErr == nil && !stat.IsDir() {
			http.FileServer(http.FS(fsys)).ServeHTTP(w, r)
			return
		}
	}

	// SPA fallback to index.html
	indexBytes, err := fs.ReadFile(fsys, "index.html")
	if err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("Foonpod API is running. Build the web UI (web/) or run Vite dev server to access the frontend.\n"))
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "index.html", time.Time{}, strings.NewReader(string(indexBytes)))
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
