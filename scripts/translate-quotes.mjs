#!/usr/bin/env node
/**
 * Translate imported English quotations into Simplified Chinese with DeepSeek.
 * Resumable: translations are cached per id in data/quotes-translations.json.
 * Usage: node scripts/translate-quotes.mjs [concurrency]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = process.env.WQ_IN ? path.resolve(process.env.WQ_IN) : path.join(ROOT, 'data', 'quotes-wikiquote-raw.json');
const CACHE = process.env.WQ_CACHE ? path.resolve(process.env.WQ_CACHE) : path.join(ROOT, 'data', 'quotes-translations.json');
const OUT = process.env.WQ_OUT ? path.resolve(process.env.WQ_OUT) : path.join(ROOT, 'content', 'quotes.imported.json');
const CONCURRENCY = Number(process.argv[2] || 4);

const secret = JSON.parse(fs.readFileSync(path.join(ROOT, '.secret.json'), 'utf8')).deepseek_api_key;
const raw = JSON.parse(fs.readFileSync(RAW, 'utf8'));
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

const pending = raw.filter(item => !cache[item.id]);
console.log(`imported=${raw.length} cached=${Object.keys(cache).length} pending=${pending.length}`);

function batches(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function translate(items) {
  const lines = items.map((item, index) => `[${index + 1}] ${item.text_en}`).join('\n');
  const prompt = `将下面 ${items.length} 段英文（投资、商业、思想类名言或著作节选）逐条译成简体中文。
要求：忠实原意；保留人名、公司名与书名；不要解释、不要合并、不要增删；语气与原文一致。
只输出 JSON 数组，长度必须为 ${items.length}，每个元素是对应条目的中文译文。

${lines}`;
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${secret}`},
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [{role: 'user', content: prompt}],
      temperature: 0.2,
      max_tokens: 8000,
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  let text = payload.choices?.[0]?.message?.content?.trim() || '';
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end < 0) throw new Error('no JSON array');
  const parsed = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(parsed) || parsed.length !== items.length) throw new Error(`length ${parsed?.length} != ${items.length}`);
  return parsed.map(value => String(value).trim());
}

async function runBatch(items) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const translated = await translate(items);
      items.forEach((item, index) => { cache[item.id] = translated[index]; });
      fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
      console.log(`ok batch=${items.length} total=${Object.keys(cache).length}`);
      return;
    } catch (err) {
      lastError = err;
      await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  if (items.length > 1) {
    console.log(`split batch=${items.length}: ${lastError.message}`);
    for (const item of items) await runBatch([item]);
  } else {
    console.log(`failed id=${items[0].id}: ${lastError.message}`);
    cache[items[0].id] = '';
    fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
  }
}

const groups = [];
let current = [];
let chars = 0;
for (const item of pending) {
  const size = item.text_en.length;
  if (current.length >= 12 || chars + size > 4500) {
    groups.push(current);
    current = [];
    chars = 0;
  }
  current.push(item);
  chars += size;
}
if (current.length) groups.push(current);
console.log(`batches=${groups.length}`);

const queue = [...groups];
async function worker() {
  while (queue.length) {
    const batch = queue.shift();
    await runBatch(batch);
  }
}
await Promise.all(Array.from({length: CONCURRENCY}, worker));

const result = raw.map(item => ({...item, text_zh: cache[item.id] || ''}));
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
const missing = result.filter(item => !item.text_zh).length;
console.log(`written ${result.length} -> ${OUT}; missing translations: ${missing}`);
