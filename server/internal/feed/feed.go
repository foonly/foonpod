package feed

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/mmcdole/gofeed"

	"github.com/foonpod/foonpod/server/internal/db"
)

type Service struct {
	Store  *db.Store
	Client *http.Client
}

func NewService(store *db.Store) *Service {
	return &Service{
		Store: store,
		Client: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

func (s *Service) FetchAndUpsert(ctx context.Context, feedURL, etag, lastModified string) (db.Podcast, int, bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, feedURL, nil)
	if err != nil {
		return db.Podcast{}, 0, false, err
	}
	req.Header.Set("User-Agent", "Foonpod/1.0 (+https://github.com/foonpod/foonpod)")
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	if lastModified != "" {
		req.Header.Set("If-Modified-Since", lastModified)
	}

	resp, err := s.Client.Do(req)
	if err != nil {
		return db.Podcast{}, 0, false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified {
		return db.Podcast{}, 0, true, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return db.Podcast{}, 0, false, fmt.Errorf("feed returned HTTP %d", resp.StatusCode)
	}

	podcast, episodes, err := ParseFeed(feedURL, resp.Body)
	if err != nil {
		return db.Podcast{}, 0, false, err
	}
	podcast.ETag = resp.Header.Get("ETag")
	podcast.LastModified = resp.Header.Get("Last-Modified")

	saved, err := s.Store.UpsertPodcast(ctx, podcast)
	if err != nil {
		return db.Podcast{}, 0, false, err
	}
	count, err := s.Store.UpsertEpisodes(ctx, saved.ID, episodes)
	return saved, count, false, err
}

func ParseFeed(feedURL string, r io.Reader) (db.Podcast, []db.Episode, error) {
	fp := gofeed.NewParser()
	parsed, err := fp.Parse(r)
	if err != nil {
		return db.Podcast{}, nil, fmt.Errorf("parse rss: %w", err)
	}

	author := ""
	if parsed.ITunesExt != nil && parsed.ITunesExt.Author != "" {
		author = parsed.ITunesExt.Author
	} else if parsed.Author != nil {
		author = parsed.Author.Name
	}

	imageURL := ""
	if parsed.ITunesExt != nil && parsed.ITunesExt.Image != "" {
		imageURL = parsed.ITunesExt.Image
	} else if parsed.Image != nil {
		imageURL = parsed.Image.URL
	}

	podcast := db.Podcast{
		FeedURL:     feedURL,
		Title:       cleanRSSString(parsed.Title),
		Author:      cleanRSSString(author),
		Description: cleanRSSString(parsed.Description),
		ImageURL:    strings.TrimSpace(imageURL),
	}
	if podcast.Title == "" {
		podcast.Title = feedURL
	}

	episodes := make([]db.Episode, 0, len(parsed.Items))
	for _, item := range parsed.Items {
		audioURL := ""
		audioMIME := "audio/mpeg"
		var audioBytes int64
		for _, enc := range item.Enclosures {
			if enc.URL != "" && (strings.HasPrefix(enc.Type, "audio/") || enc.Type == "" || strings.Contains(enc.URL, ".mp3") || strings.Contains(enc.URL, ".m4a")) {
				audioURL = enc.URL
				if enc.Type != "" {
					audioMIME = enc.Type
				}
				if enc.Length != "" {
					if n, err := strconv.ParseInt(enc.Length, 10, 64); err == nil {
						audioBytes = n
					}
				}
				break
			}
		}
		if audioURL == "" {
			continue
		}

		guid := strings.TrimSpace(item.GUID)
		if guid == "" {
			guid = audioURL
		}

		durSec := 0
		epImage := ""
		if item.ITunesExt != nil {
			durSec = ParseDurationSec(item.ITunesExt.Duration)
			epImage = item.ITunesExt.Image
		}
		if epImage == "" && item.Image != nil {
			epImage = item.Image.URL
		}
		if epImage == "" {
			epImage = podcast.ImageURL
		}

		pubAt := db.NowUTC()
		if item.PublishedParsed != nil {
			pubAt = item.PublishedParsed.UTC().Format(time.RFC3339)
		}

		desc := item.Description
		if desc == "" {
			desc = item.Content
		}

		// Extract Podcasting 2.0 <podcast:transcript url="..." type="..." /> if present
		transcriptURL, transcriptType := extractTranscript(item)

		episodes = append(episodes, db.Episode{
			GUID:           guid,
			Title:          cleanRSSString(item.Title),
			Description:    cleanRSSString(desc),
			AudioURL:       audioURL,
			AudioMIME:      audioMIME,
			AudioBytes:     audioBytes,
			DurationSec:    durSec,
			ImageURL:       epImage,
			TranscriptURL:  transcriptURL,
			TranscriptType: transcriptType,
			PublishedAt:    pubAt,
		})
	}

	return podcast, episodes, nil
}

func cleanRSSString(s string) string {
	// Unescape twice to handle double-encoded entities like &amp;#8220;
	s = html.UnescapeString(html.UnescapeString(s))
	return strings.TrimSpace(s)
}

func extractTranscript(item *gofeed.Item) (string, string) {
	if item == nil || item.Extensions == nil {
		return "", ""
	}
	podExt, ok := item.Extensions["podcast"]
	if !ok {
		return "", ""
	}
	transcripts, ok := podExt["transcript"]
	if !ok || len(transcripts) == 0 {
		return "", ""
	}
	// Prefer SRT or VTT over plain text
	bestURL := ""
	bestType := ""
	for _, t := range transcripts {
		u := strings.TrimSpace(t.Attrs["url"])
		typ := strings.ToLower(strings.TrimSpace(t.Attrs["type"]))
		if u == "" {
			continue
		}
		if strings.Contains(typ, "srt") || strings.Contains(typ, "vtt") || strings.Contains(typ, "subrip") {
			return u, typ
		}
		if bestURL == "" {
			bestURL = u
			bestType = typ
		}
	}
	return bestURL, bestType
}

func ParseDurationSec(raw string) int {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0
	}
	if secs, err := strconv.Atoi(raw); err == nil {
		return secs
	}
	parts := strings.Split(raw, ":")
	total := 0
	for _, p := range parts {
		n, err := strconv.Atoi(strings.TrimSpace(p))
		if err != nil {
			return 0
		}
		total = total*60 + n
	}
	return total
}

func (s *Service) StartPoller(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		return
	}
	ticker := time.NewTicker(interval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.RefreshAll(ctx)
			}
		}
	}()
}

func (s *Service) RefreshAll(ctx context.Context) {
	podcasts, err := s.Store.ListAllPodcastsForPolling(ctx)
	if err != nil {
		log.Printf("poller: list podcasts error: %v", err)
		return
	}
	for _, p := range podcasts {
		if ctx.Err() != nil {
			return
		}
		_, n, notMod, err := s.FetchAndUpsert(ctx, p.FeedURL, p.ETag, p.LastModified)
		if err != nil {
			log.Printf("poller: refresh %q failed: %v", p.Title, err)
			continue
		}
		if !notMod {
			log.Printf("poller: refreshed %q (%d episodes synced)", p.Title, n)
		}
	}
}

type SearchResult struct {
	FeedURL    string `json:"feed_url"`
	Title      string `json:"title"`
	Author     string `json:"author"`
	ArtworkURL string `json:"artwork_url"`
	Genre      string `json:"genre"`
}

func (s *Service) SearchITunes(ctx context.Context, query string) ([]SearchResult, error) {
	q := strings.TrimSpace(query)
	if q == "" {
		return []SearchResult{}, nil
	}
	endpoint := "https://itunes.apple.com/search?media=podcast&limit=20&term=" + url.QueryEscape(q)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := s.Client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var payload struct {
		Results []struct {
			FeedURL          string `json:"feedUrl"`
			CollectionName   string `json:"collectionName"`
			ArtistName       string `json:"artistName"`
			ArtworkUrl600    string `json:"artworkUrl600"`
			ArtworkUrl100    string `json:"artworkUrl100"`
			PrimaryGenreName string `json:"primaryGenreName"`
		} `json:"results"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}

	out := make([]SearchResult, 0, len(payload.Results))
	for _, r := range payload.Results {
		if r.FeedURL == "" {
			continue
		}
		art := r.ArtworkUrl600
		if art == "" {
			art = r.ArtworkUrl100
		}
		out = append(out, SearchResult{
			FeedURL:    r.FeedURL,
			Title:      r.CollectionName,
			Author:     r.ArtistName,
			ArtworkURL: art,
			Genre:      r.PrimaryGenreName,
		})
	}
	return out, nil
}

// OPML support
type opmlDoc struct {
	XMLName xml.Name `xml:"opml"`
	Version string   `xml:"version,attr"`
	Head    struct {
		Title string `xml:"title"`
	} `xml:"head"`
	Body struct {
		Outlines []opmlOutline `xml:"outline"`
	} `xml:"body"`
}

type opmlOutline struct {
	Text     string        `xml:"text,attr"`
	Title    string        `xml:"title,attr,omitempty"`
	Type     string        `xml:"type,attr,omitempty"`
	XMLURL   string        `xml:"xmlUrl,attr,omitempty"`
	Outlines []opmlOutline `xml:"outline,omitempty"`
}

func ParseOPML(r io.Reader) ([]string, error) {
	var doc opmlDoc
	if err := xml.NewDecoder(r).Decode(&doc); err != nil {
		return nil, err
	}
	var urls []string
	var walk func(items []opmlOutline)
	walk = func(items []opmlOutline) {
		for _, o := range items {
			if strings.TrimSpace(o.XMLURL) != "" {
				urls = append(urls, strings.TrimSpace(o.XMLURL))
			}
			if len(o.Outlines) > 0 {
				walk(o.Outlines)
			}
		}
	}
	walk(doc.Body.Outlines)
	if len(urls) == 0 {
		return nil, errors.New("no feed URLs found in OPML")
	}
	return urls, nil
}

func ExportOPML(podcasts []db.Podcast) ([]byte, error) {
	doc := opmlDoc{Version: "2.0"}
	doc.Head.Title = "Foonpod Subscriptions"
	for _, p := range podcasts {
		doc.Body.Outlines = append(doc.Body.Outlines, opmlOutline{
			Text:   p.Title,
			Title:  p.Title,
			Type:   "rss",
			XMLURL: p.FeedURL,
		})
	}
	raw, err := xml.MarshalIndent(doc, "", "  ")
	if err != nil {
		return nil, err
	}
	return append([]byte(xml.Header), raw...), nil
}
