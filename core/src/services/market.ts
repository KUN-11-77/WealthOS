import type { Db } from '../infrastructure/db.ts';
import type { Bar, Company, Quote, SourceHealth, SystemStatus } from '../contracts/types.ts';

export function getQuote(db: Db, symbol: string): Quote | null {
  const row = db
    .prepare(
      `SELECT i.symbol, q.ts, q.price, q.change, q.change_pct, q.prev_close, q.volume,
              q.market_status, q.delay_minutes, q.freshness, s.name AS source
       FROM instruments i JOIN quotes q ON q.instrument_id = i.instrument_id
       LEFT JOIN sources s ON s.source_id = q.source_id
       WHERE i.symbol = ? ORDER BY q.ts DESC LIMIT 1`,
    )
    .get(symbol) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    symbol: String(row.symbol),
    price: Number(row.price),
    change: row.change === null ? null : Number(row.change),
    changePct: row.change_pct === null ? null : Number(row.change_pct),
    prevClose: row.prev_close === null ? null : Number(row.prev_close),
    volume: row.volume === null ? null : Number(row.volume),
    asOf: String(row.ts),
    marketStatus: String(row.market_status) as Quote['marketStatus'],
    delayMinutes: Number(row.delay_minutes),
    freshness: String(row.freshness) as Quote['freshness'],
    source: String(row.source ?? 'unknown'),
  };
}

export function getBars(db: Db, symbol: string, limit = 260): Bar[] {
  const rows = db
    .prepare(
      `SELECT b.ts, b.close, b.open, b.high, b.low, b.volume FROM bars b
       JOIN instruments i ON i.instrument_id = b.instrument_id
       WHERE i.symbol = ? ORDER BY b.ts DESC LIMIT ?`,
    )
    .all(symbol, limit) as Array<Record<string, unknown>>;
  return rows
    .reverse()
    .map((r) => ({
      ts: String(r.ts),
      close: Number(r.close),
      open: r.open === null ? undefined : Number(r.open),
      high: r.high === null ? undefined : Number(r.high),
      low: r.low === null ? undefined : Number(r.low),
      volume: r.volume === null ? undefined : Number(r.volume),
    }));
}

export type WatchRow = { company: Company | null; symbol: string; name: string; type: string; quote: Quote | null; spark: number[] };

export function getWatchlist(db: Db): WatchRow[] {
  const rows = db
    .prepare(
      `SELECT i.instrument_id, i.symbol, i.type AS instrument_type, c.company_id, c.cik, c.name, c.ticker, c.exchange, c.industry
       FROM watchlist_items w JOIN instruments i ON i.instrument_id = w.instrument_id
       LEFT JOIN companies c ON c.company_id = i.company_id
       WHERE w.watchlist_id = 'wl-main' ORDER BY w.position`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const symbol = String(r.symbol);
    const spark = getBars(db, symbol, 30).map((b) => b.close);
    return {
      symbol,
      name: String(r.name ?? symbol),
      type: String(r.instrument_type ?? 'equity'),
      company: r.company_id
        ? {
            companyId: String(r.company_id),
            cik: r.cik ? String(r.cik) : null,
            name: String(r.name),
            ticker: r.ticker ? String(r.ticker) : null,
            exchange: r.exchange ? String(r.exchange) : null,
            industry: r.industry ? String(r.industry) : null,
          }
        : null,
      quote: getQuote(db, symbol),
      spark,
    };
  });
}

export function getMacro(db: Db) {
  const series = db.prepare('SELECT series_id, title, unit, frequency FROM macro_series ORDER BY title').all() as Array<Record<string, unknown>>;
  return series.map((s) => {
    const obs = db
      .prepare('SELECT date, value FROM macro_observations WHERE series_id = ? ORDER BY date DESC LIMIT 2')
      .all(String(s.series_id)) as Array<{ date: string; value: number | null }>;
    return {
      seriesId: String(s.series_id),
      title: String(s.title),
      unit: s.unit ? String(s.unit) : null,
      frequency: s.frequency ? String(s.frequency) : null,
      latest: obs[0] ?? null,
      previous: obs[1] ?? null,
    };
  });
}

export function getSystemStatus(db: Db): SystemStatus {
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const sources = db
    .prepare(
      `SELECT s.source_id, s.name, s.kind, p.name AS provider, s.license_note, s.enabled, s.last_fetch_at, s.last_status, s.last_error
       FROM sources s JOIN providers p ON p.provider_id = s.provider_id ORDER BY s.kind, s.name`,
    )
    .all() as Array<Record<string, unknown>>;
  const lastSync = db.prepare('SELECT * FROM sync_jobs ORDER BY started_at DESC LIMIT 1').get() as Record<string, unknown> | undefined;
  return {
    version: '1.0.0',
    dbPath: process.env.WEALTHOS_DB || 'data/wealthos.sqlite',
    counts: {
      articles: count('articles'),
      events: count('events'),
      filings: count('filings'),
      facts: count('financial_facts'),
      quotes: count('quotes'),
      bars: count('bars'),
      projects: count('projects'),
      notes: count('notes'),
    },
    sources: sources.map((s) => ({
      sourceId: String(s.source_id),
      name: String(s.name),
      kind: String(s.kind),
      provider: String(s.provider),
      licenseNote: s.license_note ? String(s.license_note) : null,
      enabled: Boolean(s.enabled),
      lastFetchAt: s.last_fetch_at ? String(s.last_fetch_at) : null,
      lastStatus: s.last_status ? String(s.last_status) : null,
      lastError: s.last_error ? String(s.last_error) : null,
    })) as SourceHealth[],
    lastSync: lastSync
      ? {
          jobId: String(lastSync.job_id),
          kind: String(lastSync.kind),
          startedAt: String(lastSync.started_at),
          finishedAt: lastSync.finished_at ? String(lastSync.finished_at) : null,
          status: String(lastSync.status),
          items: Number(lastSync.items),
        }
      : null,
  };
}

export function getCompanyBySymbol(db: Db, symbol: string): Company | null {
  const row = db
    .prepare(
      `SELECT c.company_id, c.cik, c.name, c.ticker, c.exchange, c.industry
       FROM companies c JOIN instruments i ON i.company_id = c.company_id WHERE i.symbol = ? LIMIT 1`,
    )
    .get(symbol) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    companyId: String(row.company_id),
    cik: row.cik ? String(row.cik) : null,
    name: String(row.name),
    ticker: row.ticker ? String(row.ticker) : null,
    exchange: row.exchange ? String(row.exchange) : null,
    industry: row.industry ? String(row.industry) : null,
  };
}

export function searchAll(db: Db, q: string, limit = 20) {
  const needle = q.trim();
  if (!needle) return { articles: [], companies: [], notes: [] };
  const like = `%${needle}%`;
  const articles = db
    .prepare(
      `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM articles a JOIN sources s ON s.source_id = a.source_id
       WHERE a.title LIKE ? OR a.summary LIKE ? ORDER BY a.published_at DESC LIMIT ?`,
    )
    .all(like, like, limit) as Array<Record<string, unknown>>;
  const companies = db
    .prepare('SELECT company_id, name, ticker FROM companies WHERE name LIKE ? OR ticker LIKE ? LIMIT ?')
    .all(like, like, limit) as Array<Record<string, unknown>>;
  const notes = db
    .prepare('SELECT note_id, title FROM notes WHERE title LIKE ? OR body_md LIKE ? LIMIT ?')
    .all(like, like, limit) as Array<Record<string, unknown>>;
  return {
    articles: articles.map((a) => ({ id: String(a.article_id), title: String(a.title), summary: a.summary ? String(a.summary) : null, source: String(a.source), publishedAt: a.published_at ? String(a.published_at) : null, url: String(a.url) })),
    companies: companies.map((c) => ({ id: String(c.company_id), name: String(c.name), ticker: c.ticker ? String(c.ticker) : null })),
    notes: notes.map((n) => ({ id: String(n.note_id), title: String(n.title) })),
  };
}
