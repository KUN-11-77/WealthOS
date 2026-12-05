import type { Db } from '../infrastructure/db.ts';
import { listProgress } from './progress.ts';
import { getSyllabus } from './syllabus.ts';

export type WeeklyConcept = {
  conceptId: string;
  title: string;
  lessonTitle: string | null;
  status: string | null;
  questions: string[];
};

export function getWeeklyReview(db: Db, now = new Date()) {
  const end = new Date(now);
  const start = new Date(now);
  start.setDate(start.getDate() - 6);
  const startIso = start.toISOString();
  const lessons = db.prepare(
    `SELECT l.lesson_id, l.title, l.concept_id, l.payload_json, l.created_at, c.title AS concept_title
     FROM lessons l LEFT JOIN curriculum_concepts c ON c.concept_id = l.concept_id
     WHERE l.created_at >= ? ORDER BY l.created_at DESC`,
  ).all(startIso) as Array<Record<string, unknown>>;

  const byConcept = new Map<string, WeeklyConcept>();
  for (const l of lessons) {
    const cid = l.concept_id ? String(l.concept_id) : 'unassigned';
    if (byConcept.has(cid)) continue;
    let questions: string[] = [];
    try {
      const payload = JSON.parse(String(l.payload_json)) as { questions?: string[] };
      questions = (payload.questions ?? []).slice(0, 2);
    } catch { /* ignore */ }
    byConcept.set(cid, {
      conceptId: cid,
      title: l.concept_title ? String(l.concept_title) : String(l.title),
      lessonTitle: String(l.title),
      status: null,
      questions,
    });
  }

  const prog = listProgress(db);
  const statusMap = new Map(prog.items.map((p) => [p.concept_id, p.status]));
  for (const c of byConcept.values()) c.status = statusMap.get(c.conceptId) ?? null;

  const questions = [...byConcept.values()].flatMap((c) => c.questions).slice(0, 10);
  const syllabus = getSyllabus(db);
  return {
    weekStart: start.toISOString().slice(0, 10),
    weekEnd: end.toISOString().slice(0, 10),
    concepts: [...byConcept.values()],
    questions,
    stats: { concepts: byConcept.size, mastered: prog.counts.mastered, studied: prog.counts.studied, lessons: lessons.length },
    nextWeek: syllabus.newConcepts.map((c) => c.title),
  };
}
