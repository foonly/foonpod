package audiocache

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type downloadCall struct {
	done chan struct{}
	path string
	err  error
}

type durationMemo struct {
	size        int64
	durationSec float64
}

// Cache stores downloaded episode audio files on disk with a bounded size
// and LRU eviction (tracked via file mtime). Concurrent requests for the same
// episode are deduplicated so DAI feeds return identical bytes to both the
// ad-detection worker and all streaming/downloading clients.
type Cache struct {
	dir      string
	maxBytes int64
	client   *http.Client

	// OnCached is an optional hook invoked in a goroutine after a new audio file
	// is committed to the cache (e.g. to probe and persist its true duration).
	OnCached func(episodeID, path string)

	mu       sync.Mutex
	inflight map[string]*downloadCall
	durCache map[string]durationMemo
}

// New initializes a bounded disk audio cache in dir. If maxBytes <= 0 or dir == "",
// it returns (nil, nil), disabling caching.
func New(dir string, maxBytes int64, client *http.Client) (*Cache, error) {
	if maxBytes <= 0 || strings.TrimSpace(dir) == "" {
		return nil, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create audio cache dir %q: %w", dir, err)
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Minute}
	}
	c := &Cache{
		dir:      dir,
		maxBytes: maxBytes,
		client:   client,
		inflight: make(map[string]*downloadCall),
		durCache: make(map[string]durationMemo),
	}
	c.cleanupPartFiles()
	c.mu.Lock()
	c.evictLocked("")
	c.mu.Unlock()
	return c, nil
}

// Ensure returns the local path to the cached audio file for episodeID,
// downloading it from audioURL if not already cached.
func (c *Cache) Ensure(ctx context.Context, episodeID, audioURL string) (string, error) {
	key := sanitizeKey(episodeID)
	finalPath := filepath.Join(c.dir, key+".audio")

	c.mu.Lock()
	if info, err := os.Stat(finalPath); err == nil && info.Size() > 0 {
		now := time.Now()
		_ = os.Chtimes(finalPath, now, now)
		c.mu.Unlock()
		return finalPath, nil
	}

	call, exists := c.inflight[key]
	if !exists {
		call = &downloadCall{done: make(chan struct{})}
		c.inflight[key] = call
		go c.fetchAndStore(episodeID, key, finalPath, audioURL, call)
	}
	c.mu.Unlock()

	select {
	case <-call.done:
		return call.path, call.err
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

// PathIfCached returns the local file path if the episode is already cached on disk.
func (c *Cache) PathIfCached(episodeID string) (string, bool) {
	key := sanitizeKey(episodeID)
	finalPath := filepath.Join(c.dir, key+".audio")
	info, err := os.Stat(finalPath)
	if err != nil || info.Size() == 0 {
		return "", false
	}
	return finalPath, true
}

// CachedDurationSec returns the actual duration (in seconds) of a cached episode audio file
// probed via ffprobe, memoized by file size so repeated calls are free.
func (c *Cache) CachedDurationSec(ctx context.Context, episodeID string) (float64, bool) {
	key := sanitizeKey(episodeID)
	finalPath := filepath.Join(c.dir, key+".audio")
	info, err := os.Stat(finalPath)
	if err != nil || info.Size() == 0 {
		return 0, false
	}

	c.mu.Lock()
	if memo, ok := c.durCache[key]; ok && memo.size == info.Size() && memo.durationSec > 0 {
		c.mu.Unlock()
		return memo.durationSec, true
	}
	c.mu.Unlock()

	dur, err := ProbeDurationSec(ctx, finalPath)
	if err != nil || dur <= 0 {
		return 0, false
	}

	c.mu.Lock()
	c.durCache[key] = durationMemo{size: info.Size(), durationSec: dur}
	c.mu.Unlock()
	return dur, true
}

// ProbeDurationSec reads the true media duration of a local audio file using ffprobe.
func ProbeDurationSec(ctx context.Context, filePath string) (float64, error) {
	ffprobePath, err := exec.LookPath("ffprobe")
	if err != nil {
		return 0, err
	}
	probeCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	out, err := exec.CommandContext(
		probeCtx,
		ffprobePath,
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		filePath,
	).Output()
	if err != nil {
		return 0, err
	}
	val, err := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if err != nil || val <= 0 {
		return 0, fmt.Errorf("invalid duration output: %q", string(out))
	}
	return val, nil
}

// Stats returns the current number of cached audio files and their total byte size.
func (c *Cache) Stats() (int, int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return 0, 0
	}
	var count int
	var total int64
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".audio") {
			continue
		}
		if info, err := e.Info(); err == nil {
			count++
			total += info.Size()
		}
	}
	return count, total
}

func (c *Cache) fetchAndStore(episodeID, key, finalPath, audioURL string, call *downloadCall) {
	defer func() {
		c.mu.Lock()
		delete(c.inflight, key)
		c.mu.Unlock()
		close(call.done)
	}()

	// Detach from caller cancellation so browser Range-probe aborts don't cancel
	// an in-progress cache fill that the next Range request will immediately need.
	dlCtx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	req, err := http.NewRequestWithContext(dlCtx, http.MethodGet, audioURL, nil)
	if err != nil {
		call.err = fmt.Errorf("invalid audio URL: %w", err)
		return
	}
	req.Header.Set("User-Agent", "Foonpod/1.0")

	resp, err := c.client.Do(req)
	if err != nil {
		call.err = fmt.Errorf("upstream audio error: %w", err)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		call.err = fmt.Errorf("upstream audio HTTP %d", resp.StatusCode)
		return
	}

	partPath := filepath.Join(c.dir, fmt.Sprintf("%s.part.%d", key, time.Now().UnixNano()))
	f, err := os.Create(partPath)
	if err != nil {
		call.err = fmt.Errorf("create cache part file: %w", err)
		return
	}

	written, copyErr := io.Copy(f, resp.Body)
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil || written == 0 {
		_ = os.Remove(partPath)
		if copyErr != nil {
			call.err = fmt.Errorf("download audio: %w", copyErr)
		} else if closeErr != nil {
			call.err = fmt.Errorf("close cache part file: %w", closeErr)
		} else {
			call.err = fmt.Errorf("upstream audio returned empty body")
		}
		return
	}

	c.mu.Lock()
	if err := os.Rename(partPath, finalPath); err != nil {
		c.mu.Unlock()
		_ = os.Remove(partPath)
		call.err = fmt.Errorf("commit cache file: %w", err)
		return
	}
	now := time.Now()
	_ = os.Chtimes(finalPath, now, now)
	delete(c.durCache, key)
	c.evictLocked(key + ".audio")
	onCached := c.OnCached
	c.mu.Unlock()

	call.path = finalPath
	if onCached != nil {
		go onCached(episodeID, finalPath)
	}
}

type cachedEntry struct {
	name    string
	path    string
	size    int64
	modTime time.Time
}

func (c *Cache) evictLocked(keepName string) {
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return
	}
	var files []cachedEntry
	var total int64
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".audio") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		files = append(files, cachedEntry{
			name:    e.Name(),
			path:    filepath.Join(c.dir, e.Name()),
			size:    info.Size(),
			modTime: info.ModTime(),
		})
		total += info.Size()
	}

	if total <= c.maxBytes {
		return
	}

	// Oldest accessed (lowest mtime) first
	sort.Slice(files, func(i, j int) bool {
		return files[i].modTime.Before(files[j].modTime)
	})

	for _, f := range files {
		if total <= c.maxBytes {
			break
		}
		if f.name == keepName {
			continue
		}
		if err := os.Remove(f.path); err == nil {
			total -= f.size
			log.Printf("audiocache: evicted %s (%.1f MB)", f.name, float64(f.size)/(1024*1024))
		}
	}
}

func (c *Cache) cleanupPartFiles() {
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if !e.IsDir() && strings.Contains(e.Name(), ".part.") {
			_ = os.Remove(filepath.Join(c.dir, e.Name()))
		}
	}
}

func sanitizeKey(id string) string {
	var b strings.Builder
	for _, r := range id {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if s == "" {
		sum := sha256.Sum256([]byte(id))
		return hex.EncodeToString(sum[:16])
	}
	return s
}
