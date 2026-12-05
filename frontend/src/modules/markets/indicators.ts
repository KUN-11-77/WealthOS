import type { Bar } from '../../shared/api/types.ts';

export type Interval = 'D' | 'W' | 'M';

/** Aggregate daily bars into weekly/monthly buckets (open=first, close=last, high/low extremes). */
export function aggregate(bars: Bar[], interval: Interval): Bar[] {
  if (interval === 'D' || bars.length === 0) return bars;
  const keyOf = (iso: string): string => {
    const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
    if (interval === 'M') return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return monday.toISOString().slice(0, 10);
  };
  const out: Bar[] = [];
  let currentKey = '';
  for (const bar of bars) {
    const key = keyOf(bar.ts);
    const open = bar.open ?? bar.close;
    const high = bar.high ?? bar.close;
    const low = bar.low ?? bar.close;
    if (key !== currentKey) {
      out.push({ ts: bar.ts, open, high, low, close: bar.close, volume: bar.volume ?? 0 });
      currentKey = key;
    } else {
      const last = out[out.length - 1];
      last.high = Math.max(last.high ?? last.close, high);
      last.low = Math.min(last.low ?? last.close, low);
      last.close = bar.close;
      last.volume = (last.volume ?? 0) + (bar.volume ?? 0);
    }
  }
  return out;
}

/** Simple moving average; null until the window is full (no fabricated lead-in values). */
export function sma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || 1;
  const rough = span / count;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max; v += step) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

export function formatPrice(v: number): string {
  if (v >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(4);
}
