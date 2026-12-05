export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.round(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.round(diffSec / 86400)} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }): string {
  if (!iso) return '—';
  // Date-only values are calendar dates from the filing/exchange, never local instants.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('zh-CN', { ...opts, timeZone: 'UTC' });
  }
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const useDateTime = Boolean(opts.dateStyle || opts.timeStyle);
  return useDateTime ? new Date(ts).toLocaleString('zh-CN', opts) : new Date(ts).toLocaleDateString('zh-CN', opts);
}

/** Chart axes: render the UTC calendar day so "2026-12-04T00:00:00Z" never shows 12/03. */
export function fmtDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [, m, d] = iso.split('-').map(Number);
    return `${m}/${d}`;
  }
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const dt = new Date(ts);
  return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;
}

export function fmtNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toLocaleString('en-US');
}

export function fmtPct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

export function fmtPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function signClass(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return 'muted';
  return value > 0 ? 'pos' : 'neg';
}

const FRESHNESS_LABEL: Record<string, string> = {
  realtime: '实时',
  delayed: '延迟 15 分钟',
  eod: '收盘价',
  stale: '已过期',
  unknown: '状态未知',
};

export function freshnessLabel(freshness: string | null | undefined): string {
  return FRESHNESS_LABEL[freshness ?? 'unknown'] ?? String(freshness);
}

export function marketStatusLabel(status: string | null | undefined): string {
  const map: Record<string, string> = { open: '交易中', closed: '已收盘', pre: '盘前', post: '盘后', unknown: '状态未知' };
  return map[status ?? 'unknown'] ?? '状态未知';
}

/** Quote timestamps may be date-only when the provider does not expose a clock time. */
export function fmtQuoteTime(asOf: string | null | undefined): string {
  if (!asOf) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    const [, m, d] = asOf.split('-').map(Number);
    return `${m} 月 ${d} 日收盘`;
  }
  const ts = Date.parse(asOf);
  if (Number.isNaN(ts)) return '—';
  return new Date(ts).toLocaleString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Date-only quotes read as "12月4日收盘"; timestamped quotes read as relative age. */
export function quoteAge(asOf: string | null | undefined): string {
  if (!asOf) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return fmtQuoteTime(asOf);
  return timeAgo(asOf);
}
