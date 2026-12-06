import type { Db } from '../infrastructure/db.ts';
import { runSync, type SyncKind } from '../infrastructure/sync.ts';
import {
  addToWatchlist,
  getBars,
  getMacro,
  getQuote,
  getSystemStatus,
  createAlert,
  deleteAlert,
  getOverview,
  getPipeline,
  getScreener,
  getSectorHeatmap,
  getSectorRotation,
  getWatchlist,
  listAlerts,
  listInstruments,
  removeFromWatchlist,
  searchAll,
} from '../services/market.ts';
import {
  addHighlight,
  buildToday,
  explore,
  getArticle,
  getDailyQuote,
  getEvent,
  library,
  listArticles,
  listEvents,
  listHighlights,
  setArticleSaved,
  setArticleState,
  setSourceEnabled,
} from '../services/news.ts';
import {
  addEvidence,
  computeDcf,
  createProject,
  getComps,
  getDossier,
  getResearchBrief,
  getProject,
  getStatements,
  getValuationDefaults,
  listProjects,
  redTeam,
  renderMemo,
  saveThesis,
} from '../services/research.ts';
import { exportVault, getNote, listNotes, listTags, saveNote } from '../services/knowledge.ts';
import { audit, listAudit } from '../infrastructure/audit.ts';
import { curriculumTree, generateChartLesson, generateLesson, listLessons } from '../services/lesson.ts';
import { getPaper } from '../services/paper.ts';
import { getSyllabus } from '../services/syllabus.ts';
import { generateEdition, listEditions, type Slot } from '../services/edition.ts';
import { getProgress, listProgress, markProgress } from '../services/progress.ts';
import { getWeeklyReview } from '../services/weekly.ts';
import { buildPacket, decidePacket, editorialQueue, editorialStats, savePacket } from '../services/packet.ts';
import { notify } from '../services/notify.ts';
import { getJob, jobStats, listJobs, submitJob } from '../services/jobs.ts';
import { getLesson as getPrimerLesson, listLessons as listPrimerLessons } from './primer.ts';
import { getSignalSample, listSignalSamples } from './signals.ts';
import { exportBusinessVault } from '../services/obsidian.ts';
import { conceptReading } from '../services/reading.ts';
import { copyedit } from '../services/copyedit.ts';
import { buildClaimLedger, claimCoverage, listClaims } from '../services/claims.ts';
import { generateAnalysis, generateBriefing, listBriefings, selectTopics, todayBriefings } from '../services/briefing.ts';
import { addCaseEvidence, addHypothesis, concludeCase, createCase, exportCaseMarkdown, getCase, listCases, listViewpoints, reviewCase, suggestEvidence, triageCases } from '../services/cases.ts';
import { compareEvent, status as intelligenceStatus, summarizeArticle } from '../infrastructure/intelligence.ts';

export class CommandFailure extends Error {
  code: string;
  details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const need = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key];
  if (typeof value !== 'string' || !value.trim()) throw new CommandFailure('VALIDATION', `"${key}" is required`);
  return value.trim();
};

export type Handler = (db: Db, payload: Record<string, unknown>) => Promise<unknown> | unknown;


function withDeadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }).catch(() => { clearTimeout(timer); resolve(fallback); });
  });
}

export const handlers: Record<string, Handler> = {

  'ops.overview': (db) => {
    const stats = jobStats(db);
    const recentJobs = listJobs(db, 10);
    const sync = db.prepare('SELECT kind,status,started_at,finished_at,error_msg AS error FROM sync_jobs ORDER BY started_at DESC LIMIT 10').all();
    const sources = db.prepare(`SELECT COUNT(*) total, SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END) enabled,
      SUM(CASE WHEN enabled=1 AND (last_fetch_at IS NULL OR datetime(last_fetch_at, '+' || refresh_secs || ' seconds') < datetime('now')) THEN 1 ELSE 0 END) stale
      FROM sources`).get() as Record<string, unknown>;
    const pipeline = db.prepare(`SELECT
      (SELECT COUNT(*) FROM research_packets) packets,
      (SELECT COUNT(*) FROM briefings WHERE status='ok') published,
      (SELECT COUNT(*) FROM briefings WHERE status='hidden') hidden,
      (SELECT COUNT(*) FROM pipeline_runs WHERE status='started') running,
      (SELECT COUNT(*) FROM pipeline_runs WHERE status='finished') finished`).get() as Record<string, unknown>;
    const editions = db.prepare('SELECT edition_date,slot,status FROM editions ORDER BY created_at DESC LIMIT 5').all();
    const spend = db.prepare("SELECT value FROM settings WHERE key='ai.spend_usd'").get() as { value?: string } | undefined;
    return { queue: stats, jobs: recentJobs, sync, sources, pipeline, editions, spendUsd: Number(spend?.value ?? 0) };
  },

  'system.status': (db) => getSystemStatus(db),

  'system.pipeline': (db) => getPipeline(db),

  'system.sync': async (db, payload) => {
    const raw = (payload.kinds as string[] | undefined) ?? ['news', 'quotes', 'macro'];
    const allowed: SyncKind[] = ['news', 'filings', 'facts', 'quotes', 'macro'];
    const kinds = raw.filter((k): k is SyncKind => allowed.includes(k as SyncKind));
    if (!kinds.length) throw new CommandFailure('VALIDATION', 'No valid sync kinds requested', { allowed });
    return { results: await runSync(db, kinds) };
  },

  'today.digest': (db) => buildToday(db),

  'kb.search': (db, payload) => {
    const q = need(payload, 'q');
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 10) : 5;
    try {
      const rows = db.prepare(
        `SELECT f.section_id, f.title, s.book_id, s.slug, s.chapter,
                snippet(kb_fts, 2, '…', '…', '…', 14) AS snippet
         FROM kb_fts f JOIN kb_sections s ON s.section_id = f.section_id
         WHERE kb_fts MATCH ? LIMIT ?`,
      ).all(q, limit) as Array<Record<string, unknown>>;
      return { items: rows.map((r) => ({ ...r, url: `https://openstax.org/books/${String(r.book_id)}/pages/${String(r.slug)}` })) };
    } catch {
      const rows = db.prepare(
        `SELECT section_id, book_id, slug, chapter, title, substr(text,1,240) AS snippet
         FROM kb_sections WHERE text LIKE ? LIMIT ?`,
      ).all(`%${q}%`, limit) as Array<Record<string, unknown>>;
      return { items: rows.map((r) => ({ ...r, url: `https://openstax.org/books/${String(r.book_id)}/pages/${String(r.slug)}` })) };
    }
  },

  'kb.books': (db) => ({ items: db.prepare('SELECT book_id,title,license,source_url,module_id,status FROM kb_books ORDER BY title').all() }),

  'kb.coverage': (db) => {
    const rows = db.prepare(
      `SELECT c.concept_id, c.title, c.module_id, c.alias,
              COUNT(DISTINCT s.book_id) AS books, COUNT(s.passage_id) AS passages
       FROM curriculum_concepts c LEFT JOIN kb_concept_sources s ON s.concept_id = c.concept_id
       GROUP BY c.concept_id ORDER BY c.module_id, c.chapter`,
    ).all() as Array<Record<string, unknown>>;
    return {
      items: rows.map((r) => ({
        conceptId: r.concept_id, title: r.title, moduleId: r.module_id, alias: r.alias,
        books: Number(r.books), passages: Number(r.passages),
        thin: Number(r.books) < 2 || Number(r.passages) < 3,
      })),
    };
  },

  'kb.retrieve': (db, payload) => {
    const conceptId = need(payload, 'conceptId');
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 8) : 3;
    const rows = db.prepare(
      `SELECT p.passage_id, p.book_id, p.page_no, p.text, p.hash, b.title AS book,
              b.module_id
       FROM kb_concept_sources s
       JOIN kb_passages p ON p.passage_id = s.passage_id
       JOIN kb_books b ON b.book_id = s.book_id
       WHERE s.concept_id = ? ORDER BY s.score DESC, s.page_no LIMIT ?`,
    ).all(conceptId, limit) as Array<Record<string, unknown>>;
    return { items: rows };
  },

  'kb.pages': (db, payload) => {
    const q = need(payload, 'q');
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 10) : 5;
    const rows = db.prepare(
      `SELECT f.book_id, f.page_no, snippet(kb_pages_fts, 2, '…', '…', '…', 16) AS snippet, b.title
       FROM kb_pages_fts f JOIN kb_books b ON b.book_id = f.book_id
       WHERE kb_pages_fts MATCH ? LIMIT ?`,
    ).all(q, limit) as Array<Record<string, unknown>>;
    return { items: rows };
  },

  'edition.today': (db) => ({ items: listEditions(db) }),

  'edition.generate': async (db, payload) => {
    const slot = String(payload.slot ?? 'morning') as Slot;
    if (!['morning', 'closing', 'weekly'].includes(slot)) throw new CommandFailure('VALIDATION', 'slot must be morning|closing|weekly');
    return generateEdition(db, slot);
  },

  'briefing.pruneLowQuality': (db, payload) => {
    const min = typeof payload.min === 'number' ? payload.min : 80;
    const rows = db.prepare("SELECT briefing_id, title, review_state FROM briefings WHERE status='ok'").all() as Array<{ briefing_id: string; title: string; review_state: string | null }>;
    const hidden: string[] = [];
    for (const r of rows) {
      const floor = r.review_state === 'data-brief' ? Math.min(min, 70) : min;
      if (copyedit(db, r.briefing_id).score < floor) {
        db.prepare("UPDATE briefings SET status='hidden' WHERE briefing_id=?").run(r.briefing_id);
        hidden.push(r.title);
      }
    }
    audit(db, 'briefing.pruneLowQuality', 'briefing', null, { min, hidden: hidden.length });
    return { hidden: hidden.length, min, items: hidden };
  },

  'claims.build': (db, payload) => buildClaimLedger(db, need(payload, 'briefingId')),
  'claims.list': (db, payload) => ({ items: listClaims(db, need(payload, 'briefingId'), typeof payload.limit === 'number' ? payload.limit : 50) }),
  'claims.coverage': (db, payload) => claimCoverage(db, need(payload, 'briefingId')),

  'analysis.copyedit': (db, payload) => copyedit(db, typeof payload.briefingId === 'string' ? payload.briefingId : undefined),

  'kb.reading': (db, payload) => conceptReading(db, need(payload, 'conceptId'), typeof payload.limit === 'number' ? payload.limit : 4),

  'job.submit': (db, payload) => {
    const kind = String(payload.kind ?? 'mover');
    if (!['event', 'mover', 'sector', 'macro'].includes(kind)) throw new CommandFailure('VALIDATION', 'bad kind');
    const result = submitJob(db, 'analysis', { kind, ref: need(payload, 'ref'), title: String(payload.title ?? payload.ref) });
    audit(db, 'job.submit', 'job', result.jobId, { kind, ref: payload.ref });
    return result;
  },

  'job.get': (db, payload) => getJob(db, need(payload, 'jobId')),
  'job.list': (db, payload) => ({ items: listJobs(db, typeof payload.limit === 'number' ? payload.limit : 20) }),

  'editorial.queue': (db, payload) => ({ items: editorialQueue(db, typeof payload.limit === 'number' ? payload.limit : 10) }),
  'editorial.stats': (db) => editorialStats(db),
  'notify.test': () => { notify('The Ledger', '推送通道已连接：早报 07:00、收盘 16:10、周报周日 18:00'); return { ok: true }; },

  'editorial.decide': (db, payload) => {
    const decision = String(payload.decision ?? '');
    if (!['approve', 'reject', 'golden'].includes(decision)) throw new CommandFailure('VALIDATION', 'decision must be approve|reject|golden');
    const result = decidePacket(db, need(payload, 'packetId'), decision as 'approve' | 'reject' | 'golden');
    audit(db, 'editorial.decide', 'packet', payload.packetId, { decision });
    return result;
  },

  'packet.latest': (db) => {
    const row = db.prepare('SELECT * FROM research_packets ORDER BY created_at DESC LIMIT 1').get() as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      packetId: row.packet_id, topicKind: row.topic_kind, topicRef: row.topic_ref, title: row.title,
      facts: JSON.parse(String(row.facts_json)), market: JSON.parse(String(row.market_json)),
      calculations: JSON.parse(String(row.calculations_json)), concepts: JSON.parse(String(row.concepts_json)),
      counter: JSON.parse(String(row.counter_json)), unknowns: JSON.parse(String(row.unknowns_json)),
      sources: JSON.parse(String(row.sources_json)), status: row.status, verdict: row.verdict,
      review: row.review_json ? JSON.parse(String(row.review_json)) : null, createdAt: row.created_at,
    };
  },

  'packet.build': (db, payload) => {
    const topic = { kind: String(payload.kind ?? 'mover') as 'event' | 'mover' | 'sector' | 'macro', ref: need(payload, 'ref'), title: String(payload.title ?? payload.ref) };
    const packet = buildPacket(db, topic);
    savePacket(db, packet);
    return packet;
  },

  'weekly.review': (db) => getWeeklyReview(db),

  'progress.list': (db) => listProgress(db),

  'progress.get': (db, payload) => getProgress(db, need(payload, 'conceptId')),

  'progress.mark': (db, payload) => {
    const status = String(payload.status ?? 'studied');
    if (!['studied', 'mastered'].includes(status)) throw new CommandFailure('VALIDATION', 'status must be studied|mastered');
    const result = markProgress(db, need(payload, 'conceptId'), status as 'studied' | 'mastered');
    audit(db, 'progress.mark', 'concept', payload.conceptId, { status });
    return result;
  },

  'syllabus.today': (db) => getSyllabus(db),

  'paper.today': (db) => getPaper(db),

  'curriculum.tree': (db) => ({ modules: curriculumTree(db) }),

  'lesson.list': (db, payload) => ({ items: listLessons(db, typeof payload.limit === 'number' ? payload.limit : 20) }),

  'lesson.generateChart': async (db, payload) => {
    const result = await generateChartLesson(db, need(payload, 'symbol').toUpperCase());
    audit(db, 'lesson.generateChart', 'lesson', result.lessonId, { status: result.status, symbol: payload.symbol });
    return result;
  },

  'lesson.generate': async (db, payload) => {
    const result = await generateLesson(db, {
      conceptId: typeof payload.conceptId === 'string' ? payload.conceptId : undefined,
      caseId: typeof payload.caseId === 'string' ? payload.caseId : undefined,
    });
    audit(db, 'lesson.generate', 'lesson', result.lessonId, { status: result.status });
    return result;
  },

  'briefing.auditTitles': (db) => {
    const rows = db.prepare("SELECT briefing_id, title FROM briefings WHERE status='ok'").all() as Array<{ briefing_id: string; title: string }>;
    const bad = rows.filter((r) => /新手也能看懂|新手如何|如何理解|一文看懂|一文读懂|机制拆解|深度解析|揭秘|你必须知道|彻底搞懂/.test(r.title));
    return { items: bad };
  },

  'briefing.hide': (db, payload) => {
    const id = need(payload, 'briefingId');
    db.prepare("UPDATE briefings SET status='hidden' WHERE briefing_id=?").run(id);
    audit(db, 'briefing.hide', 'briefing', id, { reason: payload.reason ?? null });
    return { briefingId: id, status: 'hidden' };
  },

  'analysis.generateTopic': async (db, payload) => {
    const kind = String(payload.kind ?? 'mover');
    if (!['event', 'mover', 'sector', 'macro'].includes(kind)) throw new CommandFailure('VALIDATION', 'bad kind');
    const ref = need(payload, 'ref');
    const result = await withDeadline(generateAnalysis(db, { kind: kind as 'event' | 'mover' | 'sector' | 'macro', ref, title: String(payload.title ?? ref) }), 180_000, { status: 'timeout', briefingId: null, message: '模型超时（>180s）' });
    audit(db, 'analysis.generateTopic', 'briefing', result.briefingId, { kind, ref, status: result.status });
    return result;
  },

  'analysis.batch': async (db, payload) => {
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 5) : 3;
    const today = new Date().toISOString().slice(0, 10);
    const done = new Set((db.prepare("SELECT topic_ref FROM briefings WHERE created_at LIKE ? AND topic_ref IS NOT NULL").all(`${today}%`) as Array<{ topic_ref: string }>).map((r) => r.topic_ref));
    const movers = db.prepare(
      `SELECT i.symbol, q.change_pct FROM quotes q JOIN instruments i ON i.instrument_id = q.instrument_id
       WHERE q.change_pct IS NOT NULL ORDER BY ABS(q.change_pct) DESC LIMIT 12`,
    ).all() as Array<{ symbol: string; change_pct: number }>;
    const picked = movers.filter((m) => !done.has(m.symbol)).slice(0, limit);
    const results = [];
    for (const m of picked) {
      const r = await withDeadline(generateAnalysis(db, { kind: 'mover', ref: m.symbol, title: `${m.symbol} 当日 ${m.change_pct.toFixed(2)}%` }), 180_000, { status: 'timeout', briefingId: null, message: '模型超时（>180s）' });
      results.push({ symbol: m.symbol, ...r });
    }
    return { results };
  },

  'analysis.generate': async (db, payload) => {
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 2) : 1;
    const results = [];
    for (const topic of selectTopics(db, limit)) results.push({ topic: topic.title, ...(await generateAnalysis(db, topic)) });
    audit(db, 'analysis.generate', 'briefing', null, { count: results.length });
    return { results };
  },

  'quality.report': (db) => {
    const rows = db.prepare("SELECT briefing_id,title,quality_score,checks_json,created_at FROM briefings WHERE prompt_id='news.analysis' ORDER BY created_at DESC LIMIT 20").all() as Array<Record<string, unknown>>;
    const scores = rows.map((r) => Number(r.quality_score ?? 0)).filter((n) => n > 0);
    const items = rows.map((r) => ({
      briefingId: r.briefing_id, title: r.title,
      score: r.quality_score === null ? null : Number(r.quality_score),
      failed: r.checks_json ? (JSON.parse(String(r.checks_json)) as Array<{ key: string; label: string; passed: boolean }>).filter((c) => !c.passed) : [],
      createdAt: r.created_at,
    }));
    return { items, avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null, count: rows.length };
  },

  'briefing.today': (db) => ({ items: todayBriefings(db) }),


  'academy.paths': (db) => {
    const PATHS = [
      { id: 'economy', title: 'Understanding the Economy', subtitle: '经济如何运行', goal: '理解增长、通胀、利率、货币政策与经济周期', modules: ['m-macro'], cases: ['case-stagflation', 'case-dotcom'], lessons: ['rates-and-bond-prices', 'rates-and-equity-values'] },
      { id: 'finance', title: 'Accounting & Corporate Finance', subtitle: '企业如何创造价值', goal: '读懂三张表、现金流、资本结构与资本成本', modules: ['m-accounting', 'm-finance'], cases: ['case-apple97', 'case-vw'], lessons: ['cash-vs-profit', 'growth-and-working-capital', 'capex-and-depreciation', 'rates-and-equity-values', 'pe-multiples', 'leverage'] },
      { id: 'markets', title: 'Financial Markets & Investments', subtitle: '市场如何定价', goal: '理解股票、债券、衍生品、风险与流动性', modules: ['m-valuation', 'm-markets'], cases: ['case-svb', 'case-gme', 'case-wti', 'case-ldi'], lessons: ['rates-and-bond-prices', 'rates-and-equity-values', 'pe-multiples', 'negative-oil'] },
      { id: 'business', title: 'Business Models & Industry', subtitle: '商业模式与产业', goal: '理解规模经济、网络效应、定价与供应链', modules: ['m-strategy', 'm-marketing', 'm-ops', 'm-tech'], cases: ['case-netflix', 'case-coke', 'case-wti'], lessons: ['brand-moat'] },
      { id: 'strategy', title: 'Business Strategy & Governance', subtitle: '战略与治理', goal: '理解竞争优势、品牌、组织与合规风险', modules: ['m-strategy', 'm-marketing'], cases: ['case-coke', 'case-netflix', 'case-vw'], lessons: ['brand-moat'] },
      { id: 'crises', title: 'Financial Crises & Business History', subtitle: '危机与商业史', goal: '通过历史理解杠杆、泡沫、挤兑与政策反应', modules: ['m-history', 'm-macro', 'm-markets'], cases: ['case-lehman', 'case-svb', 'case-ldi', 'case-dotcom', 'case-gme', 'case-stagflation'], lessons: ['leverage', 'liquidity-vs-solvency', 'negative-oil'] },
    ];
    const paths = PATHS.map((p) => {
      const concepts = db.prepare(`SELECT concept_id,title,module_id,level,chapter FROM curriculum_concepts WHERE module_id IN (${p.modules.map(() => '?').join(',')}) ORDER BY level,chapter,title`).all(...p.modules) as Array<{ concept_id: string; title: string; module_id: string }>;
      const cases = p.cases.length
        ? db.prepare(`SELECT case_id,title,year FROM case_studies WHERE case_id IN (${p.cases.map(() => '?').join(',')}) ORDER BY year`).all(...p.cases) as Array<{ case_id: string; title: string; year: number }>
        : [];
      const allLessons = new Map(listPrimerLessons().map((l) => [l.id, l]));
      const lessons = (p.lessons ?? []).map((id) => allLessons.get(id)).filter(Boolean);
      return { ...p, concepts, cases, lessons, conceptCount: concepts.length, caseCount: cases.length, lessonCount: lessons.length };
    });
    return { paths };
  },

  'academy.concept': (db, payload) => {
    const id = need(payload, 'conceptId');
    const concept = db.prepare('SELECT concept_id,title,plain,textbook,textbook_url,chapter,level,objectives_json,terms_json,pitfalls_json,formula FROM curriculum_concepts WHERE concept_id=?').get(id) as Record<string, unknown> | undefined;
    if (!concept) throw new CommandFailure('NOT_FOUND', 'concept not found');
    const cases = db.prepare("SELECT case_id,title,year,summary FROM case_studies WHERE concept_ids_json LIKE ? ORDER BY year DESC").all(`%${id}%`) as Array<Record<string, unknown>>;
    return { conceptId: id, cases: cases.map((c) => ({ caseId: c.case_id, title: c.title, year: c.year, summary: c.summary })) };
  },


  'academy.dossier': (db, payload) => {
    const id = need(payload, 'conceptId');
    const c = db.prepare('SELECT * FROM curriculum_concepts WHERE concept_id=?').get(id) as Record<string, unknown> | undefined;
    if (!c) throw new CommandFailure('NOT_FOUND', 'concept not found');
    const reading = conceptReading(db, id, 8);
    const srcStats = db.prepare('SELECT COUNT(*) n, COUNT(DISTINCT book_id) b FROM kb_concept_sources WHERE concept_id=?').get(id) as { n: number; b: number };
    const hasSources = Number(srcStats.n) > 0;
    const terms = [String(c.title ?? ''), String(c.alias ?? '')].filter(Boolean).map((x) => x.toLowerCase());
    const isDefinition = (text: string) => {
      const t = text.toLowerCase();
      for (const term of terms) {
        const at = t.indexOf(term);
        if (at < 0) continue;
        const window = t.slice(Math.max(0, at - 120), at + 180);
        if (/is defined as|refers to|is called|means that|is the process of|is a method|is an accounting|is the recording|is the allocation|is a system of|records revenues and expenses|recognizes revenue.*when|records revenue.*when/.test(window)) return true;
      }
      return false;
    };
    const linked = db.prepare(`SELECT b.title AS book, s.page_no AS page, p.text AS text
      FROM kb_concept_sources s JOIN kb_passages p ON p.passage_id=s.passage_id
      JOIN kb_books b ON b.book_id=s.book_id WHERE s.concept_id=? ORDER BY s.page_no`).all(id) as Array<{ book: string; page: number; text: string }>;
    const isJunk = (text: string) => {
      const urls = (text.match(/https?:\/\//g) ?? []).length;
      return urls > 1 || /(^|\n)\s*(A\d+|\[\d+\]|References|Bibliography)/i.test(text) || (/American Institute of Certified|OpenStax\./i.test(text) && text.length < 1200);
    };
    const linkedDefs = linked.filter((e) => isDefinition(e.text) && !isJunk(e.text)).map((e) => ({ ...e, kind: '定义' }));
    const graded = reading.excerpts.map((e) => {
      const toc = /learning outcomes|table of contents|key terms|review questions|chapter \d+\b/i.test(e.text) && e.text.length < 1800;
      const def = isDefinition(e.text);
      const junk = isJunk(e.text);
      const grade = junk || !hasSources ? 'C' : toc || e.text.length < 160 ? 'C' : def || e.kind === '机制' ? 'A' : (e.kind === '例子' || e.kind === '分歧') ? 'B' : 'C';
      return { ...e, grade, junk };
    });
    const byKind = (kind: string) => graded.filter((e) => e.kind === kind && !e.junk);
    const counts = { A: graded.filter((e) => e.grade === 'A').length, B: graded.filter((e) => e.grade === 'B').length, C: graded.filter((e) => e.grade === 'C').length };
    const evidenceGrade = !hasSources ? 'D' : graded.some((e) => e.grade === 'A') ? 'A' : graded.some((e) => e.grade === 'B') ? 'B' : graded.length ? 'C' : 'D';
    const cases = db.prepare("SELECT case_id,title,year,summary FROM case_studies WHERE concept_ids_json LIKE ? ORDER BY year DESC").all(`%${id}%`) as Array<Record<string, unknown>>;
    const gaps: string[] = [];
    if (!byKind('定义').length) gaps.push('缺少教材原始定义');
    if (!byKind('例子').length) gaps.push('缺少教材例子');
    if (!byKind('分歧').length) gaps.push('缺少不同教材/理论的分歧');
    return {
      conceptId: id,
      title: c.title,
      plain: c.plain,
      module: c.module_id,
      level: c.level,
      chapter: c.chapter,
      textbook: c.textbook,
      textbookUrl: c.textbook_url ?? null,
      formula: c.formula ?? null,
      objectives: JSON.parse(String(c.objectives_json ?? '[]')),
      terms: JSON.parse(String(c.terms_json ?? '[]')),
      pitfalls: JSON.parse(String(c.pitfalls_json ?? '[]')),
      definition: linkedDefs.length ? linkedDefs : graded.filter((e) => isDefinition(e.text)),
      mechanism: byKind('机制'),
      examples: byKind('例子'),
      debates: byKind('分歧'),
      reading: graded.filter((e) => !e.junk),
      evidenceGrade,
      evidenceCounts: hasSources ? counts : { A: 0, B: 0, C: 0 },
      sourceCount: Number(srcStats.n),
      sourceBooks: Number(srcStats.b),
      cases: cases.map((x) => ({ caseId: x.case_id, title: x.title, year: x.year, summary: x.summary })),
      sources: [...new Set(reading.excerpts.map((e) => `${e.book} · 第 ${e.page} 页`))],
      gaps,
    };
  },


  'academy.note': (db, payload) => {
    const id = typeof payload.conceptId === 'string' && payload.conceptId ? payload.conceptId : '';
    if (!id) return { conceptId: '', understand: '', unclear: '', examples: '', updatedAt: null };
    const r = db.prepare('SELECT understand,unclear,examples,updated_at FROM concept_notes WHERE concept_id=?').get(id) as Record<string, unknown> | undefined;
    return { conceptId: id, understand: r?.understand ?? '', unclear: r?.unclear ?? '', examples: r?.examples ?? '', updatedAt: r?.updated_at ?? null };
  },

  'academy.note.save': (db, payload) => {
    const id = need(payload, 'conceptId');
    const str = (k: string) => typeof payload[k] === 'string' ? String(payload[k]).slice(0, 4000) : '';
    db.prepare(`INSERT INTO concept_notes (concept_id,understand,unclear,examples,updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(concept_id) DO UPDATE SET understand=excluded.understand, unclear=excluded.unclear, examples=excluded.examples, updated_at=excluded.updated_at`)
      .run(id, str('understand'), str('unclear'), str('examples'), new Date().toISOString());
    return { conceptId: id, saved: true };
  },


  'academy.notes.list': (db) => {
    const rows = db.prepare(`SELECT n.concept_id, n.understand, n.unclear, n.examples, n.updated_at, c.title
      FROM concept_notes n JOIN curriculum_concepts c ON c.concept_id=n.concept_id
      WHERE n.understand != '' OR n.unclear != '' OR n.examples != ''
      ORDER BY n.updated_at DESC`).all() as Array<Record<string, unknown>>;
    return { items: rows.map((r) => ({ conceptId: r.concept_id, title: r.title, understand: r.understand, unclear: r.unclear, examples: r.examples, updatedAt: r.updated_at })) };
  },




  'primer.note': (db, payload) => {
    const id = need(payload, 'lessonId');
    const r = db.prepare('SELECT understand,unclear,examples,updated_at FROM primer_notes WHERE lesson_id=?').get(id) as Record<string, unknown> | undefined;
    return { lessonId: id, understand: r?.understand ?? '', unclear: r?.unclear ?? '', examples: r?.examples ?? '', updatedAt: r?.updated_at ?? null };
  },
  'primer.note.save': (db, payload) => {
    const id = need(payload, 'lessonId');
    const str = (k: string) => typeof payload[k] === 'string' ? String(payload[k]).slice(0, 4000) : '';
    db.prepare(`INSERT INTO primer_notes (lesson_id,understand,unclear,examples,updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(lesson_id) DO UPDATE SET understand=excluded.understand, unclear=excluded.unclear, examples=excluded.examples, updated_at=excluded.updated_at`)
      .run(id, str('understand'), str('unclear'), str('examples'), new Date().toISOString());
    return { lessonId: id, saved: true };
  },

  'primer.progress': (db) => {
    const rows = db.prepare('SELECT lesson_id,status,updated_at FROM primer_progress ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    return { items: rows.map((r) => ({ lessonId: r.lesson_id, status: r.status, updatedAt: r.updated_at })) };
  },
  'primer.progress.save': (db, payload) => {
    const id = need(payload, 'lessonId');
    const status = payload.status === 'unread' ? 'unread' : 'read';
    if (status === 'unread') db.prepare('DELETE FROM primer_progress WHERE lesson_id=?').run(id);
    else db.prepare(`INSERT INTO primer_progress (lesson_id,status,updated_at) VALUES (?,?,?)
      ON CONFLICT(lesson_id) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at`).run(id, status, new Date().toISOString());
    return { lessonId: id, status };
  },


  'signal.samples': () => ({ items: listSignalSamples() }),
  'signal.sample': (_db, payload) => {
    const id = need(payload, 'id');
    const sample = getSignalSample(id);
    if (!sample) throw new CommandFailure('NOT_FOUND', 'sample not found');
    return sample;
  },


  'primer.exportVault': (db) => exportBusinessVault(db, undefined, { force: true }),

  'primer.lessons': () => ({ items: listPrimerLessons() }),
  'primer.lesson': (_db, payload) => {
    const id = need(payload, 'lessonId');
    const lesson = getPrimerLesson(id);
    if (!lesson) throw new CommandFailure('NOT_FOUND', 'lesson not found');
    return lesson;
  },

  'academy.cases': (db) => {
    const rows = db.prepare('SELECT case_id,title,year,era,summary,concept_ids_json,image_url FROM case_studies ORDER BY year DESC').all() as Array<Record<string, unknown>>;
    return {
      items: rows.map((r) => {
        const ids = JSON.parse(String(r.concept_ids_json || '[]')) as string[];
        const concepts = ids.length
          ? db.prepare(`SELECT title FROM curriculum_concepts WHERE concept_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Array<{ title: string }>
          : [];
        return { caseId: r.case_id, title: r.title, year: r.year, era: r.era, summary: r.summary, imageUrl: r.image_url, concepts };
      }),
    };
  },

  'academy.case': (db, payload) => {
    const id = need(payload, 'caseId');
    const r = db.prepare('SELECT case_id,title,year,era,summary,facts_json,sources_json,concept_ids_json,image_url,background,process,mechanism,debate,impact FROM case_studies WHERE case_id=?').get(id) as Record<string, unknown> | undefined;
    if (!r) throw new CommandFailure('NOT_FOUND', 'case not found');
    const ids = JSON.parse(String(r.concept_ids_json || '[]')) as string[];
    const concepts = ids.length
      ? db.prepare(`SELECT concept_id,title,plain FROM curriculum_concepts WHERE concept_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Array<{ concept_id: string; title: string; plain: string }>
      : [];
    const readings = concepts.slice(0, 2).map((c) => ({ conceptId: c.concept_id, title: c.title, excerpts: conceptReading(db, c.concept_id, 2).excerpts }));
    const theory = db.prepare(`SELECT ct.concept_id, ct.question, c.title, c.textbook, c.chapter
      FROM case_theory ct JOIN curriculum_concepts c ON c.concept_id=ct.concept_id
      WHERE ct.case_id=? ORDER BY ct.sort`).all(id) as Array<Record<string, unknown>>;
    return {
      caseId: r.case_id, title: r.title, year: r.year, era: r.era, summary: r.summary,
      facts: JSON.parse(String(r.facts_json || '[]')), sources: JSON.parse(String(r.sources_json || '[]')),
      background: r.background ?? null, processText: r.process ?? null, mechanismText: r.mechanism ?? null, debate: r.debate ?? null, impact: r.impact ?? null,
      concepts: concepts.map((c) => ({ conceptId: c.concept_id, title: c.title, plain: c.plain })), readings,
      theory: theory.map((t) => ({ conceptId: t.concept_id, question: t.question, title: t.title, textbook: t.textbook, chapter: t.chapter })),
    };
  },

  'briefing.list': (db, payload) => ({ items: listBriefings(db, typeof payload.limit === 'number' ? payload.limit : 20) }),

  'briefing.get': (db, payload) => {
    const id = need(payload, 'briefingId');
    const b = listBriefings(db, 200).find((x) => x.briefingId === id);
    if (!b) throw new CommandFailure('NOT_FOUND', 'briefing not found');
    return { analysis: b };
  },

  'briefing.generate': async (db, payload) => {
    const limit = typeof payload.limit === 'number' ? Math.min(Math.max(payload.limit, 1), 3) : 2;
    const topics = selectTopics(db, limit);
    const results = [];
    for (const topic of topics) {
      const result = await generateBriefing(db, topic);
      results.push({ topic: topic.title, ...result });
    }
    audit(db, 'briefing.generate', 'briefing', null, { count: results.length });
    return { results };
  },

  'today.quote': (db, payload) => {
    const offset = typeof payload.offset === 'number' ? Math.trunc(payload.offset) : 0;
    const quote = getDailyQuote(db, offset);
    if (!quote) throw new CommandFailure('NOT_FOUND', 'Quote library is empty');
    return quote;
  },

  'news.list': (db, payload) =>
    listArticles(db, {
      query: typeof payload.query === 'string' ? payload.query : undefined,
      sourceIds: Array.isArray(payload.sourceIds) ? (payload.sourceIds as string[]) : undefined,
      hours: typeof payload.hours === 'number' ? payload.hours : undefined,
      unreadOnly: payload.unreadOnly === true,
      starredOnly: payload.starredOnly === true,
      savedOnly: payload.savedOnly === true,
      topic: typeof payload.topic === 'string' ? payload.topic : undefined,
      limit: typeof payload.limit === 'number' ? payload.limit : undefined,
      offset: typeof payload.offset === 'number' ? payload.offset : undefined,
    }),

  'news.get': (db, payload) => {
    const article = getArticle(db, need(payload, 'articleId'));
    if (!article) throw new CommandFailure('NOT_FOUND', 'Article not found');
    return article;
  },

  'news.setState': (db, payload) => {
    const articleId = need(payload, 'articleId');
    const ok = setArticleState(db, articleId, {
      read: typeof payload.read === 'boolean' ? payload.read : undefined,
      starred: typeof payload.starred === 'boolean' ? payload.starred : undefined,
    });
    if (!ok) throw new CommandFailure('NOT_FOUND', 'Article not found');
    audit(db, 'news.setState', 'article', articleId, { read: payload.read, starred: payload.starred });
    return { updated: true };
  },

  'news.explore': (db) => explore(db),

  'news.setSource': (db, payload) => {
    const sourceId = need(payload, 'sourceId');
    const enabled = payload.enabled !== false;
    if (!setSourceEnabled(db, sourceId, enabled)) throw new CommandFailure('NOT_FOUND', 'Source not found');
    audit(db, 'news.setSource', 'source', sourceId, { enabled });
    return { sourceId, enabled };
  },

  'news.save': (db, payload) => {
    const articleId = need(payload, 'articleId');
    const saved = payload.saved !== false;
    if (!setArticleSaved(db, articleId, saved)) throw new CommandFailure('NOT_FOUND', 'Article not found');
    audit(db, 'news.save', 'article', articleId, { saved });
    return { articleId, saved };
  },

  'news.highlights': (db, payload) => ({ items: listHighlights(db, need(payload, 'articleId')) }),

  'news.addHighlight': (db, payload) => {
    const articleId = need(payload, 'articleId');
    const article = getArticle(db, articleId);
    if (!article) throw new CommandFailure('NOT_FOUND', 'Article not found');
    const highlight = addHighlight(db, articleId, need(payload, 'quote'), typeof payload.comment === 'string' ? payload.comment : undefined);
    audit(db, 'news.addHighlight', 'highlight', highlight.highlightId, { articleId });
    return highlight;
  },

  'news.library': (db) => library(db),

  'news.events': (db, payload) => ({ items: listEvents(db, typeof payload.hours === 'number' ? payload.hours : 168) }),

  'news.event': (db, payload) => {
    const event = getEvent(db, need(payload, 'eventId'));
    if (!event) throw new CommandFailure('NOT_FOUND', 'Event not found');
    return event;
  },

  'markets.watchlist': (db) => ({ items: getWatchlist(db) }),

  'markets.quote': (db, payload) => {
    const quote = getQuote(db, need(payload, 'symbol').toUpperCase());
    if (!quote) throw new CommandFailure('NOT_FOUND', 'No quote stored for this symbol yet — run a market sync');
    return quote;
  },

  'markets.bars': (db, payload) => ({
    symbol: need(payload, 'symbol').toUpperCase(),
    bars: getBars(
      db,
      need(payload, 'symbol').toUpperCase(),
      typeof payload.limit === 'number' ? Math.min(Math.max(Math.floor(payload.limit), 2), 1000) : 260,
    ),
  }),

  'markets.macro': (db) => ({ items: getMacro(db) }),

  'markets.instruments': (db) => ({ items: listInstruments(db) }),

  'markets.overview': (db) => getOverview(db),

  'markets.screener': (db) => ({ items: getScreener(db) }),

  'markets.rotation': (db, payload) => {
    const period = ['d1', 'w1', 'm1', 'm3'].includes(String(payload.period)) ? (payload.period as 'd1' | 'w1' | 'm1' | 'm3') : 'd1';
    return getSectorRotation(db, period);
  },

  'markets.heatmap': (db, payload) => {
    const period = payload.period === 'w1' || payload.period === 'm1' ? payload.period : 'd1';
    return getSectorHeatmap(db, period);
  },

  'markets.alerts': (db) => ({ items: listAlerts(db) }),

  'markets.createAlert': (db, payload) => {
    const direction = String(payload.direction ?? 'above');
    if (!['above', 'below'].includes(direction)) throw new CommandFailure('VALIDATION', 'direction must be above|below');
    const threshold = Number(payload.threshold);
    if (!Number.isFinite(threshold) || threshold <= 0) throw new CommandFailure('VALIDATION', 'threshold must be a positive number');
    const result = createAlert(db, {
      symbol: need(payload, 'symbol'),
      direction: direction as 'above' | 'below',
      threshold,
      note: typeof payload.note === 'string' ? payload.note : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Unknown instrument');
    audit(db, 'markets.createAlert', 'alert', result.alertId, { symbol: payload.symbol, direction, threshold });
    return result;
  },

  'markets.deleteAlert': (db, payload) => {
    const alertId = need(payload, 'alertId');
    if (!deleteAlert(db, alertId)) throw new CommandFailure('NOT_FOUND', 'Alert not found');
    audit(db, 'markets.deleteAlert', 'alert', alertId);
    return { alertId, deleted: true };
  },

  'markets.addInstrument': (db, payload) => {
    const symbol = need(payload, 'symbol').toUpperCase();
    const result = addToWatchlist(db, symbol);
    if (!result) throw new CommandFailure('NOT_FOUND', `Unknown instrument: ${symbol}`);
    audit(db, 'markets.addInstrument', 'instrument', symbol);
    return result;
  },

  'markets.removeInstrument': (db, payload) => {
    const symbol = need(payload, 'symbol').toUpperCase();
    const result = removeFromWatchlist(db, symbol);
    if (!result) throw new CommandFailure('NOT_FOUND', `Unknown instrument: ${symbol}`);
    audit(db, 'markets.removeInstrument', 'instrument', symbol);
    return result;
  },

  'research.dossier': (db, payload) => {
    const dossier = getDossier(db, need(payload, 'symbol'));
    if (!dossier) throw new CommandFailure('NOT_FOUND', 'Company not found');
    return dossier;
  },

  'research.projects': (db) => ({ items: listProjects(db) }),

  'research.project': (db, payload) => {
    const project = getProject(db, need(payload, 'projectId'));
    if (!project) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return project;
  },

  'research.createProject': (db, payload) => {
    const title = need(payload, 'title');
    const result = createProject(db, {
      title,
      symbol: typeof payload.symbol === 'string' ? payload.symbol : undefined,
      question: typeof payload.question === 'string' ? payload.question : undefined,
    });
    audit(db, 'research.createProject', 'project', result.projectId, { title });
    return result;
  },

  'research.saveThesis': (db, payload) => {
    const stance = String(payload.stance ?? 'neutral');
    if (!['long', 'short', 'neutral'].includes(stance)) throw new CommandFailure('VALIDATION', 'Invalid stance');
    const confidence = Number(payload.confidence ?? 3);
    if (!Number.isFinite(confidence) || confidence < 1 || confidence > 5) throw new CommandFailure('VALIDATION', 'confidence must be 1..5');
    const result = saveThesis(db, {
      projectId: need(payload, 'projectId'),
      statement: need(payload, 'statement'),
      stance: stance as 'long' | 'short' | 'neutral',
      confidence,
      invalidation: typeof payload.invalidation === 'string' ? payload.invalidation : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Project not found');
    audit(db, 'research.saveThesis', 'thesis', result.thesisId, { projectId: payload.projectId, version: result.version });
    return result;
  },

  'research.addEvidence': (db, payload) => {
    const result = addEvidence(db, {
      projectId: need(payload, 'projectId'),
      kind: need(payload, 'kind'),
      refId: typeof payload.refId === 'string' ? payload.refId : undefined,
      url: typeof payload.url === 'string' ? payload.url : undefined,
      snippet: typeof payload.snippet === 'string' ? payload.snippet : undefined,
      stance: (payload.stance as 'support' | 'counter' | 'context' | undefined) ?? 'support',
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Project not found');
    audit(db, 'research.addEvidence', 'evidence', result.evidenceId, { projectId: payload.projectId, stance: payload.stance });
    return result;
  },

  'research.statements': (db, payload) => {
    const periodType = payload.periodType === 'Q' ? 'Q' : 'FY';
    const result = getStatements(db, need(payload, 'symbol'), periodType, typeof payload.periods === 'number' ? payload.periods : 5);
    if (!result) throw new CommandFailure('NOT_FOUND', 'Company not found');
    return result;
  },

  'research.valuation': (db, payload) => {
    const defaults = getValuationDefaults(db, need(payload, 'symbol'));
    if (!defaults) throw new CommandFailure('NOT_FOUND', 'Company not found');
    const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
    if (defaults.baseFcf === null || !defaults.shares) {
      return { defaults, result: null, blocked: defaults.gaps };
    }
    const result = computeDcf({
      baseFcf: num(payload.baseFcf, defaults.baseFcf),
      growth: num(payload.growth, 0.08),
      years: Math.min(Math.max(num(payload.years, 5), 1), 15),
      discount: num(payload.discount, 0.09),
      terminalGrowth: num(payload.terminalGrowth, 0.025),
      cash: num(payload.cash, defaults.cash),
      debt: num(payload.debt, defaults.debt),
      shares: num(payload.shares, defaults.shares),
    });
    return { defaults, result, blocked: [] };
  },

  'research.cases': (db) => ({ items: listCases(db) }),

  'research.case.create': (db, payload) => {
    const result = createCase(db, {
      question: need(payload, 'question'),
      symbol: typeof payload.symbol === 'string' ? payload.symbol : undefined,
      scope: typeof payload.scope === 'string' ? payload.scope : undefined,
    });
    audit(db, 'research.case.create', 'case', result.caseId, { question: payload.question });
    return result;
  },

  'research.case.get': (db, payload) => {
    const result = getCase(db, need(payload, 'caseId'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    return result;
  },

  'research.case.triage': (db) => triageCases(db),

  'research.case.export': (db, payload) => {
    const markdown = exportCaseMarkdown(db, need(payload, 'caseId'));
    if (!markdown) throw new CommandFailure('NOT_FOUND', 'Case not found');
    return { markdown };
  },

  'knowledge.viewpoints': (db) => listViewpoints(db),

  'research.case.suggest': (db, payload) => {
    const result = suggestEvidence(db, need(payload, 'caseId'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    return result;
  },

  'research.case.hypothesis': (db, payload) => {
    const result = addHypothesis(db, need(payload, 'caseId'), {
      statement: need(payload, 'statement'),
      mechanism: typeof payload.mechanism === 'string' ? payload.mechanism : undefined,
      invalidation: typeof payload.invalidation === 'string' ? payload.invalidation : undefined,
      confidence: typeof payload.confidence === 'number' ? payload.confidence : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    audit(db, 'research.case.hypothesis', 'hypothesis', result.hypothesisId, { caseId: payload.caseId });
    return result;
  },

  'research.case.evidence': (db, payload) => {
    const stance = String(payload.stance ?? 'context');
    if (!['support', 'counter', 'context'].includes(stance)) throw new CommandFailure('VALIDATION', 'stance must be support|counter|context');
    let result;
    try {
      result = addCaseEvidence(db, need(payload, 'caseId'), {
        kind: need(payload, 'kind'),
        label: need(payload, 'label'),
        stance: stance as 'support' | 'counter' | 'context',
        refId: typeof payload.refId === 'string' ? payload.refId : undefined,
        url: typeof payload.url === 'string' ? payload.url : undefined,
        excerpt: typeof payload.excerpt === 'string' ? payload.excerpt : undefined,
        hypothesisId: typeof payload.hypothesisId === 'string' ? payload.hypothesisId : undefined,
      });
    } catch (error) {
      throw new CommandFailure('VALIDATION', (error as Error).message);
    }
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    audit(db, 'research.case.evidence', 'evidence', result.evidenceId, { caseId: payload.caseId, stance });
    return result;
  },

  'research.case.conclude': (db, payload) => {
    const result = concludeCase(db, need(payload, 'caseId'), {
      statement: need(payload, 'statement'),
      confidence: typeof payload.confidence === 'number' ? payload.confidence : 3,
      nextChecks: typeof payload.nextChecks === 'string' ? payload.nextChecks : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    audit(db, 'research.case.conclude', 'case', payload.caseId, { version: result.version });
    return result;
  },

  'research.case.review': (db, payload) => {
    const conclusion = String(payload.conclusion ?? 'hold');
    if (!['hold', 'revise', 'invalidate'].includes(conclusion)) throw new CommandFailure('VALIDATION', 'conclusion must be hold|revise|invalidate');
    const result = reviewCase(db, need(payload, 'caseId'), {
      trigger: need(payload, 'trigger'),
      conclusion: conclusion as 'hold' | 'revise' | 'invalidate',
      notes: typeof payload.notes === 'string' ? payload.notes : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Case not found');
    audit(db, 'research.case.review', 'case', payload.caseId, { conclusion });
    return result;
  },

  'research.brief': (db, payload) => {
    const result = getResearchBrief(db, need(payload, 'symbol'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Company not found');
    return result;
  },

  'research.comps': (db, payload) => {
    const result = getComps(db, need(payload, 'symbol'), typeof payload.limit === 'number' ? payload.limit : 6);
    if (!result) throw new CommandFailure('NOT_FOUND', 'Company not found');
    return result;
  },

  'research.redTeam': (db, payload) => {
    const result = redTeam(db, need(payload, 'projectId'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return result;
  },

  'research.memo': (db, payload) => {
    const memo = renderMemo(db, need(payload, 'projectId'));
    if (!memo) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return { markdown: memo };
  },

  'knowledge.notes': (db) => ({ items: listNotes(db) }),

  'knowledge.tags': (db) => ({ items: listTags(db) }),

  'knowledge.note': (db, payload) => {
    const note = getNote(db, need(payload, 'noteId'));
    if (!note) throw new CommandFailure('NOT_FOUND', 'Note not found');
    return note;
  },

  'knowledge.saveNote': (db, payload) => {
    const result = saveNote(db, {
      noteId: typeof payload.noteId === 'string' ? payload.noteId : undefined,
      title: need(payload, 'title'),
      bodyMd: typeof payload.bodyMd === 'string' ? payload.bodyMd : '',
      projectId: typeof payload.projectId === 'string' ? payload.projectId : undefined,
      caseId: typeof payload.caseId === 'string' ? payload.caseId : undefined,
      tags: Array.isArray(payload.tags) ? (payload.tags as string[]) : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Note not found');
    audit(db, 'knowledge.saveNote', 'note', result.noteId, { new: !payload.noteId });
    return result;
  },

  'knowledge.export': (db, payload) => exportVault(db, { targetDir: typeof payload.targetDir === 'string' ? payload.targetDir : undefined }),

  'search.query': (db, payload) => searchAll(db, need(payload, 'q')),

  'intelligence.status': (db) => intelligenceStatus(db),

  'intelligence.summarize': async (db, payload) => {
    const result = await summarizeArticle(db, need(payload, 'articleId'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Article not found');
    return result;
  },

  'intelligence.compare': async (db, payload) => {
    const result = await compareEvent(db, need(payload, 'eventId'));
    if (!result) throw new CommandFailure('NOT_FOUND', 'Event not found');
    return result;
  },

  'system.audit': (db, payload) => ({
    items: listAudit(db, typeof payload.limit === 'number' ? Math.min(payload.limit, 200) : 50),
  }),
};
