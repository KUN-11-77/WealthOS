import type { Db } from '../infrastructure/db.ts';
import { newId, nowIso } from '../infrastructure/log.ts';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { renderMemo } from './research.ts';

/** Extract [[wiki links]] from markdown; used for backlinks, not for rendering. */
export function parseWikiLinks(bodyMd: string): string[] {
  const out = new Set<string>();
  for (const match of bodyMd.matchAll(/\[\[([^\]|#]{1,120})(?:[|#][^\]]*)?\]\]/g)) {
    const title = match[1].trim();
    if (title) out.add(title);
  }
  return [...out];
}

function replaceTags(db: Db, noteId: string, tags: string[]): void {
  db.prepare('DELETE FROM note_tags WHERE note_id = ?').run(noteId);
  const clean = [...new Set(tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20);
  const stmt = db.prepare('INSERT OR IGNORE INTO note_tags (note_id, tag) VALUES (?, ?)');
  for (const tag of clean) stmt.run(noteId, tag);
}

/** Rebuild outgoing links for one note by resolving [[Title]] against note titles. */
function replaceLinks(db: Db, noteId: string, bodyMd: string): void {
  db.prepare('DELETE FROM note_links WHERE from_note = ?').run(noteId);
  for (const title of parseWikiLinks(bodyMd)) {
    const target = db.prepare('SELECT note_id FROM notes WHERE title = ? AND note_id != ? LIMIT 1').get(title, noteId) as
      | { note_id: string }
      | undefined;
    if (target) db.prepare('INSERT OR IGNORE INTO note_links (from_note, to_note) VALUES (?,?)').run(noteId, target.note_id);
  }
}

export function listNotes(db: Db) {
  const rows = db
    .prepare(
      `SELECT n.note_id, n.project_id, n.case_id, n.title, n.updated_at, p.title AS project_title,
              c.question AS case_question
       FROM notes n LEFT JOIN projects p ON p.project_id = n.project_id
       LEFT JOIN research_cases c ON c.case_id = n.case_id
       ORDER BY n.updated_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    noteId: String(r.note_id),
    projectId: r.project_id ? String(r.project_id) : null,
    projectTitle: r.project_title ? String(r.project_title) : null,
    title: String(r.title),
    updatedAt: String(r.updated_at),
    caseId: r.case_id ? String(r.case_id) : null,
    caseQuestion: r.case_question ? String(r.case_question) : null,
    tags: (db.prepare('SELECT tag FROM note_tags WHERE note_id = ? ORDER BY tag').all(String(r.note_id)) as Array<{ tag: string }>).map((t) => t.tag),
  }));
}

export function listTags(db: Db) {
  return db
    .prepare('SELECT tag, COUNT(*) AS n FROM note_tags GROUP BY tag ORDER BY n DESC, tag')
    .all() as Array<{ tag: string; n: number }>;
}

export function getNote(db: Db, noteId: string) {
  const r = db.prepare('SELECT * FROM notes WHERE note_id = ?').get(noteId) as Record<string, unknown> | undefined;
  if (!r) return null;
  const kase = r.case_id
    ? (db.prepare('SELECT question FROM research_cases WHERE case_id = ?').get(String(r.case_id)) as { question: string } | undefined)
    : undefined;
  return {
    noteId: String(r.note_id),
    projectId: r.project_id ? String(r.project_id) : null,
    caseId: r.case_id ? String(r.case_id) : null,
    caseQuestion: kase?.question ?? null,
    title: String(r.title),
    bodyMd: String(r.body_md),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    tags: (db.prepare('SELECT tag FROM note_tags WHERE note_id = ? ORDER BY tag').all(noteId) as Array<{ tag: string }>).map((t) => t.tag),
    links: (db
      .prepare('SELECT n.note_id, n.title FROM note_links l JOIN notes n ON n.note_id = l.to_note WHERE l.from_note = ?')
      .all(noteId) as Array<{ note_id: string; title: string }>).map((l) => ({ noteId: l.note_id, title: l.title })),
    backlinks: (db
      .prepare('SELECT n.note_id, n.title FROM note_links l JOIN notes n ON n.note_id = l.from_note WHERE l.to_note = ?')
      .all(noteId) as Array<{ note_id: string; title: string }>).map((l) => ({ noteId: l.note_id, title: l.title })),
  };
}

export function saveNote(db: Db, input: { noteId?: string; title: string; bodyMd: string; projectId?: string; caseId?: string; tags?: string[] }) {
  if (input.noteId) {
    const exists = db.prepare('SELECT 1 FROM notes WHERE note_id = ?').get(input.noteId);
    if (!exists) return null;
    db.prepare('UPDATE notes SET title = ?, body_md = ?, updated_at = ? WHERE note_id = ?').run(input.title, input.bodyMd, nowIso(), input.noteId);
    if (input.tags) replaceTags(db, input.noteId, input.tags);
    replaceLinks(db, input.noteId, input.bodyMd);
    return { noteId: input.noteId };
  }
  const noteId = newId('nt');
  db.prepare('INSERT INTO notes (note_id, project_id, case_id, title, body_md) VALUES (?,?,?,?,?)').run(
    noteId, input.projectId ?? null, input.caseId ?? null, input.title, input.bodyMd,
  );
  if (input.tags) replaceTags(db, noteId, input.tags);
  replaceLinks(db, noteId, input.bodyMd);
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
    const tags = (db.prepare('SELECT tag FROM note_tags WHERE note_id = ?').all(String(n.note_id)) as Array<{ tag: string }>).map((t) => t.tag);
    const frontmatter = ['---', `title: ${String(n.title)}`, `updated: ${String(n.updated_at)}`, tags.length ? `tags: [${tags.join(', ')}]` : 'tags: []', '---', ''].join('\n');
    writeFileSync(join(dir, `${safe}.md`), `${frontmatter}# ${String(n.title)}\n\n${String(n.body_md)}\n`, 'utf8');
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
