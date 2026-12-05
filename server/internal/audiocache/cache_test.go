package audiocache

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCacheDeduplicatesAndEvictsLRU(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		// Slight delay to exercise singleflight deduplication
		time.Sleep(20 * time.Millisecond)
		w.Header().Set("Content-Type", "audio/mpeg")
		_, _ = w.Write(bytes.Repeat([]byte(r.URL.Path[1:]), 100)) // 300 bytes for 3-char path
	}))
	defer srv.Close()

	dir := t.TempDir()
	// Max 650 bytes -> fits 2 episodes of 300 bytes each, evicts oldest on 3rd
	cache, err := New(dir, 650, srv.Client())
	if err != nil {
		t.Fatalf("New cache: %v", err)
	}

	// Concurrent requests for ep1 should only hit upstream once
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			p, err := cache.Ensure(context.Background(), "ep1", srv.URL+"/aaa")
			if err != nil {
				t.Errorf("Ensure ep1: %v", err)
				return
			}
			data, err := os.ReadFile(p)
			if err != nil || len(data) != 300 {
				t.Errorf("unexpected ep1 data len=%d err=%v", len(data), err)
			}
		}()
	}
	wg.Wait()
	if got := hits.Load(); got != 1 {
		t.Fatalf("expected 1 upstream hit for ep1, got %d", got)
	}

	// Fetch ep2 (total 600 bytes <= 650)
	time.Sleep(15 * time.Millisecond)
	if _, err := cache.Ensure(context.Background(), "ep2", srv.URL+"/bbb"); err != nil {
		t.Fatalf("Ensure ep2: %v", err)
	}

	// Touch ep1 so ep2 becomes the LRU victim
	time.Sleep(15 * time.Millisecond)
	if _, err := cache.Ensure(context.Background(), "ep1", srv.URL+"/aaa"); err != nil {
		t.Fatalf("Touch ep1: %v", err)
	}
	if got := hits.Load(); got != 2 {
		t.Fatalf("expected cache hit on ep1 (total 2 hits), got %d", got)
	}

	// Fetch ep3 -> total 900 > 650, should evict ep2 (LRU) and keep ep1 + ep3
	time.Sleep(15 * time.Millisecond)
	if _, err := cache.Ensure(context.Background(), "ep3", srv.URL+"/ccc"); err != nil {
		t.Fatalf("Ensure ep3: %v", err)
	}

	count, totalBytes := cache.Stats()
	if count != 2 || totalBytes != 600 {
		t.Fatalf("expected 2 cached files (600 bytes), got count=%d bytes=%d", count, totalBytes)
	}

	// ep1 should still be cached (no new upstream hit)
	if _, err := cache.Ensure(context.Background(), "ep1", srv.URL+"/aaa"); err != nil {
		t.Fatalf("Ensure ep1 after eviction: %v", err)
	}
	if got := hits.Load(); got != 3 {
		t.Fatalf("expected ep1 to remain cached (3 hits total), got %d", got)
	}
}
