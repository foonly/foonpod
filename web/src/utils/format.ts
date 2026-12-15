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

export function formatDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatDate(iso);
}

export function formatActivitySource(deviceName?: string, platform?: string, source?: string): string {
  const base = deviceName || platform || 'Unknown player';
  const srcLabel =
    source === 'android_auto'
      ? 'Android Auto'
      : source === 'bluetooth'
        ? 'Bluetooth'
        : source === 'widget'
          ? 'Widget'
          : source === 'media_button'
            ? 'Media button'
            : source && source !== platform && source !== 'app' && source !== 'web'
              ? source
              : '';
  return srcLabel ? `${base} (${srcLabel})` : base;
}

const stripHtmlCache = new Map<string, string>();
const STRIP_HTML_CACHE_MAX = 2000;

export function stripHtml(raw: string): string {
  if (!raw) return '';
  const cached = stripHtmlCache.get(raw);
  if (cached !== undefined) return cached;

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
  const result = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripHtmlCache.size >= STRIP_HTML_CACHE_MAX) {
    stripHtmlCache.clear();
  }
  stripHtmlCache.set(raw, result);
  return result;
}
