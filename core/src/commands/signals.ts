import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'data', 'signals');

export function getSignalSample(id: string) {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  try { return JSON.parse(readFileSync(join(DIR, `${id}.json`), 'utf8')) as Record<string, unknown>; } catch { return null; }
}

export function listSignalSamples() {
  try {
    return readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
      const d = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Record<string, unknown>;
      return { id: d.id, title: d.title, status: d.status, level: d.level };
    });
  } catch { return []; }
}
