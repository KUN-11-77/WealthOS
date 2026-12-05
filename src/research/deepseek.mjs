import {secret, VERSION} from '../config.mjs';
import {run, setting} from '../lib/db.mjs';

export class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const PRICE = {input: 0.27 / 1_000_000, output: 1.10 / 1_000_000};

export function aiConfigured() {
  return Boolean(secret());
}

export async function chat(messages, {model = setting('ai_model', 'deepseek-chat'), maxTokens = Number(setting('ai_max_tokens', '4096')), temperature = 0.3, kind = 'general'} = {}) {
  const key = secret();
  if (!key) throw new AIError('未配置 DeepSeek API Key', 0);
  const base = setting('ai_base', 'https://api.deepseek.com').replace(/\/$/, '');
  const timeout = Number(setting('ai_timeout_s', '90')) * 1000;
  const started = Date.now();
  let response;
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${key}`},
      body: JSON.stringify({model, messages, max_tokens: maxTokens, temperature, stream: false}),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (err) {
    throw new AIError(`请求失败：${err.name === 'TimeoutError' ? '超时' : err.message}`, 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `HTTP ${response.status}`;
    const map = {401: 'API Key 无效或已过期', 402: '账户余额不足', 429: '请求过于频繁（限流）'};
    throw new AIError(map[response.status] || `DeepSeek 返回错误：${String(detail).slice(0, 160)}`, response.status);
  }
  const text = payload?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AIError('模型返回空内容', 0);
  const prompt = payload.usage?.prompt_tokens || 0;
  const completion = payload.usage?.completion_tokens || 0;
  run('INSERT INTO usage(at,model,prompt_tokens,completion_tokens,estimated_usd,kind) VALUES(?,?,?,?,?,?)',
    new Date().toISOString(), model, prompt, completion, Number((prompt * PRICE.input + completion * PRICE.output).toFixed(6)), kind);
  return {text, model, usage: {prompt, completion}, latency: Date.now() - started, version: VERSION};
}

export async function testKey() {
  const started = Date.now();
  const result = await chat([{role: 'user', content: '只回复：OK'}], {maxTokens: 8, temperature: 0, kind: 'test'});
  return {ok: true, latency: Date.now() - started, model: result.model, text: result.text.slice(0, 20)};
}
