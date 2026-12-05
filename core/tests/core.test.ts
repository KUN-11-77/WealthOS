import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../src/infrastructure/db.ts';
import { insertArticle, markStaleJobs, rebuildEvents, saveQuote, saveBars } from '../src/infrastructure/sync.ts';
import { getDossier, renderMemo } from '../src/services/research.ts';
import { getQuote, getWatchlist, searchAll, getSystemStatus } from '../src/services/market.ts';
import { buildToday, listArticles } from '../src/services/news.ts';
import { exportVault } from '../src/services/knowledge.ts';

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-test-'));
  const db = openDb(join(dir, 'test.sqlite'));
  return { db, dir, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('migrations: apply once, seed reference data, stay idempotent', () => {
  const { db, cleanup } = freshDb();
  try {
    const again = migrate(db);
    assert.deepEqual(again, [], 'second migrate applies nothing');
    const companies = db.prepare('SELECT COUNT(*) AS n FROM companies').get() as { n: number };
    assert.ok(companies.n >= 6);
    const providers = db.prepare('SELECT COUNT(*) AS n FROM providers').get() as { n: number };
    assert.equal(providers.n, 6);
    const sources = db.prepare('SELECT COUNT(*) AS n FROM sources').get() as { n: number };
    assert.equal(sources.n, 28);
  } finally {
    cleanup();
  }
});

test('articles: dedupe by canonical url and content hash, index for search', () => {
  const { db, cleanup } = freshDb();
  try {
    const a = insertArticle(db, {
      sourceId: 's-cnbc', title: 'Apple beats earnings', url: 'https://www.cnbc.com/x?utm_source=rss',
      summary: 'Apple services grew.', publishedAt: '2026-12-04T10:00:00Z',
    });
    assert.equal(a.inserted, true);
    const dup = insertArticle(db, {
      sourceId: 's-cnbc', title: 'Apple beats earnings', url: 'https://cnbc.com/x',
      summary: 'Apple services grew.', publishedAt: '2026-12-04T10:00:00Z',
    });
    assert.equal(dup.inserted, false);
    assert.equal(dup.articleId, a.articleId);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }).n, 1);

    // entity linking from the headline
    const linked = db.prepare('SELECT COUNT(*) AS n FROM article_entities WHERE article_id = ?').get(a.articleId) as { n: number };
    assert.ok(linked.n >= 1, 'Apple should link to a company entity');

    const results = searchAll(db, 'Apple');
    assert.equal(results.articles.length, 1);
    assert.equal(results.companies[0].ticker, 'AAPL');
  } finally {
    cleanup();
  }
});

test('events: material single-source headlines become events, unremarkable ones do not', () => {
  const { db, cleanup } = freshDb();
  try {
    insertArticle(db, { sourceId: 's-cnbc', title: 'Nvidia announces $5 billion share buyback', url: 'https://x.test/1', summary: null, publishedAt: new Date().toISOString() });
    insertArticle(db, { sourceId: 's-cnbc', title: 'A quiet afternoon in the park', url: 'https://x.test/2', summary: null, publishedAt: new Date().toISOString() });
    const created = rebuildEvents(db);
    assert.ok(created >= 1);
    const events = db.prepare('SELECT title, type FROM events').all() as Array<{ title: string; type: string }>;
    assert.ok(events.some((e) => ['mna', 'earnings', 'capital', 'news'].includes(e.type)));
    assert.ok(!events.some((e) => e.title.includes('park')));
  } finally {
    cleanup();
  }
});

test('quotes/bars: latest quote wins, bars upsert without duplicates', () => {
  const { db, cleanup } = freshDb();
  try {
    saveQuote(db, {
      symbol: 'AAPL', price: 100, change: 1, changePct: 1, prevClose: 99, volume: 10,
      asOf: '2026-12-03', marketStatus: 'closed', delayMinutes: 15, freshness: 'delayed', source: 'test',
    });
    saveQuote(db, {
      symbol: 'AAPL', price: 101, change: 2, changePct: 2, prevClose: 99, volume: 11,
      asOf: '2026-12-04', marketStatus: 'closed', delayMinutes: 15, freshness: 'delayed', source: 'test',
    });
    assert.equal(getQuote(db, 'AAPL')?.price, 101);

    saveBars(db, 'AAPL', [{ ts: '2026-12-01T00:00:00.000Z', open: 1, high: 2, low: 1, close: 1.5, volume: 3 }]);
    saveBars(db, 'AAPL', [{ ts: '2026-12-01T00:00:00.000Z', open: 1, high: 2, low: 1, close: 1.7, volume: 4 }]);
    const bars = db.prepare("SELECT COUNT(*) AS n, MAX(close) AS c FROM bars").get() as { n: number; c: number };
    assert.equal(bars.n, 1);
    assert.equal(bars.c, 1.7);

    const watch = getWatchlist(db);
    assert.equal(watch.length, 22);
    assert.ok(watch.every((w) => typeof w.type === 'string'));
  } finally {
    cleanup();
  }
});

test('research: dossier drops retired concepts and memo states missing thesis', () => {
  const { db, cleanup } = freshDb();
  try {
    const stmt = db.prepare(
      `INSERT INTO financial_facts (fact_id, company_id, concept, label, unit, value, period_end, period_type, fy, fp)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    );
    stmt.run('f1', 'co-aapl', 'us-gaap:Revenues', 'Revenues', 'USD', 265e9, '2018-09-29', 'FY', 2018, 'FY');
    stmt.run('f2', 'co-aapl', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenue', 'USD', 478e9, '2026-09-26', 'FY', 2026, 'FY');
    stmt.run('f3', 'co-aapl', 'us-gaap:NetIncomeLoss', 'Net income', 'USD', 132e9, '2026-09-26', 'FY', 2026, 'FY');

    const dossier = getDossier(db, 'AAPL');
    assert.ok(dossier);
    const concepts = dossier!.facts.map((f) => f.concept);
    assert.ok(!concepts.includes('us-gaap:Revenues'), 'retired concept must not be presented as current');
    assert.ok(concepts.includes('us-gaap:NetIncomeLoss'));

    const memo = renderMemo(db, 'pr-aapl');
    assert.ok(memo?.includes('Not yet recorded'), 'memo must state that no thesis exists');
    assert.ok(memo?.includes('Data gaps'));
  } finally {
    cleanup();
  }
});

test('today: editorial digest never invents headlines', () => {
  const { db, cleanup } = freshDb();
  try {
    const empty = buildToday(db);
    assert.equal(empty.headlines.length, 0);
    assert.ok(empty.emptyReason);

    insertArticle(db, { sourceId: 's-cnbc', title: 'Apple raises dividend', url: 'https://x.test/d', summary: null, publishedAt: new Date().toISOString() });
    rebuildEvents(db);
    const digest = buildToday(db);
    assert.ok(digest.headlines.length >= 1);
    assert.equal(digest.emptyReason, null);
    assert.ok(listArticles(db, { hours: 24 }).total >= 1);
  } finally {
    cleanup();
  }
});

test('knowledge: vault export writes a fresh directory each time and rejects relative paths', () => {
  const { db, dir, cleanup } = freshDb();
  try {
    const relative = exportVault(db, { targetDir: 'relative/path' });
    assert.equal(relative.ok, false);
    assert.match(String(relative.error), /absolute/);

    db.prepare("INSERT INTO notes (note_id, title, body_md) VALUES ('n1','测试笔记','正文')").run();
    const first = exportVault(db, { targetDir: dir });
    assert.equal(first.ok, true);
    assert.ok(first.ok && first.files >= 1);
    const second = exportVault(db, { targetDir: dir });
    assert.equal(second.ok, true);
    assert.notEqual(first.ok && first.dir, second.ok && second.dir, 'each export uses a fresh directory');
  } finally {
    cleanup();
  }
});

test('system status reports counts and source health', () => {
  const { db, cleanup } = freshDb();
  try {
    const status = getSystemStatus(db);
    assert.equal(status.version, '1.0.0');
    assert.equal(status.sources.length, 28);
    assert.ok(status.counts.articles === 0);
  } finally {
    cleanup();
  }
});

test('sync: stale running jobs are marked failed after a restart', () => {
  const { db, cleanup } = freshDb();
  try {
    db.prepare("INSERT INTO sync_jobs (job_id, kind, started_at, status) VALUES ('j-old','quotes','2026-01-01T00:00:00.000Z','running')").run();
    db.prepare("INSERT INTO sync_jobs (job_id, kind, started_at, status) VALUES ('j-new','news',?,'running')").run(new Date().toISOString());
    const marked = markStaleJobs(db, 10);
    assert.equal(marked, 1);
    const old = db.prepare("SELECT status FROM sync_jobs WHERE job_id='j-old'").get() as { status: string };
    const fresh = db.prepare("SELECT status FROM sync_jobs WHERE job_id='j-new'").get() as { status: string };
    assert.equal(old.status, 'error');
    assert.equal(fresh.status, 'running');
  } finally {
    cleanup();
  }
});
