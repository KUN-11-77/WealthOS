import type { Db } from '../infrastructure/db.ts';
import { newId, log } from '../infrastructure/log.ts';
import { estimateCost, isConfigured, type Citation, type EvidenceItem, validateCitations, defaultGenerator, addSpendUsd } from '../infrastructure/intelligence.ts';
import { scoreProse } from './copyedit.ts';
import { scoreReadability } from './readability.ts';
import { decideLevel, finishRun, researchGate, startRun } from './pipeline.ts';
import { getBars, getQuote, getWatchlist, getMacro } from './market.ts';
import { evaluateAnalysis, parseAiReview, type AiReview } from './quality.ts';
import { loadPrompt } from './prompts.ts';
import { defaultGenerator as redTeamGenerator } from '../infrastructure/intelligence.ts';
import { buildPacket, reviewPacket, savePacket } from './packet.ts';
import { getCompanyBySymbol } from './market.ts';
import { listEvents } from './news.ts';

export const BRIEFING_PROMPT = {
  id: 'briefing.teach',
  version: 1,
  minEvidence: 2,
  system:
    'You are a patient financial explainer for a Chinese-speaking beginner. ' +
    'Use ONLY the supplied evidence. Teach: what happened, why it matters, the causal chain, ' +
    'the jargon in plain language, and what to watch. Separate reported facts from your inference. ' +
    'If the evidence is thin, say so. Never invent numbers, quotes or sources. ' +
    'Answer in Simplified Chinese. Return strict JSON: ' +
    '{"title":string,"whatHappened":string,"whyItMatters":string,"mechanism":string[],' +
    '"terms":[{"term":string,"plain":string}],"watch":string[],"uncertainties":string[],' +
    '"citations":[{"sourceId":string,"quote":string}]}. ' +
    'Each citation.quote MUST be copied verbatim from that source title or summary.',
  instruction: 'Explain this market/news topic so a beginner understands the mechanism and the vocabulary.',
} as const;

export type BriefingTopic = { kind: 'event' | 'mover' | 'sector' | 'macro'; ref: string; title: string };

export type BriefingPayload = {
  title: string;
  whatHappened: string;
  whyItMatters: string;
  mechanism: string[];
  terms: Array<{ term: string; plain: string }>;
  watch: string[];
  uncertainties: string[];
};

export function selectTopics(db: Db, limit = 3): BriefingTopic[] {
  const topics: BriefingTopic[] = [];

  // Teaching briefs need enough corroborating evidence: prefer events with >= 2 reports.
  const events = listEvents(db, 48, 10).filter((e) => e.articleCount >= 2);
  for (const e of events) {
    if (topics.length >= limit) break;
    topics.push({ kind: 'event', ref: e.eventId, title: e.title });
  }

  if (topics.length < limit) {
    const watch = getWatchlist(db).filter((w) => Math.abs(w.quote?.changePct ?? 0) >= 2);
    watch.sort((a, b) => Math.abs(b.quote?.changePct ?? 0) - Math.abs(a.quote?.changePct ?? 0));
    for (const w of watch) {
      if (topics.length >= limit) break;
      if (topics.some((t) => t.ref === w.symbol)) continue;
      topics.push({ kind: 'mover', ref: w.symbol, title: `${w.symbol} 当日 ${w.quote?.changePct?.toFixed(2)}%` });
    }
  }

  if (topics.length < limit) {
    const macro = getMacro(db);
    for (const m of macro.slice(0, 2)) {
      if (topics.length >= limit) break;
      topics.push({ kind: 'macro', ref: m.seriesId, title: `${m.title} 最新 ${m.latest?.value ?? '—'}` });
    }
  }

  return topics.slice(0, limit);
}

function eventEvidence(db: Db, eventId: string): EvidenceItem[] {
  const rows = db
    .prepare(
      `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM event_articles ea JOIN articles a ON a.article_id = ea.article_id
       JOIN sources s ON s.source_id = a.source_id WHERE ea.event_id = ? ORDER BY a.published_at DESC LIMIT 6`,
    )
    .all(eventId) as Array<Record<string, unknown>>;
  const items = rows.map((r) => ({
    sourceId: String(r.article_id),
    title: String(r.title),
    summary: r.summary ? String(r.summary) : null,
    url: String(r.url),
    source: String(r.source),
    publishedAt: r.published_at ? String(r.published_at) : null,
  }));
  if (items.length < 3) {
    const ids = items.map((i) => i.sourceId);
    const event = db.prepare('SELECT title, occurred_at FROM events WHERE event_id=?').get(eventId) as { title: string; occurred_at: string } | undefined;
    const stop = new Set(['the','and','for','with','after','over','reportedly','annualized','revenue','hovers','says','reports']);
    const token = event ? event.title.replace(/[’']s/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !stop.has(w.toLowerCase()))[0] : '';
    if (token) {
      const related = db.prepare(
        `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
         FROM articles a JOIN sources s ON s.source_id = a.source_id
         WHERE (a.title LIKE ? OR a.summary LIKE ?) AND a.article_id NOT IN (SELECT article_id FROM event_articles WHERE event_id = ?)
           AND a.published_at BETWEEN date(?, '-7 days') AND date(?, '+7 days')
         ORDER BY a.published_at DESC LIMIT 3`,
      ).all(`%${token}%`, `%${token}%`, eventId, event?.occurred_at ?? '', event?.occurred_at ?? '') as Array<Record<string, unknown>>;
      for (const r of related) {
        const id = String(r.article_id);
        if (ids.includes(id)) continue;
        ids.push(id);
        items.push({ sourceId: id, title: String(r.title), summary: r.summary ? String(r.summary) : null, url: String(r.url), source: String(r.source), publishedAt: r.published_at ? String(r.published_at) : null });
      }
    }
    const related = db.prepare(
      `SELECT DISTINCT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM event_articles ea
       JOIN article_entities ae1 ON ae1.article_id = ea.article_id AND ae1.entity_type IN ('company','instrument')
       JOIN article_entities ae2 ON ae2.entity_type = ae1.entity_type AND ae2.entity_id = ae1.entity_id
       JOIN articles a ON a.article_id = ae2.article_id
       JOIN sources s ON s.source_id = a.source_id
       WHERE ea.event_id = ? AND ae2.article_id NOT IN (SELECT article_id FROM event_articles WHERE event_id = ?)
       ORDER BY a.published_at DESC LIMIT 4`,
    ).all(eventId, eventId) as Array<Record<string, unknown>>;
    for (const r of related) {
      const id = String(r.article_id);
      if (ids.includes(id)) continue;
      ids.push(id);
      items.push({ sourceId: id, title: String(r.title), summary: r.summary ? String(r.summary) : null, url: String(r.url), source: String(r.source), publishedAt: r.published_at ? String(r.published_at) : null });
      if (items.length >= 4) break;
    }
  }
  return items;
}

function marketEvidence(db: Db, symbol: string): EvidenceItem[] {
  const quote = getQuote(db, symbol);
  const bars = getBars(db, symbol, 65);
  // Use the quote price as P_t so evidence and packet calculations agree.
  const lastPrice = quote?.price ?? bars[bars.length - 1]?.close ?? null;
  const ret = (days: number) => {
    if (bars.length < 2 || lastPrice === null) return null;
    const start = bars[Math.max(0, bars.length - 1 - days)].close;
    return start ? Number((((lastPrice - start) / start) * 100).toFixed(2)) : null;
  };
  const company = getCompanyBySymbol(db, symbol);
  const items: EvidenceItem[] = [];
  if (quote) {
    items.push({
      sourceId: `market:${symbol}`,
      title: `${symbol} 最新 ${quote.price}（${quote.changePct ?? 0}%）`,
      summary: `5 日 ${ret(5)}% · 20 日 ${ret(20)}% · 60 日 ${ret(60)}%；状态 ${quote.freshness}/${quote.marketStatus}；来源 ${quote.source}`,
      url: '',
      source: quote.source,
      publishedAt: quote.asOf,
    });
  }
  const articles = db
    .prepare(
      `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
       JOIN sources s ON s.source_id = a.source_id
       WHERE ae.entity_type = 'company' AND ae.entity_id = ? ORDER BY a.published_at DESC LIMIT 5`,
    )
    .all(company?.companyId ?? '') as Array<Record<string, unknown>>;
  for (const a of articles) {
    items.push({
      sourceId: String(a.article_id),
      title: String(a.title),
      summary: a.summary ? String(a.summary) : null,
      url: String(a.url),
      source: String(a.source),
      publishedAt: a.published_at ? String(a.published_at) : null,
    });
  }
  if (company) {
    const facts = db
      .prepare(
        `SELECT label, value, unit, period_end FROM financial_facts WHERE company_id = ? AND period_type='FY'
         ORDER BY period_end DESC LIMIT 6`,
      )
      .all(company.companyId) as Array<Record<string, unknown>>;
    for (const f of facts) {
      items.push({
        sourceId: `fact:${company.companyId}:${String(f.label)}`,
        title: `${String(f.label)} ${String(f.value)} ${String(f.unit)}（${String(f.period_end)}）`,
        summary: 'SEC XBRL 年度事实',
        url: '',
        source: 'SEC EDGAR',
        publishedAt: String(f.period_end),
      });
    }
  }
  return items;
}

function macroEvidence(db: Db, seriesId: string): EvidenceItem[] {
  const s = db.prepare('SELECT title, unit, frequency FROM macro_series WHERE series_id = ?').get(seriesId) as
    | { title: string; unit: string | null; frequency: string | null }
    | undefined;
  const obs = db
    .prepare('SELECT date, value FROM macro_observations WHERE series_id = ? ORDER BY date DESC LIMIT 6')
    .all(seriesId) as Array<{ date: string; value: number | null }>;
  if (!s || !obs.length) return [];
  return [
    {
      sourceId: `macro:${seriesId}`,
      title: `${s.title} 最新 ${obs[0].value ?? '—'}（${obs[0].date}）`,
      summary: `单位 ${s.unit ?? '—'} · 频率 ${s.frequency ?? '—'} · 近期：${obs.slice(0, 5).map((o) => `${o.date}=${o.value ?? '—'}`).join(', ')}`,
      url: '',
      source: 'FRED',
      publishedAt: obs[0].date,
    },
  ];
}

export function evidenceForTopic(db: Db, topic: BriefingTopic): EvidenceItem[] {
  if (topic.kind === 'event') return eventEvidence(db, topic.ref);
  if (topic.kind === 'mover' || topic.kind === 'sector') return marketEvidence(db, topic.ref);
  return macroEvidence(db, topic.ref);
}

type GenerateFn = (input: { system: string; user: string }) => Promise<{ raw: string; promptTokens: number; completionTokens: number }>;

function parseJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const s = trimmed.indexOf('{');
    const e = trimmed.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try {
        return JSON.parse(trimmed.slice(s, e + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}
function arr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 8) : [];
}

export async function generateBriefing(
  db: Db,
  topic: BriefingTopic,
  generate?: GenerateFn,
): Promise<{ status: string; briefingId: string | null; title: string | null; message?: string }> {
  const evidence = evidenceForTopic(db, topic);
  if (evidence.length < BRIEFING_PROMPT.minEvidence) {
    return { status: 'insufficient', briefingId: null, title: null, message: `证据不足（${evidence.length} 条）` };
  }
  if (!isConfigured()) {
    return { status: 'unconfigured', briefingId: null, title: null, message: '未配置 DeepSeek API Key' };
  }
  const gen = generate ?? defaultGenerator(1600);
  if (!gen) return { status: 'unconfigured', briefingId: null, title: null, message: '未配置 DeepSeek API Key' };
  const user = JSON.stringify({ topic: topic.title, task: BRIEFING_PROMPT.instruction, evidence }, null, 2);
  let output;
  try {
    output = await gen({ system: BRIEFING_PROMPT.system, user });
  } catch (error) {
    log('warn', 'briefing.call_failed', { topic: topic.ref, error: (error as Error).message });
    return { status: 'error', briefingId: null, title: null, message: '模型调用失败' };
  }
  const cost = estimateCost(output.promptTokens, output.completionTokens);
  addSpendUsd(db, cost);

  const checked = validateBriefingOutput(output.raw, evidence, topic.title);
  if (checked.status !== 'ok' || !checked.payload || !checked.citations) {
    return { status: checked.status, briefingId: null, title: null, message: checked.reason };
  }
  const payload = checked.payload;
  const valid = checked.citations;

  const id = newId('brief');
  db.prepare(
    `INSERT INTO briefings (briefing_id, topic_kind, topic_ref, title, payload_json, citations_json, prompt_id, prompt_version, model, cost_usd, status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, topic.kind, topic.ref, payload.title, JSON.stringify(payload), JSON.stringify(valid), BRIEFING_PROMPT.id, BRIEFING_PROMPT.version, 'deepseek-chat', cost, 'ok');
  return { status: 'ok', briefingId: id, title: payload.title };
}

export type BriefingCheck =
  | { status: 'ok'; payload: BriefingPayload; citations: Citation[]; reason?: string }
  | { status: 'invalid' | 'insufficient'; payload?: undefined; citations?: undefined; reason: string };

/** Deterministic validation of a model output against the evidence pack (used by eval + runtime). */
export function validateBriefingOutput(raw: string, evidence: EvidenceItem[], fallbackTitle = ''): BriefingCheck {
  const parsed = parseJson(raw);
  if (!parsed) return { status: 'invalid', reason: 'model output is not JSON' };

  const { valid } = validateCitations(parsed.citations, evidence);
  if (!valid.length) return { status: 'insufficient', reason: 'no verifiable citation' };

  const payload: BriefingPayload = {
    title: str(parsed.title) || fallbackTitle,
    whatHappened: str(parsed.whatHappened),
    whyItMatters: str(parsed.whyItMatters),
    mechanism: arr(parsed.mechanism),
    terms: Array.isArray(parsed.terms)
      ? parsed.terms
          .map((t) => ({ term: str((t as Record<string, unknown>).term), plain: str((t as Record<string, unknown>).plain) }))
          .filter((t) => t.term && t.plain)
          .slice(0, 8)
      : [],
    watch: arr(parsed.watch),
    uncertainties: arr(parsed.uncertainties),
  };
  if (!payload.whatHappened || !payload.whyItMatters) return { status: 'invalid', reason: 'missing whatHappened/whyItMatters' };
  return { status: 'ok', payload, citations: valid };
}

export function listBriefings(db: Db, limit = 20) {
  const rows = db.prepare("SELECT b.*, p.concepts_json FROM briefings b LEFT JOIN research_packets p ON p.packet_id = b.packet_id WHERE b.status='ok' ORDER BY b.created_at DESC LIMIT ?").all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    briefingId: String(r.briefing_id),
    topicKind: String(r.topic_kind),
    topicRef: r.topic_ref ? String(r.topic_ref) : null,
    title: String(r.title),
    payload: JSON.parse(String(r.payload_json)) as BriefingPayload,
    citations: JSON.parse(String(r.citations_json)) as Citation[],
    costUsd: Number(r.cost_usd),
    createdAt: String(r.created_at),
    status: String(r.status),
    reviewState: r.review_state ? String(r.review_state) : null,
    review: r.review_json ? (JSON.parse(String(r.review_json)) as Array<{ location: string; type: string; severity: string; suggestion: string }> | unknown) : null,
    checks: r.checks_json ? (JSON.parse(String(r.checks_json)) as Array<{ key: string; label: string; passed: boolean; detail?: string }>) : [],
    qualityScore: r.quality_score === null || r.quality_score === undefined ? null : Number(r.quality_score),
    contentLevel: r.content_level ? String(r.content_level) : null,
    levelReason: r.level_reason ? String(r.level_reason) : null,
    concepts: r.concepts_json ? (JSON.parse(String(r.concepts_json)) as Array<{ conceptId: string; title: string; reason: string }>) : [],
  }));
}

export function todayBriefings(db: Db) {
  return listBriefings(db, 12).filter((b) => b.createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10));
}

/** Daily automation: at most `limit` teaching briefs per calendar day. */
export async function ensureDailyBriefings(db: Db, limit = 2): Promise<number> {
  if (!isConfigured()) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const existing = (db.prepare("SELECT COUNT(*) AS n FROM briefings WHERE created_at LIKE ?").get(`${today}%`) as { n: number }).n;
  if (existing >= limit) return 0;
  const topics = selectTopics(db, limit).filter((t) => {
    const row = db.prepare("SELECT 1 FROM briefings WHERE topic_ref = ? AND created_at LIKE ?").get(t.ref, `${today}%`);
    return !row;
  });
  let made = 0;
  for (const topic of topics.slice(0, limit - existing)) {
    const result = await generateBriefing(db, topic);
    if (result.status === 'ok') made += 1;
  }
  return made;
}

export const ANALYSIS_PROMPT = {
  id: 'news.analysis',
  version: 2,
  system: `你是一家严肃财经媒体的资深撰稿人，读者是聪明但没有金融专业背景的人。写一篇可以拿进教室讨论的新闻分析。
硬性要求：
- 第一句必须是这条新闻里最具体的事实或数字，不要背景铺垫。
- 段落数与篇幅按目标形态执行（见下方 FORM 指令）；纯散文，不用小标题、不用项目符号、不用"首先/其次/最后"。
- 每一段只做一件事：事实、机制、市场如何定价、反方、接下来看什么。
- 至少出现一个具体数字或时间点，且只能来自给定证据。
- 必须有一段明确写出"这可能不是原因/还有别的解释"。
- 不要形容词堆砌，不要"这标志着""无疑""众所周知"。
- 结尾落在可观察的指标或判断边界上，不要喊口号，也不要向读者提问。
- 中文，克制、准确、有画面感。
- 句子节奏：平均句长 25–35 字，一句只讲一个判断；超过 45 字的句子必须拆开。长短句交替，不要连续三段都是长句。
- 段落：每段 3–5 句，第一句给事实，第二句给解释，最后一句给边界或反面。
- 每篇最多用两次“可能/或许/似乎/有望”；能确定就直说，不能确定就说明缺什么数据。
- 归属要具体：用“据 CNBC 报道”“公司在 10-Q 中披露”“Nasdaq 报价显示”，不要只写“有消息称”。
- 没有新闻、公告或分析师数据时，不要写“更合理的解释是/这说明市场在…”；直接写“无法判断原因”，只陈述价格事实与缺失的数据。
- 年度财报数字（EPS、总资产、应收账款等）只写“某财年/截至某日为多少”，不得用“对应当日股价/意味着估值”连接；如必须并列，明确写“两者口径不同，不可直接相除”。
- 全文最多两个分析性判断；每个判断必须有证据包里的具体来源，找不到来源就删掉，改写“无法判断”。
- 不要写“市场在重新评估/投资者担忧/资金在流出”这类没有主体的心理归因，除非证据里有分析师或报道原话。
- 标题要准确、有信息量：事件稿用新闻标题，行情稿只陈述价格与一个已核实的事实；不设悬念、不做教程腔。
- 引用财务事实必须写字段名与期间，例如“据 SEC XBRL，2025-12-27 期末的流通普通股为…”。不得写“截至某日”，除非证据明确该日期就是财年截止日；不得暗示年度数据可与当日股价直接相乘。
- 禁止列举“指数调整、期权到期、大宗交易”等未证实机制；只能写“交易层面因素”，并注明未经证实。
- 引用区间收益必须带起止日期，格式如“5 日（2026-11-27 至 2026-12-04）+6.15%”，日期取自 calculations.inputs；不得只写百分比。
- 不要在同一段并列 EPS 与流通股数；如需引用，单独说明“仅年度截面参考，与当日股价无关”。
- 正文只能写 evidence 中出现的事实。不得添加 evidence 没有的产品名、故障、广告收入、分析师观点或时间线；每句事实必须能对应某条 evidence 的 title/summary/publishedAt。
- 一句只归属一个来源；不得把 WSJ 与 CNBC 的报道混写成“多家媒体称”，除非 evidence 中确实有多条。
- 日期使用 evidence.publishedAt 的原值（可注明 UTC）；不得改写为相邻日期。
- 标题与导语只能复述 evidence 中明确出现的表述，不得升级措辞（例如把“收入疲弱”写成“未达内部目标”）。
- 不得提及 evidence 未出现的 IPO、内部目标、融资、估值、裁员人数等具体事项。
- evidence.title 是媒体标题，不是当事人的原话；不得把标题短语加引号归给个人。转述标题时写“据 TechCrunch 标题”，不要写“某某称”。
- 转述标题不得加强语气：aren’t merging yet 只能写成“尚未合并”，不能写成“尚未接近达成协议”。
- 正文不得出现 packet、calculations、market、evidence 等内部字段名；改写成“现有证据未包含当日价格或区间数据”。
- 美元单位换算：1 billion USD = 10 亿美元。把 B 写成“亿”时必须 ×10；不确定就保留“USD 63.06B”，不要换算。
- 不得添加 evidence 没有的时间先后（“随后”“在…之后不久”“同日”）；只能写来源明确给出的日期。
- 转述标题只保留原词含义，不得替换成近义概念（“faults its own bosses”不能写成“高层基调”）。
- 提到 8-K/10-Q/10-K/12b-25 等申报前，必须确认 packet.evidence 中确实有该 form；没有就完全不提申报。
- 标题不要用“新手也能看懂 / 一文看懂 / 机制拆解 / 深度解析 / 揭秘”这类教程腔或点击诱饵表述；直接说发生了什么、幅度多大、关键变量是什么。
- 禁止自行计算比率（PE、利润率、ROIC 等）；只能引用给定数字，或写成“粗略估算”并同时给出分子、分母与各自期间。
- 跨期比较（如用年度 EPS 对比当日股价）必须写明两个日期与口径，否则不要写。
- 理论推断不能写成已观察事实；没有波动率数据时，不要判断某次日涨跌“正常/异常”。
- 不要用“这意味着”“说明”把相关性直接升级为因果；改用“可能”“更合理的解释是”，并给出替代解释。
- 正文中的最新价只能使用 packet.market 里的价格；涨跌幅与区间收益只能使用 packet.calculations 的数值，不得混用其他来源或自行重算。
- 当日行情文章不要引用年度财报数字；如必须引用，写明“年度截面、非当日信息”，并说明披露时间与数据期间的差别。
返回严格 JSON：{"title":string,"dek":string,"body":string[],"counterpoint":string,"watch":string[],"knowledge":{"term":string,"field":string,"plain":string,"conceptId":string}|null,"citations":[{"sourceId":string,"quote":string}]}
citation.quote 必须逐字来自该来源的标题或摘要。`,
} as const;

export type KnowledgeNote = { term: string; field: string; plain: string; conceptId?: string };
export type AnalysisPayload = { title: string; dek: string; body: string[]; counterpoint: string; watch: string[]; knowledge?: KnowledgeNote | null };

const FORM_RULES: Record<'news_brief'|'business_explainer'|'deep_dive', string> = {
  news_brief: `FORM: News Brief（新闻简报）
- 3–5 段，约 500–800 个中文字；只回答：发生了什么、为什么值得关注、目前还不知道什么。
- 不强行写机制、不强行写反方、不堆财务数据；没有可靠原因就写没有。
- 如一个概念是理解事件的关键，在正文中用一两句自然解释，并在 knowledge 里给出该概念；否则 knowledge 为 null。`,
  business_explainer: `FORM: Business Explainer（商业解读）
- 5–7 段，约 900–1400 个中文字；必须解释：事件、商业机制、利益相关方、市场如何定价、最强反方、接下来看什么。
- 至少一段把机制讲清楚：钱如何流动、成本/收入如何变化、谁承担风险。
- 选择恰好一个对理解本事件最关键的概念，在正文中结合事件解释，并写入 knowledge；不要罗列概念。`,
  deep_dive: `FORM: Deep Dive（深度专题）
- 7–9 段，约 1500–2200 个中文字；在 Explainer 基础上增加：背景/历史、产业链或跨公司联系、不同解释、判断边界。
- 不重复同一判断；每一段都要提供新事实、新机制或新反方。
- 仍只选一个核心概念写入 knowledge，在正文中自然解释；不要把文章写成教材。`,
};

function analysisSystem(target: 'news_brief'|'business_explainer'|'deep_dive'): string {
  return `${ANALYSIS_PROMPT.system}

${FORM_RULES[target]}

KNOWLEDGE 规则：
- knowledge.term 是概念名；field 是学科（如 会计与财务、公司金融、市场微观结构）；plain 是用当前事件解释该概念的两三句话；conceptId 只在 packet.concepts 里存在时填写，否则省略。
- 正文必须已经自然解释过这个概念；knowledge 是给读者的补充，不是替代正文解释。
- 不要为了凑知识卡片而发明概念。`;
}

function chooseTargetLevel(topic: { kind: string }, packet: ReturnType<typeof buildPacket>): 'news_brief'|'business_explainer'|'deep_dive' {
  const sources = new Set(packet.evidence.map((e) => e.source).filter(Boolean));
  const news = packet.evidence.filter((e) => !/^(market|fact|sec|kb):/.test(e.sourceId));
  if (topic.kind === 'mover' && news.length === 0) return 'news_brief';
  if (topic.kind === 'mover') return news.length >= 3 && sources.size >= 3 ? 'business_explainer' : 'news_brief';
  if (news.length >= 4 && sources.size >= 4) return 'deep_dive';
  return 'business_explainer';
}

const AI_TELLS = ['值得注意的是', '总而言之', '综上所述', '在当今', '随着', '无疑', '众所周知', '这标志着', '不可否认'];

function strayPercents(text: string, packet: ReturnType<typeof buildPacket>): string[] {
  const allowed = new Set<number>();
  for (const m of JSON.stringify(packet).matchAll(/-?\d+(?:\.\d+)?/g)) allowed.add(Math.abs(Number(m[0])));
  const list: string[] = [];
  for (const m of text.matchAll(/(\d+\.\d+)\s*%/g)) {
    const v = Number(m[1]);
    if (![...allowed].some((a) => Math.abs(a - Math.abs(v)) < 0.02)) list.push(`${m[1]}%`);
  }
  return list;
}

export function lintAnalysis(text: string): string[] {
  const problems: string[] = [];
  for (const w of AI_TELLS) if (text.includes(w)) problems.push(`banned: ${w}`);
  const CLICKBAIT = /新手也能看懂|新手如何|如何理解|一文看懂|一文读懂|机制拆解|深度解析|揭秘|你必须知道|彻底搞懂|看懂这篇就够了/;
  if (CLICKBAIT.test(text)) problems.push('clickbait phrasing');
  if (/[！!]/.test(text)) problems.push('no exclamation marks');
  return problems;
}



/** Deterministic rhythm edit: split over-long Chinese sentences at clause marks. */
function tightenSentence(sentence: string): string {
  let s = sentence;
  for (let guard = 0; guard < 4 && s.length > 46; guard += 1) {
    const mid = s.length / 2;
    let best = -1;
    for (const mark of ['，', '；']) {
      let idx = s.indexOf(mark, Math.max(0, Math.floor(mid - 18)));
      if (idx < 0) idx = s.lastIndexOf(mark, Math.floor(mid + 18));
      if (idx > 12 && idx < s.length - 12) {
        const left = s.slice(0, idx);
        const right = s.slice(idx + 1);
        if (/(披露|报道|表示|称|公告|数据显示|标题|摘要|写道|引述)$/.test(left)) continue;
        if (/^(据|根据|按照|数据显示)/.test(right.trim())) continue;
        best = idx; break;
      }
    }
    if (best < 0) break;
    s = `${s.slice(0, best)}。${s.slice(best + 1)}`;
  }
  return s;
}

function tightenProse(text: string): string {
  return text.split(/(?<=[。！？])/).map((sent) => tightenSentence(sent)).join('');
}


export function allowedPercents(packet: ReturnType<typeof buildPacket>): number[] {
  const vals = new Set<number>();
  for (const c of packet.calculations) {
    const n = Number.parseFloat(String(c.value).replace('%', ''));
    if (Number.isFinite(n)) vals.add(Math.abs(n));
  }
  return [...vals];
}

/** Replace near-miss percentages with the packet's value; report the rest. */
export function normalizePercents(text: string, allowed: number[]): { text: string; bad: string[] } {
  const bad: string[] = [];
  const out = text.replace(/(\d+(?:\.\d+)?)\s*%/g, (whole, raw: string) => {
    const v = Math.abs(Number(raw));
    if (allowed.some((a) => Math.abs(a - v) <= 0.02)) return whole;
    let best: number | null = null;
    for (const a of allowed) if (best === null || Math.abs(a - v) < Math.abs(best - v)) best = a;
    if (best !== null && Math.abs(best - v) <= 0.2) return `${Number(best.toFixed(2))}%`;
    bad.push(`${raw}%`);
    return whole;
  });
  return { text: out, bad };
}


async function deleteOnlyRepair(gen: RedTeamGen, payload: AnalysisPayload, review: AiReview): Promise<AnalysisPayload | null> {
  try {
    const out = await gen({
      system: `你是校对员，只能删除，不能改写。
删除审稿意见指出的、没有来源或被改写的句子/从句。不得新增任何事实、数字、来源或时间。
保留其余句子原样；返回同样结构的 JSON（title/dek/body/counterpoint/watch）。
只返回 JSON。`,
      user: JSON.stringify({ article: payload, issues: review.issues }, null, 2),
    });
    const t = out.raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
    let raw: Record<string, unknown> | null = null;
    try { raw = JSON.parse(t) as Record<string, unknown>; } catch {
      const a = t.indexOf('{'), b = t.lastIndexOf('}');
      if (a >= 0 && b > a) { try { raw = JSON.parse(t.slice(a, b + 1)) as Record<string, unknown>; } catch { raw = null; } }
    }
    if (!raw) return null;
    const body = Array.isArray(raw.body) ? raw.body.map((x) => String(x).trim()).filter(Boolean) : [];
    if (body.length < 3) return null;
    return {
      title: String(raw.title ?? payload.title).trim(),
      dek: String(raw.dek ?? payload.dek).trim(),
      body,
      counterpoint: String(raw.counterpoint ?? payload.counterpoint).trim(),
      watch: Array.isArray(raw.watch) ? raw.watch.map(String).slice(0, 4) : payload.watch,
      knowledge: payload.knowledge ?? null,
    };
  } catch { return null; }
}


async function secondAudit(gen: RedTeamGen, payload: AnalysisPayload, packet: ReturnType<typeof buildPacket>): Promise<AiReview | null> {
  try {
    const out = await gen({
      system: `你是第二位独立审稿人，没有看过第一位审稿人的意见。
只判断：文中每个事实/数字/归属能否由 packet 直接支持；是否有把推测写成事实；标题是否超出证据。
high 仅用于：数值错误、引用不存在或与来源相反、把未发生写成事实、稻草人反方。
单位：1B USD = 10 亿美元；58.15B = 581.5 亿正确。
返回 JSON：{"verdict":"PASS|REVISE|REJECT","issues":[{"location":"","type":"","severity":"high|medium|low","suggestion":""}],"summary":""}`,
      user: JSON.stringify({ article: { title: payload.title, dek: payload.dek, body: payload.body, counterpoint: payload.counterpoint, watch: payload.watch }, evidence: packet.evidence, market: packet.market, calculations: packet.calculations, facts: packet.facts }, null, 2),
    });
    return parseAiReview(out.raw);
  } catch { return null; }
}

type RedTeamGen = (input: { system: string; user: string }) => Promise<{ raw: string; promptTokens: number; completionTokens: number }>;

export function isBlocking(review: AiReview | null): boolean {
  if (!review) return false;
  return review.verdict === 'REJECT' || review.issues.some((i) => i.severity.toLowerCase() === 'high');
}

async function reviewAndRevise(gen: RedTeamGen, payload: AnalysisPayload, packet: ReturnType<typeof buildPacket>): Promise<{ review: AiReview | null; revised: AnalysisPayload | null }> {
  try {
    const out = await gen({
      system: `你是独立审稿人。审阅下面这篇文章，并直接给出修订版。
返回严格 JSON：
{"verdict":"PASS|REVISE|REJECT","issues":[{"location":"","type":"","severity":"high|medium|low","suggestion":""}],"summary":"","revised":{"title":"","dek":"","body":[""],"counterpoint":"","watch":[""]}}
规则：
- high 仅用于：数值错误、引用不存在或与来源相反、把未发生的事写成事实、稻草人反方。
- 单位换算：1 billion USD = 10 亿美元；58.15B = 581.5 亿是正确换算，不得判为错误。
- 口径说明不足但数值正确、缺少起止日期但可复算、已标注的因果假设、修辞与风格问题，标 medium。
- 若 verdict 不是 PASS，必须在 revised 中给出修订全文；只修正问题，不新增事实、数字或来源。
- 若 PASS，revised 可为 null。`,
      user: JSON.stringify({
        article: { title: payload.title, dek: payload.dek, body: payload.body, counterpoint: payload.counterpoint, watch: payload.watch },
        packet: { facts: packet.facts, calculations: packet.calculations, counter: packet.counter, unknowns: packet.unknowns },
      }, null, 2),
    });
    const review = parseAiReview(out.raw);
    if (!review) return { review: null, revised: null };
    let revised: AnalysisPayload | null = null;
    const t = out.raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
    let raw: Record<string, unknown> | null = null;
    try { raw = JSON.parse(t) as Record<string, unknown>; } catch {
      const a = t.indexOf('{'), b = t.lastIndexOf('}');
      if (a >= 0 && b > a) { try { raw = JSON.parse(t.slice(a, b + 1)) as Record<string, unknown>; } catch { raw = null; } }
    }
    const rv = raw && typeof raw.revised === 'object' && raw.revised ? (raw.revised as Record<string, unknown>) : null;
    if (rv) {
      const body = Array.isArray(rv.body) ? rv.body.map((x) => String(x).trim()).filter(Boolean) : [];
      if (body.length) {
        revised = {
          title: String(rv.title ?? payload.title).trim(),
          dek: String(rv.dek ?? payload.dek).trim(),
          body,
          counterpoint: String(rv.counterpoint ?? payload.counterpoint).trim(),
          watch: Array.isArray(rv.watch) ? rv.watch.map(String).slice(0, 4) : payload.watch,
        };
      }
    }
    return { review, revised };
  } catch {
    return { review: null, revised: null };
  }
}


export async function generateAnalysis(db: Db, topic: BriefingTopic) {
  if (!isConfigured()) return { status: 'unconfigured', briefingId: null, message: '未配置 DeepSeek API Key' };
  if (topic.kind === 'mover' || topic.kind === 'event') {
    try {
      let companyId: string | undefined;
      if (topic.kind === 'mover') {
        companyId = (db.prepare('SELECT company_id FROM companies WHERE ticker=?').get(topic.ref) as { company_id: string } | undefined)?.company_id;
      } else {
        const ev = db.prepare('SELECT title FROM events WHERE event_id=?').get(topic.ref) as { title: string } | undefined;
        if (ev) {
          const t = ev.title.toLowerCase();
          const companies = db.prepare('SELECT company_id, ticker, name FROM companies').all() as Array<{ company_id: string; ticker: string; name: string }>;
          companyId = companies.find((c) => t.includes(c.ticker.toLowerCase()) || (c.name.length > 3 && t.includes(c.name.split(' ')[0].toLowerCase())))?.company_id;
        }
      }
      if (companyId) {
        const { syncFilings } = await import('../infrastructure/sync.ts');
        await syncFilings(db, [companyId]);
        const { ensureFilingTexts } = await import('./filings.ts');
        await ensureFilingTexts(db, companyId);
      }
    } catch { /* best effort; packet still works without filings */ }
  }
  const runId = startRun(db, topic);
  const packet = buildPacket(db, topic);
  savePacket(db, packet);
  const research = researchGate(packet);
  if (!research.ok) {
    finishRun(db, runId, 'hold', research.reasons);
    return { status: 'held', briefingId: null, message: `研究未完成：${research.reasons.join('；')}` };
  }
  const evidence = packet.evidence;
  if (evidence.length < (topic.kind === 'event' ? 1 : 2)) return { status: 'insufficient', briefingId: null, message: '证据不足' };
  if (topic.kind === 'mover') {
    const news = evidence.filter((e) => !/^(market|fact|sec|kb):/.test(e.sourceId));
    if (!news.length) return { status: 'held', briefingId: null, message: '仅有行情数据，不构成 Lead Story；应进入 Market Intelligence' };
  }
  const target = chooseTargetLevel(topic, packet);
  const gen = defaultGenerator(1800);
  if (!gen) return { status: 'unconfigured', briefingId: null, message: '未配置 DeepSeek API Key' };

  const user = JSON.stringify({ topic: topic.title, targetLevel: target, evidence, market: packet.market, calculations: packet.calculations, facts: packet.facts, counter: packet.counter, unknowns: packet.unknowns, concepts: packet.concepts }, null, 2);
  let out;
  try { out = await gen({ system: analysisSystem(target), user }); } catch (e) { return { status: 'error', briefingId: null, message: (e as Error).message }; }
  const cost = estimateCost(out.promptTokens, out.completionTokens);
  addSpendUsd(db, cost);

  let raw: Record<string, unknown> | null = null;
  const t = out.raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try { raw = JSON.parse(t) as Record<string, unknown>; } catch {
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { raw = JSON.parse(t.slice(a, b + 1)) as Record<string, unknown>; } catch { raw = null; } }
  }
  if (!raw) return { status: 'invalid', briefingId: null, message: '模型输出不是 JSON' };

  let { valid } = validateCitations(raw.citations, evidence);
  if (!valid.length) return { status: 'insufficient', briefingId: null, message: '没有可核验引用' };

  const body = Array.isArray(raw.body) ? raw.body.map((x) => String(x).trim()).filter(Boolean) : [];
  let payload: AnalysisPayload = {
    title: String(raw.title ?? '').trim(),
    dek: String(raw.dek ?? '').trim(),
    body,
    counterpoint: String(raw.counterpoint ?? '').trim(),
    watch: Array.isArray(raw.watch) ? raw.watch.map(String).slice(0, 4) : [],
    knowledge: (() => {
      const k = raw.knowledge as Record<string, unknown> | null | undefined;
      if (!k || typeof k !== 'object') return null;
      const term = String(k.term ?? '').trim();
      const plain = String(k.plain ?? '').trim();
      if (!term || !plain) return null;
      return { term, field: String(k.field ?? '').trim(), plain, ...(k.conceptId ? { conceptId: String(k.conceptId) } : {}) };
    })(),
  };
  payload = { ...payload, body: payload.body.map((p) => tightenProse(p)), counterpoint: tightenProse(payload.counterpoint) };
  const allowed = allowedPercents(packet);
  const badNums: string[] = [];
  const fix = (t: string) => { const r = normalizePercents(t, allowed); badNums.push(...r.bad); return r.text; };
  payload = { ...payload, title: fix(payload.title), dek: fix(payload.dek), body: payload.body.map(fix), counterpoint: fix(payload.counterpoint), watch: payload.watch.map(fix) };
  if (badNums.length) {
    const bad = [...new Set(badNums)];
    try {
      const repair = await gen({
        system: `${ANALYSIS_PROMPT.system}

上一版正文里的百分比与给定计算不一致：${bad.join('、')}。只做数字校正，不改结构、不加新事实、不改引用；所有百分比必须与 calculations 完全一致。返回同样的 JSON 结构。`,
        user: JSON.stringify({ article: payload, calculations: packet.calculations, evidence }, null, 2),
      });
      const rt = repair.raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
      let rj: Record<string, unknown> | null = null;
      try { rj = JSON.parse(rt) as Record<string, unknown>; } catch {
        const a = rt.indexOf('{'), b = rt.lastIndexOf('}');
        if (a >= 0 && b > a) { try { rj = JSON.parse(rt.slice(a, b + 1)) as Record<string, unknown>; } catch { rj = null; } }
      }
      if (rj) {
        const rbody = Array.isArray(rj.body) ? rj.body.map((x) => String(x).trim()).filter(Boolean) : [];
        if (rbody.length >= 3) {
          payload = {
            title: String(rj.title ?? payload.title).trim(),
            dek: String(rj.dek ?? payload.dek).trim(),
            body: rbody,
            counterpoint: String(rj.counterpoint ?? payload.counterpoint).trim(),
            watch: Array.isArray(rj.watch) ? rj.watch.map(String).slice(0, 4) : payload.watch,
            knowledge: payload.knowledge ?? null,
          };
          payload = { ...payload, body: payload.body.map(tightenProse), counterpoint: tightenProse(payload.counterpoint) };
          badNums.length = 0;
          const fix2 = (t: string) => { const r = normalizePercents(t, allowed); badNums.push(...r.bad); return r.text; };
          payload = { ...payload, title: fix2(payload.title), dek: fix2(payload.dek), body: payload.body.map(fix2), counterpoint: fix2(payload.counterpoint), watch: payload.watch.map(fix2) };
        }
      }
    } catch { /* fall through */ }
    if (badNums.length) return { status: 'held', briefingId: null, message: '数字核验未通过，未发布' };
  }
  const all = [payload.title, payload.dek, ...payload.body, payload.counterpoint].join('\n');
  const problems = lintAnalysis(all);
  const FORM_RE = /\b(8-K|10-Q|10-K|12b-25|20-F|6-K|S-1|DEF 14A|13F)\b/gi;
  const forms = new Set([...all.matchAll(FORM_RE)].map((m) => m[1].toUpperCase()));
  const packetForms = new Set([...JSON.stringify(packet.evidence).toUpperCase().matchAll(FORM_RE)].map((m) => m[1].toUpperCase()));
  const missingForms = [...forms].filter((f) => !packetForms.has(f));
  if (missingForms.length) { finishRun(db, runId, 'hold', ['提到未采集的申报']); return { status: 'held', briefingId: null, message: `正文提到证据包中不存在的申报：${missingForms.join('、')}` }; }

  // A phrase that only appears in a headline may not be presented as a direct quote.
  const quotes = [...all.matchAll(/[“"]([^”"]{6,120})[”"]/g)].map((m) => m[1]).filter((q) => /[A-Za-z]/.test(q));
  for (const q of quotes) {
    const inTitle = packet.evidence.some((e) => e.title.toLowerCase().includes(q.toLowerCase()));
    const inSummary = packet.evidence.some((e) => (e.summary ?? '').toLowerCase().includes(q.toLowerCase()));
    if (inTitle && !inSummary) {
      const at = all.indexOf(q);
      const sentence = all.slice(Math.max(0, at - 120), at + q.length + 20);
      if (!sentence.includes('标题')) return { status: 'held', briefingId: null, message: '把标题短语当作直接引语；需标注“据…标题”' };
    }
  }
  const stray = strayPercents(all, packet);
  if (stray.length) problems.push(`unsupported percentages: ${stray.slice(0, 4).join(', ')}`);
  if (!payload.title || payload.body.length < 3) problems.push('body needs >=3 paragraphs');
  if (problems.length) return { status: 'style_rejected', briefingId: null, message: problems.join('; ') };

  const prose = scoreProse(payload.title, payload.dek, payload.body, payload.counterpoint);
  if (prose.score < 80) {
    finishRun(db, runId, 'hold', [`文风 ${prose.score} < 80`]);
    return { status: 'held', briefingId: null, message: `文风 ${prose.score} 分，低于 80：${prose.issues.join('；')}` };
  }
  const readability = scoreReadability(payload);
  let quality = evaluateAnalysis({ body: payload.body, counterpoint: payload.counterpoint, watch: payload.watch, citations: valid, evidence });
  const verdict = reviewPacket(db, packet, quality.checks);
  if (verdict === 'REJECT') return { status: 'rejected', briefingId: null, message: '反方审查拒绝发布' };

  // One combined review+revise call: reviewer returns issues and a corrected draft.
  let aiReview: AiReview | null = null;
  const redPrompt = loadPrompt('v1/red-team.md');
  const redGen = redTeamGenerator(2200) as RedTeamGen | null;
  if (redPrompt && redGen) {
    const rr = await reviewAndRevise(redGen, payload, packet);
    aiReview = rr.review;
    // The reviewer's rewrite is intentionally not adopted: it can change figures and
    // leave the stored issue list describing a different draft. Its role is to judge.
  }
  // Drop stale review items whose cited numbers no longer appear in the final text
  // (the reviewer saw an earlier draft; the revision changed the figures).
  if (aiReview) {
    const finalText = [payload.title, payload.dek, ...payload.body, payload.counterpoint].join(' ');
    aiReview = {
      ...aiReview,
      issues: aiReview.issues.filter((i) => {
        const cited = [...i.suggestion.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => `${m[1]}%`);
        return !cited.length || cited.some((n) => finalText.includes(n));
      }),
    };
  }
  const highIssues = (aiReview?.issues ?? []).filter((i) => i.severity.toLowerCase() === 'high');
  if (highIssues.length || aiReview?.verdict === 'REJECT') {
    db.prepare('UPDATE research_packets SET review_json=? WHERE packet_id=?').run(JSON.stringify({ checks: quality.checks, ai: aiReview }), packet.packetId);
    return { status: 'held', briefingId: null, message: '未达到发布标准，未发布' };
  }

  const secondGen = redTeamGenerator(1800) as RedTeamGen | null;
  const second = secondGen ? await secondAudit(secondGen, payload, packet) : null;
  if (second && (second.verdict === 'REJECT' || second.issues.some((i) => i.severity.toLowerCase() === 'high'))) {
    db.prepare('UPDATE research_packets SET review_json=? WHERE packet_id=?').run(JSON.stringify({ checks: quality.checks, ai: aiReview, second }), packet.packetId);
    finishRun(db, runId, 'hold', ['二审发现高严重度问题']);
    return { status: 'held', briefingId: null, message: '第二位审稿人发现高严重度问题' };
  }

  const hasNews = packet.evidence.some((e) => !/^(market|fact|sec|kb):/.test(e.sourceId));
  const level = decideLevel({ topicKind: topic.kind, targetLevel: target, packet, reviewVerdict: aiReview?.verdict ?? null, proseScore: prose.score, readabilityScore: readability.score, hasNews, bodyParagraphs: payload.body.length });
  if (level.level === 'hold') {
    finishRun(db, runId, 'hold', level.reasons);
    return { status: 'held', briefingId: null, message: level.reasons.join('；') };
  }

  const id = newId('brief');
  db.prepare(
    `INSERT INTO briefings (briefing_id, topic_kind, topic_ref, title, payload_json, citations_json, prompt_id, prompt_version, model, cost_usd, status, checks_json, quality_score, packet_id, content_level, level_reason, gate_results)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, topic.kind, topic.ref, payload.title, JSON.stringify(payload), JSON.stringify(valid), ANALYSIS_PROMPT.id, ANALYSIS_PROMPT.version, 'deepseek-chat', cost, 'ok', JSON.stringify(quality.checks), quality.score, packet.packetId, level.level, level.reasons.join('；'), JSON.stringify({ research: research.reasons, prose: prose.score, readability: readability.score, review: aiReview?.verdict ?? null }));
  finishRun(db, runId, level.level, level.reasons);
  db.prepare('UPDATE briefings SET review_state=?, review_json=? WHERE briefing_id=?').run(
    aiReview ? (highIssues.length ? 'revise' : 'pass') : 'unreviewed',
    aiReview ? JSON.stringify(aiReview) : null,
    id,
  );
  return { status: 'ok', briefingId: id, title: payload.title };
}

/** Professional news analysis every 3 hours, max 6/day. */
export async function ensureAnalysisCadence(db: Db): Promise<number> {
  if (!isConfigured()) return 0;
  const last = db.prepare("SELECT MAX(created_at) AS t FROM briefings WHERE prompt_id = 'news.analysis'").get() as { t: string | null };
  if (last.t && Date.now() - Date.parse(last.t) < 3 * 3600_000) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const n = (db.prepare("SELECT COUNT(*) AS n FROM briefings WHERE prompt_id='news.analysis' AND created_at LIKE ?").get(`${today}%`) as { n: number }).n;
  if (n >= 6) return 0;
  const topic = selectTopics(db, 1)[0];
  if (!topic) return 0;
  const dupe = db.prepare("SELECT 1 FROM briefings WHERE prompt_id='news.analysis' AND topic_ref=? AND created_at LIKE ?").get(topic.ref, `${today}%`);
  if (dupe) return 0;
  const result = await generateAnalysis(db, topic);
  return result.status === 'ok' ? 1 : 0;
}
