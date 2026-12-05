/**
 * Market data adapters with explicit fallbacks. Every result carries a freshness label:
 * realtime / delayed / eod / stale. We never interpolate or fabricate a price.
 */
import { fetchJson, fetchText } from '../http.ts';

export type MarketQuote = {
  symbol: string;
  price: number;
  change: number | null;
  changePct: number | null;
  prevClose: number | null;
  volume: number | null;
  asOf: string;
  marketStatus: 'pre' | 'open' | 'post' | 'closed' | 'unknown';
  delayMinutes: number;
  freshness: 'realtime' | 'delayed' | 'eod' | 'stale';
  source: string;
};

export type MarketBar = { ts: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null };

/** Normalize provider timestamps: keep ISO date-only when the provider gives no clock time. */
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function normalizeAsOf(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  // "Dec 4, 2026" — a calendar date with no clock time; never shift it across time zones.
  const named = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[1].slice(0, 3).toLowerCase()];
    if (month) return `${named[3]}-${String(month).padStart(2, '0')}-${String(Number(named[2])).padStart(2, '0')}`;
  }
  const numeric = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (numeric) return `${numeric[3]}-${numeric[1].padStart(2, '0')}-${numeric[2].padStart(2, '0')}`;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  const hasClock = /\d:\d{2}/.test(text);
  return hasClock ? new Date(ms).toISOString() : new Date(ms).toISOString().slice(0, 10);
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[$,%\s]/g, '').replace(/,/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Nasdaq public quote endpoint (delayed for most users). ETFs use assetclass=etf. */
export async function fetchNasdaqQuote(symbol: string): Promise<MarketQuote | null> {
  for (const assetclass of ['stocks', 'etf']) {
    const quote = await fetchNasdaqQuoteAs(symbol, assetclass);
    if (quote) return quote;
  }
  return null;
}

async function fetchNasdaqQuoteAs(symbol: string, assetclass: string): Promise<MarketQuote | null> {
  const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/info?assetclass=${assetclass}`;
  try {
    const data = await fetchJson<{ data?: Record<string, any> }>(url, {
      headers: {
        accept: 'application/json, text/plain, */*',
        origin: 'https://www.nasdaq.com',
        referer: 'https://www.nasdaq.com/',
      },
    });
    const d = data?.data;
    const primary = d?.primaryData;
    const price = num(primary?.lastSalePrice);
    if (!d || !primary || price === null) return null;
    const rawStatus = String(d.marketStatus ?? '').toLowerCase();
    const marketStatus =
      rawStatus.includes('open') && !rawStatus.includes('closed')
        ? 'open'
        : rawStatus.includes('after') || rawStatus.includes('post')
          ? 'post'
          : rawStatus.includes('pre')
            ? 'pre'
            : rawStatus.includes('closed')
              ? 'closed'
              : 'unknown';
    const asOf = normalizeAsOf(String(primary?.lastTradeTimestamp ?? ''));
    if (!asOf) return null;
    const netChange = num(primary?.netChange);
    const pct = num(String(primary?.percentageChange ?? '').replace('%', ''));
    return {
      symbol: symbol.toUpperCase(),
      price,
      change: netChange,
      changePct: pct,
      prevClose: netChange !== null ? Number((price - netChange).toFixed(4)) : null,
      volume: num(d?.summaryData?.ShareVolume?.value ?? d?.volume),
      asOf,
      freshness: primary?.isRealTime ? 'realtime' : 'delayed',
      marketStatus,
      delayMinutes: primary?.isRealTime ? 0 : 15,
      source: 'Nasdaq',
    };
  } catch {
    return null;
  }
}

type YahooChart = {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number; previousClose?: number; chartPreviousClose?: number; regularMarketTime?: number; marketState?: string };
      timestamp?: number[];
      indicators?: { quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; close?: Array<number | null>; volume?: Array<number | null> }> };
    }>;
  };
};

/** Yahoo chart endpoint: daily bars + last price. EOD quality, no intraday guarantee. */
export async function fetchYahooChart(
  symbol: string,
  range = '2y',
  interval = '1d',
): Promise<{ quote: MarketQuote | null; bars: MarketBar[] }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
  try {
    const data = await fetchJson<YahooChart>(url, {
      headers: { accept: 'application/json', referer: 'https://finance.yahoo.com/' },
    });
    const result = data.chart?.result?.[0];
    if (!result) return { quote: null, bars: [] };
    const meta = result.meta ?? {};
    const q = result.indicators?.quote?.[0];
    const bars: MarketBar[] = [];
    (result.timestamp ?? []).forEach((ts, i) => {
      const close = q?.close?.[i];
      if (typeof close !== 'number') return;
      bars.push({
        ts: new Date(ts * 1000).toISOString(),
        open: q?.open?.[i] ?? null,
        high: q?.high?.[i] ?? null,
        low: q?.low?.[i] ?? null,
        close,
        volume: q?.volume?.[i] ?? null,
      });
    });
    const price = meta.regularMarketPrice ?? bars.at(-1)?.close ?? null;
    const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? bars.at(-2)?.close ?? null;
    const asOf = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : bars.at(-1)?.ts ?? new Date().toISOString();
    const quote: MarketQuote | null =
      price === null
        ? null
        : {
            symbol: symbol.toUpperCase(),
            price,
            change: prevClose !== null ? Number((price - prevClose).toFixed(4)) : null,
            changePct: prevClose ? Number((((price - prevClose) / prevClose) * 100).toFixed(4)) : null,
            prevClose,
            volume: bars.at(-1)?.volume ?? null,
            asOf,
            marketStatus: 'closed',
            delayMinutes: 0,
            freshness: 'eod',
            source: 'Yahoo Finance (EOD)',
          };
    return { quote, bars };
  } catch {
    return { quote: null, bars: [] };
  }
}

type NasdaqHistory = {
  data?: { tradesTable?: { rows?: Array<Record<string, string>> } };
};

/** Nasdaq historical daily bars (delayed/EOD). Primary bar source when Yahoo is blocked. */
export async function fetchNasdaqHistory(symbol: string, limit = 260): Promise<MarketBar[]> {
  for (const assetclass of ['stocks', 'etf']) {
    const bars = await fetchNasdaqHistoryAs(symbol, limit, assetclass);
    if (bars.length) return bars;
  }
  return [];
}

async function fetchNasdaqHistoryAs(symbol: string, limit: number, assetclass: string): Promise<MarketBar[]> {
  const from = new Date(Date.now() - limit * 1.6 * 86400_000).toISOString().slice(0, 10);
  const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/historical?assetclass=${assetclass}&limit=${limit}&fromdate=${from}`;
  try {
    const data = await fetchJson<NasdaqHistory>(url, {
      headers: {
        accept: 'application/json, text/plain, */*',
        origin: 'https://www.nasdaq.com',
        referer: 'https://www.nasdaq.com/',
      },
    });
    const rows = data?.data?.tradesTable?.rows ?? [];
    const bars: MarketBar[] = [];
    for (const row of rows) {
      const [m, d, y] = String(row.date ?? '').split('/');
      const close = num(String(row.close ?? ''));
      if (!m || !d || !y || close === null) continue;
      bars.push({
        ts: new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).toISOString(),
        open: num(String(row.open ?? '')),
        high: num(String(row.high ?? '')),
        low: num(String(row.low ?? '')),
        close,
        volume: num(String(row.volume ?? '')),
      });
    }
    return bars.sort((a, b) => a.ts.localeCompare(b.ts));
  } catch {
    return [];
  }
}

/** Stooq daily history CSV — last-resort adapter, EOD only. */
export async function fetchStooqDaily(symbol: string): Promise<MarketBar[]> {
  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(symbol.toLowerCase())}.us&i=d`;
  try {
    const csv = await fetchText(url);
    const lines = csv.trim().split('\n');
    if (lines.length < 2 || !lines[0].startsWith('Date')) return [];
    const bars: MarketBar[] = [];
    for (const line of lines.slice(1)) {
      const [date, open, high, low, close, volume] = line.split(',');
      const c = num(close);
      if (!date || c === null) continue;
      bars.push({
        ts: new Date(`${date}T00:00:00Z`).toISOString(),
        open: num(open),
        high: num(high),
        low: num(low),
        close: c,
        volume: num(volume),
      });
    }
    return bars.slice(-520);
  } catch {
    return [];
  }
}
