import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  HardDrive,
  History,
  LogOut,
  Monitor,
  Moon,
  Scissors,
  Sun,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { AuthSession, Episode, Invite, Podcast } from '../types';
import type { ThemeMode, UserPrefs } from '../storage/offlineStore';
import { playAdSkipChime } from '../utils/adSkipSound';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsPage({
  session,
  isAdmin,
  client,
  prefs,
  downloadedEpisodes,
  downloadedSizes,
  podcastsById,
  lastSyncedAt,
  onUpdatePrefs,
  onUpdateRetentionDays,
  onExportOPML,
  onRemoveDownload,
  onClearDownloads,
  onSignOut,
}: {
  session: AuthSession;
  isAdmin: boolean;
  client: FoonpodClient;
  prefs: UserPrefs;
  downloadedEpisodes: Episode[];
  downloadedSizes: Record<string, number>;
  podcastsById: Record<string, Podcast>;
  lastSyncedAt: string | null;
  onUpdatePrefs: (next: UserPrefs) => void;
  onUpdateRetentionDays: (days: number) => void;
  onExportOPML: () => void;
  onRemoveDownload: (episodeId: string) => void;
  onClearDownloads: () => void;
  onSignOut: () => void;
}) {
  const totalBytes = downloadedEpisodes.reduce(
    (sum, ep) => sum + (downloadedSizes[ep.id] || ep.audio_bytes || 0),
    0,
  );
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteNote, setInviteNote] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    void client
      .listInvites()
      .then(setInvites)
      .catch(() => {});
  }, [client, isAdmin]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteError(null);
    setCreatingInvite(true);
    try {
      const inv = await client.createInvite(inviteNote.trim());
      setInvites((prev) => [inv, ...prev]);
      setInviteNote('');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to create invite');
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleDeleteInvite(code: string) {
    try {
      await client.deleteInvite(code);
      setInvites((prev) => prev.filter((i) => i.code !== code));
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  }

  function handleCopyInviteLink(code: string) {
    const base = session.serverUrl || window.location.origin;
    const url = `${base.replace(/\/+$/, '')}/#/invite/${encodeURIComponent(code)}`;
    void navigator.clipboard.writeText(url);
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 2000);
  }
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-white">
          Settings
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Sync account, appearance, playback preferences, and local storage
        </p>
      </div>

      {/* Account & Sync */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="text-sm font-medium text-zinc-900 dark:text-white">Sync Account</div>
        <div className="grid gap-1 text-xs text-zinc-600 dark:text-zinc-400">
          <div>
            User: <span className="text-zinc-900 dark:text-zinc-200">{session.user.username}</span>
          </div>
          <div>
            Device ID:{' '}
            <span className="font-mono text-zinc-800 dark:text-zinc-300">{session.deviceId}</span>
          </div>
          <div>
            Server:{' '}
            <span className="font-mono text-zinc-800 dark:text-zinc-300">
              {session.serverUrl || window.location.origin}
            </span>
          </div>
          <div>
            Last synced:{' '}
            <span className="text-zinc-800 dark:text-zinc-300">
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : 'Not yet'}
            </span>
          </div>
          <div>
            Version:{' '}
            <span className="font-mono text-zinc-800 dark:text-zinc-300">v{__APP_VERSION__}</span>
          </div>
        </div>
      </div>

      {/* Appearance */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            {prefs.theme === 'light' ? (
              <Sun className="mt-0.5 h-5 w-5 text-amber-500 dark:text-amber-400" />
            ) : prefs.theme === 'dark' ? (
              <Moon className="mt-0.5 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Monitor className="mt-0.5 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            )}
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-white">Appearance</div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Follow your system theme (defaults to dark), or pick a mode manually.
              </p>
            </div>
          </div>
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
            {(
              [
                { value: 'system', label: 'System', icon: Monitor },
                { value: 'light', label: 'Light', icon: Sun },
                { value: 'dark', label: 'Dark', icon: Moon },
              ] as const satisfies readonly { value: ThemeMode; label: string; icon: typeof Monitor }[]
            ).map(({ value, label, icon: Icon }) => {
              const active = prefs.theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, theme: value })}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Ad Skip Preference */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="flex items-center justify-between">
          <div className="flex items-start gap-3">
            <Scissors className="mt-0.5 h-5 w-5 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-white">
                Auto-skip ad segments
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Automatically jump past marked or detected ad segments during playback (with Undo).
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.autoSkipAds}
            onChange={(e) => onUpdatePrefs({ ...prefs, autoSkipAds: e.target.checked })}
            className="h-4 w-4 accent-indigo-600"
          />
        </div>

        {prefs.autoSkipAds && (
          <div className="space-y-3 border-t border-zinc-200 pt-3 pl-8 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
            <div className="flex flex-wrap gap-4">
              {(
                [
                  { key: 'host_read', label: 'Host-read ads' },
                  { key: 'inserted_ad', label: 'Inserted ads' },
                  { key: 'self_sponsor', label: 'Self-sponsors / promos' },
                ] as const
              ).map(({ key, label }) => (
                <label key={key} className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={prefs.skipCategories[key]}
                    onChange={(e) =>
                      onUpdatePrefs({
                        ...prefs,
                        skipCategories: { ...prefs.skipCategories, [key]: e.target.checked },
                      })
                    }
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={prefs.adSkipSound}
                  onChange={(e) => onUpdatePrefs({ ...prefs, adSkipSound: e.target.checked })}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <span>Play chime when an ad is skipped</span>
              </label>
              <button
                type="button"
                onClick={() => playAdSkipChime()}
                className="rounded border border-zinc-300 px-2 py-0.5 text-[11px] text-zinc-700 hover:border-indigo-500 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white"
              >
                Test
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Playback Activity Retention */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <History className="mt-0.5 h-5 w-5 text-violet-600 dark:text-violet-400" />
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-white">
                Playback activity retention
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Keep synced playback start/stop markers for this many days before automatically deleting them.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {[7, 14, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onUpdateRetentionDays(d)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  prefs.activityRetentionDays === d
                    ? 'bg-violet-600 text-white'
                    : 'border border-zinc-300 text-zinc-700 hover:border-violet-500 dark:border-zinc-700 dark:text-zinc-300'
                }`}
              >
                {d}d
              </button>
            ))}
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                max={3650}
                value={prefs.activityRetentionDays}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  if (Number.isFinite(n) && n >= 1 && n <= 3650) {
                    onUpdateRetentionDays(n);
                  }
                }}
                aria-label="Retention days"
                className="w-16 rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-center text-xs text-zinc-900 dark:border-zinc-700 dark:text-white"
              />
              <span className="text-xs text-zinc-500">days</span>
            </div>
          </div>
        </div>
      </div>

      {/* Local Storage & Download Manager */}
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <HardDrive className="mt-0.5 h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-white">
                Local Offline Audio
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {downloadedEpisodes.length} downloaded{' '}
                {downloadedEpisodes.length === 1 ? 'episode' : 'episodes'}
                {totalBytes > 0 ? ` · ~${formatBytes(totalBytes)}` : ''} cached on this device.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloadedEpisodes.length === 0}
            onClick={onClearDownloads}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 hover:border-red-500/50 hover:text-red-600 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>

        <label className="flex cursor-pointer items-center justify-between border-t border-zinc-200 pt-3 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
          <span>Auto-delete local download when episode is marked played</span>
          <input
            type="checkbox"
            checked={prefs.autoDeletePlayed}
            onChange={(e) => onUpdatePrefs({ ...prefs, autoDeletePlayed: e.target.checked })}
            className="h-4 w-4 accent-indigo-600"
          />
        </label>

        {downloadedEpisodes.length > 0 && (
          <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-950/60">
            {downloadedEpisodes.map((ep) => {
              const pod = podcastsById[ep.podcast_id];
              const sizeBytes = downloadedSizes[ep.id] || ep.audio_bytes || 0;
              return (
                <div
                  key={ep.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                      {ep.title}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                      <span className="truncate">{pod?.title || 'Podcast'}</span>
                      {sizeBytes > 0 && <span>· {formatBytes(sizeBytes)}</span>}
                      {ep.playback_state?.played && (
                        <span className="text-indigo-600 dark:text-indigo-400">· Played</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(ep.id)}
                    title="Delete local download"
                    className="rounded p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Invites */}
      {isAdmin && (
        <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/60 dark:shadow-none">
          <div className="flex items-start gap-3">
            <UserPlus className="mt-0.5 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-white">
                Invite Friends &amp; Family
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Generate single-use invite links so others can create their own account on this server.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateInvite} className="flex gap-2">
            <input
              type="text"
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              placeholder="Optional note (e.g. Mom, Alex)"
              className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-600"
            />
            <button
              type="submit"
              disabled={creatingInvite}
              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {creatingInvite ? 'Creating...' : 'Create Invite'}
            </button>
          </form>

          {inviteError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {inviteError}
            </div>
          )}

          {invites.length > 0 && (
            <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-950/60">
              {invites.map((inv) => {
                const isUsed = Boolean(inv.used_at);
                return (
                  <div
                    key={inv.code}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-zinc-900 dark:text-zinc-200">
                          {inv.code}
                        </span>
                        {inv.note && (
                          <span className="truncate text-zinc-600 dark:text-zinc-400">
                            · {inv.note}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {isUsed ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            Used by {inv.used_by_username || 'user'}
                          </span>
                        ) : (
                          <span>Unused</span>
                        )}
                      </div>
                    </div>
                    {!isUsed && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopyInviteLink(inv.code)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700 hover:border-indigo-500 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-200 dark:hover:text-white"
                        >
                          {copiedCode === inv.code ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy Link
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteInvite(inv.code)}
                          title="Revoke invite"
                          className="rounded p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* OPML Export & Sign Out */}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onExportOPML}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-500"
        >
          <Download className="h-4 w-4" />
          Export OPML
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-500/20 dark:text-red-300"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
}
