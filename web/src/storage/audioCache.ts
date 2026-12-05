import type { Episode } from '../types';
import type { FoonpodClient } from '../api/client';

const CACHE_NAME = 'foonpod-audio-v1';

function cacheKey(episodeId: string): string {
  return `https://foonpod.local/audio/${encodeURIComponent(episodeId)}`;
}

export async function listDownloadedEpisodeIds(): Promise<Set<string>> {
  if (!('caches' in window)) return new Set();
  const cache = await caches.open(CACHE_NAME);
  const keys = await cache.keys();
  const ids = new Set<string>();
  const prefix = 'https://foonpod.local/audio/';
  for (const req of keys) {
    if (req.url.startsWith(prefix)) {
      ids.add(decodeURIComponent(req.url.slice(prefix.length)));
    }
  }
  return ids;
}

export async function getCachedAudioObjectUrl(episodeId: string): Promise<string | null> {
  if (!('caches' in window)) return null;
  const cache = await caches.open(CACHE_NAME);
  const resp = await cache.match(cacheKey(episodeId));
  if (!resp) return null;
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function downloadEpisodeAudio(
  episode: Episode,
  client: FoonpodClient,
  onProgress?: (pct: number) => void,
): Promise<void> {
  if (!('caches' in window)) {
    throw new Error('Cache Storage is unavailable in this browser context');
  }

  // Try direct publisher download first; fall back to server CORS pass-through proxy.
  let response: Response | null = null;
  try {
    const direct = await fetch(episode.audio_url, { mode: 'cors' });
    if (direct.ok) {
      response = direct;
    }
  } catch {
    // Expected when podcast CDN does not emit CORS headers
  }

  if (!response) {
    const proxied = await fetch(client.streamUrl(episode.id));
    if (!proxied.ok) {
      throw new Error(`Audio download failed (HTTP ${proxied.status})`);
    }
    response = proxied;
  }

  const contentLength = Number(response.headers.get('content-length') || episode.audio_bytes || 0);
  const contentType = response.headers.get('content-type') || episode.audio_mime || 'audio/mpeg';

  if (response.body && contentLength > 0 && onProgress) {
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(new Uint8Array(value));
        received += value.byteLength;
        onProgress(Math.min(99, Math.round((received / contentLength) * 100)));
      }
    }
    const blob = new Blob(chunks, { type: contentType });
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      cacheKey(episode.id),
      new Response(blob, {
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(blob.size),
        },
      }),
    );
    onProgress(100);
    return;
  }

  const blob = await response.blob();
  const cache = await caches.open(CACHE_NAME);
  await cache.put(
    cacheKey(episode.id),
    new Response(blob, {
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(blob.size),
      },
    }),
  );
  onProgress?.(100);
}

export async function removeDownloadedAudio(episodeId: string): Promise<void> {
  if (!('caches' in window)) return;
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(cacheKey(episodeId));
}

export async function clearAllDownloadedAudio(): Promise<void> {
  if (!('caches' in window)) return;
  await caches.delete(CACHE_NAME);
}
