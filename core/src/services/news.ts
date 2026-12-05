import type { Db } from '../infrastructure/db.ts';
import type { Article, ArticleListItem, TodayDigest } from '../contracts/types.ts';
import { newId } from '../infrastructure/log.ts';
import { clusterArticles } from '../domain/cluster.ts';
import { getCompanyBySymbol, getQuote, getWatchlist } from './market.ts';

export const EVENT_TYPE_LABEL: Record<string, string> = {
  earnings: '财报', mna: '并购', legal: '法律', regulation: '监管',
  product: '产品', personnel: '人事', news: '新闻', macro: '宏观',
};

function nyTime(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [, m, d] = iso.split('-').map(Number);
    return `${m} 月 ${d} 日收盘`;
  }
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  return new Date(ts).toLocaleString('en-US', {
    timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short',
  });
}

type Row = Record<string, unknown>;

function toListItem(db: Db, r: Row): ArticleListItem {
  const event = db
    .prepare("SELECT entity_id FROM article_entities WHERE article_id = ? AND entity_type = 'event' LIMIT 1")
    .get(String(r.article_id)) as { entity_id: string } | undefined;
  return {
    articleId: String(r.article_id),
    title: String(r.title),
    summary: r.summary ? String(r.summary) : null,
    source: String(r.source ?? 'unknown'),
    url: String(r.url),
    publishedAt: r.published_at ? String(r.published_at) : null,
    read: Boolean(r.read_state),
    starred: Boolean(r.starred),
    saved: Boolean(r.saved_at),
    topic: r.topic ? String(r.topic) : null,
    readingMinutes: r.reading_minutes === null || r.reading_minutes === undefined ? null : Number(r.reading_minutes),
    imageUrl: r.image_url ? String(r.image_url) : null,
    eventId: event?.entity_id ?? null,
  };
}

export type ArticleQuery = {
  query?: string;
  sourceIds?: string[];
  hours?: number;
  unreadOnly?: boolean;
  starredOnly?: boolean;
  savedOnly?: boolean;
  topic?: string;
  limit?: number;
  offset?: number;
};

export function listArticles(db: Db, q: ArticleQuery): { items: ArticleListItem[]; total: number } {
  const where: string[] = [];
  const params: Array<string | number> = [];
  if (q.query) {
    where.push('(a.title LIKE ? OR a.summary LIKE ?)');
    params.push(`%${q.query}%`, `%${q.query}%`);
  }
  if (q.sourceIds?.length) {
    where.push(`a.source_id IN (${q.sourceIds.map(() => '?').join(',')})`);
    params.push(...q.sourceIds);
  }
  if (q.hours) {
    where.push("a.published_at >= datetime('now', ?)");
    params.push(`-${q.hours} hours`);
  }
  if (q.unreadOnly) where.push('a.read_state = 0');
  if (q.starredOnly) where.push('a.starred = 1');
  if (q.savedOnly) where.push('a.saved_at IS NOT NULL');
  if (q.topic) where.push('a.topic = ?'), params.push(q.topic);
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(Math.max(q.limit ?? 40, 1), 200);
  const offset = Math.max(q.offset ?? 0, 0);
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM articles a ${clause}`).get(...params) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT a.*, s.name AS source FROM articles a JOIN sources s ON s.source_id = a.source_id
       ${clause} ORDER BY COALESCE(a.published_at, a.fetched_at) DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Row[];
  return { items: rows.map((r) => toListItem(db, r)), total };
}

export function getArticle(db: Db, articleId: string): Article | null {
  const r = db
    .prepare('SELECT a.*, s.name AS source FROM articles a JOIN sources s ON s.source_id = a.source_id WHERE a.article_id = ?')
    .get(articleId) as Row | undefined;
  if (!r) return null;
  const entities = db
    .prepare("SELECT entity_type, entity_id FROM article_entities WHERE article_id = ?")
    .all(articleId) as Array<{ entity_type: string; entity_id: string }>;
  const named = entities.map((e) => {
    let name = e.entity_id;
    if (e.entity_type === 'company') {
      const c = db.prepare('SELECT name FROM companies WHERE company_id = ?').get(e.entity_id) as { name: string } | undefined;
      name = c?.name ?? name;
    } else if (e.entity_type === 'instrument') {
      const i = db.prepare('SELECT symbol FROM instruments WHERE instrument_id = ?').get(e.entity_id) as { symbol: string } | undefined;
      name = i?.symbol ?? name;
    } else if (e.entity_type === 'event') {
      const ev = db.prepare('SELECT title FROM events WHERE event_id = ?').get(e.entity_id) as { title: string } | undefined;
      name = ev?.title ?? name;
    }
    return { type: e.entity_type, id: e.entity_id, name };
  });
  return {
    ...toListItem(db, r),
    author: r.author ? String(r.author) : null,
    licenseStatus: String(r.license_status),
    bodyStatus: String(r.body_status),
    entities: named,
  };
}

export function setArticleState(db: Db, articleId: string, patch: { read?: boolean; starred?: boolean }): boolean {
  const current = db.prepare('SELECT read_state, starred FROM articles WHERE article_id = ?').get(articleId) as
    | { read_state: number; starred: number }
    | undefined;
  if (!current) return false;
  const nextRead = patch.read === undefined ? current.read_state : Number(patch.read);
  db.prepare('UPDATE articles SET read_state = ?, starred = ?, read_at = ? WHERE article_id = ?').run(
    nextRead,
    patch.starred === undefined ? current.starred : Number(patch.starred),
    nextRead ? new Date().toISOString() : null,
    articleId,
  );
  return true;
}

export function setArticleSaved(db: Db, articleId: string, saved: boolean): boolean {
  const exists = db.prepare('SELECT 1 FROM articles WHERE article_id = ?').get(articleId);
  if (!exists) return false;
  db.prepare('UPDATE articles SET saved_at = ? WHERE article_id = ?').run(saved ? new Date().toISOString() : null, articleId);
  return true;
}

/** First-visit Explore: registered sources with tier, licence and article counts, plus topics. */
export function explore(db: Db) {
  const sources = db
    .prepare(
      `SELECT s.source_id, s.name, s.kind, s.tier, s.language, s.topics, s.enabled, s.license_note,
              s.last_fetch_at, s.last_status, p.name AS provider,
              (SELECT COUNT(*) FROM articles a WHERE a.source_id = s.source_id) AS article_count
       FROM sources s JOIN providers p ON p.provider_id = s.provider_id
       WHERE s.kind = 'rss' ORDER BY s.tier, s.name`,
    )
    .all() as Array<Record<string, unknown>>;
  const topics = db
    .prepare(
      `SELECT topic, COUNT(*) AS n FROM articles WHERE topic IS NOT NULL GROUP BY topic ORDER BY n DESC`,
    )
    .all() as Array<{ topic: string; n: number }>;
  return {
    sources: sources.map((r) => ({
      sourceId: String(r.source_id),
      name: String(r.name),
      provider: String(r.provider),
      tier: Number(r.tier),
      language: String(r.language),
      topics: String(r.topics ?? ''),
      enabled: Boolean(r.enabled),
      licenseNote: r.license_note ? String(r.license_note) : null,
      lastFetchAt: r.last_fetch_at ? String(r.last_fetch_at) : null,
      lastStatus: r.last_status ? String(r.last_status) : null,
      articleCount: Number(r.article_count),
    })),
    topics,
  };
}

export function setSourceEnabled(db: Db, sourceId: string, enabled: boolean): boolean {
  const res = db.prepare('UPDATE sources SET enabled = ? WHERE source_id = ?').run(Number(enabled), sourceId);
  return res.changes > 0;
}

export type Highlight = { highlightId: string; quote: string; comment: string | null; createdAt: string };

export function listHighlights(db: Db, articleId: string): Highlight[] {
  const rows = db
    .prepare('SELECT highlight_id, quote, comment, created_at FROM highlights WHERE article_id = ? ORDER BY created_at DESC')
    .all(articleId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    highlightId: String(r.highlight_id),
    quote: String(r.quote),
    comment: r.comment ? String(r.comment) : null,
    createdAt: String(r.created_at),
  }));
}

export function addHighlight(db: Db, articleId: string, quote: string, comment?: string): Highlight {
  const highlightId = newId('hl');
  db.prepare('INSERT INTO highlights (highlight_id, article_id, quote, comment) VALUES (?,?,?,?)').run(
    highlightId, articleId, quote.slice(0, 1000), comment ?? null,
  );
  return { highlightId, quote, comment: comment ?? null, createdAt: new Date().toISOString() };
}

export function listEvents(db: Db, hours = 168, limit = 30) {
  const rows = db
    .prepare(
      `SELECT e.event_id, e.type, e.title, e.occurred_at, e.importance, e.summary,
              (SELECT COUNT(*) FROM event_articles ea WHERE ea.event_id = e.event_id) AS article_count,
              (SELECT ea.article_id FROM event_articles ea WHERE ea.event_id = e.event_id LIMIT 1) AS lead_article_id
       FROM events e
       WHERE e.occurred_at >= datetime('now', ?)
       ORDER BY e.importance DESC, e.occurred_at DESC LIMIT ?`,
    )
    .all(`-${hours} hours`, limit) as Row[];
  return rows.map((r) => ({
    eventId: String(r.event_id),
    type: String(r.type),
    title: String(r.title),
    occurredAt: String(r.occurred_at),
    importance: Number(r.importance),
    summary: r.summary ? String(r.summary) : null,
    articleCount: Number(r.article_count),
    leadArticleId: r.lead_article_id ? String(r.lead_article_id) : null,
  }));
}

/** Syndication-aware independence: 5 copies of one wire story are 1 independent report. */
export function independenceOf(articles: Array<{ title: string; source: string }>): { sourceCount: number; independentReports: number } {
  const sourceCount = new Set(articles.map((a) => a.source)).size;
  const clusters = clusterArticles(
    articles.map((a, i) => ({ articleId: String(i), title: a.title, publishedAt: null, source: a.source })),
    { threshold: 0.5, windowHours: 24 * 30, includeSingletons: true },
  );
  // Independent reports can never exceed the number of distinct outlets.
  return { sourceCount, independentReports: Math.min(clusters.length, sourceCount) };
}

export function getEvent(db: Db, eventId: string) {
  const e = db.prepare('SELECT * FROM events WHERE event_id = ?').get(eventId) as Row | undefined;
  if (!e) return null;
  const rows = db
    .prepare(
      `SELECT a.*, s.name AS source FROM event_articles ea JOIN articles a ON a.article_id = ea.article_id
       JOIN sources s ON s.source_id = a.source_id WHERE ea.event_id = ? ORDER BY a.published_at DESC`,
    )
    .all(eventId) as Row[];
  const items = rows.map((r) => toListItem(db, r));
  return {
    eventId,
    type: String(e.type),
    title: String(e.title),
    occurredAt: String(e.occurred_at),
    importance: Number(e.importance),
    ...independenceOf(items.map((a) => ({ title: a.title, source: a.source }))),
    articles: items,
  };
}

/**
 * Today is an editorial layer over already-organized events — it never invents content.
 * Ranking: importance, then recency, then diversity (max 2 items per event type).
 */
export function buildToday(db: Db): TodayDigest {
  const events = listEvents(db, 72, 40);
  const byType = new Map<string, number>();
  const headlines: Array<ArticleListItem & { reason: string }> = [];

  for (const event of events) {
    const count = byType.get(event.type) ?? 0;
    if (count >= 2) continue;
    if (!event.leadArticleId) continue;
    const article = getArticle(db, event.leadArticleId);
    if (!article) continue;
    byType.set(event.type, count + 1);
    headlines.push({
      ...article,
      reason: `${event.articleCount} 篇报道 · 重要性 ${event.importance}/5 · ${EVENT_TYPE_LABEL[event.type] ?? event.type}`,
    });
    if (headlines.length >= 5) break;
  }

  if (headlines.length < 5) {
    const fillers = listArticles(db, { hours: 72, limit: 8 }).items;
    for (const item of fillers) {
      if (headlines.length >= 5) break;
      if (headlines.some((h) => h.articleId === item.articleId)) continue;
      headlines.push({ ...item, reason: '最近更新 · 未形成多来源事件' });
    }
  }

  const spy = getQuote(db, 'SPY');
  const macro = db.prepare('SELECT series_id, date, value FROM macro_observations ORDER BY date DESC LIMIT 3').all() as Row[];
  const macroNote = spy
    ? `SPY ${spy.price.toFixed(2)}（${spy.changePct === null ? '—' : `${spy.changePct > 0 ? '+' : ''}${spy.changePct.toFixed(2)}%`}，${spy.freshness === 'delayed' ? '延迟 15 分钟' : spy.freshness}，${nyTime(spy.asOf)}）`
    : '尚无行情数据：运行一次行情同步后显示。';

  const focus = getWatchlist(db)
    .slice(0, 4)
    .map((w) => ({ company: w.company, quote: w.quote }))
    .filter((x): x is { company: NonNullable<typeof x.company>; quote: typeof x.quote } => x.company !== null);

  return {
    generatedAt: new Date().toISOString(),
    marketNote: `${macroNote}${macro.length ? ` · 宏观 ${macro.length} 条序列已更新` : ''}`,
    headlines: headlines.slice(0, 5),
    events: events.slice(0, 5).map((e) => ({
      eventId: e.eventId,
      title: e.title,
      type: e.type,
      occurredAt: e.occurredAt,
      importance: e.importance,
      articleCount: e.articleCount,
    })),
    companyFocus: focus,
    emptyReason: headlines.length === 0 ? '没有可核验的最新内容：先运行新闻同步，或等待下一次抓取。' : null,
  };
}

export function companyArticles(db: Db, companyId: string, limit = 8): ArticleListItem[] {
  const rows = db
    .prepare(
      `SELECT a.*, s.name AS source FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
       JOIN sources s ON s.source_id = a.source_id
       WHERE ae.entity_type = 'company' AND ae.entity_id = ? ORDER BY a.published_at DESC LIMIT ?`,
    )
    .all(companyId, limit) as Row[];
  return rows.map((r) => toListItem(db, r));
}

export function library(db: Db) {
  const saved = db
    .prepare(
      `SELECT a.*, s.name AS source FROM articles a JOIN sources s ON s.source_id = a.source_id
       WHERE a.saved_at IS NOT NULL ORDER BY a.saved_at DESC LIMIT 100`,
    )
    .all() as Row[];
  const read = db
    .prepare(
      `SELECT a.*, s.name AS source FROM articles a JOIN sources s ON s.source_id = a.source_id
       WHERE a.read_state = 1 ORDER BY COALESCE(a.read_at, a.published_at) DESC LIMIT 100`,
    )
    .all() as Row[];
  const highlights = db
    .prepare(
      `SELECT h.highlight_id, h.quote, h.comment, h.created_at, a.title, a.article_id
       FROM highlights h JOIN articles a ON a.article_id = h.article_id
       ORDER BY h.created_at DESC LIMIT 100`,
    )
    .all() as Array<Record<string, unknown>>;
  return {
    saved: saved.map((r) => toListItem(db, r)),
    read: read.map((r) => toListItem(db, r)),
    highlights: highlights.map((h) => ({
      highlightId: String(h.highlight_id),
      quote: String(h.quote),
      comment: h.comment ? String(h.comment) : null,
      createdAt: String(h.created_at),
      articleId: String(h.article_id),
      articleTitle: String(h.title),
    })),
  };
}

export function resolveCompany(db: Db, symbolOrId: string) {
  const bySymbol = getCompanyBySymbol(db, symbolOrId.toUpperCase());
  if (bySymbol) return bySymbol;
  const direct = db.prepare('SELECT company_id FROM companies WHERE company_id = ?').get(symbolOrId) as { company_id: string } | undefined;
  if (direct) {
    const row = db.prepare('SELECT * FROM companies WHERE company_id = ?').get(direct.company_id) as Row;
    return { companyId: String(row.company_id), cik: row.cik ? String(row.cik) : null, name: String(row.name), ticker: row.ticker ? String(row.ticker) : null, exchange: row.exchange ? String(row.exchange) : null, industry: row.industry ? String(row.industry) : null };
  }
  return null;
}

export type DailyQuote = {
  quoteId: string;
  textZh: string;
  textEn: string | null;
  author: string;
  source: string | null;
  year: number | null;
  tags: string[];
  note: string | null;
  verified: boolean;
  index: number;
  total: number;
};

/** Deterministic "quote of the day": same date → same quote, across restarts. */
export function getDailyQuote(db: Db, offset = 0): DailyQuote | null {
  // Prefer verified (curated) quotes; fall back to the full library only if none exist.
  // Prefer curated, short-enough quotes for the hero; fall back progressively.
  const filters = [
    'WHERE verified = 1 AND length(text_zh) BETWEEN 18 AND 90',
    'WHERE verified = 1 AND length(text_zh) <= 140',
    'WHERE verified = 1',
    '',
  ];
  let where = '';
  let total = 0;
  for (const candidate of filters) {
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM quotes_library ${candidate}`).get() as { n: number }).n;
    if (n > 0) {
      where = candidate;
      total = n;
      break;
    }
  }
  if (!total) return null;
  const dayNumber = Math.floor(Date.now() / 86_400_000);
  const index = (((dayNumber + offset) % total) + total) % total;
  const row = db
    .prepare(
      `SELECT quote_id, text_zh, text_en, author, source, year, tags_json, note, verified
       FROM quotes_library ${where} ORDER BY quote_id LIMIT 1 OFFSET ?`,
    )
    .get(index) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    quoteId: String(row.quote_id),
    textZh: String(row.text_zh),
    textEn: row.text_en ? String(row.text_en) : null,
    author: String(row.author),
    source: row.source ? String(row.source) : null,
    year: row.year === null ? null : Number(row.year),
    tags: JSON.parse(String(row.tags_json ?? '[]')) as string[],
    note: row.note ? String(row.note) : null,
    verified: Boolean(row.verified),
    index: index + 1,
    total,
  };
}
