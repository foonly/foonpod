package feed

import (
	"bytes"
	"strings"
	"testing"

	"github.com/foonpod/foonpod/server/internal/db"
)

const sampleRSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>Test Cast</title>
    <description>A sample podcast</description>
    <itunes:author>Jane Doe</itunes:author>
    <itunes:image href="https://example.com/art.jpg" />
    <item>
      <guid>ep-1</guid>
      <title>Episode One</title>
      <description>First episode notes</description>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
      <itunes:duration>01:02:03</itunes:duration>
      <enclosure url="https://example.com/ep1.mp3" length="123456" type="audio/mpeg" />
    </item>
    <item>
      <guid>ep-2</guid>
      <title>Episode Two</title>
      <pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate>
      <itunes:duration>45:10</itunes:duration>
      <enclosure url="https://example.com/ep2.mp3" length="654321" type="audio/mpeg" />
    </item>
  </channel>
</rss>`

func TestParseFeed(t *testing.T) {
	podcast, episodes, err := ParseFeed("https://example.com/feed.xml", strings.NewReader(sampleRSS))
	if err != nil {
		t.Fatalf("ParseFeed failed: %v", err)
	}
	if podcast.Title != "Test Cast" || podcast.Author != "Jane Doe" {
		t.Fatalf("unexpected podcast metadata: %+v", podcast)
	}
	if len(episodes) != 2 {
		t.Fatalf("expected 2 episodes, got %d", len(episodes))
	}
	if episodes[0].DurationSec != 3723 {
		t.Fatalf("expected duration 3723s, got %d", episodes[0].DurationSec)
	}
	if episodes[1].DurationSec != 2710 {
		t.Fatalf("expected duration 2710s, got %d", episodes[1].DurationSec)
	}
}

func TestOPMLRoundTrip(t *testing.T) {
	podcasts := []db.Podcast{
		{Title: "Pod A", FeedURL: "https://example.com/a.xml"},
		{Title: "Pod B", FeedURL: "https://example.com/b.xml"},
	}
	raw, err := ExportOPML(podcasts)
	if err != nil {
		t.Fatalf("ExportOPML failed: %v", err)
	}
	urls, err := ParseOPML(bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("ParseOPML failed: %v", err)
	}
	if len(urls) != 2 || urls[0] != "https://example.com/a.xml" || urls[1] != "https://example.com/b.xml" {
		t.Fatalf("unexpected OPML urls: %v", urls)
	}
}
