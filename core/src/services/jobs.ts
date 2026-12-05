import type { Db } from '../infrastructure/db.ts';
import { newId } from '../infrastructure/log.ts';

export type Job = { jobId: string; kind: string; payload: Record<string, unknown>; status: string; result: unknown; error: string | null; createdAt: string };

export function submitJob(db: Db, kind: string, payload: Record<string, unknown>) {
  const id = newId('job');
  db.prepare('INSERT INTO jobs (job_id, kind, payload_json) VALUES (?,?,?)').run(id, kind, JSON.stringify(payload));
  return { jobId: id, status: 'queued' };
}

export function getJob(db: Db, jobId: string): Job | null {
  const r = db.prepare('SELECT * FROM jobs WHERE job_id=?').get(jobId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    jobId: String(r.job_id), kind: String(r.kind), payload: JSON.parse(String(r.payload_json)),
    status: String(r.status), result: r.result_json ? JSON.parse(String(r.result_json)) : null,
    error: r.error ? String(r.error) : null, createdAt: String(r.created_at),
  };
}

export function listJobs(db: Db, limit = 20) {
  const rows = db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    jobId: String(r.job_id), kind: String(r.kind), status: String(r.status),
    result: r.result_json ? JSON.parse(String(r.result_json)) : null,
    error: r.error ? String(r.error) : null, createdAt: String(r.created_at),
  }));
}

export function claimNext(db: Db): { jobId: string; kind: string; payload: Record<string, unknown> } | null {
  const r = db.prepare("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1").get() as Record<string, unknown> | undefined;
  if (!r) return null;
  db.prepare("UPDATE jobs SET status='running', started_at=? WHERE job_id=? AND status='queued'").run(new Date().toISOString(), r.job_id);
  return { jobId: String(r.job_id), kind: String(r.kind), payload: JSON.parse(String(r.payload_json)) };
}

export function finishJob(db: Db, jobId: string, status: 'ok' | 'error', result: unknown, error?: string) {
  db.prepare('UPDATE jobs SET status=?, result_json=?, error=?, finished_at=? WHERE job_id=?')
    .run(status, result ? JSON.stringify(result) : null, error ?? null, new Date().toISOString(), jobId);
}
