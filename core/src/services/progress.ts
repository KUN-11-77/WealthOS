import type { Db } from '../infrastructure/db.ts';

export type ProgressRow = { concept_id: string; status: string; last_studied: string; review_stage: number };

export function getProgress(db: Db, conceptId: string): ProgressRow | null {
  return (db.prepare('SELECT * FROM learning_progress WHERE concept_id=?').get(conceptId) as ProgressRow | undefined) ?? null;
}

export function listProgress(db: Db) {
  const rows = db.prepare('SELECT * FROM learning_progress ORDER BY last_studied DESC').all() as ProgressRow[];
  const counts = { studied: 0, mastered: 0 };
  for (const r of rows) counts[r.status === 'mastered' ? 'mastered' : 'studied'] += 1;
  return { items: rows, counts };
}

export function markProgress(db: Db, conceptId: string, status: 'studied' | 'mastered') {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO learning_progress (concept_id,status,last_studied,review_stage,updated_at) VALUES (?,?,?,0,?)
     ON CONFLICT(concept_id) DO UPDATE SET status=excluded.status, last_studied=excluded.last_studied, updated_at=excluded.updated_at`,
  ).run(conceptId, status, now, now);
  return getProgress(db, conceptId);
}

/** Called after a lesson is generated: mark studied and advance the review clock. */
export function touchProgress(db: Db, conceptId: string) {
  const now = new Date().toISOString();
  const existing = getProgress(db, conceptId);
  const stage = existing ? Math.min(3, existing.review_stage) : 0;
  db.prepare(
    `INSERT INTO learning_progress (concept_id,status,last_studied,review_stage,updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(concept_id) DO UPDATE SET last_studied=excluded.last_studied, review_stage=excluded.review_stage, updated_at=excluded.updated_at`,
  ).run(conceptId, existing?.status ?? 'studied', now, stage, now);
}
