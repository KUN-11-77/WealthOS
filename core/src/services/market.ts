import type { Db } from '../infrastructure/db.ts';
import type { Bar, Company, Quote, SourceHealth, SystemStatus } from '../contracts/types.ts';
import { schedulerState } from '../infrastructure/scheduler.ts';
import { evaluateAlerts } from '../infrastructure/alerts.ts';
import { newId } from '../infrastructure/log.ts';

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
  const asOf = String(row.ts);
  const parsed = Date.parse(asOf.length === 10 ? `${asOf}T00:00:00Z` : asOf);
  const ageHours = Number.isNaN(parsed) ? Infinity : (Date.now() - parsed) / 3_600_000;
  const declared = String(row.freshness) as Quote['freshness'];
  // A quote that is no longer being refreshed must not keep claiming "delayed".
  // Even a quote declared real-time must degrade once it stops being refreshed.
  const freshness: Quote['freshness'] = ageHours > 72 ? 'stale' : declared;
  return {
    symbol: String(row.symbol),
    price: Number(row.price),
    change: row.change === null ? null : Number(row.change),
    changePct: row.change_pct === null ? null : Number(row.change_pct),
    prevClose: row.prev_close === null ? null : Number(row.prev_close),
    volume: row.volume === null ? null : Number(row.volume),
    asOf,
    marketStatus: String(row.market_status) as Quote['marketStatus'],
    delayMinutes: Number(row.delay_minutes),
    freshness,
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

export function addToWatchlist(db: Db, symbol: string) {
  const inst = db.prepare('SELECT instrument_id, symbol FROM instruments WHERE symbol = ?').get(symbol.toUpperCase()) as
    | { instrument_id: string; symbol: string }
    | undefined;
  if (!inst) return null;
  const max = db.prepare("SELECT COALESCE(MAX(position), -1) AS p FROM watchlist_items WHERE watchlist_id = 'wl-main'").get() as { p: number };
  db.prepare("INSERT OR IGNORE INTO watchlist_items (watchlist_id, instrument_id, position) VALUES ('wl-main', ?, ?)").run(
    inst.instrument_id,
    max.p + 1,
  );
  return { symbol: inst.symbol };
}

export function removeFromWatchlist(db: Db, symbol: string) {
  const inst = db.prepare('SELECT instrument_id FROM instruments WHERE symbol = ?').get(symbol.toUpperCase()) as
    | { instrument_id: string }
    | undefined;
  if (!inst) return null;
  const res = db.prepare("DELETE FROM watchlist_items WHERE watchlist_id = 'wl-main' AND instrument_id = ?").run(inst.instrument_id);
  return { symbol: symbol.toUpperCase(), removed: res.changes > 0 };
}

export function listInstruments(db: Db) {
  const rows = db
    .prepare(
      `SELECT i.symbol, i.type, i.company_id, COALESCE(c.name, i.symbol) AS name,
              EXISTS(SELECT 1 FROM watchlist_items w WHERE w.instrument_id = i.instrument_id AND w.watchlist_id = 'wl-main') AS watched
       FROM instruments i LEFT JOIN companies c ON c.company_id = i.company_id ORDER BY i.symbol`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    symbol: String(r.symbol),
    type: String(r.type),
    companyId: r.company_id ? String(r.company_id) : null,
    name: String(r.name),
    watched: Boolean(r.watched),
  }));
}

/** Market overview: indices, breadth, rates, dollar, commodities — each with its own freshness. */
export function getOverview(db: Db) {
  const indexSymbols = ['SPY', 'QQQ', 'DIA'];
  const indices = indexSymbols.map((sym) => ({ symbol: sym, quote: getQuote(db, sym) }));

  const watch = getWatchlist(db);
  const quoted = watch.filter((w) => w.quote?.changePct !== null && w.quote?.changePct !== undefined);
  const breadth = {
    advancers: quoted.filter((w) => (w.quote!.changePct ?? 0) > 0).length,
    decliners: quoted.filter((w) => (w.quote!.changePct ?? 0) < 0).length,
    unchanged: quoted.filter((w) => (w.quote!.changePct ?? 0) === 0).length,
    total: quoted.length,
  };

  const macroValue = (seriesId: string) => {
    const row = db
      .prepare('SELECT date, value FROM macro_observations WHERE series_id = ? ORDER BY date DESC LIMIT 1')
      .get(seriesId) as { date: string; value: number | null } | undefined;
    return row ? { date: row.date, value: row.value } : null;
  };

  return {
    indices,
    breadth,
    vix: macroValue('VIXCLS'),
    rates: [
      { label: '10Y', seriesId: 'DGS10', ...macroValue('DGS10') },
      { label: '2Y', seriesId: 'DGS2', ...macroValue('DGS2') },
      { label: '30Y', seriesId: 'DGS30', ...macroValue('DGS30') },
    ],
    dollar: { label: 'DXY (broad)', seriesId: 'DTWEXBGS', ...macroValue('DTWEXBGS') },
    commodity: { label: 'WTI', seriesId: 'DCOILWTICO', ...macroValue('DCOILWTICO') },
  };
}

function returnOver(db: Db, symbol: string, tradingDays: number): number | null {
  const bars = getBars(db, symbol, tradingDays + 1);
  if (bars.length < 2) return null;
  const first = bars[0].close;
  const last = bars[bars.length - 1].close;
  if (!first) return null;
  return Number((((last - first) / first) * 100).toFixed(2));
}

/** Screener rows: quote + trailing returns computed only from stored bars. */
export function getScreener(db: Db) {
  return getWatchlist(db).map((row) => ({
    symbol: row.symbol,
    name: row.type === 'etf' ? `${row.symbol} · ETF` : row.name,
    type: row.type,
    quote: row.quote,
    spark: row.spark,
    returns: {
      w1: returnOver(db, row.symbol, 5),
      m1: returnOver(db, row.symbol, 21),
      m3: returnOver(db, row.symbol, 63),
      ytd: (() => {
        const bars = getBars(db, row.symbol, 400);
        const year = new Date().getUTCFullYear();
        const firstThisYear = bars.find((b) => new Date(b.ts).getUTCFullYear() === year);
        const last = bars[bars.length - 1];
        if (!firstThisYear || !last || !firstThisYear.close) return null;
        return Number((((last.close - firstThisYear.close) / firstThisYear.close) * 100).toFixed(2));
      })(),
    },
  }));
}

const INDUSTRY_SECTOR: Record<string, string> = {
  'Technology Hardware': '信息技术',
  Semiconductors: '信息技术',
  Software: '信息技术',
  'Interactive Media': '通信服务',
  Media: '通信服务',
  'Internet Retail': '可选消费',
  Retail: '可选消费',
  Automobiles: '可选消费',
  Banks: '金融',
  Payments: '金融',
  Energy: '能源',
  Healthcare: '医疗保健',
  'Consumer Staples': '日常消费',
};

export function sectorOf(industry: string | null, type: string): string {
  if (type === 'etf') return '指数与 ETF';
  return industry ? (INDUSTRY_SECTOR[industry] ?? '其他') : '其他';
}

/** Sector-grouped performance: equities by industry group, ETFs separately. */
export const SECTOR_ETFS: Array<{ symbol: string; name: string }> = [
  { symbol: 'XLK', name: '信息技术' },
  { symbol: 'XLC', name: '通信服务' },
  { symbol: 'XLY', name: '可选消费' },
  { symbol: 'XLP', name: '日常消费' },
  { symbol: 'XLV', name: '医疗保健' },
  { symbol: 'XLF', name: '金融' },
  { symbol: 'XLI', name: '工业' },
  { symbol: 'XLE', name: '能源' },
  { symbol: 'XLU', name: '公用事业' },
  { symbol: 'XLB', name: '原材料' },
  { symbol: 'XLRE', name: '房地产' },
];

/** Sector rotation vs SPY: same-period returns, ranked, with the relative gap. */
export function getSectorRotation(db: Db, period: 'd1' | 'w1' | 'm1' | 'm3' = 'd1') {
  const days = period === 'd1' ? 1 : period === 'w1' ? 5 : period === 'm1' ? 21 : 63;
  const ret = (symbol: string): number | null => {
    const bars = getBars(db, symbol, days + 1);
    if (bars.length < 2 || !bars[0].close) return null;
    return Number((((bars[bars.length - 1].close - bars[0].close) / bars[0].close) * 100).toFixed(2));
  };
  const spy = ret('SPY');
  const rows = SECTOR_ETFS.map((s) => ({ ...s, change: ret(s.symbol) })).filter((r) => r.change !== null);
  return {
    period,
    spy,
    rows: rows
      .map((r) => ({ ...r, relative: spy !== null && r.change !== null ? Number((r.change - spy).toFixed(2)) : null }))
      .sort((a, b) => (b.relative ?? -999) - (a.relative ?? -999)),
  };
}

export function getSectorHeatmap(db: Db, period: 'd1' | 'w1' | 'm1' = 'd1') {
  const tradingDays = period === 'd1' ? 1 : period === 'w1' ? 5 : 21;
  const marketCapOf = (companyId: string | null, price: number | null): number | null => {
    if (!companyId || price === null) return null;
    const shares = db
      .prepare(
        `SELECT value FROM financial_facts WHERE company_id = ? AND concept IN
         ('us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding','us-gaap:CommonStockSharesOutstanding')
         AND period_type = 'FY' ORDER BY period_end DESC LIMIT 1`,
      )
      .get(companyId) as { value: number } | undefined;
    return shares ? Math.round(shares.value * price) : null;
  };

  const rows = getWatchlist(db).map((row) => {
    const bars = getBars(db, row.symbol, tradingDays + 1);
    const change = bars.length >= 2 && bars[0].close
      ? Number((((bars[bars.length - 1].close - bars[0].close) / bars[0].close) * 100).toFixed(2))
      : row.quote?.changePct ?? null;
    const price = row.quote?.price ?? null;
    return {
      symbol: row.symbol,
      name: row.name,
      type: row.type,
      sector: sectorOf(row.company?.industry ?? null, row.type),
      price,
      change,
      marketCap: marketCapOf(row.company?.companyId ?? null, price),
      spark: row.spark,
    };
  });

  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!groups.has(row.sector)) groups.set(row.sector, []);
    groups.get(row.sector)!.push(row);
  }

  return {
    period,
    sectors: [...groups.entries()]
      .map(([sector, members]) => {
        const changes = members.map((m) => m.change).filter((c): c is number => c !== null && Number.isFinite(c));
        const avg = changes.length ? Number((changes.reduce((a, b) => a + b, 0) / changes.length).toFixed(2)) : null;
        return { sector, avg, members: members.sort((a, b) => (b.change ?? -999) - (a.change ?? -999)) };
      })
      .sort((a, b) => (b.avg ?? -999) - (a.avg ?? -999)),
  };
}

export type AlertRow = {
  alertId: string;
  symbol: string;
  direction: 'above' | 'below';
  threshold: number;
  note: string | null;
  enabled: boolean;
  lastState: string | null;
  lastTriggeredAt: string | null;
  price: number | null;
};

export function listAlerts(db: Db): AlertRow[] {
  const rows = db
    .prepare(
      `SELECT a.alert_id, a.direction, a.threshold, a.note, a.enabled, a.last_state, a.last_triggered_at, i.symbol
       FROM alerts a JOIN instruments i ON i.instrument_id = a.instrument_id ORDER BY a.created_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    alertId: String(r.alert_id),
    symbol: String(r.symbol),
    direction: String(r.direction) as 'above' | 'below',
    threshold: Number(r.threshold),
    note: r.note ? String(r.note) : null,
    enabled: Boolean(r.enabled),
    lastState: r.last_state ? String(r.last_state) : null,
    lastTriggeredAt: r.last_triggered_at ? String(r.last_triggered_at) : null,
    price: getQuote(db, String(r.symbol))?.price ?? null,
  }));
}

export function createAlert(db: Db, input: { symbol: string; direction: 'above' | 'below'; threshold: number; note?: string }) {
  const inst = db.prepare('SELECT instrument_id FROM instruments WHERE symbol = ?').get(input.symbol.toUpperCase()) as
    | { instrument_id: string }
    | undefined;
  if (!inst) return null;
  const alertId = newId('al');
  db.prepare('INSERT INTO alerts (alert_id, instrument_id, direction, threshold, note) VALUES (?,?,?,?,?)').run(
    alertId, inst.instrument_id, input.direction, input.threshold, input.note ?? null,
  );
  return { alertId };
}

export function deleteAlert(db: Db, alertId: string): boolean {
  return db.prepare('DELETE FROM alerts WHERE alert_id = ?').run(alertId).changes > 0;
}

export { evaluateAlerts };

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
      `SELECT s.source_id, s.name, s.kind, s.tier, p.name AS provider, s.license_note, s.enabled, s.last_fetch_at, s.last_status, s.last_error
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
      tier: Number(s.tier ?? 3),
      provider: String(s.provider),
      licenseNote: s.license_note ? String(s.license_note) : null,
      enabled: Boolean(s.enabled),
      lastFetchAt: s.last_fetch_at ? String(s.last_fetch_at) : null,
      lastStatus: s.last_status ? String(s.last_status) : null,
      lastError: s.last_error ? String(s.last_error) : null,
    })) as SourceHealth[],
    scheduler: schedulerState(),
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

export type PipelineRun = {
  jobId: string; kind: string; startedAt: string; finishedAt: string | null;
  status: string; items: number; error: string | null;
};

/** Data pipeline view: per-source freshness/health plus recent sync jobs. */
export function getPipeline(db: Db, limit = 8) {
  const sources = db
    .prepare(
      `SELECT s.source_id, s.name, s.kind, s.refresh_secs, s.last_fetch_at, s.last_status, s.last_error,
              p.name AS provider
       FROM sources s JOIN providers p ON p.provider_id = s.provider_id
       WHERE s.enabled = 1 ORDER BY s.kind, s.name`,
    )
    .all() as Array<Record<string, unknown>>;

  const now = Date.now();
  const rows = sources.map((r) => {
    const last = r.last_fetch_at ? Date.parse(String(r.last_fetch_at)) : null;
    const due = last ? last + Number(r.refresh_secs) * 1000 : null;
    return {
      sourceId: String(r.source_id),
      name: String(r.name),
      kind: String(r.kind),
      provider: String(r.provider),
      lastFetchAt: r.last_fetch_at ? String(r.last_fetch_at) : null,
      lastStatus: r.last_status ? String(r.last_status) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      overdue: due !== null ? due <= now : true,
      nextDueAt: due ? new Date(due).toISOString() : null,
    };
  });

  const running = (db
    .prepare("SELECT COUNT(*) AS n FROM sync_jobs WHERE status = 'running' AND datetime(started_at) >= datetime('now','-10 minutes')")
    .get() as { n: number }).n;
  const staleRunning = (db
    .prepare("SELECT COUNT(*) AS n FROM sync_jobs WHERE status = 'running' AND datetime(started_at) < datetime('now','-10 minutes')")
    .get() as { n: number }).n;
  const jobs = db.prepare('SELECT job_id, kind, started_at, finished_at, status, items, error_msg FROM sync_jobs ORDER BY started_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  return {
    sources: rows,
    jobs: jobs.map((j) => ({
      jobId: String(j.job_id),
      kind: String(j.kind),
      startedAt: String(j.started_at),
      finishedAt: j.finished_at ? String(j.finished_at) : null,
      status: String(j.status),
      items: Number(j.items),
      error: j.error_msg ? String(j.error_msg) : null,
    })) as PipelineRun[],
    summary: {
      total: rows.length,
      ok: rows.filter((r) => r.lastStatus === 'ok').length,
      error: rows.filter((r) => r.lastStatus === 'error').length,
      overdue: rows.filter((r) => r.overdue).length,
      running,
      staleRunning,
    },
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

/**
 * Search across articles, companies and notes. Uses FTS5 (bm25 ranking + snippets) when
 * the query has indexable terms, and falls back to LIKE for very short or punctuation-only
 * queries so the command never returns a confusing empty result.
 */
export function searchAll(db: Db, q: string, limit = 20) {
  const needle = q.trim();
  if (!needle) return { articles: [], companies: [], notes: [] };
  const like = `%${needle}%`;
  const tokens = needle
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  let articles: Array<Record<string, unknown>> = [];
  let notes: Array<Record<string, unknown>> = [];

  if (tokens.length) {
    const match = tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ');
    try {
      articles = db
        .prepare(
          `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source,
                  snippet(articles_fts, 1, '', '', '…', 14) AS snippet
           FROM articles_fts f
           JOIN articles a ON a.rowid = f.rowid
           JOIN sources s ON s.source_id = a.source_id
           WHERE articles_fts MATCH ?
           ORDER BY bm25(articles_fts) LIMIT ?`,
        )
        .all(match, limit) as Array<Record<string, unknown>>;
      notes = db
        .prepare(
          `SELECT n.note_id, n.title, snippet(notes_fts, 1, '', '', '…', 12) AS snippet
           FROM notes_fts f JOIN notes n ON n.rowid = f.rowid
           WHERE notes_fts MATCH ? ORDER BY bm25(notes_fts) LIMIT ?`,
        )
        .all(match, limit) as Array<Record<string, unknown>>;
    } catch {
      articles = [];
      notes = [];
    }
  }

  if (!articles.length) {
    articles = db
      .prepare(
        `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source, NULL AS snippet
         FROM articles a JOIN sources s ON s.source_id = a.source_id
         WHERE a.title LIKE ? OR a.summary LIKE ? ORDER BY a.published_at DESC LIMIT ?`,
      )
      .all(like, like, limit) as Array<Record<string, unknown>>;
  }
  if (!notes.length) {
    notes = db
      .prepare(
        `SELECT note_id, title, NULL AS snippet FROM notes
         WHERE title LIKE ? OR body_md LIKE ? ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(like, like, limit) as Array<Record<string, unknown>>;
  }

  const companies = db
    .prepare('SELECT company_id, name, ticker FROM companies WHERE name LIKE ? OR ticker LIKE ? LIMIT ?')
    .all(like, like, limit) as Array<Record<string, unknown>>;

  return {
    articles: articles.map((a) => ({
      id: String(a.article_id),
      title: String(a.title),
      summary: a.summary ? String(a.summary) : null,
      snippet: a.snippet ? String(a.snippet) : null,
      source: String(a.source),
      publishedAt: a.published_at ? String(a.published_at) : null,
      url: String(a.url),
    })),
    companies: companies.map((c) => ({ id: String(c.company_id), name: String(c.name), ticker: c.ticker ? String(c.ticker) : null })),
    notes: notes.map((n) => ({ id: String(n.note_id), title: String(n.title), snippet: n.snippet ? String(n.snippet) : null })),
  };
}
