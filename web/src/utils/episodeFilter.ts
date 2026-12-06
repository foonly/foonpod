import type { Podcast } from '../types';

function splitTerms(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,\n\r]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function hasPodcastFilter(
  podcast?: Pick<Podcast, 'include_filter' | 'exclude_filter'> | null,
): boolean {
  if (!podcast) return false;
  return splitTerms(podcast.include_filter).length > 0 || splitTerms(podcast.exclude_filter).length > 0;
}

export function matchesPodcastFilter(
  title: string,
  podcast?: Pick<Podcast, 'include_filter' | 'exclude_filter'> | null,
): boolean {
  if (!podcast) return true;
  const inc = splitTerms(podcast.include_filter);
  const exc = splitTerms(podcast.exclude_filter);
  if (inc.length === 0 && exc.length === 0) return true;

  const lower = title.toLowerCase();
  if (inc.length > 0 && !inc.some((term) => lower.includes(term))) {
    return false;
  }
  if (exc.some((term) => lower.includes(term))) {
    return false;
  }
  return true;
}
