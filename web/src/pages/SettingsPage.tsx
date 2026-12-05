import { Download, HardDrive, LogOut, Scissors, Trash2 } from 'lucide-react';
import type { AuthSession, Episode, Podcast } from '../types';
import type { UserPrefs } from '../storage/offlineStore';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsPage({
  session,
  prefs,
  downloadedEpisodes,
  podcastsById,
  lastSyncedAt,
  onUpdatePrefs,
  onExportOPML,
  onRemoveDownload,
  onClearDownloads,
  onSignOut,
}: {
  session: AuthSession;
  prefs: UserPrefs;
  downloadedEpisodes: Episode[];
  podcastsById: Record<string, Podcast>;
  lastSyncedAt: string | null;
  onUpdatePrefs: (next: UserPrefs) => void;
  onExportOPML: () => void;
  onRemoveDownload: (episodeId: string) => void;
  onClearDownloads: () => void;
  onSignOut: () => void;
}) {
  const totalBytes = downloadedEpisodes.reduce((sum, ep) => sum + (ep.audio_bytes || 0), 0);
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-white">Settings</h2>
        <p className="text-sm text-zinc-400">Sync account, playback preferences, and local storage</p>
      </div>

      {/* Account & Sync */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
        <div className="text-sm font-medium text-white">Sync Account</div>
        <div className="grid gap-1 text-xs text-zinc-400">
          <div>
            User: <span className="text-zinc-200">{session.user.username}</span>
          </div>
          <div>
            Device ID: <span className="font-mono text-zinc-300">{session.deviceId}</span>
          </div>
          <div>
            Server:{' '}
            <span className="font-mono text-zinc-300">
              {session.serverUrl || window.location.origin}
            </span>
          </div>
          <div>
            Last synced:{' '}
            <span className="text-zinc-300">
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : 'Not yet'}
            </span>
          </div>
          <div>
            Version: <span className="font-mono text-zinc-300">v{__APP_VERSION__}</span>
          </div>
        </div>
      </div>

      {/* Ad Skip Preference */}
      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-start gap-3">
            <Scissors className="mt-0.5 h-5 w-5 text-amber-400" />
            <div>
              <div className="text-sm font-medium text-white">Auto-skip ad segments</div>
              <p className="text-xs text-zinc-400">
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
          <div className="flex flex-wrap gap-4 border-t border-zinc-800 pt-3 pl-8 text-xs text-zinc-300">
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
        )}
      </div>

      {/* Local Storage & Download Manager */}
      <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <HardDrive className="mt-0.5 h-5 w-5 text-emerald-400" />
            <div>
              <div className="text-sm font-medium text-white">Local Offline Audio</div>
              <p className="text-xs text-zinc-400">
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
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-red-500/50 hover:text-red-300 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>

        <label className="flex cursor-pointer items-center justify-between border-t border-zinc-800 pt-3 text-xs text-zinc-300">
          <span>Auto-delete local download when episode is marked played</span>
          <input
            type="checkbox"
            checked={prefs.autoDeletePlayed}
            onChange={(e) => onUpdatePrefs({ ...prefs, autoDeletePlayed: e.target.checked })}
            className="h-4 w-4 accent-indigo-600"
          />
        </label>

        {downloadedEpisodes.length > 0 && (
          <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/60">
            {downloadedEpisodes.map((ep) => {
              const pod = podcastsById[ep.podcast_id];
              return (
                <div
                  key={ep.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-zinc-200">{ep.title}</div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                      <span className="truncate">{pod?.title || 'Podcast'}</span>
                      {ep.audio_bytes > 0 && <span>· {formatBytes(ep.audio_bytes)}</span>}
                      {ep.playback_state?.played && (
                        <span className="text-indigo-400">· Played</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(ep.id)}
                    title="Delete local download"
                    className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* OPML Export & Sign Out */}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onExportOPML}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
        >
          <Download className="h-4 w-4" />
          Export OPML
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
}
