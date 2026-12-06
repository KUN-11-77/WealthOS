import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'data', 'lessons');

export function listLessons() {
  try {
    return readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
      const d = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Record<string, unknown>;
      return { id: d.id, title: d.title, dek: d.dek, readMinutes: d.readMinutes, conceptIds: d.conceptIds, caseIds: d.caseIds ?? [], order: d.order ?? 999, track: d.track ?? '' };
    }).sort((a, b) => Number(a.order) - Number(b.order));
  } catch { return []; }
}

export function getLesson(id: string) {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  try { return JSON.parse(readFileSync(join(DIR, `${id}.json`), 'utf8')) as Record<string, unknown>; } catch { return null; }
}
