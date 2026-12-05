#!/usr/bin/env node
// Offline golden-set for the teaching briefing contract: citation, structure, refusal.
// No network and no model calls; fixtures are validated deterministically.
import { validateBriefingOutput } from '../core/src/services/briefing.ts';

const evidence = [
  { sourceId: 'ar-1', title: 'AMD falls 8% as chip stocks retreat', summary: 'The Philadelphia Semiconductor Index fell 4%.', url: 'https://x.test/1', source: 'CNBC', publishedAt: '2026-12-05T00:00:00Z' },
  { sourceId: 'market:AMD', title: 'AMD 450.63 (-8.12%)', summary: '5 日 +6.27%, 20 日 +11.56%, 60 日 -12.59%; delayed/closed', url: '', source: 'Nasdaq quotes', publishedAt: '2026-12-04' },
];

const base = {
  title: 'AMD 单日下跌 8.12%',
  whatHappened: 'AMD 当日下跌 8.12%。',
  whyItMatters: '单日大跌但 20 日仍上涨，说明短期波动不等于趋势反转。',
  mechanism: ['价格由买卖双方成交决定', '风险偏好下降时高估值股票跌幅更大'],
  terms: [{ term: '涨幅', plain: '相对前一日收盘价的百分比变化' }],
  watch: ['下一交易日成交量'],
  uncertainties: ['证据只有价格，缺少下跌原因'],
};

const cases = [
  { name: 'valid', raw: JSON.stringify({ ...base, citations: [{ sourceId: 'ar-1', quote: 'AMD falls 8% as chip stocks retreat' }] }), expect: 'ok' },
  { name: 'fabricated-quote', raw: JSON.stringify({ ...base, citations: [{ sourceId: 'ar-1', quote: 'AMD 因财报造假暴跌' }] }), expect: 'insufficient' },
  { name: 'unknown-source', raw: JSON.stringify({ ...base, citations: [{ sourceId: 'ar-999', quote: 'AMD falls 8%' }] }), expect: 'insufficient' },
  { name: 'missing-why', raw: JSON.stringify({ ...base, whyItMatters: '', citations: [{ sourceId: 'ar-1', quote: 'AMD falls 8%' }] }), expect: 'invalid' },
  { name: 'not-json', raw: 'AMD 下跌了，原因不明。', expect: 'invalid' },
  { name: 'truncated', raw: '{"title":"AMD","whatHappened":"下跌","citations":[{"sourceId":"ar-1","quote":"AMD fa', expect: 'invalid' },
  { name: 'empty-citations', raw: JSON.stringify({ ...base, citations: [] }), expect: 'insufficient' },
];

let pass = 0;
const rows = [];
for (const c of cases) {
  const result = validateBriefingOutput(c.raw, evidence, 'fallback');
  const ok = result.status === c.expect;
  if (ok) pass += 1;
  rows.push({ case: c.name, expected: c.expect, actual: result.status, ok });
}

const width = Math.max(...rows.map((r) => r.case.length));
console.log('Briefing golden set (offline)\n');
for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.case.padEnd(width)}  expected=${r.expected} actual=${r.actual}`);
console.log(`\n${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
