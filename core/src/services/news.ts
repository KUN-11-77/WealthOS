import type { Db } from '../infrastructure/db.ts';
import type { Article, ArticleListItem, TodayDigest } from '../contracts/types.ts';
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
    eventId: event?.entity_id ?? null,
  };
}

export type ArticleQuery = {
  query?: string;
  sourceIds?: string[];
  hours?: number;
  unreadOnly?: boolean;
  starredOnly?: boolean;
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
  db.prepare('UPDATE articles SET read_state = ?, starred = ? WHERE article_id = ?').run(
    patch.read === undefined ? current.read_state : Number(patch.read),
    patch.starred === undefined ? current.starred : Number(patch.starred),
    articleId,
  );
  return true;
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

export function getEvent(db: Db, eventId: string) {
  const e = db.prepare('SELECT * FROM events WHERE event_id = ?').get(eventId) as Row | undefined;
  if (!e) return null;
  const rows = db
    .prepare(
      `SELECT a.*, s.name AS source FROM event_articles ea JOIN articles a ON a.article_id = ea.article_id
       JOIN sources s ON s.source_id = a.source_id WHERE ea.event_id = ? ORDER BY a.published_at DESC`,
    )
    .all(eventId) as Row[];
  return {
    eventId,
    type: String(e.type),
    title: String(e.title),
    occurredAt: String(e.occurred_at),
    importance: Number(e.importance),
    articles: rows.map((r) => toListItem(db, r)),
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
