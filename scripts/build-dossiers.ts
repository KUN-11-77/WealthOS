import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../core/src/infrastructure/db.ts';
import { conceptReading } from '../core/src/services/reading.ts';

const db = openDb();
const outDir = join(process.cwd(), 'data', 'dossiers');
mkdirSync(outDir, { recursive: true });
const concepts = db.prepare('SELECT concept_id, title, level FROM curriculum_concepts ORDER BY level, chapter').all() as Array<{ concept_id: string; title: string; level: number }>;
let ok = 0;
let thin = 0;
let excerpts = 0;
const report: string[] = ['# 概念精读覆盖（自动生成）', '', `概念数：${concepts.length}`, ''];
for (const c of concepts) {
  const r = conceptReading(db, c.concept_id, 5);
  const books = new Set(r.excerpts.map((e) => e.bookId));
  excerpts += r.excerpts.length;
  const good = r.excerpts.length >= 3 && books.size >= 2;
  if (good) ok += 1;
  else thin += 1;
  writeFileSync(join(outDir, `${c.concept_id}.json`), JSON.stringify(r, null, 2));
  report.push(`- ${good ? '✅' : '⚠️'} L${c.level} ${c.title} — ${r.excerpts.length} 段 / ${books.size} 本`);
}
report.push('', `达标（≥3 段且 ≥2 本）：${ok}/${concepts.length}`, `需补：${thin}`, `总段落：${excerpts}`);
writeFileSync(join(process.cwd(), 'docs', 'READING-COVERAGE.md'), report.join('\n') + '\n');
console.log(`dossiers ${concepts.length}, ok ${ok}, thin ${thin}, excerpts ${excerpts}`);
