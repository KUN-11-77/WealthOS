import type { Db } from '../infrastructure/db.ts';
import { newId, nowIso } from '../infrastructure/log.ts';
import { getBars, getQuote } from './market.ts';
import { resolveCompany } from './news.ts';

export type CaseStatus = 'open' | 'testing' | 'concluded' | 'archived';
export type Stance = 'support' | 'counter' | 'context';

export function listCases(db: Db) {
  const rows = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM case_evidence e WHERE e.case_id = c.case_id) AS evidence_count,
        (SELECT COUNT(*) FROM case_conclusions k WHERE k.case_id = c.case_id) AS conclusion_count,
        (SELECT MAX(version) FROM case_conclusions k WHERE k.case_id = c.case_id) AS latest_version
       FROM research_cases c ORDER BY c.updated_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    caseId: String(r.case_id),
    symbol: r.symbol ? String(r.symbol) : null,
    scope: String(r.scope),
    question: String(r.question),
    status: String(r.status),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    evidenceCount: Number(r.evidence_count),
    conclusionCount: Number(r.conclusion_count),
    latestVersion: r.latest_version === null ? null : Number(r.latest_version),
  }));
}

export function createCase(db: Db, input: { question: string; symbol?: string; scope?: string }) {
  const symbol = input.symbol ? input.symbol.toUpperCase() : null;
  const company = symbol ? resolveCompany(db, symbol) : null;
  const caseId = newId('case');
  db.prepare('INSERT INTO research_cases (case_id, symbol, scope, question) VALUES (?,?,?,?)').run(
    caseId,
    company?.ticker ?? symbol,
    input.scope ?? 'company',
    input.question,
  );
  return { caseId, symbol: company?.ticker ?? symbol };
}

export function addHypothesis(db: Db, caseId: string, input: { statement: string; mechanism?: string; invalidation?: string; confidence?: number }) {
  const exists = db.prepare('SELECT 1 FROM research_cases WHERE case_id = ?').get(caseId);
  if (!exists) return null;
  const id = newId('hyp');
  db.prepare('INSERT INTO case_hypotheses (hypothesis_id, case_id, statement, mechanism, invalidation, confidence) VALUES (?,?,?,?,?,?)').run(
    id, caseId, input.statement, input.mechanism ?? null, input.invalidation ?? null, Math.min(5, Math.max(1, input.confidence ?? 3)),
  );
  db.prepare('UPDATE research_cases SET updated_at = ? WHERE case_id = ?').run(nowIso(), caseId);
  return { hypothesisId: id };
}

export function addCaseEvidence(db: Db, caseId: string, input: { kind: string; label: string; stance: Stance; refId?: string; url?: string; excerpt?: string; hypothesisId?: string }) {
  const exists = db.prepare('SELECT 1 FROM research_cases WHERE case_id = ?').get(caseId);
  if (!exists) return null;
  const id = newId('cev');
  db.prepare(
    'INSERT INTO case_evidence (evidence_id, case_id, hypothesis_id, kind, ref_id, label, url, stance, excerpt) VALUES (?,?,?,?,?,?,?,?,?)',
  ).run(id, caseId, input.hypothesisId ?? null, input.kind, input.refId ?? null, input.label, input.url ?? null, input.stance, input.excerpt ?? null);
  db.prepare('UPDATE research_cases SET updated_at = ? WHERE case_id = ?').run(nowIso(), caseId);
  return { evidenceId: id };
}

export function concludeCase(db: Db, caseId: string, input: { statement: string; confidence: number; nextChecks?: string }) {
  const exists = db.prepare('SELECT 1 FROM research_cases WHERE case_id = ?').get(caseId);
  if (!exists) return null;
  const last = db.prepare('SELECT MAX(version) AS v FROM case_conclusions WHERE case_id = ?').get(caseId) as { v: number | null };
  const version = (last.v ?? 0) + 1;
  const id = newId('con');
  db.prepare('INSERT INTO case_conclusions (conclusion_id, case_id, version, statement, confidence, next_checks) VALUES (?,?,?,?,?,?)').run(
    id, caseId, version, input.statement, Math.min(5, Math.max(1, input.confidence)), input.nextChecks ?? null,
  );
  db.prepare('UPDATE research_cases SET status = ?, updated_at = ? WHERE case_id = ?').run('concluded', nowIso(), caseId);
  return { conclusionId: id, version };
}

export function reviewCase(db: Db, caseId: string, input: { trigger: string; conclusion: 'hold' | 'revise' | 'invalidate'; notes?: string }) {
  const exists = db.prepare('SELECT 1 FROM research_cases WHERE case_id = ?').get(caseId);
  if (!exists) return null;
  const id = newId('rev');
  db.prepare('INSERT INTO case_reviews (review_id, case_id, trigger, conclusion, notes) VALUES (?,?,?,?,?)').run(
    id, caseId, input.trigger, input.conclusion, input.notes ?? null,
  );
  const status = input.conclusion === 'invalidate' ? 'testing' : input.conclusion === 'hold' ? 'concluded' : 'testing';
  db.prepare('UPDATE research_cases SET status = ?, updated_at = ? WHERE case_id = ?').run(status, nowIso(), caseId);
  return { reviewId: id, status };
}

function marketObservations(db: Db, symbol: string | null) {
  if (!symbol) return null;
  const company = resolveCompany(db, symbol);
  if (!company) return null;
  const bars = getBars(db, symbol, 260);
  const ret = (days: number) => {
    if (bars.length < 2) return null;
    const start = bars[Math.max(0, bars.length - 1 - days)].close;
    const end = bars[bars.length - 1].close;
    return start ? Number((((end - start) / start) * 100).toFixed(2)) : null;
  };
  const quote = getQuote(db, symbol);
  const articles7d = (db
    .prepare(
      `SELECT COUNT(*) AS n FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
       WHERE ae.entity_type = 'company' AND ae.entity_id = ? AND a.published_at >= datetime('now','-7 days')`,
    )
    .get(company.companyId) as { n: number }).n;
  const events = db
    .prepare(
      `SELECT COUNT(*) AS n FROM events e WHERE e.event_id IN (
        SELECT ae.entity_id FROM article_entities ae WHERE ae.entity_type='event'
          AND ae.article_id IN (SELECT article_id FROM article_entities WHERE entity_type='company' AND entity_id = ?)
      ) AND e.occurred_at >= datetime('now','-30 days')`,
    )
    .get(company.companyId) as { n: number };
  return { symbol, price: quote?.price ?? null, returns: { d5: ret(5), d20: ret(20), d60: ret(60) }, articles7d, events30d: events.n };
}

export type EvidenceSuggestion = {
  kind: string;
  label: string;
  url: string | null;
  refId: string | null;
  reason: string;
};

/**
 * Deterministic evidence suggestions for a case: related articles, filings, market
 * observations and peer moves. Suggestions are never auto-attached and carry no stance —
 * the researcher decides support/counter/context.
 */
export function suggestEvidence(db: Db, caseId: string): { items: EvidenceSuggestion[] } | null {
  const row = db.prepare('SELECT * FROM research_cases WHERE case_id = ?').get(caseId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const symbol = row.symbol ? String(row.symbol) : null;
  if (!symbol) return { items: [] };
  const company = resolveCompany(db, symbol);
  if (!company) return { items: [] };

  const existing = new Set(
    (db.prepare('SELECT kind, ref_id, url, label FROM case_evidence WHERE case_id = ?').all(caseId) as Array<Record<string, unknown>>).map(
      (e) => `${e.kind}|${e.ref_id ?? ''}|${e.url ?? ''}|${e.label}`,
    ),
  );
  const items: EvidenceSuggestion[] = [];
  const push = (item: EvidenceSuggestion) => {
    if (existing.has(`${item.kind}|${item.refId ?? ''}|${item.url ?? ''}|${item.label}`)) return;
    items.push(item);
  };

  const articles = db
    .prepare(
      `SELECT a.article_id, a.title, a.url, a.published_at, s.name AS source
       FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
       JOIN sources s ON s.source_id = a.source_id
       WHERE ae.entity_type = 'company' AND ae.entity_id = ? AND a.published_at >= datetime('now','-45 days')
       ORDER BY a.published_at DESC LIMIT 6`,
    )
    .all(company.companyId) as Array<Record<string, unknown>>;
  for (const a of articles) {
    push({ kind: 'article', label: `${String(a.source)} · ${String(a.title).slice(0, 70)}`, url: String(a.url), refId: String(a.article_id), reason: `近 45 日提到 ${company.name}` });
  }

  const filings = db
    .prepare('SELECT filing_id, form_type, filed_at, url FROM filings WHERE company_id = ? ORDER BY filed_at DESC LIMIT 3')
    .all(company.companyId) as Array<Record<string, unknown>>;
  for (const f of filings) {
    push({ kind: 'filing', label: `${String(f.form_type)} · ${String(f.filed_at)}`, url: String(f.url), refId: String(f.filing_id), reason: '最近监管申报' });
  }

  const obs = marketObservations(db, symbol);
  if (obs) {
    push({
      kind: 'market',
      label: `${symbol} 5 日 ${obs.returns.d5 ?? '—'}% · 20 日 ${obs.returns.d20 ?? '—'}% · 近 7 日 ${obs.articles7d} 篇报道`,
      url: null,
      refId: null,
      reason: '行情与新闻密度观察',
    });
  }

  return { items: items.slice(0, 8) };
}

export function getCase(db: Db, caseId: string) {
  const row = db.prepare('SELECT * FROM research_cases WHERE case_id = ?').get(caseId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const hypotheses = db.prepare('SELECT * FROM case_hypotheses WHERE case_id = ? ORDER BY created_at').all(caseId) as Array<Record<string, unknown>>;
  const evidence = db.prepare('SELECT * FROM case_evidence WHERE case_id = ? ORDER BY added_at DESC').all(caseId) as Array<Record<string, unknown>>;
  const conclusions = db.prepare('SELECT * FROM case_conclusions WHERE case_id = ? ORDER BY version DESC').all(caseId) as Array<Record<string, unknown>>;
  const reviews = db.prepare('SELECT * FROM case_reviews WHERE case_id = ? ORDER BY created_at DESC').all(caseId) as Array<Record<string, unknown>>;

  const grouped = { support: 0, counter: 0, context: 0 };
  for (const e of evidence) grouped[String(e.stance) as Stance] += 1;
  const hasConclusion = conclusions.length > 0;
  const hasCounter = grouped.counter > 0;
  const hasInvalidation = hypotheses.some((h) => Boolean(h.invalidation));
  const checks = [
    { key: 'question', label: '研究问题明确', passed: String(row.question).length >= 8 },
    { key: 'hypothesis', label: '至少一个可证伪假设', passed: hypotheses.length > 0 },
    { key: 'invalidation', label: '定义了失效条件', passed: hasInvalidation },
    { key: 'support', label: '至少 2 条支持证据', passed: grouped.support >= 2 },
    { key: 'counter', label: '至少 1 条反证', passed: hasCounter },
    { key: 'conclusion', label: '形成了结论', passed: hasConclusion },
  ];

  return {
    caseId,
    symbol: row.symbol ? String(row.symbol) : null,
    scope: String(row.scope),
    question: String(row.question),
    status: String(row.status),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    hypotheses: hypotheses.map((h) => ({
      hypothesisId: String(h.hypothesis_id),
      statement: String(h.statement),
      mechanism: h.mechanism ? String(h.mechanism) : null,
      invalidation: h.invalidation ? String(h.invalidation) : null,
      confidence: Number(h.confidence),
    })),
    evidence: evidence.map((e) => ({
      evidenceId: String(e.evidence_id),
      hypothesisId: e.hypothesis_id ? String(e.hypothesis_id) : null,
      kind: String(e.kind),
      label: String(e.label),
      url: e.url ? String(e.url) : null,
      stance: String(e.stance) as Stance,
      excerpt: e.excerpt ? String(e.excerpt) : null,
      addedAt: String(e.added_at),
    })),
    evidenceCounts: grouped,
    observations: marketObservations(db, row.symbol ? String(row.symbol) : null),
    conclusions: conclusions.map((c) => ({
      conclusionId: String(c.conclusion_id),
      version: Number(c.version),
      statement: String(c.statement),
      confidence: Number(c.confidence),
      nextChecks: c.next_checks ? String(c.next_checks) : null,
      createdAt: String(c.created_at),
    })),
    reviews: reviews.map((r) => ({
      reviewId: String(r.review_id),
      trigger: String(r.trigger),
      conclusion: String(r.conclusion),
      notes: r.notes ? String(r.notes) : null,
      createdAt: String(r.created_at),
    })),
    checks,
    score: Math.round((checks.filter((c) => c.passed).length / checks.length) * 100),
  };
}

export type TriageItem = {
  caseId: string;
  question: string;
  symbol: string | null;
  status: string;
  reasons: string[];
  newFilings: number;
  newArticles: number;
  earningsEvents: number;
  priceMovePct: number | null;
  updatedAt: string;
};

/**
 * Event-driven review triage: a concluded case becomes "due" when new filings,
 * earnings events, related articles or a material price move appear after it was last
 * touched. Reasons are explicit so the researcher can judge relevance.
 */
export function triageCases(db: Db): { items: TriageItem[] } {
  const cases = db
    .prepare("SELECT * FROM research_cases WHERE status IN ('concluded','testing') ORDER BY updated_at")
    .all() as Array<Record<string, unknown>>;

  const items: TriageItem[] = [];
  for (const row of cases) {
    const symbol = row.symbol ? String(row.symbol) : null;
    const since = String(row.updated_at).replace('T', ' ').slice(0, 19);
    const reasons: string[] = [];
    let newFilings = 0;
    let newArticles = 0;
    let earningsEvents = 0;
    let priceMovePct: number | null = null;

    if (symbol) {
      const company = resolveCompany(db, symbol);
      if (company) {
        newFilings = (db
          .prepare('SELECT COUNT(*) AS n FROM filings WHERE company_id = ? AND filed_at > ?')
          .get(company.companyId, since) as { n: number }).n;
        if (newFilings) reasons.push(`${newFilings} 条新申报`);

        newArticles = (db
          .prepare(
            `SELECT COUNT(*) AS n FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
             WHERE ae.entity_type = 'company' AND ae.entity_id = ? AND a.published_at > ?`,
          )
          .get(company.companyId, String(row.updated_at)) as { n: number }).n;
        if (newArticles) reasons.push(`${newArticles} 篇新报道`);

        earningsEvents = (db
          .prepare(
            `SELECT COUNT(*) AS n FROM events e WHERE e.type = 'earnings' AND e.occurred_at > ? AND e.event_id IN (
               SELECT ae.entity_id FROM article_entities ae WHERE ae.entity_type='event'
                 AND ae.article_id IN (SELECT article_id FROM article_entities WHERE entity_type='company' AND entity_id = ?)
             )`,
          )
          .get(String(row.updated_at), company.companyId) as { n: number }).n;
        if (earningsEvents) reasons.push(`${earningsEvents} 个新财报事件`);

        const bars = getBars(db, symbol, 30).filter((b) => Date.parse(b.ts) > Date.parse(String(row.updated_at)));
        if (bars.length >= 2 && bars[0].close) {
          priceMovePct = Number((((bars[bars.length - 1].close - bars[0].close) / bars[0].close) * 100).toFixed(2));
          if (Math.abs(priceMovePct) >= 5) reasons.push(`结论后价格 ${priceMovePct > 0 ? '+' : ''}${priceMovePct}%`);
        }
      }
    }

    if (reasons.length) {
      items.push({
        caseId: String(row.case_id),
        question: String(row.question),
        symbol,
        status: String(row.status),
        reasons,
        newFilings,
        newArticles,
        earningsEvents,
        priceMovePct,
        updatedAt: String(row.updated_at),
      });
    }
  }
  return { items };
}
