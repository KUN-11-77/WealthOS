import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Load a versioned prompt file, e.g. 'v1/red-team.md'. Missing files return null. */
export function loadPrompt(rel: string): string | null {
  try {
    return readFileSync(join(ROOT, 'prompts', rel), 'utf8');
  } catch {
    return null;
  }
}
