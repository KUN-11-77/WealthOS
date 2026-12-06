import type { Db } from '../infrastructure/db.ts';
import { notify } from './notify.ts';
import { newId, log } from '../infrastructure/log.ts';
import { generateAnalysis, selectTopics } from './briefing.ts';
import { generateLesson } from './lesson.ts';
import { getSyllabus } from './syllabus.ts';
import { getWeeklyReview } from './weekly.ts';

export type Slot = 'morning' | 'closing' | 'weekly';

function hasEdition(db: Db, date: string, slot: Slot): boolean {
  return Boolean(db.prepare('SELECT 1 FROM editions WHERE edition_date=? AND slot=?').get(date, slot));
}

function record(db: Db, date: string, slot: Slot, status: string, briefingId: string | null, lessonId: string | null, note?: string) {
  db.prepare('INSERT OR REPLACE INTO editions (edition_id, edition_date, slot, status, briefing_id, lesson_id, note) VALUES (?,?,?,?,?,?,?)')
    .run(newId('ed'), date, slot, status, briefingId, lessonId, note ?? null);
}

export function listEditions(db: Db, date = new Date().toISOString().slice(0, 10)) {
  return db.prepare('SELECT * FROM editions WHERE edition_date=? ORDER BY slot').all(date);
}

export async function generateEdition(db: Db, slot: Slot, date = new Date().toISOString().slice(0, 10)) {
  if (hasEdition(db, date, slot) && slot !== 'closing') return { status: 'exists', slot };
  const topic = selectTopics(db, 1)[0];
  if (!topic) return { status: 'no-topic', slot };
  const analysis = await generateAnalysis(db, topic);
  let lessonId: string | null = null;
  if (slot === 'morning') {
    const conceptId = getSyllabus(db).newConcepts[0]?.conceptId;
    const lesson = await generateLesson(db, conceptId ? { conceptId } : undefined);
    lessonId = lesson.status === 'ok' ? lesson.lessonId : null;
  }
  const status = analysis.status === 'ok' ? 'published' : 'skipped';
  record(db, date, slot, status, analysis.briefingId ?? null, lessonId, analysis.message);
  if (status === 'published') {
    const label = slot === 'morning' ? 'The Ledger · 早报' : slot === 'closing' ? 'The Ledger · 收盘' : 'The Ledger · 周报';
    notify(label, analysis.title ?? '今日分析已发布');
  }
  log('info', 'edition.generated', { slot, status, topic: topic.title });
  return { status, slot, briefingId: analysis.briefingId ?? null, lessonId, message: analysis.message };
}

/** Morning edition after 07:00, closing review after 16:10 on weekdays. */
export async function ensureEditions(db: Db): Promise<number> {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const hour = now.getHours();
  let made = 0;
  if (hour >= 7 && !hasEdition(db, date, 'morning')) {
    const r = await generateEdition(db, 'morning', date);
    if (r.status === 'published') made += 1;
  }
  if (hour >= 16 && now.getDay() >= 1 && now.getDay() <= 5 && !hasEdition(db, date, 'closing')) {
    const r = await generateEdition(db, 'closing', date);
    if (r.status === 'published') made += 1;
  }
  if (now.getDay() === 0 && hour >= 18 && !hasEdition(db, date, 'weekly')) {
    const review = getWeeklyReview(db, now);
    record(db, date, 'weekly', 'published', null, null, `weekly review: ${review.stats.concepts} concepts`);
    notify('The Ledger · 周报', `本周 ${review.stats.concepts} 个概念已复盘`);
    made += 1;
  }
  return made;
}
