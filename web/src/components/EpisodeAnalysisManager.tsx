import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { FoonpodClient } from '../api/client';
import type { AdDetectMode, Episode, EpisodeAnalysisStatus, Podcast } from '../types';
import { formatTime } from '../utils/format';

function categoryMeta(cat?: string) {
  switch (cat) {
    case 'inserted_ad':
      return {
        label: 'Inserted ad',
        cls: 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300',
      };
    case 'self_sponsor':
      return {
        label: 'Self-sponsor',
        cls: 'bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300',
      };
    default:
      return {
        label: 'Host-read',
        cls: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-300',
      };
  }
}

export function EpisodeAnalysisManager({
  client,
  episode,
  podcast,
  isCurrentEpisode,
  onJumpTo,
  onAddAdSegment,
  onDeleteSegment,
  onRefreshEpisode,
  onClose,
}: {
  client: FoonpodClient;
  episode: Episode;
  podcast: Podcast | null;
  isCurrentEpisode: boolean;
  onJumpTo: (sec: number) => void;
  onAddAdSegment: (
    ep: Episode,
    startSec: number,
    endSec: number,
    category: string,
    label: string,
  ) => Promise<void>;
  onDeleteSegment: (epId: string, segmentId: string) => Promise<void>;
  onRefreshEpisode: (ep: Episode) => Promise<void>;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<EpisodeAnalysisStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'transcribe' | 'classify' | null>(null);

  const [segStart, setSegStart] = useState('0');
  const [segEnd, setSegEnd] = useState('45');
  const [segCategory, setSegCategory] = useState<'host_read' | 'inserted_ad' | 'self_sponsor'>(
    'host_read',
  );
  const [segLabel, setSegLabel] = useState('Sponsor ad');

  const fetchStatus = useCallback(async () => {
    try {
      const res = await client.getAdDetectStatus(episode.id);
      setStatus(res);
      return res;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load status');
      return null;
    } finally {
      setLoading(false);
    }
  }, [client, episode.id]);

  useEffect(() => {
    setLoading(true);
    setActionError(null);
    void fetchStatus();
  }, [fetchStatus]);

  // Poll while a transcription or ad-detection job is active
  const isJobRunning = status?.job?.status === 'pending' || status?.job?.status === 'running';
  useEffect(() => {
    if (!isJobRunning) return;
    const timer = window.setInterval(async () => {
      const next = await fetchStatus();
      if (next && next.job?.status !== 'pending' && next.job?.status !== 'running') {
        void onRefreshEpisode(episode);
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [episode, fetchStatus, isJobRunning, onRefreshEpisode]);

  async function runMode(mode: AdDetectMode, force: boolean) {
    setActionError(null);
    setConfirmAction(null);
    try {
      await client.triggerAdDetect(episode.id, force, mode);
      await fetchStatus();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start job');
    }
  }

  async function handleSaveSegment() {
    const start = Number(segStart);
    const end = Number(segEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    await onAddAdSegment(episode, start, end, segCategory, segLabel.trim() || 'Ad');
    void fetchStatus();
  }

  const jobMode = status?.job?.mode ?? 'full';
  const isTranscribing = isJobRunning && (jobMode === 'transcribe' || (jobMode === 'full' && !status?.transcript?.exists));
  const isClassifying = isJobRunning && (jobMode === 'classify' || jobMode === 'full');
  const hasTranscript = Boolean(status?.transcript?.exists);
  const autoSegments = (episode.segments ?? []).filter((s) => s.source === 'auto');
  const hasAdDetectionRun =
    autoSegments.length > 0 ||
    (status?.job?.status === 'completed' && (jobMode === 'classify' || jobMode === 'full'));
  const sanity = status?.sanity;
  const isSuspicious = sanity?.status === 'suspicious';

  return (
    <div className="mt-3 space-y-3.5 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs dark:border-zinc-700/80 dark:bg-zinc-950/90">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
            Transcript &amp; Ad Manager
          </span>
          {status && status.audio_duration_sec > 0 && (
            <span className="rounded bg-zinc-200 px-2 py-0.5 text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              Length: {formatTime(status.audio_duration_sec)} (
              {status.duration_source === 'cached_file' ? 'cached audio' : 'RSS'})
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
        >
          Close
        </button>
      </div>

      {/* Suspicious transcript sanity warning */}
      {isSuspicious && sanity && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Suspicious transcript — timestamps may not match this audio file
              </div>
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                {sanity.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {actionError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
          {actionError}
        </div>
      )}

      {status?.job?.status === 'failed' && status.job.error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
          Last {status.job.mode || 'analysis'} job failed: {status.job.error}
        </div>
      )}

      {/* Separate Transcription & Ad Detection Status Cards */}
      {loading ? (
        <div className="flex items-center gap-2 py-2 text-zinc-600 dark:text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading transcription &amp; ad-detection status...
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {/* Transcription Card */}
          <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-200">
                <FileText className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                Transcription
              </div>
              {isTranscribing ? (
                <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" /> Running
                </span>
              ) : hasTranscript ? (
                isSuspicious ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                    <AlertTriangle className="h-2.5 w-2.5" /> Suspicious
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-2.5 w-2.5" /> Ready
                  </span>
                )
              ) : (
                <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  Not run
                </span>
              )}
            </div>

            <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
              {hasTranscript && status ? (
                <>
                  {status.transcript.utterance_count} lines · ends at{' '}
                  <span className="font-mono text-zinc-900 dark:text-zinc-200">
                    {formatTime(status.transcript.end_sec)}
                  </span>{' '}
                  ({status.transcript.source})
                </>
              ) : (
                'No transcript saved yet.'
              )}
            </div>

            {confirmAction === 'transcribe' ? (
              <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                <p>
                  Only re-run transcription if the current transcript is faulty or out of sync with
                  the audio.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runMode('transcribe', true)}
                    className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500"
                  >
                    Confirm Re-run
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="rounded border border-zinc-300 px-2 py-1 text-zinc-700 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isJobRunning || !status?.stt_configured}
                onClick={() => {
                  if (hasTranscript) {
                    setConfirmAction('transcribe');
                  } else {
                    void runMode('transcribe', true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:border-indigo-500 hover:text-zinc-900 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:text-white"
              >
                <RefreshCw className={`h-3 w-3 ${isTranscribing ? 'animate-spin' : ''}`} />
                {hasTranscript ? 'Re-run Transcription' : 'Run Transcription'}
              </button>
            )}
          </div>

          {/* Ad Detection Card */}
          <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-200">
                <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                Ad Detection
              </div>
              {isClassifying ? (
                <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" /> Running
                </span>
              ) : hasAdDetectionRun ? (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-2.5 w-2.5" /> {autoSegments.length} auto
                </span>
              ) : (
                <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  Not run
                </span>
              )}
            </div>

            <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
              {hasAdDetectionRun
                ? `${autoSegments.length} auto-detected ${autoSegments.length === 1 ? 'segment' : 'segments'} (uses saved transcript).`
                : hasTranscript
                  ? 'Transcript ready — run ad detection to find sponsor breaks.'
                  : 'Will transcribe first, then detect ad segments.'}
            </div>

            {confirmAction === 'classify' ? (
              <div className="space-y-2 rounded-md border border-indigo-500/30 bg-indigo-500/10 p-2.5 text-[11px] text-indigo-900 dark:text-indigo-200">
                <p>
                  Re-run ad detection on the current transcript? Existing auto-detected segments
                  will be replaced (manual segments are kept).
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runMode(hasTranscript ? 'classify' : 'full', true)}
                    className="rounded bg-indigo-600 px-2.5 py-1 font-medium text-white hover:bg-indigo-500"
                  >
                    Confirm Re-run
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="rounded border border-zinc-300 px-2 py-1 text-zinc-700 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isJobRunning || !status?.llm_configured}
                onClick={() => {
                  if (hasAdDetectionRun) {
                    setConfirmAction('classify');
                  } else {
                    void runMode(hasTranscript ? 'classify' : 'full', true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-500/20 disabled:opacity-40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
              >
                <Sparkles className="h-3 w-3" />
                {hasAdDetectionRun ? 'Re-run Ad Detection' : 'Run Ad Detection'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Ad Segments List */}
      <div className="space-y-2">
        <div className="font-medium text-zinc-700 dark:text-zinc-300">
          Ad Segments ({episode.segments?.length ?? 0})
        </div>

        {(episode.segments?.length ?? 0) === 0 ? (
          <div className="text-zinc-500">
            No segments marked yet. Run Ad Detection above or add one manually below.
          </div>
        ) : (
          <div className="space-y-2">
            {(episode.segments ?? []).map((seg) => {
              const meta = categoryMeta(seg.category);
              const durSec = Math.max(0, seg.end_sec - seg.start_sec);
              return (
                <div
                  key={seg.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpTo(seg.start_sec)}
                        title={
                          isCurrentEpisode
                            ? 'Jump to start of segment'
                            : `Play ${podcast?.title || 'episode'} at segment start`
                        }
                        className="font-mono text-indigo-600 hover:underline dark:text-indigo-300"
                      >
                        {formatTime(seg.start_sec)} – {formatTime(seg.end_sec)}
                      </button>
                      <span className="text-zinc-500">({formatTime(durSec)})</span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.cls}`}
                      >
                        {meta.label}
                      </span>
                      <span className="font-medium text-zinc-900 dark:text-zinc-200">
                        {seg.label}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {seg.source} · {Math.round(seg.confidence * 100)}%
                      </span>
                    </div>
                    {(seg.start_quote || seg.end_quote) && (
                      <div className="truncate text-[11px] italic text-zinc-600 dark:text-zinc-400">
                        {seg.start_quote ? `"${seg.start_quote}"` : ''}
                        {seg.start_quote && seg.end_quote ? ' … ' : ''}
                        {seg.end_quote ? `"${seg.end_quote}"` : ''}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void onDeleteSegment(episode.id, seg.id).then(() => fetchStatus());
                    }}
                    title="Delete segment"
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-200 hover:text-red-600 dark:hover:bg-zinc-800 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual Segment Form */}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
        <span className="text-zinc-600 dark:text-zinc-400">Add manual (sec):</span>
        <input
          type="number"
          min={0}
          value={segStart}
          onChange={(e) => setSegStart(e.target.value)}
          className="w-20 rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          placeholder="Start"
        />
        <span className="text-zinc-500">to</span>
        <input
          type="number"
          min={1}
          value={segEnd}
          onChange={(e) => setSegEnd(e.target.value)}
          className="w-20 rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          placeholder="End"
        />
        <select
          value={segCategory}
          onChange={(e) =>
            setSegCategory(e.target.value as 'host_read' | 'inserted_ad' | 'self_sponsor')
          }
          className="rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <option value="host_read">Host-read</option>
          <option value="inserted_ad">Inserted ad</option>
          <option value="self_sponsor">Self-sponsor</option>
        </select>
        <input
          type="text"
          value={segLabel}
          onChange={(e) => setSegLabel(e.target.value)}
          className="w-36 rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          placeholder="Label"
        />
        <button
          type="button"
          onClick={() => void handleSaveSegment()}
          className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500"
        >
          Add
        </button>
      </div>
    </div>
  );
}
