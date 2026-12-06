import { writeFileSync } from 'node:fs';
import { openDb } from '../core/src/infrastructure/db.ts';
import { jobStats, listJobs } from '../core/src/services/jobs.ts';

const db = openDb();
const stats = jobStats(db);
const jobs = listJobs(db, 10);
const sources = db.prepare(`SELECT COUNT(*) total, SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END) enabled,
  SUM(CASE WHEN enabled=1 AND (last_fetch_at IS NULL OR datetime(last_fetch_at, '+' || refresh_secs || ' seconds') < datetime('now')) THEN 1 ELSE 0 END) stale FROM sources`).get() as Record<string, unknown>;
const runs = db.prepare("SELECT status,COUNT(*) n FROM pipeline_runs GROUP BY status").all() as Array<{ status: string; n: number }>;
const editions = db.prepare('SELECT edition_date,slot,status FROM editions ORDER BY created_at DESC LIMIT 3').all() as Array<Record<string, unknown>>;
const spend = db.prepare("SELECT value FROM settings WHERE key='ai.spend_usd'").get() as { value?: string } | undefined;
const lines = [
  '# WealthOS 运行报告', '', `生成时间：${new Date().toISOString()}`, '',
  '## 队列', '', `- 状态：${stats.byStatus.map((s) => `${s.status}=${s.n}`).join(' · ') || '—'}`,
  `- 结果：${stats.byOutcome.map((s) => `${s.outcome}=${s.n}`).join(' · ') || '—'}`,
  `- 卡死 >10min：${stats.stuck} · 死信：${stats.dead}`, '',
  '## 来源', '', `- 启用 ${sources.enabled}/${sources.total} · 过期 ${sources.stale}`, '',
  '## 管线', '', `- runs：${runs.map((r) => `${r.status}=${r.n}`).join(' · ') || '—'}`, '',
  '## 日报', '', ...(editions.length ? editions.map((e) => `- ${e.edition_date} ${e.slot}：${e.status}`) : ['- 无']), '',
  `## 成本`, '', `- 累计 API：$${Number(spend?.value ?? 0).toFixed(6)}`, '',
  '## 最近任务', '', ...jobs.map((j) => `- ${j.status}/${j.outcome ?? '—'} · ${j.kind} · attempts ${j.attempts} · ${j.error ?? ''}`), '',
];
writeFileSync('docs/OPS-REPORT.md', lines.join('\n'));
console.log('wrote docs/OPS-REPORT.md');
