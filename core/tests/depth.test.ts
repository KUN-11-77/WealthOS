import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';
import { insertArticle, rebuildEvents, saveQuote, saveBars } from '../src/infrastructure/sync.ts';
import { searchAll, getOverview, getScreener, getQuote, getSectorHeatmap, createAlert, listAlerts, deleteAlert } from '../src/services/market.ts';
import { setArticleSaved, setArticleState, addHighlight, listHighlights, explore, library, independenceOf, setSourceEnabled } from '../src/services/news.ts';
import { audit, listAudit } from '../src/infrastructure/audit.ts';
import { computeDueKinds } from '../src/infrastructure/scheduler.ts';
import { evaluateAlerts } from '../src/infrastructure/alerts.ts';
import { computeDcf, getComps, getStatements, getProject, redTeam } from '../src/services/research.ts';
import { getDailyQuote } from '../src/services/news.ts';

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-depth-'));
  const db = openDb(join(dir, 'test.sqlite'));
  return { db, dir, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function seedArticle(db: ReturnType<typeof freshDb>['db'], title: string, url: string, source = 's-cnbc') {
  return insertArticle(db, { sourceId: source, title, url, summary: `${title} — summary text`, publishedAt: new Date().toISOString() });
}

test('search: FTS5 finds title terms and returns snippets; falls back for punctuation', () => {
  const { db, cleanup } = freshDb();
  try {
    seedArticle(db, 'Apple beats earnings estimates as services grow', 'https://x.test/1');
    seedArticle(db, 'Oil prices fall on demand worries', 'https://x.test/2');
    const result = searchAll(db, 'earnings');
    assert.equal(result.articles.length, 1);
    assert.match(result.articles[0].snippet ?? '', /earnings/i);

    const punct = searchAll(db, '!!!');
    assert.ok(Array.isArray(punct.articles));
  } finally {
    cleanup();
  }
});

test('search: notes are indexed through triggers', () => {
  const { db, cleanup } = freshDb();
  try {
    db.prepare("INSERT INTO notes (note_id, title, body_md) VALUES ('n1','服务毛利观察','服务毛利率能否维持')").run();
    const byTitle = searchAll(db, '服务毛利');
    assert.equal(byTitle.notes.length, 1);
    db.prepare("UPDATE notes SET body_md = '新增：监管压力' WHERE note_id = 'n1'").run();
    assert.equal(searchAll(db, '监管压力').notes.length, 1);
  } finally {
    cleanup();
  }
});

test('dedupe: syndicated headline from another source is not stored twice', () => {
  const { db, cleanup } = freshDb();
  try {
    const a = seedArticle(db, 'Fed holds rates steady as inflation cools', 'https://cnbc.test/a');
    const b = insertArticle(db, {
      sourceId: 's-mw',
      title: 'Fed holds rates steady as inflation cools',
      url: 'https://mw.test/other-url',
      summary: null,
      publishedAt: new Date().toISOString(),
    });
    assert.equal(a.inserted, true);
    assert.equal(b.inserted, false);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }).n, 1);
  } finally {
    cleanup();
  }
});

test('explore: sources carry tier and subscription state; topics aggregate', () => {
  const { db, cleanup } = freshDb();
  try {
    seedArticle(db, 'Nvidia launches new AI chip for data centers', 'https://x.test/chip');
    const data = explore(db);
    assert.ok(data.sources.length >= 5);
    assert.ok(data.sources.every((s) => typeof s.tier === 'number'));
    assert.ok(data.topics.some((t) => t.topic === 'ai-chips'));

    assert.equal(setSourceEnabled(db, 's-mw', false), true);
    const after = explore(db);
    assert.equal(after.sources.find((s) => s.sourceId === 's-mw')?.enabled, false);
    assert.equal(setSourceEnabled(db, 'nope', false), false);
  } finally {
    cleanup();
  }
});

test('library: saved, read history and highlights round-trip', () => {
  const { db, cleanup } = freshDb();
  try {
    const { articleId } = seedArticle(db, 'Apple raises dividend', 'https://x.test/div');
    assert.equal(setArticleSaved(db, articleId, true), true);
    setArticleState(db, articleId, { read: true });
    addHighlight(db, articleId, 'Apple raises dividend');

    const lib = library(db);
    assert.equal(lib.saved.length, 1);
    assert.equal(lib.read.length, 1);
    assert.equal(lib.highlights.length, 1);
    assert.equal(lib.highlights[0].articleTitle, 'Apple raises dividend');
    assert.equal(listHighlights(db, articleId).length, 1);

    setArticleSaved(db, articleId, false);
    assert.equal(library(db).saved.length, 0);
  } finally {
    cleanup();
  }
});

test('event independence: syndicated copies count as one report', () => {
  const reports = [
    { title: 'Apple beats earnings estimates', source: 'CNBC' },
    { title: 'Apple beats earnings estimates', source: 'MarketWatch' },
    { title: 'Apple tops forecasts as iPhone sales recover', source: 'Reuters' },
  ];
  const { sourceCount, independentReports } = independenceOf(reports);
  assert.equal(sourceCount, 3);
  assert.ok(independentReports >= 1 && independentReports < reports.length);
});

test('alerts: trigger once, stay armed afterwards, then delete', () => {
  const { db, cleanup } = freshDb();
  try {
    const created = createAlert(db, { symbol: 'AAPL', direction: 'above', threshold: 100 });
    assert.ok(created);
    saveQuote(db, {
      symbol: 'AAPL', price: 101, change: 1, changePct: 1, prevClose: 100, volume: 1,
      asOf: '2026-12-04', marketStatus: 'closed', delayMinutes: 15, freshness: 'delayed', source: 'test',
    });
    const first = evaluateAlerts(db);
    assert.equal(first.triggered, 1);
    const second = evaluateAlerts(db);
    assert.equal(second.triggered, 0, 'already-triggered alert must not re-fire');

    const rows = listAlerts(db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].lastState, 'triggered');
    assert.equal(rows[0].price, 101);

    assert.equal(deleteAlert(db, created!.alertId), true);
    assert.equal(listAlerts(db).length, 0);
    assert.equal(createAlert(db, { symbol: 'NOPE', direction: 'above', threshold: 1 }), null);
  } finally {
    cleanup();
  }
});

test('overview and screener derive only from stored quotes and bars', () => {
  const { db, cleanup } = freshDb();
  try {
    saveQuote(db, {
      symbol: 'SPY', price: 700, change: -5, changePct: -0.7, prevClose: 705, volume: 1,
      asOf: '2026-12-04', marketStatus: 'closed', delayMinutes: 15, freshness: 'delayed', source: 'test',
    });
    saveBars(db, 'AAPL', [
      { ts: '2026-10-01T00:00:00.000Z', open: 100, high: 101, low: 99, close: 100, volume: 1 },
      { ts: '2026-10-02T00:00:00.000Z', open: 100, high: 111, low: 100, close: 110, volume: 1 },
    ]);
    const overview = getOverview(db);
    assert.equal(overview.indices.length, 3);
    assert.equal(overview.indices.find((i) => i.symbol === 'SPY')?.quote?.price, 700);
    assert.ok(overview.breadth.total >= 0);

    const rows = getScreener(db);
    const aapl = rows.find((r) => r.symbol === 'AAPL');
    assert.ok(aapl);
    assert.equal(aapl!.returns.w1, 10);
  } finally {
    cleanup();
  }
});

test('audit: mutations are recorded with actor and object', () => {
  const { db, cleanup } = freshDb();
  try {
    audit(db, 'test.action', 'thing', 'id-1', { a: 1 });
    const rows = listAudit(db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, 'test.action');
    assert.equal(rows[0].objectId, 'id-1');
    assert.equal(rows[0].actor, 'user');
  } finally {
    cleanup();
  }
});

test('scheduler: due kinds follow per-source refresh intervals', () => {
  const { db, cleanup } = freshDb();
  try {
    // Nothing fetched yet → every enabled pipeline is due.
    const due = computeDueKinds(db);
    assert.ok(due.includes('news'));
    assert.ok(due.includes('quotes'));
    assert.ok(due.includes('macro'));

    db.prepare("UPDATE sources SET last_fetch_at = ?").run(new Date().toISOString());
    const after = computeDueKinds(db);
    assert.ok(!after.includes('news'), 'fresh sources are not due');
    assert.ok(!after.includes('quotes'));
  } finally {
    cleanup();
  }
});

test('events: rebuild is idempotent and prunes orphan events', () => {
  const { db, cleanup } = freshDb();
  try {
    seedArticle(db, 'Nvidia announces $5 billion share buyback', 'https://x.test/bb');
    const first = rebuildEvents(db);
    const idsBefore = (db.prepare('SELECT event_id FROM events ORDER BY event_id').all() as Array<{ event_id: string }>).map((r) => r.event_id);
    const second = rebuildEvents(db);
    const idsAfter = (db.prepare('SELECT event_id FROM events ORDER BY event_id').all() as Array<{ event_id: string }>).map((r) => r.event_id);
    assert.ok(first >= 1);
    assert.deepEqual(idsAfter, idsBefore, 'rebuild must be idempotent (stable event ids)');
    assert.equal(second, first, 'each rebuild recreates the same projection');
    const orphans = db.prepare('SELECT COUNT(*) AS n FROM events WHERE event_id NOT IN (SELECT event_id FROM event_articles)').get() as { n: number };
    assert.equal(orphans.n, 0);
  } finally {
    cleanup();
  }
});

test('statements: periods anchor on balance/net-income facts and exclude legacy tags', () => {
  const { db, cleanup } = freshDb();
  try {
    const insert = db.prepare(
      `INSERT INTO financial_facts (fact_id, company_id, concept, label, unit, value, period_end, period_type, fy, fp)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    );
    insert.run('a1', 'co-aapl', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenue', 'USD', 400e9, '2026-09-26', 'FY', 2026, 'FY');
    insert.run('a2', 'co-aapl', 'us-gaap:Assets', 'Assets', 'USD', 350e9, '2026-09-26', 'FY', 2026, 'FY');
    insert.run('a3', 'co-aapl', 'us-gaap:NetIncomeLoss', 'Net income', 'USD', 100e9, '2026-09-26', 'FY', 2026, 'FY');
    insert.run('b1', 'co-aapl', 'us-gaap:Assets', 'Assets', 'USD', 320e9, '2025-09-27', 'FY', 2025, 'FY');
    insert.run('b2', 'co-aapl', 'us-gaap:Revenues', 'Revenues', 'USD', 265e9, '2018-09-29', 'FY', 2018, 'FY');

    const statements = getStatements(db, 'AAPL', 'FY', 5);
    assert.ok(statements);
    assert.deepEqual(statements!.periods, ['2026-09-26', '2025-09-27']);
    const ratios = statements!.ratios[0];
    assert.equal(ratios.grossMargin, null, 'no gross profit fact → no invented margin');
    assert.equal(ratios.revenue, 400e9);
  } finally {
    cleanup();
  }
});

test('dcf: deterministic, reproducible and honest about bad inputs', () => {
  const base = { baseFcf: 100, growth: 0.08, years: 5, discount: 0.09, terminalGrowth: 0.025, cash: 50, debt: 20, shares: 10 };
  const a = computeDcf(base);
  const b = computeDcf(base);
  assert.deepEqual(a, b);
  assert.equal(a.projections.length, 5);
  assert.ok(a.perShare! > 0);
  // Hand-checkable: year-1 FCF is base * (1+g).
  assert.equal(a.projections[0].fcf, 108);

  const bad = computeDcf({ ...base, discount: 0.01, terminalGrowth: 0.03 });
  assert.ok(bad.warnings.length >= 1, 'discount <= terminal growth must warn');
  const negative = computeDcf({ ...base, baseFcf: -50 });
  assert.ok(negative.warnings.some((w) => w.includes('负')));
});

test('red team: scores evidence coverage and lists missing pieces', () => {
  const { db, cleanup } = freshDb();
  try {
    const project = getProject(db, 'pr-aapl');
    assert.ok(project);
    const report = redTeam(db, 'pr-aapl');
    assert.ok(report);
    assert.ok(report!.score >= 0 && report!.score <= 100);
    assert.ok(report!.checks.some((c) => c.key === 'thesis' && !c.passed));
    assert.ok(report!.nextActions.length > 0);
    assert.equal(redTeam(db, 'missing'), null);
  } finally {
    cleanup();
  }
});

test('events: an article can never belong to two events after a rebuild', () => {
  const { db, cleanup } = freshDb();
  try {
    seedArticle(db, 'Nvidia announces $5 billion share buyback', 'https://x.test/bb1');
    seedArticle(db, 'Nvidia announces $5 billion share buyback plan', 'https://x.test/bb2');
    rebuildEvents(db);
    rebuildEvents(db);
    const dupes = db
      .prepare('SELECT article_id, COUNT(*) AS n FROM event_articles GROUP BY article_id HAVING n > 1')
      .all() as Array<{ article_id: string; n: number }>;
    assert.deepEqual(dupes, [], 'no article may be linked to more than one event');
  } finally {
    cleanup();
  }
});

test('quotes: a stale realtime quote degrades to stale instead of staying realtime', () => {
  const { db, cleanup } = freshDb();
  try {
    saveQuote(db, {
      symbol: 'AAPL', price: 100, change: 1, changePct: 1, prevClose: 99, volume: 1,
      asOf: '2026-01-02T15:00:00.000Z', marketStatus: 'open', delayMinutes: 0, freshness: 'realtime', source: 'test',
    });
    const quote = getQuote(db, 'AAPL');
    assert.equal(quote?.freshness, 'stale');
  } finally {
    cleanup();
  }
});

test('daily quote: deterministic per day, prefers curated short entries', () => {
  const { db, cleanup } = freshDb();
  try {
    const a = getDailyQuote(db, 0);
    const b = getDailyQuote(db, 0);
    assert.ok(a);
    assert.equal(a!.quoteId, b!.quoteId, 'same offset must return the same quote');
    assert.ok(a!.total > 0);
    const different = getDailyQuote(db, 1);
    assert.notEqual(a!.quoteId, different!.quoteId);
    assert.equal(a!.verified, true, 'curated quotes are preferred');
  } finally {
    cleanup();
  }
});

test('comps: target included, multiples only where inputs exist, labelled fallback', () => {
  const { db, cleanup } = freshDb();
  try {
    const comps = getComps(db, 'AAPL', 6);
    assert.ok(comps);
    assert.equal(comps!.peers[0].symbol, 'AAPL');
    assert.ok(comps!.peers[0].isTarget);
    for (const peer of comps!.peers) {
      if (peer.pe !== null) assert.ok(peer.pe > 0);
      if (peer.ps !== null) assert.ok(peer.ps > 0);
    }
    assert.ok(['same-industry', 'large-cap-fallback'].includes(comps!.basis));
    assert.equal(getComps(db, 'NOPE'), null);
  } finally {
    cleanup();
  }
});

test('sector heatmap: carries market caps and stays grouped', () => {
  const { db, cleanup } = freshDb();
  try {
    db.prepare(
      `INSERT INTO financial_facts (fact_id, company_id, concept, label, unit, value, period_end, period_type, fy, fp)
       VALUES ('sh1','co-aapl','us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding','Shares','shares',1000000,'2026-09-26','FY',2026,'FY')`,
    ).run();
    saveQuote(db, {
      symbol: 'AAPL', price: 100, change: 1, changePct: 1, prevClose: 99, volume: 1,
      asOf: '2026-12-04', marketStatus: 'closed', delayMinutes: 15, freshness: 'delayed', source: 'test',
    });
    const map = getSectorHeatmap(db, 'd1');
    assert.ok(map.sectors.length > 0);
    const flat = map.sectors.flatMap((s) => s.members);
    const aapl = flat.find((m) => m.symbol === 'AAPL');
    assert.equal(aapl?.marketCap, 100_000_000);
    assert.ok(flat.every((m) => typeof m.sector === 'string'));
  } finally {
    cleanup();
  }
});
