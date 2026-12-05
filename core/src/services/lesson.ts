import type { Db } from '../infrastructure/db.ts';
import { newId, log } from '../infrastructure/log.ts';
import { addSpendUsd, defaultGenerator, estimateCost, isConfigured, type EvidenceItem } from '../infrastructure/intelligence.ts';
import { getBars } from './market.ts';
import { getSyllabus } from './syllabus.ts';
import { touchProgress } from './progress.ts';
import { execFile } from 'node:child_process';

export type LessonPayload = {
  title: string;
  hook: string;
  conceptPlain: string;
  caseNarrative: string;
  mechanism: string[];
  textbookSays: string;
  counterpoint: string;
  takeaway: string;
  questions: string[];
};

const STYLE = `你是给聪明但非金融专业读者上课的商学院教授。写法要求：
- 开头用一个具体场景、数字或冲突，禁止"在当今""随着...的发展"
- 短句，一段一个意思；不用"首先/其次/总之/值得注意的是"
- 专业词第一次出现，用一句人话解释，再往下讲
- 必须有一处反方或不确定性，不许把故事讲成必然
- 结尾问一个读者能自己验证的问题
- 只使用给定的事实，不许新增数字、日期、人名、公司名
返回严格 JSON：{"title":string,"hook":string,"conceptPlain":string,"caseNarrative":string,"mechanism":string[]（至少 3 步）,"textbookSays":string,"counterpoint":string,"takeaway":string,"questions":string[]（必须 2-3 个，读者能自己验证的具体问题）}`;

const BANNED = ['在当今', '随着', '首先', '其次', '综上所述', '值得注意的是', '总而言之'];

export function pickPair(db: Db): { concept: Record<string, string>; kase: Record<string, unknown> } | null {
  const concept = db
    .prepare(
      `SELECT c.* FROM curriculum_concepts c
       LEFT JOIN (SELECT concept_id, MAX(created_at) AS t FROM lessons GROUP BY concept_id) l ON l.concept_id = c.concept_id
       ORDER BY COALESCE(l.t, '1970') ASC, RANDOM() LIMIT 1`,
    )
    .get() as Record<string, string> | undefined;
  if (!concept) return null;
  let candidates = db
    .prepare('SELECT * FROM case_studies WHERE concept_ids_json LIKE ? ORDER BY RANDOM() LIMIT 5')
    .all(`%${concept.concept_id}%`) as Array<Record<string, unknown>>;
  if (!candidates.length) {
    // Fallback: a case that teaches any concept in the same module.
    const siblings = db.prepare('SELECT concept_id FROM curriculum_concepts WHERE module_id = ?').all(concept.module_id) as Array<{ concept_id: string }>;
    for (const sib of siblings) {
      candidates = db.prepare('SELECT * FROM case_studies WHERE concept_ids_json LIKE ? ORDER BY RANDOM() LIMIT 3').all(`%${sib.concept_id}%`) as Array<Record<string, unknown>>;
      if (candidates.length) break;
    }
  }
  const kase = candidates[0] ?? (db.prepare('SELECT * FROM case_studies ORDER BY RANDOM() LIMIT 1').get() as Record<string, unknown>);
  if (!kase) return null;
  return { concept, kase };
}

function parse(raw: string): Record<string, unknown> | null {
  const t = raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(t) as Record<string, unknown>;
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    return a >= 0 && b > a ? (JSON.parse(t.slice(a, b + 1)) as Record<string, unknown>) : null;
  }
}

export function lintLesson(payload: LessonPayload): string[] {
  const problems: string[] = [];
  const text = [payload.title, payload.hook, payload.conceptPlain, payload.caseNarrative, payload.textbookSays, payload.counterpoint, payload.takeaway].join('\n');
  for (const w of BANNED) if (text.includes(w)) problems.push(`banned phrase: ${w}`);
  if (payload.hook.length < 20) problems.push('hook too short');
  if (payload.mechanism.length < 3) problems.push('mechanism needs >=3 steps');
  if (payload.questions.length < 2) problems.push('needs >=2 questions');
  if (payload.counterpoint.length < 20) problems.push('counterpoint too short');
  return problems;
}

function notify(title: string, body: string): void {
  if (process.env.WEALTHOS_NO_NOTIFY === '1') return;
  execFile('osascript', ['-e', `display notification ${JSON.stringify(body)} with title "WealthOS · 学习" subtitle ${JSON.stringify(title)}`], () => {});
}

function findPassage(db: Db, q: string, conceptId?: string): { book: string; page: number; text: string } | null {
  if (conceptId) {
    const linked = db.prepare(
      `SELECT b.title AS book, p.page_no AS page, substr(p.text,1,900) AS text
       FROM kb_concept_sources s JOIN kb_passages p ON p.passage_id = s.passage_id
       JOIN kb_books b ON b.book_id = p.book_id
       WHERE s.concept_id = ? ORDER BY s.score DESC, p.page_no LIMIT 1`,
    ).get(conceptId) as { book: string; page: number; text: string } | undefined;
    if (linked) return linked;
  }
  try {
    const row = db.prepare(
      `SELECT b.title AS book, f.page_no AS page, substr(p.text, 1, 900) AS text
       FROM kb_pages_fts f JOIN kb_pages p ON p.book_id = f.book_id AND p.page_no = f.page_no
       JOIN kb_books b ON b.book_id = f.book_id
       WHERE kb_pages_fts MATCH ? LIMIT 1`,
    ).get(q) as { book: string; page: number; text: string } | undefined;
    return row ?? null;
  } catch {
    return null;
  }
}

export async function generateLesson(db: Db, input?: { conceptId?: string; caseId?: string }) {
  if (!isConfigured()) return { status: 'unconfigured', lessonId: null as string | null, message: '未配置 DeepSeek API Key' };
  let auto = input?.conceptId;
  if (!auto) auto = getSyllabus(db).newConcepts[0]?.conceptId;
  const pair = auto
    ? {
        concept: db.prepare('SELECT * FROM curriculum_concepts WHERE concept_id = ?').get(auto) as Record<string, string>,
        kase: (input.caseId
          ? db.prepare('SELECT * FROM case_studies WHERE case_id = ?').get(input.caseId)
          : db.prepare('SELECT * FROM case_studies ORDER BY RANDOM() LIMIT 1').get()) as Record<string, unknown>,
      }
    : pickPair(db);
  if (!pair?.concept || !pair.kase) return { status: 'empty', lessonId: null, message: '课程库为空' };

  const kase = pair.kase;
  const facts = JSON.parse(String(kase.facts_json)) as string[];
  const sources = JSON.parse(String(kase.sources_json)) as Array<{ label: string; url: string }>;
  const evidence: EvidenceItem[] = [
    {
      sourceId: `case:${String(kase.case_id)}`,
      title: `${String(kase.title)}（${String(kase.year ?? '')}）`,
      summary: `${String(kase.summary)}\n事实：${facts.join('；')}`,
      url: sources[0]?.url ?? '',
      source: sources[0]?.label ?? '案例库',
      publishedAt: String(kase.year ?? ''),
    },
  ];
  const gen = defaultGenerator(1800);
  if (!gen) return { status: 'unconfigured', lessonId: null, message: '未配置 DeepSeek API Key' };

  const passage = findPassage(db, pair.concept.alias || pair.concept.title, pair.concept.concept_id);
  const user = JSON.stringify(
    {
      concept: { title: pair.concept.title, plain: pair.concept.plain, textbook: pair.concept.textbook },
      textbookPassage: passage ? { book: passage.book, page: passage.page, text: passage.text } : null,
      case: { title: kase.title, year: kase.year, summary: kase.summary, facts },
      style: '商学院案例课，中文，给非金融专业读者',
    },
    null,
    2,
  );
  let out;
  try {
    out = await gen({ system: STYLE, user });
  } catch (error) {
    return { status: 'error', lessonId: null, message: (error as Error).message };
  }
  const cost = estimateCost(out.promptTokens, out.completionTokens);
  addSpendUsd(db, cost);
  const raw = parse(out.raw);
  if (!raw) return { status: 'invalid', lessonId: null, message: '模型输出不是 JSON' };

  const payload: LessonPayload = {
    title: String(raw.title ?? ''),
    hook: String(raw.hook ?? ''),
    conceptPlain: String(raw.conceptPlain ?? ''),
    caseNarrative: String(raw.caseNarrative ?? ''),
    mechanism: Array.isArray(raw.mechanism) ? raw.mechanism.map(String).slice(0, 6) : [],
    textbookSays: String(raw.textbookSays ?? ''),
    counterpoint: String(raw.counterpoint ?? ''),
    takeaway: String(raw.takeaway ?? ''),
    questions: Array.isArray(raw.questions) ? raw.questions.map(String).slice(0, 4) : [],
  };
  const problems = lintLesson(payload);
  if (problems.length) return { status: 'style_rejected', lessonId: null, message: problems.join('; ') };

  const id = newId('lesson');
  const allSources = passage ? [...sources, { label: `${passage.book} 第 ${passage.page} 页`, url: '' }] : sources;
  db.prepare(
    'INSERT INTO lessons (lesson_id, concept_id, case_id, title, payload_json, sources_json, model, cost_usd) VALUES (?,?,?,?,?,?,?,?)',
  ).run(id, pair.concept.concept_id, String(kase.case_id), payload.title, JSON.stringify(payload), JSON.stringify(allSources), 'deepseek-chat', cost);
  touchProgress(db, pair.concept.concept_id);
  log('info', 'lesson.generated', { lessonId: id, concept: pair.concept.concept_id, case: kase.case_id });
  notify(payload.title, payload.hook.slice(0, 80));
  return { status: 'ok', lessonId: id, title: payload.title };
}

export function listLessons(db: Db, limit = 20) {
  const rows = db.prepare(
    `SELECT l.*, c.title AS concept_title, c.textbook, k.title AS case_title, k.year, k.facts_json
     FROM lessons l LEFT JOIN curriculum_concepts c ON c.concept_id = l.concept_id
     LEFT JOIN case_studies k ON k.case_id = l.case_id ORDER BY l.created_at DESC LIMIT ?`,
  ).all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    lessonId: String(r.lesson_id),
    title: String(r.title),
    payload: JSON.parse(String(r.payload_json)) as LessonPayload,
    concept: r.concept_title ? { title: String(r.concept_title), textbook: String(r.textbook) } : null,
    caseTitle: r.case_title ? String(r.case_title) : null,
    year: r.year === null ? null : Number(r.year),
    sources: JSON.parse(String(r.sources_json)) as Array<{ label: string; url: string }>,
    facts: r.facts_json ? (JSON.parse(String(r.facts_json)) as string[]) : [],
    kind: String(r.kind ?? 'case'),
    chart: r.chart_json ? (JSON.parse(String(r.chart_json)) as { symbol: string; annotations: ChartAnnotation[] }) : null,
    createdAt: String(r.created_at),
    costUsd: Number(r.cost_usd),
  }));
}

export function curriculumTree(db: Db) {
  const modules = db.prepare('SELECT * FROM curriculum_modules ORDER BY sort').all() as Array<Record<string, unknown>>;
  return modules.map((m) => ({
    moduleId: String(m.module_id),
    title: String(m.title),
    subtitle: String(m.subtitle),
    concepts: (db.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM lessons l WHERE l.concept_id = c.concept_id) AS lesson_count
       FROM curriculum_concepts c WHERE c.module_id = ? ORDER BY c.chapter, c.title`,
    ).all(String(m.module_id)) as Array<Record<string, unknown>>).map((c) => ({
      conceptId: String(c.concept_id),
      title: String(c.title),
      plain: String(c.plain),
      textbook: String(c.textbook),
      textbookUrl: c.textbook_url ? String(c.textbook_url) : null,
      chapter: Number(c.chapter ?? 1),
      level: Number(c.level ?? 3),
      objectives: JSON.parse(String(c.objectives_json ?? '[]')) as string[],
      terms: JSON.parse(String(c.terms_json ?? '[]')) as Array<{ term: string; plain: string }>,
      pitfalls: JSON.parse(String(c.pitfalls_json ?? '[]')) as string[],
      formula: c.formula ? String(c.formula) : null,
      lessonCount: Number(c.lesson_count ?? 0),
    })),
  }));
}

/** One lesson every 3 hours while the app runs; at most 6/day. */
export async function ensureLessonCadence(db: Db): Promise<number> {
  if (!isConfigured()) return 0;
  const last = db.prepare('SELECT MAX(created_at) AS t FROM lessons').get() as { t: string | null };
  if (last.t && Date.now() - Date.parse(last.t) < 3 * 3600_000) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const n = (db.prepare('SELECT COUNT(*) AS n FROM lessons WHERE created_at LIKE ?').get(`${today}%`) as { n: number }).n;
  if (n >= 6) return 0;
  const result = await generateLesson(db);
  return result.status === 'ok' ? 1 : 0;
}

export type ChartAnnotation = { time: string; price: number; label: string };

/** Deterministic annotations straight from bars: gap, volume spike, MA cross. */
export function computeAnnotations(bars: Array<{ ts: string; close: number; high: number; low: number; volume: number }>): ChartAnnotation[] {
  if (bars.length < 30) return [];
  const out: ChartAnnotation[] = [];
  const sma = (n: number, i: number) => {
    if (i + 1 < n) return null;
    let s = 0;
    for (let k = i - n + 1; k <= i; k++) s += bars[k].close;
    return s / n;
  };
  // largest volume in the window
  let vi = 0;
  for (let i = 1; i < bars.length; i++) if (bars[i].volume > bars[vi].volume) vi = i;
  out.push({ time: bars[vi].ts, price: bars[vi].high, label: '成交量峰值' });
  // biggest single-day gap vs prior close
  let gi = 0;
  let gap = 0;
  for (let i = 1; i < bars.length; i++) {
    const g = Math.abs((bars[i].close - bars[i - 1].close) / bars[i - 1].close);
    if (g > gap) { gap = g; gi = i; }
  }
  if (gi > 0) out.push({ time: bars[gi].ts, price: bars[gi].close, label: `单日 ${(gap * 100).toFixed(1)}% 波动` });
  // last MA20/MA50 cross
  let cross = -1;
  for (let i = 1; i < bars.length; i++) {
    const a20 = sma(20, i - 1), a50 = sma(50, i - 1), b20 = sma(20, i), b50 = sma(50, i);
    if (a20 === null || a50 === null || b20 === null || b50 === null) continue;
    if ((a20 - a50) * (b20 - b50) < 0) cross = i;
  }
  if (cross > 0) out.push({ time: bars[cross].ts, price: bars[cross].close, label: '均线交叉' });
  return out.slice(0, 3);
}

export async function generateChartLesson(db: Db, symbol: string) {
  if (!isConfigured()) return { status: 'unconfigured', lessonId: null, message: '未配置 DeepSeek API Key' };
  const bars = getBars(db, symbol, 160);
  if (bars.length < 60) return { status: 'empty', lessonId: null, message: '行情不足' };
  const annotations = computeAnnotations(bars);
  const first = bars[0], last = bars[bars.length - 1];
  const change = ((last.close - first.close) / first.close) * 100;
  const max = Math.max(...bars.map((b) => b.high));
  const min = Math.min(...bars.map((b) => b.low));
  const concept = db.prepare("SELECT * FROM curriculum_concepts WHERE concept_id IN ('c-fiveforces','c-expect') ORDER BY RANDOM() LIMIT 1").get() as Record<string, string>;
  const gen = defaultGenerator(1600);
  if (!gen) return { status: 'unconfigured', lessonId: null, message: '未配置 DeepSeek API Key' };

  const user = JSON.stringify({
    symbol, window: `${first.ts} ~ ${last.ts}`, changePct: Number(change.toFixed(2)),
    high: max, low: min, lastClose: last.close,
    annotations,
    concept: { title: concept.title, plain: concept.plain, textbook: concept.textbook },
    task: '用这张真实 K 线讲清楚一个技术/预期概念；注释只能引用给定标注，不得新增点位。',
  }, null, 2);

  let out;
  try { out = await gen({ system: STYLE, user }); } catch (e) { return { status: 'error', lessonId: null, message: (e as Error).message }; }
  addSpendUsd(db, estimateCost(out.promptTokens, out.completionTokens));
  const raw = parse(out.raw);
  if (!raw) return { status: 'invalid', lessonId: null, message: '模型输出不是 JSON' };
  const payload: LessonPayload = {
    title: String(raw.title ?? ''), hook: String(raw.hook ?? ''), conceptPlain: String(raw.conceptPlain ?? ''),
    caseNarrative: String(raw.caseNarrative ?? ''),
    mechanism: Array.isArray(raw.mechanism) ? raw.mechanism.map(String).slice(0, 6) : [],
    textbookSays: String(raw.textbookSays ?? ''), counterpoint: String(raw.counterpoint ?? ''),
    takeaway: String(raw.takeaway ?? ''), questions: Array.isArray(raw.questions) ? raw.questions.map(String).slice(0, 4) : [],
  };
  const problems = lintLesson(payload);
  if (problems.length) return { status: 'style_rejected', lessonId: null, message: problems.join('; ') };
  const id = newId('lesson');
  db.prepare('INSERT INTO lessons (lesson_id, concept_id, case_id, title, payload_json, sources_json, model, cost_usd, kind, chart_json) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, concept.concept_id, null, payload.title, JSON.stringify(payload), JSON.stringify([{ label: 'Nasdaq quotes', url: 'https://www.nasdaq.com/market-activity/stocks/' + symbol.toLowerCase() }]), 'deepseek-chat', estimateCost(out.promptTokens, out.completionTokens), 'chart', JSON.stringify({ symbol, annotations }));
  log('info', 'lesson.chart_generated', { lessonId: id, symbol });
  notify(payload.title, payload.hook.slice(0, 80));
  return { status: 'ok', lessonId: id, title: payload.title };
}
