import { writeFileSync } from 'node:fs';
import { openDb } from '../core/src/infrastructure/db.ts';
import { copyedit } from '../core/src/services/copyedit.ts';

const db = openDb();
const rows = db.prepare("SELECT briefing_id, title, review_state, status, created_at FROM briefings WHERE status='ok' ORDER BY created_at DESC").all() as Array<{ briefing_id: string; title: string; review_state: string | null; created_at: string }>;
const lines = ['# 质量报告（自动生成）', '', `已发布：${rows.length}`, ''];
let sum = 0;
let under80 = 0;
const byState: Record<string, number> = {};
for (const r of rows) {
  const c = copyedit(db, r.briefing_id);
  sum += c.score;
  if (c.score < 80) under80 += 1;
  byState[r.review_state ?? 'none'] = (byState[r.review_state ?? 'none'] ?? 0) + 1;
  lines.push(`- ${c.score} 分 · ${r.review_state ?? 'none'} · ${c.issues.length ? c.issues.join('；') : '无'} — ${r.title}`);
}
lines.splice(3, 0, `平均文风分：${rows.length ? Math.round(sum / rows.length) : 0}`, `低于 80：${under80}`, '', '状态分布：' + Object.entries(byState).map(([k, v]) => `${k} ${v}`).join(' · '), '');
writeFileSync('docs/QUALITY-REPORT.md', lines.join('\n') + '\n');
console.log({ published: rows.length, avg: rows.length ? Math.round(sum / rows.length) : 0, under80, byState });
