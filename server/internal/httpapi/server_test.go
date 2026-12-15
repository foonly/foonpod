package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/foonpod/foonpod/server/internal/auth"
	"github.com/foonpod/foonpod/server/internal/db"
	"github.com/foonpod/foonpod/server/internal/feed"
)

func setupTestServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	store, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open in-memory db: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })

	srv := &Server{
		Store: store,
		Auth:  &auth.Service{Store: store, AllowRegistration: false},
		Feed:  feed.NewService(store),
	}
	return srv, srv.Router()
}

func doJSON(t *testing.T, h http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestEndToEndSyncAndSegments(t *testing.T) {
	_, router := setupTestServer(t)

	// Fake podcast RSS + audio server
	audioData := []byte("0123456789abcdefghijklmnopqrstuvwxyz")
	var rssServer *httptest.Server
	rssServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/feed.xml":
			if r.Header.Get("If-None-Match") == `"v1"` {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			w.Header().Set("ETag", `"v1"`)
			w.Header().Set("Content-Type", "application/rss+xml")
			_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Local Test Pod</title>
  <item>
    <guid>g1</guid>
    <title>Pilot</title>
    <enclosure url="` + rssServer.URL + `/ep1.mp3" length="36" type="audio/mpeg" />
  </item>
</channel></rss>`))
		case "/ep1.mp3":
			w.Header().Set("Content-Type", "audio/mpeg")
			http.ServeContent(w, r, "ep1.mp3", time.Now(), bytes.NewReader(audioData))
		default:
			http.NotFound(w, r)
		}
	}))
	defer rssServer.Close()

	// 1. Register first user (Desktop device)
	rec := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "alice",
		"password":    "supersecret",
		"device_name": "Linux Desktop",
		"platform":    "web",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", rec.Code, rec.Body.String())
	}
	var regResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &regResp)

	// Second registration without invite code should be blocked when AllowRegistration=false
	rec2 := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username": "bob",
		"password": "supersecret",
	})
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("expected second registration without invite to be rejected, got %d", rec2.Code)
	}

	// Admin creates a single-use invite code
	invRec := doJSON(t, router, http.MethodPost, "/api/v1/invites", regResp.Token, map[string]string{
		"note": "For Bob",
	})
	if invRec.Code != http.StatusCreated {
		t.Fatalf("create invite failed: %d %s", invRec.Code, invRec.Body.String())
	}
	var invResp struct {
		Invite db.Invite `json:"invite"`
	}
	_ = json.Unmarshal(invRec.Body.Bytes(), &invResp)

	// Bob registers using the invite code
	bobRec := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "bob",
		"password":    "supersecret",
		"invite_code": invResp.Invite.Code,
	})
	if bobRec.Code != http.StatusCreated {
		t.Fatalf("invite registration failed: %d %s", bobRec.Code, bobRec.Body.String())
	}
	var bobAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(bobRec.Body.Bytes(), &bobAuth)

	// Reusing the same invite code must fail
	charlieRec := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "charlie",
		"password":    "supersecret",
		"invite_code": invResp.Invite.Code,
	})
	if charlieRec.Code != http.StatusBadRequest {
		t.Fatalf("expected reused invite code to fail, got %d", charlieRec.Code)
	}

	// Non-admin (Bob) cannot create invites
	bobInvRec := doJSON(t, router, http.MethodPost, "/api/v1/invites", bobAuth.Token, map[string]string{"note": "nope"})
	if bobInvRec.Code != http.StatusForbidden {
		t.Fatalf("expected non-admin invite creation to return 403, got %d", bobInvRec.Code)
	}

	// Login from a second device (Android)
	loginRec := doJSON(t, router, http.MethodPost, "/api/v1/auth/login", "", map[string]string{
		"username":    "alice",
		"password":    "supersecret",
		"device_name": "Pixel 9",
		"platform":    "android",
	})
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login failed: %d %s", loginRec.Code, loginRec.Body.String())
	}
	var androidAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(loginRec.Body.Bytes(), &androidAuth)

	// 2. Subscribe to podcast
	subRec := doJSON(t, router, http.MethodPost, "/api/v1/podcasts", regResp.Token, map[string]string{
		"feed_url": rssServer.URL + "/feed.xml",
	})
	if subRec.Code != http.StatusCreated {
		t.Fatalf("subscribe failed: %d %s", subRec.Code, subRec.Body.String())
	}
	var subResp struct {
		Podcast db.Podcast `json:"podcast"`
	}
	_ = json.Unmarshal(subRec.Body.Bytes(), &subResp)

	// Verify 304 Not Modified on refresh
	refRec := doJSON(t, router, http.MethodPost, "/api/v1/podcasts/"+subResp.Podcast.ID+"/refresh", regResp.Token, nil)
	if refRec.Code != http.StatusOK {
		t.Fatalf("refresh failed: %d", refRec.Code)
	}
	var refResp struct {
		NotModified bool `json:"not_modified"`
	}
	_ = json.Unmarshal(refRec.Body.Bytes(), &refResp)
	if !refResp.NotModified {
		t.Fatalf("expected not_modified=true on second fetch")
	}

	// List episodes
	epRec := doJSON(t, router, http.MethodGet, "/api/v1/podcasts/"+subResp.Podcast.ID+"/episodes", regResp.Token, nil)
	var epResp struct {
		Episodes []db.Episode `json:"episodes"`
	}
	_ = json.Unmarshal(epRec.Body.Bytes(), &epResp)
	if len(epResp.Episodes) != 1 {
		t.Fatalf("expected 1 episode, got %d", len(epResp.Episodes))
	}
	epID := epResp.Episodes[0].ID

	// 3. Test LWW Sync Conflict Resolution across Desktop & Android
	tNew := time.Now().UTC()
	tOld := tNew.Add(-2 * time.Minute)

	// Android pushes newer position (240s) + queue
	syncAndroid := doJSON(t, router, http.MethodPost, "/api/v1/sync", androidAuth.Token, map[string]any{
		"playback_updates": []map[string]any{
			{
				"episode_id":   epID,
				"position_sec": 240.5,
				"duration_sec": 1800,
				"played":       false,
				"updated_at":   tNew.Format(time.RFC3339Nano),
			},
		},
		"queue_update": map[string]any{
			"episode_ids": []string{epID},
			"updated_at":  tNew.Format(time.RFC3339Nano),
		},
	})
	if syncAndroid.Code != http.StatusOK {
		t.Fatalf("android sync failed: %d %s", syncAndroid.Code, syncAndroid.Body.String())
	}

	// Desktop pushes stale position (90s) — must NOT overwrite 240.5s
	syncDesktop := doJSON(t, router, http.MethodPost, "/api/v1/sync", regResp.Token, map[string]any{
		"playback_updates": []map[string]any{
			{
				"episode_id":   epID,
				"position_sec": 90.0,
				"duration_sec": 1800,
				"played":       false,
				"updated_at":   tOld.Format(time.RFC3339Nano),
			},
		},
	})
	if syncDesktop.Code != http.StatusOK {
		t.Fatalf("desktop sync failed: %d %s", syncDesktop.Code, syncDesktop.Body.String())
	}
	var delta db.SyncDeltaResult
	_ = json.Unmarshal(syncDesktop.Body.Bytes(), &delta)
	if len(delta.PlaybackStates) != 1 || delta.PlaybackStates[0].PositionSec != 240.5 {
		t.Fatalf("LWW conflict failed, got playback states: %+v", delta.PlaybackStates)
	}
	if len(delta.Queue) != 1 || delta.Queue[0] != epID {
		t.Fatalf("expected synced queue [%s], got %v", epID, delta.Queue)
	}

	// 4. Add an ad segment and verify retrieval
	segRec := doJSON(t, router, http.MethodPost, "/api/v1/episodes/"+epID+"/segments", regResp.Token, map[string]any{
		"start_sec":  30,
		"end_sec":    75,
		"kind":       "ad",
		"label":      "Sponsor read",
		"source":     "manual",
		"confidence": 1.0,
	})
	if segRec.Code != http.StatusCreated {
		t.Fatalf("create segment failed: %d %s", segRec.Code, segRec.Body.String())
	}

	// 5. Verify Range-aware CORS audio stream proxy (via query token)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/episodes/"+epID+"/stream?token="+regResp.Token, nil)
	req.Header.Set("Range", "bytes=0-9")
	streamRec := httptest.NewRecorder()
	router.ServeHTTP(streamRec, req)
	if streamRec.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d", streamRec.Code)
	}
	if streamRec.Body.String() != "0123456789" {
		t.Fatalf("unexpected range body: %q", streamRec.Body.String())
	}
}

func TestMarkingEpisodePlayedRemovesFromQueue(t *testing.T) {
	_, router := setupTestServer(t)

	var rssServer *httptest.Server
	rssServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/rss+xml")
		_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Queue Test Pod</title>
  <item>
    <guid>g1</guid>
    <title>Episode 1</title>
    <enclosure url="` + rssServer.URL + `/ep1.mp3" length="10" type="audio/mpeg" />
  </item>
  <item>
    <guid>g2</guid>
    <title>Episode 2</title>
    <enclosure url="` + rssServer.URL + `/ep2.mp3" length="10" type="audio/mpeg" />
  </item>
</channel></rss>`))
	}))
	defer rssServer.Close()

	regRec := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "alice",
		"password":    "supersecret",
		"device_name": "Web",
		"platform":    "web",
	})
	if regRec.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", regRec.Code, regRec.Body.String())
	}
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(regRec.Body.Bytes(), &authResp)

	subRec := doJSON(t, router, http.MethodPost, "/api/v1/podcasts", authResp.Token, map[string]string{
		"feed_url": rssServer.URL + "/feed.xml",
	})
	if subRec.Code != http.StatusCreated {
		t.Fatalf("subscribe failed: %d %s", subRec.Code, subRec.Body.String())
	}
	var subResp struct {
		Podcast db.Podcast `json:"podcast"`
	}
	_ = json.Unmarshal(subRec.Body.Bytes(), &subResp)

	epRec := doJSON(t, router, http.MethodGet, "/api/v1/podcasts/"+subResp.Podcast.ID+"/episodes", authResp.Token, nil)
	var epResp struct {
		Episodes []db.Episode `json:"episodes"`
	}
	_ = json.Unmarshal(epRec.Body.Bytes(), &epResp)
	if len(epResp.Episodes) != 2 {
		t.Fatalf("expected 2 episodes, got %d", len(epResp.Episodes))
	}
	ep1 := epResp.Episodes[0].ID
	ep2 := epResp.Episodes[1].ID

	t1 := time.Now().UTC()
	t2 := t1.Add(time.Minute)
	t3 := t2.Add(time.Minute)
	t4 := t3.Add(time.Minute)

	// Add both episodes to the queue
	qRec := doJSON(t, router, http.MethodPut, "/api/v1/queue", authResp.Token, map[string]any{
		"episode_ids": []string{ep1, ep2},
		"updated_at":  t1.Format(time.RFC3339Nano),
	})
	if qRec.Code != http.StatusOK {
		t.Fatalf("put queue failed: %d %s", qRec.Code, qRec.Body.String())
	}

	// Mark ep1 as played via PUT /episodes/{id}/state -> should remove ep1 from queue, keeping ep2
	stateRec := doJSON(t, router, http.MethodPut, "/api/v1/episodes/"+ep1+"/state", authResp.Token, map[string]any{
		"position_sec": 600,
		"duration_sec": 600,
		"played":       true,
		"updated_at":   t2.Format(time.RFC3339Nano),
	})
	if stateRec.Code != http.StatusOK {
		t.Fatalf("update state failed: %d %s", stateRec.Code, stateRec.Body.String())
	}

	getQRec := doJSON(t, router, http.MethodGet, "/api/v1/queue", authResp.Token, nil)
	var qResp struct {
		EpisodeIDs []string `json:"episode_ids"`
	}
	_ = json.Unmarshal(getQRec.Body.Bytes(), &qResp)
	if len(qResp.EpisodeIDs) != 1 || qResp.EpisodeIDs[0] != ep2 {
		t.Fatalf("expected queue [%s] after marking ep1 played, got %v", ep2, qResp.EpisodeIDs)
	}

	// Mark ep2 as played via POST /sync -> should remove ep2 from queue in the returned delta
	syncRec := doJSON(t, router, http.MethodPost, "/api/v1/sync", authResp.Token, map[string]any{
		"playback_updates": []map[string]any{
			{
				"episode_id":   ep2,
				"position_sec": 600,
				"duration_sec": 600,
				"played":       true,
				"updated_at":   t3.Format(time.RFC3339Nano),
			},
		},
	})
	if syncRec.Code != http.StatusOK {
		t.Fatalf("sync failed: %d %s", syncRec.Code, syncRec.Body.String())
	}
	var delta db.SyncDeltaResult
	_ = json.Unmarshal(syncRec.Body.Bytes(), &delta)
	if len(delta.Queue) != 0 {
		t.Fatalf("expected empty queue after marking ep2 played via sync, got %v", delta.Queue)
	}

	// Re-add ep1 to queue at t4, then send an older played=true update at t3 -> should NOT remove ep1
	reAddRec := doJSON(t, router, http.MethodPut, "/api/v1/queue", authResp.Token, map[string]any{
		"episode_ids": []string{ep1},
		"updated_at":  t4.Format(time.RFC3339Nano),
	})
	if reAddRec.Code != http.StatusOK {
		t.Fatalf("re-add queue failed: %d %s", reAddRec.Code, reAddRec.Body.String())
	}
	olderStateRec := doJSON(t, router, http.MethodPut, "/api/v1/episodes/"+ep1+"/state", authResp.Token, map[string]any{
		"position_sec": 600,
		"duration_sec": 600,
		"played":       true,
		"updated_at":   t3.Format(time.RFC3339Nano),
	})
	if olderStateRec.Code != http.StatusOK {
		t.Fatalf("older state failed: %d %s", olderStateRec.Code, olderStateRec.Body.String())
	}
	getQRec2 := doJSON(t, router, http.MethodGet, "/api/v1/queue", authResp.Token, nil)
	qResp.EpisodeIDs = nil
	_ = json.Unmarshal(getQRec2.Body.Bytes(), &qResp)
	if len(qResp.EpisodeIDs) != 1 || qResp.EpisodeIDs[0] != ep1 {
		t.Fatalf("expected ep1 to remain in queue when played update is older than queue, got %v", qResp.EpisodeIDs)
	}
}

func TestSubscriptionEpisodeFilters(t *testing.T) {
	_, router := setupTestServer(t)

	var rssServer *httptest.Server
	rssServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/rss+xml")
		_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Filter Test Pod</title>
  <item>
    <guid>g1</guid>
    <title>Episode 1: Main Show</title>
    <enclosure url="` + rssServer.URL + `/ep1.mp3" length="10" type="audio/mpeg" />
  </item>
  <item>
    <guid>g2</guid>
    <title>Trailer: Coming Soon</title>
    <enclosure url="` + rssServer.URL + `/ep2.mp3" length="10" type="audio/mpeg" />
  </item>
  <item>
    <guid>g3</guid>
    <title>Episode 2: Bonus Rebroadcast</title>
    <enclosure url="` + rssServer.URL + `/ep3.mp3" length="10" type="audio/mpeg" />
  </item>
</channel></rss>`))
	}))
	defer rssServer.Close()

	regRec := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "alice",
		"password":    "supersecret",
		"device_name": "Web",
		"platform":    "web",
	})
	if regRec.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", regRec.Code, regRec.Body.String())
	}
	var authResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(regRec.Body.Bytes(), &authResp)

	subRec := doJSON(t, router, http.MethodPost, "/api/v1/podcasts", authResp.Token, map[string]string{
		"feed_url": rssServer.URL + "/feed.xml",
	})
	if subRec.Code != http.StatusCreated {
		t.Fatalf("subscribe failed: %d %s", subRec.Code, subRec.Body.String())
	}
	var subResp struct {
		Podcast db.Podcast `json:"podcast"`
	}
	_ = json.Unmarshal(subRec.Body.Bytes(), &subResp)
	podID := subResp.Podcast.ID

	// Set include + exclude filters: only "Episode" titles, excluding "Bonus, Trailer"
	fRec := doJSON(t, router, http.MethodPut, "/api/v1/podcasts/"+podID+"/filters", authResp.Token, map[string]string{
		"include_filter": "episode",
		"exclude_filter": "bonus, trailer",
	})
	if fRec.Code != http.StatusOK {
		t.Fatalf("update filters failed: %d %s", fRec.Code, fRec.Body.String())
	}

	// Verify GET /podcasts returns filters and filtered counts (only 1 of 3 episodes matches)
	listRec := doJSON(t, router, http.MethodGet, "/api/v1/podcasts", authResp.Token, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list podcasts failed: %d", listRec.Code)
	}
	var listResp struct {
		Podcasts []db.Podcast `json:"podcasts"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Podcasts) != 1 {
		t.Fatalf("expected 1 podcast, got %d", len(listResp.Podcasts))
	}
	p := listResp.Podcasts[0]
	if p.IncludeFilter != "episode" || p.ExcludeFilter != "bonus, trailer" {
		t.Fatalf("unexpected filters: include=%q exclude=%q", p.IncludeFilter, p.ExcludeFilter)
	}
	if p.EpisodeCount != 1 || p.UnplayedCount != 1 {
		t.Fatalf("expected filtered counts 1/1, got %d/%d", p.EpisodeCount, p.UnplayedCount)
	}

	// Verify POST /sync includes updated filters
	syncRec := doJSON(t, router, http.MethodPost, "/api/v1/sync", authResp.Token, map[string]any{})
	var delta db.SyncDeltaResult
	_ = json.Unmarshal(syncRec.Body.Bytes(), &delta)
	if len(delta.Podcasts) != 1 || delta.Podcasts[0].IncludeFilter != "episode" || delta.Podcasts[0].ExcludeFilter != "bonus, trailer" {
		t.Fatalf("expected filters in sync delta, got %+v", delta.Podcasts)
	}
}

func TestActivityEventsAndRetention(t *testing.T) {
	_, router := setupTestServer(t)

	// Register Device 1 (Web)
	rec1 := doJSON(t, router, http.MethodPost, "/api/v1/auth/register", "", map[string]string{
		"username":    "caruser",
		"password":    "supersecret",
		"device_name": "Firefox Desktop",
		"platform":    "web",
	})
	if rec1.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", rec1.Code, rec1.Body.String())
	}
	var dev1 struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec1.Body.Bytes(), &dev1)

	// Login Device 2 (Android)
	rec2 := doJSON(t, router, http.MethodPost, "/api/v1/auth/login", "", map[string]string{
		"username":    "caruser",
		"password":    "supersecret",
		"device_name": "Pixel 8",
		"platform":    "android",
	})
	if rec2.Code != http.StatusOK {
		t.Fatalf("login failed: %d %s", rec2.Code, rec2.Body.String())
	}
	var dev2 struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &dev2)

	// Default settings should be 30 days
	stRec := doJSON(t, router, http.MethodGet, "/api/v1/settings", dev1.Token, nil)
	if stRec.Code != http.StatusOK {
		t.Fatalf("get settings failed: %d", stRec.Code)
	}
	var st db.UserSettings
	_ = json.Unmarshal(stRec.Body.Bytes(), &st)
	if st.ActivityRetentionDays != 30 {
		t.Fatalf("expected default retention 30, got %d", st.ActivityRetentionDays)
	}

	now := time.Now().UTC()
	recentTS := now.Add(-1 * time.Hour).Format(time.RFC3339Nano)
	oldTS := now.AddDate(0, 0, -10).Format(time.RFC3339Nano)
	expiredTS := now.AddDate(0, 0, -45).Format(time.RFC3339Nano)

	// Device 2 pushes events via /sync (episode ID does not need to exist in episodes table)
	syncPush := doJSON(t, router, http.MethodPost, "/api/v1/sync", dev2.Token, map[string]any{
		"activity_events": []map[string]any{
			{
				"id":            "ev-recent-start",
				"episode_id":    "ep-independent-1",
				"episode_title": "Morning News",
				"podcast_title": "Daily Pod",
				"event_type":    "play_start",
				"position_sec":  125.5,
				"occurred_at":   recentTS,
				"source":        "bluetooth",
			},
			{
				"id":            "ev-old-start",
				"episode_id":    "ep-independent-1",
				"episode_title": "Morning News",
				"podcast_title": "Daily Pod",
				"event_type":    "play_start",
				"position_sec":  10.0,
				"occurred_at":   oldTS,
				"source":        "app",
			},
			{
				"id":            "ev-expired",
				"episode_id":    "ep-independent-1",
				"episode_title": "Morning News",
				"podcast_title": "Daily Pod",
				"event_type":    "play_start",
				"position_sec":  0,
				"occurred_at":   expiredTS,
				"source":        "app",
			},
		},
	})
	if syncPush.Code != http.StatusOK {
		t.Fatalf("sync push failed: %d %s", syncPush.Code, syncPush.Body.String())
	}

	// Device 1 syncs and receives the 2 non-expired events (the 45-day old one was dropped)
	syncPull := doJSON(t, router, http.MethodPost, "/api/v1/sync", dev1.Token, map[string]any{})
	var delta db.SyncDeltaResult
	_ = json.Unmarshal(syncPull.Body.Bytes(), &delta)
	if len(delta.ActivityEvents) != 2 {
		t.Fatalf("expected 2 activity events, got %d: %+v", len(delta.ActivityEvents), delta.ActivityEvents)
	}
	if delta.ActivityEvents[0].ID != "ev-recent-start" || delta.ActivityEvents[0].DeviceName != "Pixel 8" || delta.ActivityEvents[0].Source != "bluetooth" {
		t.Fatalf("unexpected first activity event: %+v", delta.ActivityEvents[0])
	}

	// Reduce retention to 7 days -> should immediately prune the 10-day-old event
	updRec := doJSON(t, router, http.MethodPut, "/api/v1/settings", dev1.Token, map[string]any{
		"activity_retention_days": 7,
	})
	if updRec.Code != http.StatusOK {
		t.Fatalf("update settings failed: %d %s", updRec.Code, updRec.Body.String())
	}

	listRec := doJSON(t, router, http.MethodGet, "/api/v1/activity?episode_id=ep-independent-1", dev1.Token, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list activity failed: %d", listRec.Code)
	}
	var listResp struct {
		Events []db.ActivityEvent `json:"events"`
	}
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if len(listResp.Events) != 1 || listResp.Events[0].ID != "ev-recent-start" {
		t.Fatalf("expected only recent event after retention reduction, got %+v", listResp.Events)
	}

	// Clear all activity
	clrRec := doJSON(t, router, http.MethodDelete, "/api/v1/activity", dev1.Token, nil)
	if clrRec.Code != http.StatusOK {
		t.Fatalf("clear activity failed: %d", clrRec.Code)
	}
	listRec2 := doJSON(t, router, http.MethodGet, "/api/v1/activity", dev1.Token, nil)
	var listResp2 struct {
		Events []db.ActivityEvent `json:"events"`
	}
	_ = json.Unmarshal(listRec2.Body.Bytes(), &listResp2)
	if len(listResp2.Events) != 0 {
		t.Fatalf("expected 0 events after clear, got %d", len(listResp2.Events))
	}
}
