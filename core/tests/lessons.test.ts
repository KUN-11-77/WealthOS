import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';

const DIR = 'data/lessons';
const lessons = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Record<string, any>);

test('lessons: ten ordered, complete teaching units', () => {
  assert.equal(lessons.length, 10);
  const orders = lessons.map((l) => Number(l.order)).sort((a, b) => a - b);
  assert.deepEqual(orders, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const l of lessons) {
    assert.ok(l.title && l.dek && l.question, `${l.id} missing title/dek/question`);
    assert.ok(Array.isArray(l.sections) && l.sections.length >= 6, `${l.id} needs >=6 sections`);
    assert.ok(Array.isArray(l.sources) && l.sources.length >= 1, `${l.id} needs a source`);
    assert.ok(l.sections.some((s: any) => /想一想/.test(s.title)), `${l.id} needs a reflection section`);
    const chars = l.sections.flatMap((s: any) => s.body).join('').match(/[\u4e00-\u9fff]/g)?.length ?? 0;
    assert.ok(chars >= 500, `${l.id} is too thin (${chars} Chinese chars)`);
    for (const src of l.sources) assert.match(src.url, /^https?:\/\//, `${l.id} bad source url`);
  }
});

test('lessons: concept links exist and ids are unique', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-lessons-'));
  const db = openDb(join(dir, 'test.sqlite'));
  try {
    const ids = new Set((db.prepare('SELECT concept_id FROM curriculum_concepts').all() as Array<{ concept_id: string }>).map((r) => r.concept_id));
    const seen = new Set<string>();
    for (const l of lessons) {
      assert.ok(!seen.has(l.id), `duplicate lesson ${l.id}`);
      seen.add(l.id);
      for (const c of l.conceptIds ?? []) assert.ok(ids.has(c), `${l.id} links missing concept ${c}`);
      const cases = new Set((db.prepare('SELECT case_id FROM case_studies').all() as Array<{ case_id: string }>).map((r) => r.case_id));
      for (const c of l.caseIds ?? []) assert.ok(cases.has(c), `${l.id} links missing case ${c}`);
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
