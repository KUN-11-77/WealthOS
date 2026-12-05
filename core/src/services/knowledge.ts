import type { Db } from '../infrastructure/db.ts';
import { newId, nowIso } from '../infrastructure/log.ts';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { renderMemo } from './research.ts';

export function listNotes(db: Db) {
  const rows = db
    .prepare(
      `SELECT n.note_id, n.project_id, n.title, n.updated_at, p.title AS project_title
       FROM notes n LEFT JOIN projects p ON p.project_id = n.project_id ORDER BY n.updated_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    noteId: String(r.note_id),
    projectId: r.project_id ? String(r.project_id) : null,
    projectTitle: r.project_title ? String(r.project_title) : null,
    title: String(r.title),
    updatedAt: String(r.updated_at),
  }));
}

export function getNote(db: Db, noteId: string) {
  const r = db.prepare('SELECT * FROM notes WHERE note_id = ?').get(noteId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    noteId: String(r.note_id),
    projectId: r.project_id ? String(r.project_id) : null,
    title: String(r.title),
    bodyMd: String(r.body_md),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function saveNote(db: Db, input: { noteId?: string; title: string; bodyMd: string; projectId?: string }) {
  if (input.noteId) {
    const exists = db.prepare('SELECT 1 FROM notes WHERE note_id = ?').get(input.noteId);
    if (!exists) return null;
    db.prepare('UPDATE notes SET title = ?, body_md = ?, updated_at = ? WHERE note_id = ?').run(input.title, input.bodyMd, nowIso(), input.noteId);
    return { noteId: input.noteId };
  }
  const noteId = newId('nt');
  db.prepare('INSERT INTO notes (note_id, project_id, title, body_md) VALUES (?,?,?,?)').run(
    noteId, input.projectId ?? null, input.title, input.bodyMd,
  );
  return { noteId };
}

/**
 * One-way vault export. Each export writes into a fresh timestamped directory so a
 * user's existing Obsidian vault is never silently overwritten (blueprint §10).
 */
export function exportVault(db: Db, input: { targetDir?: string } = {}) {
  const requested = input.targetDir ?? join(homedir(), 'Documents', 'WealthOS Vault');
  if (!isAbsolute(requested)) {
    return { ok: false as const, error: 'Export target must be an absolute path.' };
  }
  const base = resolve(requested);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  let dir = join(base, `Export ${stamp}`);
  for (let n = 2; existsSync(dir); n += 1) dir = join(base, `Export ${stamp} (${n})`);
  mkdirSync(dir, { recursive: true });

  const notes = db.prepare('SELECT * FROM notes ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
  let files = 0;
  for (const n of notes) {
    const safe = String(n.title).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) || 'untitled';
    writeFileSync(join(dir, `${safe}.md`), `# ${String(n.title)}\n\n${String(n.body_md)}\n`, 'utf8');
    files += 1;
  }

  const projects = db.prepare('SELECT project_id FROM projects').all() as Array<{ project_id: string }>;
  const memoDir = join(dir, 'Memos');
  mkdirSync(memoDir, { recursive: true });
  for (const p of projects) {
    const memo = renderMemo(db, p.project_id);
    if (!memo) continue;
    writeFileSync(join(memoDir, `${p.project_id}.md`), memo, 'utf8');
    files += 1;
  }

  db.prepare('INSERT INTO audit_events (actor, action, object_type, object_id, detail_json) VALUES (?,?,?,?,?)').run(
    'user', 'knowledge.export', 'vault', dir, JSON.stringify({ files }),
  );
  return { ok: true as const, dir, files };
}
