/**
 * Intelligence Engine (blueprint §11, §23.3).
 *
 * Rules enforced here, not in prompts alone:
 *  - the model only sees evidence we actually hold (titles/summaries + source links);
 *  - every material claim must carry a citation whose quote really occurs in that source;
 *  - insufficient evidence produces a refusal, never a confident guess;
 *  - token usage and spend are recorded locally.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Db } from './db.ts';
import { REPO_ROOT } from './db.ts';
import { audit } from './audit.ts';
import { log } from './log.ts';

export type PromptDef = {
  id: string;
  version: number;
  task: 'article.summary' | 'event.compare';
  minEvidence: number;
  system: string;
  instruction: string;
};

export const PROMPTS: PromptDef[] = [
  {
    id: 'article.summary',
    version: 1,
    task: 'article.summary',
    minEvidence: 1,
    system:
      'You are a financial research assistant. Use ONLY the supplied evidence. ' +
      'Separate reported facts, source statements, and your own inference. ' +
      'If the evidence is insufficient, say so. Never invent numbers, quotes, or sources. ' +
      'Answer in Simplified Chinese. Return strict JSON: ' +
      '{"answer": string, "citations": [{"sourceId": string, "quote": string}], "unknowns": string[]}. ' +
      'Each citation.quote MUST be copied verbatim from that source title or summary.',
    instruction: 'Summarize what happened, why it matters, and what remains unverified.',
  },
  {
    id: 'event.compare',
    version: 1,
    task: 'event.compare',
    minEvidence: 2,
    system:
      'You compare multiple reports of the same event. Use ONLY the supplied evidence. ' +
      'Distinguish shared facts, narrative differences, and genuinely independent reporting; ' +
      'treat syndicated copies as one source. Never invent quotes or facts. ' +
      'Answer in Simplified Chinese. Return strict JSON: ' +
      '{"answer": string, "citations": [{"sourceId": string, "quote": string}], "unknowns": string[]}. ' +
      'Each citation.quote MUST be copied verbatim from that source title or summary.',
    instruction: 'Compare the reports: common facts, differences, and what is still unknown.',
  },
];

export type EvidenceItem = {
  sourceId: string;
  title: string;
  summary: string | null;
  url: string;
  source: string;
  publishedAt: string | null;
};

export type Citation = { sourceId: string; quote: string; url: string; source: string };
export type IntelligenceResult = {
  status: 'ok' | 'insufficient' | 'unconfigured' | 'invalid' | 'error';
  answer: string | null;
  citations: Citation[];
  unknowns: string[];
  warnings: string[];
  prompt: { id: string; version: number };
  usage?: { promptTokens: number; completionTokens: number; costUsd: number };
  message?: string;
};

const PRICE_INPUT_PER_M = 0.27;
const PRICE_OUTPUT_PER_M = 1.1;

export function estimateCost(promptTokens: number, completionTokens: number): number {
  return Number(((promptTokens / 1_000_000) * PRICE_INPUT_PER_M + (completionTokens / 1_000_000) * PRICE_OUTPUT_PER_M).toFixed(6));
}

let keyOverride: string | null | undefined;

/** Test hook: force a key (or force "no key" with null) without touching the environment. */
export function setKeyOverride(value: string | null | undefined): void {
  keyOverride = value;
}

function readKey(): string | null {
  if (keyOverride !== undefined) return keyOverride;
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
  const candidates = [join(homedir(), '.secret.json'), join(REPO_ROOT, '.secret.json')];
  for (const path of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
      const value = parsed.deepseek_api_key ?? parsed.apiKey ?? parsed.api_key ?? parsed.key;
      if (typeof value === 'string' && value.trim()) return value.trim();
    } catch {
      /* try next */
    }
  }
  return null;
}

export function isConfigured(): boolean {
  return readKey() !== null;
}

export function spendUsd(db: Db): number {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'ai.spend_usd'").get() as { value: string } | undefined;
  return row ? Number(row.value) || 0 : 0;
}

export function addSpendUsd(db: Db, cost: number): void {
  addSpend(db, cost);
}

function addSpend(db: Db, cost: number): void {
  const total = spendUsd(db) + cost;
  db.prepare("INSERT INTO settings (key, value) VALUES ('ai.spend_usd', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    total.toFixed(6),
  );
}

export function status(db: Db) {
  return {
    configured: isConfigured(),
    model: 'deepseek-chat',
    prompts: PROMPTS.map((p) => ({ id: p.id, version: p.version, minEvidence: p.minEvidence })),
    spendUsd: spendUsd(db),
    policy: '仅基于本地证据；引用原文校验；证据不足时拒答；用量与费用本地记录。',
  };
}

export type ModelOutput = { raw: string; promptTokens: number; completionTokens: number };
export type GenerateFn = (input: { system: string; user: string }) => Promise<ModelOutput>;

/** JSON body sent to the provider: evidence only, never the whole article corpus. */
export function buildUserMessage(prompt: PromptDef, evidence: EvidenceItem[], question?: string): string {
  const pack = evidence.map((e, i) => ({
    sourceId: e.sourceId,
    index: i + 1,
    source: e.source,
    title: e.title,
    summary: e.summary,
    url: e.url,
    publishedAt: e.publishedAt,
  }));
  return JSON.stringify({ task: prompt.instruction, question: question ?? null, evidence: pack }, null, 2);
}

/** A citation is valid only when its quote appears in the cited item's title/summary. */
export function validateCitations(
  rawCitations: unknown,
  evidence: EvidenceItem[],
): { valid: Citation[]; dropped: number } {
  const byId = new Map(evidence.map((e) => [e.sourceId, e]));
  const valid: Citation[] = [];
  let dropped = 0;
  if (!Array.isArray(rawCitations)) return { valid, dropped: 0 };
  for (const item of rawCitations) {
    if (!item || typeof item !== 'object') {
      dropped += 1;
      continue;
    }
    const record = item as Record<string, unknown>;
    const sourceId = typeof record.sourceId === 'string' ? record.sourceId : '';
    const quote = typeof record.quote === 'string' ? record.quote.trim() : '';
    const source = byId.get(sourceId);
    if (!source || quote.length < 4) {
      dropped += 1;
      continue;
    }
    const haystack = `${source.title} ${source.summary ?? ''}`.replace(/\s+/g, ' ');
    const needle = quote.replace(/\s+/g, ' ');
    if (!haystack.includes(needle)) {
      dropped += 1;
      continue;
    }
    valid.push({ sourceId, quote, url: source.url, source: source.source });
  }
  return { valid, dropped };
}

function parseModelJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runTask(
  db: Db,
  prompt: PromptDef,
  evidence: EvidenceItem[],
  question: string | undefined,
  generate: GenerateFn | null,
): Promise<IntelligenceResult> {
  const base = { prompt: { id: prompt.id, version: prompt.version } };
  if (evidence.length < prompt.minEvidence) {
    return {
      ...base,
      status: 'insufficient',
      answer: null,
      citations: [],
      unknowns: [],
      warnings: [],
      message: `证据不足（需要至少 ${prompt.minEvidence} 条，当前 ${evidence.length} 条），已拒答。`,
    };
  }
  const key = readKey();
  if (!key || !generate) {
    return {
      ...base,
      status: 'unconfigured',
      answer: null,
      citations: [],
      unknowns: [],
      warnings: [],
      message: '未配置模型密钥（DEEPSEEK_API_KEY 或本地 .secret.json），不生成内容。',
    };
  }

  let output: ModelOutput;
  try {
    output = await generate({ system: prompt.system, user: buildUserMessage(prompt, evidence, question) });
  } catch (error) {
    log('warn', 'intelligence.call_failed', { prompt: prompt.id, error: (error as Error).message });
    return {
      ...base,
      status: 'error',
      answer: null,
      citations: [],
      unknowns: [],
      warnings: [],
      message: '模型调用失败，未生成内容。',
    };
  }

  const costUsd = estimateCost(output.promptTokens, output.completionTokens);
  const usage = { promptTokens: output.promptTokens, completionTokens: output.completionTokens, costUsd };
  const parsed = parseModelJson(output.raw);
  if (!parsed) {
    addSpend(db, costUsd);
    return {
      ...base,
      status: 'invalid',
      answer: null,
      citations: [],
      unknowns: [],
      warnings: [],
      usage,
      message: '模型输出不是约定的 JSON，已丢弃。',
    };
  }

  const { valid, dropped } = validateCitations(parsed.citations, evidence);
  const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
  const unknowns = Array.isArray(parsed.unknowns) ? parsed.unknowns.filter((u): u is string => typeof u === 'string').slice(0, 8) : [];
  addSpend(db, costUsd);

  if (!valid.length) {
    return {
      ...base,
      status: 'insufficient',
      answer: null,
      citations: [],
      unknowns,
      warnings: dropped ? [`丢弃了 ${dropped} 条无法核验的引用`] : [],
      usage,
      message: '没有任何可核验的引用，按拒答处理。',
    };
  }

  const warnings = dropped ? [`丢弃了 ${dropped} 条无法核验的引用`] : [];
  return { ...base, status: 'ok', answer, citations: valid, unknowns, warnings, usage };
}

/** Default generator: DeepSeek chat completions, non-streaming, JSON mode. */
export function deepseekGenerate(apiKey: string, maxTokens = 800): GenerateFn {
  return async ({ system, user }) => {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(60_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!res.ok) throw new Error(`model HTTP ${res.status}`);
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      raw: body.choices?.[0]?.message?.content ?? '',
      promptTokens: body.usage?.prompt_tokens ?? 0,
      completionTokens: body.usage?.completion_tokens ?? 0,
    };
  };
}

export function defaultGenerator(maxTokens = 800): GenerateFn | null {
  const key = readKey();
  return key ? deepseekGenerate(key, maxTokens) : null;
}

function generatorOrDefault(_db: Db): GenerateFn | null {
  return defaultGenerator();
}

export async function summarizeArticle(db: Db, articleId: string, generate?: GenerateFn): Promise<IntelligenceResult | null> {
  const row = db
    .prepare(
      `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM articles a JOIN sources s ON s.source_id = a.source_id WHERE a.article_id = ?`,
    )
    .get(articleId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const evidence: EvidenceItem[] = [
    {
      sourceId: String(row.article_id),
      title: String(row.title),
      summary: row.summary ? String(row.summary) : null,
      url: String(row.url),
      source: String(row.source),
      publishedAt: row.published_at ? String(row.published_at) : null,
    },
  ];
  const result = await runTask(db, PROMPTS[0], evidence, undefined, generate ?? generatorOrDefault(db));
  audit(db, 'intelligence.summarize', 'article', articleId, { status: result.status, prompt: result.prompt });
  return result;
}

export async function compareEvent(db: Db, eventId: string, generate?: GenerateFn): Promise<IntelligenceResult | null> {
  const event = db.prepare('SELECT event_id, title FROM events WHERE event_id = ?').get(eventId) as
    | { event_id: string; title: string }
    | undefined;
  if (!event) return null;
  const rows = db
    .prepare(
      `SELECT a.article_id, a.title, a.summary, a.url, a.published_at, s.name AS source
       FROM event_articles ea JOIN articles a ON a.article_id = ea.article_id
       JOIN sources s ON s.source_id = a.source_id WHERE ea.event_id = ? ORDER BY a.published_at`,
    )
    .all(eventId) as Array<Record<string, unknown>>;
  const evidence: EvidenceItem[] = rows.map((r) => ({
    sourceId: String(r.article_id),
    title: String(r.title),
    summary: r.summary ? String(r.summary) : null,
    url: String(r.url),
    source: String(r.source),
    publishedAt: r.published_at ? String(r.published_at) : null,
  }));
  const result = await runTask(db, PROMPTS[1], evidence, event.title, generate ?? generatorOrDefault(db));
  audit(db, 'intelligence.compare', 'event', eventId, { status: result.status, prompt: result.prompt });
  return result;
}
