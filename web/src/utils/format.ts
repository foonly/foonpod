export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function stripHtml(raw: string): string {
  if (!raw) return '';
  let text = raw;
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    // Run twice to handle double-encoded RSS entities like &amp;#8220;
    for (let i = 0; i < 2; i++) {
      const doc = parser.parseFromString(text, 'text/html');
      const next = doc.body.textContent ?? '';
      if (next === text) break;
      text = next;
    }
  }
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
