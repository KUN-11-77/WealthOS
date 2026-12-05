import type { Db } from './db.ts';

/**
 * Audit trail for user-visible mutations. Kept small and boring: who did what, to which
 * object, when. No free-form payloads beyond a small JSON detail blob.
 */
export function audit(
  db: Db,
  action: string,
  objectType: string | null = null,
  objectId: string | null = null,
  detail: Record<string, unknown> = {},
  actor = 'user',
): void {
  db.prepare(
    'INSERT INTO audit_events (actor, action, object_type, object_id, detail_json) VALUES (?,?,?,?,?)',
  ).run(actor, action, objectType, objectId, JSON.stringify(detail));
}

export function listAudit(db: Db, limit = 50) {
  const rows = db
    .prepare('SELECT id, ts, actor, action, object_type, object_id, detail_json FROM audit_events ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    ts: String(r.ts),
    actor: String(r.actor),
    action: String(r.action),
    objectType: r.object_type ? String(r.object_type) : null,
    objectId: r.object_id ? String(r.object_id) : null,
    detail: r.detail_json ? String(r.detail_json) : null,
  }));
}
