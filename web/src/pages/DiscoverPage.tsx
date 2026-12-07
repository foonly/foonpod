import React, { useState } from 'react';
import { Check, Loader2, Plus, Rss, Search, Upload } from 'lucide-react';
import type { SearchResult } from '../types';
import type { FoonpodClient } from '../api/client';

export function DiscoverPage({
  client,
  subscribedUrls,
  onSubscribed,
}: {
  client: FoonpodClient;
  subscribedUrls: Set<string>;
  onSubscribed: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [rssUrl, setRssUrl] = useState('');
  const [subscribingUrl, setSubscribingUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await client.searchPodcasts(query.trim());
      setResults(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function handleSubscribe(url: string) {
    setSubscribingUrl(url);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await client.subscribePodcast(url);
      setStatusMsg(`Subscribed to "${res.podcast.title}" (${res.episodes_found} episodes)`);
      setRssUrl('');
      await onSubscribed();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to subscribe');
    } finally {
      setSubscribingUrl(null);
    }
  }

  async function handleOpmlUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg('Importing OPML subscriptions...');
    try {
      const xmlText = await file.text();
      const res = await client.importOPML(xmlText);
      setStatusMsg(`Imported ${res.imported} of ${res.total} podcasts from OPML.`);
      await onSubscribed();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OPML import failed');
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">
          Discover & Add
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Search podcasts, paste an RSS URL, or import OPML
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Direct RSS + OPML row */}
      <div className="grid gap-4 md:grid-cols-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rssUrl.trim()) void handleSubscribe(rssUrl.trim());
          }}
          className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none"
        >
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
            <Rss className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Add by RSS Feed URL
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              required
              value={rssUrl}
              onChange={(e) => setRssUrl(e.target.value)}
              placeholder="https://example.com/feed.xml"
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-600"
            />
            <button
              type="submit"
              disabled={subscribingUrl !== null}
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Add
            </button>
          </div>
        </form>

        <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
            <Upload className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Import OPML File
          </div>
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-2 text-xs text-zinc-700 hover:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
            <span>Choose .opml / .xml file</span>
            <input type="file" accept=".opml,.xml" onChange={handleOpmlUpload} className="hidden" />
          </label>
        </div>
      </div>

      {/* Podcast Search */}
      <div className="space-y-4">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search podcasts by name or topic..."
              className="w-full rounded-xl border border-zinc-300 bg-white py-2.5 pr-4 pl-10 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder-zinc-500"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {searching && <Loader2 className="h-4 w-4 animate-spin" />}
            Search
          </button>
        </form>

        {results.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {results.map((item) => {
              const already = subscribedUrls.has(item.feed_url);
              const busy = subscribingUrl === item.feed_url;
              return (
                <div
                  key={item.feed_url}
                  className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none"
                >
                  {item.artwork_url && (
                    <img
                      src={item.artwork_url}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-lg bg-zinc-200 object-cover dark:bg-zinc-800"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {item.title}
                    </div>
                    <div className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                      {item.author}
                    </div>
                    {item.genre && (
                      <span className="mt-1 inline-block rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                        {item.genre}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={already || busy}
                    onClick={() => void handleSubscribe(item.feed_url)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      already
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50'
                    }`}
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : already ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Added
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" /> Subscribe
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
