let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Plays a short, gentle two-note rising chime (C5 -> G5) to indicate an ad segment was skipped.
 */
export function playAdSkipChime(volume = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const gainScale = Math.max(0, Math.min(1, volume)) * 0.22;
  if (gainScale <= 0) return;

  const playNote = (freq: number, startOffset: number, duration: number, level: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + startOffset);

    const start = now + startOffset;
    const peak = Math.max(0.0001, gainScale * level);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  };

  // C5 -> G5 rising fifth
  playNote(523.25, 0, 0.085, 0.85);
  playNote(783.99, 0.065, 0.115, 1.0);
}
