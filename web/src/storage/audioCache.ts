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

export async function listDownloadedAudioSizes(): Promise<Record<string, number>> {
  if (!('caches' in window)) return {};
  const cache = await caches.open(CACHE_NAME);
  const keys = await cache.keys();
  const sizes: Record<string, number> = {};
  const prefix = 'https://foonpod.local/audio/';
  for (const req of keys) {
    if (!req.url.startsWith(prefix)) continue;
    const id = decodeURIComponent(req.url.slice(prefix.length));
    const resp = await cache.match(req);
    if (!resp) continue;
    const headerLen = Number(resp.headers.get('content-length') || 0);
    if (headerLen > 0) {
      sizes[id] = headerLen;
    } else {
      const blob = await resp.blob();
      sizes[id] = blob.size;
    }
  }
  return sizes;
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
): Promise<number> {
  if (!('caches' in window)) {
    throw new Error('Cache Storage is unavailable in this browser context');
  }

  // Prefer server pass-through stream so DAI audio matches server transcript & ad timestamps;
  // fall back to direct publisher URL if needed.
  let response: Response | null = null;
  try {
    const proxied = await fetch(client.streamUrl(episode.id));
    if (proxied.ok) {
      response = proxied;
    }
  } catch {
    // Fall back to direct URL below
  }

  if (!response) {
    const direct = await fetch(episode.audio_url, { mode: 'cors' });
    if (!direct.ok) {
      throw new Error(`Audio download failed (HTTP ${direct.status})`);
    }
    response = direct;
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
    return blob.size;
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
  return blob.size;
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
