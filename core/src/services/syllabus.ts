import type { Db } from '../infrastructure/db.ts';
import { listProgress } from './progress.ts';

type ConceptRow = { concept_id: string; title: string; module_id: string; chapter: number; alias: string | null; level: number };

/** Curriculum order: module sort, then chapter, then title. */
function orderedConcepts(db: Db): ConceptRow[] {
  return db.prepare(
    `SELECT c.concept_id, c.title, c.module_id, c.chapter, c.alias, c.level
     FROM curriculum_concepts c JOIN curriculum_modules m ON m.module_id = c.module_id
     ORDER BY c.level, m.sort, c.chapter, c.title`,
  ).all() as ConceptRow[];
}

function prereqs(db: Db): Map<string, string[]> {
  const rows = db.prepare("SELECT from_id, to_id FROM concept_edges WHERE kind='prerequisite'").all() as Array<{ from_id: string; to_id: string }>;
  const map = new Map<string, string[]>();
  for (const r of rows) {
    const arr = map.get(r.to_id) ?? [];
    arr.push(r.from_id);
    map.set(r.to_id, arr);
  }
  return map;
}

export type SyllabusItem = { conceptId: string; title: string; moduleId: string; chapter: number; lastTaught: string | null; due: string | null };

export function getSyllabus(db: Db) {
  const concepts = orderedConcepts(db);
  const pre = prereqs(db);
  const last = new Map<string, string>();
  const rows = db.prepare("SELECT concept_id, MAX(created_at) AS t FROM lessons WHERE concept_id IS NOT NULL GROUP BY concept_id").all() as Array<{ concept_id: string; t: string }>;
  for (const r of rows) last.set(r.concept_id, r.t);
  const progress = listProgress(db);
  for (const p of progress.items) {
    const existing = last.get(p.concept_id);
    if (!existing || Date.parse(p.last_studied) > Date.parse(existing)) last.set(p.concept_id, p.last_studied);
  }

  const taughtOrReady = (id: string) => {
    const ps = pre.get(id) ?? [];
    return ps.every((p) => last.has(p));
  };

  const fresh: SyllabusItem[] = [];
  for (const c of concepts) {
    if (last.has(c.concept_id)) continue;
    if (!taughtOrReady(c.concept_id)) continue;
    fresh.push({ conceptId: c.concept_id, title: c.title, moduleId: c.module_id, chapter: c.chapter, lastTaught: null, due: null });
    if (fresh.length >= 3) break;
  }

  const review: SyllabusItem[] = [];
  const now = Date.now();
  for (const c of concepts) {
    const t = last.get(c.concept_id);
    if (!t) continue;
    const days = (now - Date.parse(t)) / 86400000;
    const bucket = days >= 3 && days < 4 ? '3 天复习' : days >= 7 && days < 8 ? '7 天复习' : days >= 30 && days < 31 ? '30 天复习' : null;
    if (bucket) review.push({ conceptId: c.concept_id, title: c.title, moduleId: c.module_id, chapter: c.chapter, lastTaught: t, due: bucket });
  }

  const caseRow = fresh[0]
    ? db.prepare(`SELECT case_id, title FROM case_studies WHERE concept_ids_json LIKE ? ORDER BY RANDOM() LIMIT 1`).get(`%${fresh[0].conceptId}%`) as { case_id: string; title: string } | undefined
    : undefined;

  return {
    date: new Date().toISOString().slice(0, 10),
    newConcepts: fresh,
    review: review.slice(0, 3),
    caseStudy: caseRow ?? null,
    progress: { taught: last.size, total: concepts.length, mastered: progress.counts.mastered },
  };
}
