/**
 * Sync orchestration. Every job is recorded in sync_jobs and every source records its
 * last fetch status, so the UI can show honest freshness instead of pretending.
 */
import type { Db } from './db.ts';
import { dbPath } from './db.ts';
import { log, newId, nowIso } from './log.ts';
import { fetchText, ProviderHttpError } from './http.ts';
import { parseFeed } from './providers/rss.ts';
import { fetchFilings, fetchCoreFacts } from './providers/sec.ts';
import { fetchNasdaqQuote, fetchNasdaqHistory, fetchYahooChart, fetchStooqDaily, type MarketBar, type MarketQuote } from './providers/market.ts';
import { fetchFredSeries } from './providers/fred.ts';
import { fetchPreviewImage } from './providers/preview.ts';
import { canonicalizeUrl, classifyEvent, classifyTopic, clusterArticles, contentHash, isMaterial, jaccard, titleTokens } from '../domain/cluster.ts';
import { matchEntities } from '../domain/entity.ts';
import { evaluateAlerts } from './alerts.ts';

export type SyncKind = 'news' | 'filings' | 'facts' | 'quotes' | 'macro';

export type SyncResult = { kind: SyncKind; ok: boolean; items: number; error?: string };

type SourceRow = { source_id: string; name: string; url: string; kind: string; enabled: number; provider_id: string };

function startJob(db: Db, kind: SyncKind, providerId: string | null): string {
  const jobId = newId('job');
  db.prepare(
    'INSERT INTO sync_jobs (job_id, provider_id, kind, started_at, status) VALUES (?,?,?,?,?)',
  ).run(jobId, providerId, kind, nowIso(), 'running');
  return jobId;
}

function finishJob(db: Db, jobId: string, status: 'ok' | 'error', items: number, error?: string): void {
  db.prepare('UPDATE sync_jobs SET finished_at = ?, status = ?, items = ?, error_msg = ? WHERE job_id = ?').run(
    nowIso(),
    status,
    items,
    error ?? null,
    jobId,
  );
}

export function touchSource(db: Db, sourceId: string, status: 'ok' | 'error', error?: string): void {
  const row = db.prepare('SELECT error_streak FROM sources WHERE source_id=?').get(sourceId) as { error_streak?: number } | undefined;
  const streak = status === 'ok' ? 0 : Number(row?.error_streak ?? 0) + 1;
  const retryAt = status === 'ok' ? null : new Date(Date.now() + Math.min(3600, 30 * 2 ** Math.min(streak, 7)) * 1000).toISOString();
  db.prepare('UPDATE sources SET last_fetch_at=?, last_status=?, last_error=?, error_streak=?, next_retry_at=? WHERE source_id=?')
    .run(nowIso(), status, error ?? null, streak, retryAt, sourceId);
}

export function insertArticle(
  db: Db,
  input: { sourceId: string; title: string; url: string; summary: string | null; publishedAt: string | null; author?: string | null; imageUrl?: string | null },
): { inserted: boolean; articleId: string } {
  const canonical = canonicalizeUrl(input.url);
  const hash = contentHash(input.title, input.publishedAt);
  const existing = db
    .prepare('SELECT article_id FROM articles WHERE canonical_url = ? OR content_hash = ?')
    .get(canonical, hash) as { article_id: string } | undefined;
  if (existing) {
    // Feeds add media fields over time; backfill the preview image without duplicating rows.
    if (input.imageUrl) {
      db.prepare('UPDATE articles SET image_url = COALESCE(image_url, ?) WHERE article_id = ?').run(input.imageUrl, existing.article_id);
    }
    return { inserted: false, articleId: existing.article_id };
  }

  // Syndicated copies (same story, rewrapped URL on another source) are the most common
  // duplicate shape in RSS. Compare title tokens against the last 7 days before inserting.
  const tokens = titleTokens(input.title);
  const recent = db
    .prepare(
      `SELECT article_id, title, source_id FROM articles
       WHERE published_at >= datetime('now','-7 days') LIMIT 500`,
    )
    .all() as Array<{ article_id: string; title: string; source_id: string }>;
  for (const row of recent) {
    if (row.source_id === input.sourceId) continue;
    if (jaccard(tokens, titleTokens(row.title)) >= 0.85) {
      return { inserted: false, articleId: row.article_id };
    }
  }

  const articleId = newId('ar');
  db.prepare(
    `INSERT INTO articles (article_id, source_id, url, canonical_url, content_hash, title, summary, author, published_at, license_status, body_status, topic, reading_minutes, image_url)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    articleId, input.sourceId, input.url, canonical, hash, input.title, input.summary, input.author ?? null,
    input.publishedAt, 'link-only', 'pointer', classifyTopic(input.title),
    Math.max(1, Math.round((input.summary?.length ?? 0) / 220) + 1), input.imageUrl ?? null,
  );

  const ftsRow = db.prepare('SELECT rowid FROM articles WHERE article_id = ?').get(articleId) as { rowid: number } | undefined;
  if (ftsRow) {
    db.prepare('INSERT INTO articles_fts (rowid, title, summary) VALUES (?,?,?)').run(ftsRow.rowid, input.title, input.summary ?? '');
  }

  for (const match of matchEntities(db, `${input.title} ${input.summary ?? ''}`)) {
    db.prepare(
      'INSERT OR IGNORE INTO article_entities (article_id, entity_type, entity_id, confidence) VALUES (?,?,?,?)',
    ).run(articleId, match.type, match.id, match.confidence);
  }
  return { inserted: true, articleId };
}

/**
 * Fill missing preview images for one source, limited per run. Only og:image metadata is
 * read; the page body is never stored. Sources without preview_fetch stay link-only.
 */
export async function backfillPreviews(db: Db, sourceId?: string, limit = 20): Promise<number> {
  const rows = db
    .prepare(
      `SELECT a.article_id, a.url FROM articles a JOIN sources s ON s.source_id = a.source_id
       WHERE a.image_url IS NULL AND s.preview_fetch = 1 ${sourceId ? 'AND a.source_id = ?' : ''}
       ORDER BY a.published_at DESC LIMIT ?`,
    )
    .all(...(sourceId ? [sourceId, limit] : [limit])) as Array<{ article_id: string; url: string }>;
  let filled = 0;
  for (const row of rows) {
    const image = await fetchPreviewImage(row.url);
    if (!image) continue;
    db.prepare('UPDATE articles SET image_url = ? WHERE article_id = ?').run(image, row.article_id);
    filled += 1;
  }
  if (filled) log('info', 'sync.previews', { sourceId: sourceId ?? 'all', filled });
  return filled;
}

export async function syncNews(db: Db): Promise<SyncResult> {
  const jobId = startJob(db, 'news', 'p-rss');
  const budgetMs = Number(process.env.WEALTHOS_NEWS_BUDGET_MS ?? 120_000);
  const startedAt = Date.now();
  let previewsLeft = 12;
  const sources = db
    .prepare("SELECT source_id, name, url, kind, enabled, provider_id FROM sources WHERE kind = 'rss' AND enabled = 1")
    .all() as SourceRow[];
  let items = 0;
  const failures: string[] = [];
  for (const source of sources) {
    if (Date.now() - startedAt > budgetMs) {
      failures.push('news budget exhausted');
      break;
    }
    try {
      const xml = await fetchText(source.url, { timeoutMs: 12_000 });
      const feed = parseFeed(xml, source.url);
      let inserted = 0;
      for (const entry of feed.slice(0, 80)) {
        if (!entry.title || !entry.link) continue;
        if (
          insertArticle(db, {
            sourceId: source.source_id,
            title: entry.title,
            url: entry.link,
            summary: entry.summary,
            publishedAt: entry.publishedAt,
            author: entry.author,
            imageUrl: entry.imageUrl,
          }).inserted
        ) {
          inserted += 1;
        }
      }
      items += inserted;
      // Publishers that opt in expose og:image for link previews; official documents do not.
      const sourceRow = db.prepare('SELECT preview_fetch FROM sources WHERE source_id = ?').get(source.source_id) as
        | { preview_fetch: number }
        | undefined;
      if (sourceRow?.preview_fetch && previewsLeft > 0) {
        const spend = Math.min(6, previewsLeft);
        await backfillPreviews(db, source.source_id, spend);
        previewsLeft -= spend;
      }
      touchSource(db, source.source_id, 'ok');
      log('info', 'sync.news.source', { source: source.name, fetched: feed.length, inserted });
    } catch (error) {
      const message = error instanceof ProviderHttpError ? `${error.status} ${error.message}` : (error as Error).message;
      touchSource(db, source.source_id, 'error', message);
      failures.push(`${source.name}: ${message}`);
      log('warn', 'sync.news.fail', { source: source.name, error: message });
    }
  }
  rebuildEvents(db);
  finishJob(db, jobId, failures.length === sources.length ? 'error' : 'ok', items, failures.join('; ').slice(0, 500) || undefined);
  return { kind: 'news', ok: failures.length < sources.length || sources.length === 0, items, error: failures[0] };
}

/** Re-cluster recent articles into stable events (deterministic ids from the seed article). */
export function rebuildEvents(db: Db): number {
  // Events are a derived projection: rebuild them wholesale so an article can never keep
  // membership in two events after a re-cluster (stale event_articles rows).
  db.prepare("DELETE FROM article_entities WHERE entity_type = 'event'").run();
  db.prepare('DELETE FROM event_articles').run();
  db.prepare('DELETE FROM events').run();

  const rows = db
    .prepare(
      `SELECT a.article_id, a.title, a.published_at, s.name AS source FROM articles a JOIN sources s ON s.source_id = a.source_id
       WHERE a.published_at IS NOT NULL AND a.published_at >= datetime('now', '-10 days')
       ORDER BY a.published_at DESC LIMIT 800`,
    )
    .all() as Array<{ article_id: string; title: string; published_at: string; source: string }>;

  const clusters = clusterArticles(
    rows.map((r) => ({ articleId: r.article_id, title: r.title, publishedAt: r.published_at, source: r.source })),
    { threshold: 0.34, windowHours: 72, includeSingletons: true },
  );

  let created = 0;
  for (const cluster of clusters) {
    if (!isMaterial(cluster.title)) continue;
    // Single-source clusters are kept only when the headline is clearly material;
    // everything else waits until a second report corroborates it.
    if (cluster.articleIds.length === 1 && classifyEvent(cluster.title).importance < 3) continue;
    const eventId = `ev-${contentHash(cluster.title, cluster.occurredAt)}`;
    const { type, importance } = classifyEvent(cluster.title);
    const exists = db.prepare('SELECT 1 FROM events WHERE event_id = ?').get(eventId);
    db.prepare(
      `INSERT INTO events (event_id, type, title, occurred_at, importance, summary) VALUES (?,?,?,?,?,?)
       ON CONFLICT(event_id) DO UPDATE SET type = excluded.type, importance = excluded.importance, summary = excluded.summary`,
    ).run(eventId, type, cluster.title, cluster.occurredAt, importance, `${cluster.articleIds.length} reports clustered`);
    for (const articleId of cluster.articleIds) {
      db.prepare('INSERT OR IGNORE INTO event_articles (event_id, article_id) VALUES (?,?)').run(eventId, articleId);
      // The event link is written for every article, including ones with no company match.
      db.prepare('INSERT OR IGNORE INTO article_entities (article_id, entity_type, entity_id, confidence) VALUES (?,?,?,?)').run(
        articleId, 'event', eventId, 1,
      );
    }
    if (!exists) created += 1;
  }
  return created;
}

export async function syncFilings(db: Db, companyIds?: string[]): Promise<SyncResult> {
  const jobId = startJob(db, 'filings', 'p-sec');
  const companies = companyIds?.length
    ? (db.prepare(`SELECT company_id, cik FROM companies WHERE cik IS NOT NULL AND company_id IN (${companyIds.map(() => '?').join(',')})`).all(...companyIds) as Array<{ company_id: string; cik: string }>)
    : (db.prepare('SELECT company_id, cik FROM companies WHERE cik IS NOT NULL').all() as Array<{ company_id: string; cik: string }>);
  let items = 0;
  const failures: string[] = [];
  for (const company of companies) {
    try {
      const { filings } = await fetchFilings(company.cik, 20);
      const stmt = db.prepare(
        `INSERT INTO filings (filing_id, company_id, form_type, accession, filed_at, period, url, description)
         VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(accession) DO NOTHING`,
      );
      for (const f of filings) {
        const res = stmt.run(`fl-${f.accession}`, company.company_id, f.formType, f.accession, f.filedAt, f.period, f.url, f.description);
        if (res.changes > 0) items += 1;
      }
    } catch (error) {
      const message = error instanceof ProviderHttpError ? `${error.status} ${error.message}` : (error as Error).message;
      failures.push(`${company.company_id}: ${message}`);
      log('warn', 'sync.filings.fail', { company: company.company_id, error: message });
    }
  }
  touchSource(db, 's-sec', failures.length === companies.length ? 'error' : 'ok', failures[0]);
  finishJob(db, jobId, failures.length === companies.length && companies.length > 0 ? 'error' : 'ok', items, failures[0]);
  return { kind: 'filings', ok: failures.length < companies.length || companies.length === 0, items, error: failures[0] };
}

export async function syncFacts(db: Db, companyIds?: string[]): Promise<SyncResult> {
  const jobId = startJob(db, 'facts', 'p-sec');
  const companies = companyIds?.length
    ? (db.prepare(`SELECT company_id, cik FROM companies WHERE cik IS NOT NULL AND company_id IN (${companyIds.map(() => '?').join(',')})`).all(...companyIds) as Array<{ company_id: string; cik: string }>)
    : (db.prepare('SELECT company_id, cik FROM companies WHERE cik IS NOT NULL').all() as Array<{ company_id: string; cik: string }>);
  let items = 0;
  const failures: string[] = [];
  for (const company of companies) {
    try {
      const facts = await fetchCoreFacts(company.cik);
      const stmt = db.prepare(
        `INSERT INTO financial_facts (fact_id, company_id, concept, label, unit, value, period_end, period_type, fy, fp, form, accession, filed_at, source_url)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(company_id, concept, period_end, period_type, accession) DO NOTHING`,
      );
      for (const f of facts) {
        const res = stmt.run(
          `fx-${contentHash(`${company.company_id}|${f.concept}|${f.periodEnd}|${f.accession ?? ''}`, f.periodEnd)}`,
          company.company_id, f.concept, f.label, f.unit, f.value, f.periodEnd, f.periodType, f.fy, f.fp, f.form, f.accession, f.filedAt,
          f.accession ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${company.cik}&type=10-K` : null,
        );
        if (res.changes > 0) items += 1;
      }
    } catch (error) {
      const message = error instanceof ProviderHttpError ? `${error.status} ${error.message}` : (error as Error).message;
      failures.push(`${company.company_id}: ${message}`);
      log('warn', 'sync.facts.fail', { company: company.company_id, error: message });
    }
  }
  finishJob(db, jobId, failures.length === companies.length && companies.length > 0 ? 'error' : 'ok', items, failures[0]);
  return { kind: 'facts', ok: failures.length < companies.length || companies.length === 0, items, error: failures[0] };
}

export function saveQuote(db: Db, q: MarketQuote, sourceId = 's-nasdaq'): void {
  const inst = db.prepare('SELECT instrument_id FROM instruments WHERE symbol = ?').get(q.symbol) as { instrument_id: string } | undefined;
  if (!inst) return;
  const latest = db
    .prepare('SELECT price, as_of FROM (SELECT price, ts AS as_of FROM quotes WHERE instrument_id = ? ORDER BY ts DESC LIMIT 1)')
    .get(inst.instrument_id) as { price: number; as_of: string } | undefined;
  if (latest && latest.as_of === q.asOf && latest.price === q.price) return;
  db.prepare(
    `INSERT INTO quotes (instrument_id, ts, price, change, change_pct, prev_close, volume, market_status, delay_minutes, freshness, source_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(inst.instrument_id, q.asOf, q.price, q.change, q.changePct, q.prevClose, q.volume, q.marketStatus, q.delayMinutes, q.freshness, sourceId);
}

export function saveBars(db: Db, symbol: string, bars: MarketBar[], sourceId = 's-nasdaq'): number {
  const inst = db.prepare('SELECT instrument_id FROM instruments WHERE symbol = ?').get(symbol) as { instrument_id: string } | undefined;
  if (!inst) return 0;
  const stmt = db.prepare(
    `INSERT INTO bars (instrument_id, interval, ts, open, high, low, close, volume, source_id) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(instrument_id, interval, ts) DO UPDATE SET close = excluded.close, high = excluded.high, low = excluded.low, volume = excluded.volume`,
  );
  let n = 0;
  for (const b of bars) {
    stmt.run(inst.instrument_id, '1d', b.ts, b.open, b.high, b.low, b.close, b.volume, sourceId);
    n += 1;
  }
  return n;
}

export async function syncQuotes(db: Db, symbols?: string[]): Promise<SyncResult> {
  const jobId = startJob(db, 'quotes', 'p-nasdaq');
  const list = symbols?.length
    ? symbols
    : (db.prepare('SELECT symbol FROM instruments WHERE active = 1 ORDER BY symbol').all() as Array<{ symbol: string }>).map(
        (r) => r.symbol,
      );
  let items = 0;
  const failures: string[] = [];
  const budgetMs = Number(process.env.WEALTHOS_SYNC_BUDGET_MS ?? 120_000);
  const startedAt = Date.now();
  let skipped = 0;
  for (const symbol of list) {
    if (Date.now() - startedAt > budgetMs) {
      skipped += 1;
      continue;
    }
    let saved = false;
    const nasdaq = await fetchNasdaqQuote(symbol);
    if (nasdaq) {
      saveQuote(db, nasdaq, 's-nasdaq');
      saved = true;
    }
    const yahoo = await fetchYahooChart(symbol, '2y', '1d');
    if (!nasdaq && yahoo.quote) {
      saveQuote(db, yahoo.quote, 's-yahoo');
      saved = true;
    }
    let bars = await fetchNasdaqHistory(symbol, 260);
    let barSource = 's-nasdaq';
    if (!bars.length) {
      bars = yahoo.bars;
      barSource = 's-yahoo';
    }
    if (!bars.length) {
      bars = await fetchStooqDaily(symbol);
      barSource = 's-stooq';
    }
    if (bars.length) items += saveBars(db, symbol, bars, barSource);
    if (!saved) failures.push(`${symbol}: no quote source responded`);
    else items += 1;
  }
  if (skipped) log('warn', 'sync.quotes.budget_exhausted', { skipped, budgetMs });
  const alerts = evaluateAlerts(db);
  if (alerts.triggered) log('info', 'alerts.triggered', { count: alerts.triggered });
  touchSource(db, 's-nasdaq', failures.length === list.length ? 'error' : 'ok', failures[0]);
  finishJob(db, jobId, failures.length === list.length && list.length > 0 ? 'error' : 'ok', items, failures[0]);
  return { kind: 'quotes', ok: failures.length < list.length || list.length === 0, items, error: failures[0] };
}

export async function syncMacro(db: Db, seriesIds?: string[]): Promise<SyncResult> {
  const jobId = startJob(db, 'macro', 'p-fred');
  const series = db.prepare('SELECT series_id FROM macro_series').all() as Array<{ series_id: string }>;
  const wanted = seriesIds?.length ? series.filter((s) => seriesIds.includes(s.series_id)) : series;
  let items = 0;
  const failures: string[] = [];
  for (const s of wanted) {
    try {
      const points = await fetchFredSeries(s.series_id);
      const stmt = db.prepare(
        'INSERT INTO macro_observations (series_id, date, value) VALUES (?,?,?) ON CONFLICT(series_id, date) DO UPDATE SET value = excluded.value',
      );
      for (const p of points.slice(-1200)) {
        stmt.run(s.series_id, p.date, p.value);
        items += 1;
      }
    } catch (error) {
      const message = error instanceof ProviderHttpError ? `${error.status} ${error.message}` : (error as Error).message;
      failures.push(`${s.series_id}: ${message}`);
    }
  }
  touchSource(db, 's-fred', failures.length === wanted.length ? 'error' : 'ok', failures[0]);
  finishJob(db, jobId, failures.length === wanted.length && wanted.length > 0 ? 'error' : 'ok', items, failures[0]);
  return { kind: 'macro', ok: failures.length < wanted.length || wanted.length === 0, items, error: failures[0] };
}

let syncInFlight: Promise<SyncResult[]> | null = null;

/** Mark jobs left 'running' by a killed process as failed instead of pretending they run. */
export function markStaleJobs(db: Db, minutes = 10): number {
  const res = db
    .prepare(
      `UPDATE sync_jobs SET status = 'error', finished_at = ?, error_msg = 'interrupted (process exited)'
       WHERE status = 'running' AND datetime(started_at) < datetime('now', ?)`,
    )
    .run(new Date().toISOString(), `-${minutes} minutes`);
  return res.changes;
}

export async function runSync(db: Db, kinds: SyncKind[]): Promise<SyncResult[]> {
  // Single-flight: the scheduler and manual refresh must not stack overlapping syncs.
  if (syncInFlight) {
    return kinds.map((kind) => ({ kind, ok: true, items: 0, error: 'sync already running; request coalesced' }));
  }
  syncInFlight = runSyncInner(db, kinds);
  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}

async function runSyncInner(db: Db, kinds: SyncKind[]): Promise<SyncResult[]> {
  markStaleJobs(db, 5);
  const results: SyncResult[] = [];
  for (const kind of kinds) {
    try {
      if (kind === 'news') results.push(await syncNews(db));
      else if (kind === 'filings') results.push(await syncFilings(db));
      else if (kind === 'facts') results.push(await syncFacts(db));
      else if (kind === 'quotes') results.push(await syncQuotes(db));
      else if (kind === 'macro') results.push(await syncMacro(db));
    } catch (error) {
      log('error', 'sync.crash', { kind, error: (error as Error).message, db: dbPath() });
      results.push({ kind, ok: false, items: 0, error: (error as Error).message });
    }
  }
  return results;
}
