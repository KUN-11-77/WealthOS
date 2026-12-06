import type { Db } from '../infrastructure/db.ts';
import { newId } from '../infrastructure/log.ts';

export type Job = {
  jobId: string; kind: string; payload: Record<string, unknown>; status: string;
  outcome: string | null; attempts: number; maxAttempts: number;
  result: unknown; error: string | null; createdAt: string; nextRunAt: string | null;
  deadLetterReason: string | null;
};

const now = () => new Date().toISOString();

export function submitJob(db: Db, kind: string, payload: Record<string, unknown>, idempotencyKey?: string) {
  if (idempotencyKey) {
    const existing = db.prepare('SELECT job_id FROM jobs WHERE idempotency_key=?').get(idempotencyKey) as { job_id: string } | undefined;
    if (existing) return { jobId: existing.job_id, status: 'queued', deduplicated: true };
  }
  const id = newId('job');
  db.prepare('INSERT INTO jobs (job_id, kind, payload_json, next_run_at, idempotency_key) VALUES (?,?,?,?,?)')
    .run(id, kind, JSON.stringify(payload), now(), idempotencyKey ?? null);
  return { jobId: id, status: 'queued' };
}

export function getJob(db: Db, jobId: string): Job | null {
  const r = db.prepare('SELECT * FROM jobs WHERE job_id=?').get(jobId) as Record<string, unknown> | undefined;
  return r ? map(r) : null;
}

function map(r: Record<string, unknown>): Job {
  return {
    jobId: String(r.job_id), kind: String(r.kind), payload: JSON.parse(String(r.payload_json)),
    status: String(r.status), outcome: r.outcome ? String(r.outcome) : null,
    attempts: Number(r.attempts ?? 0), maxAttempts: Number(r.max_attempts ?? 2),
    result: r.result_json ? JSON.parse(String(r.result_json)) : null,
    error: r.error ? String(r.error) : null, createdAt: String(r.created_at),
    nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
    deadLetterReason: r.dead_letter_reason ? String(r.dead_letter_reason) : null,
  };
}

export function listJobs(db: Db, limit = 20) {
  const rows = db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
  return rows.map(map);
}

/** Atomically lease the next runnable job. */
export function claimNext(db: Db): { jobId: string; kind: string; payload: Record<string, unknown>; attempts: number } | null {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = db.prepare("SELECT * FROM jobs WHERE status='queued' AND (next_run_at IS NULL OR next_run_at <= ?) ORDER BY created_at LIMIT 1").get(now()) as Record<string, unknown> | undefined;
    if (!r) { db.exec('COMMIT'); return null; }
    const lease = new Date(Date.now() + 5 * 60_000).toISOString();
    db.prepare("UPDATE jobs SET status='running', attempts=attempts+1, lease_until=?, heartbeat_at=?, started_at=? WHERE job_id=? AND status='queued'")
      .run(lease, now(), now(), r.job_id);
    db.exec('COMMIT');
    return { jobId: String(r.job_id), kind: String(r.kind), payload: JSON.parse(String(r.payload_json)), attempts: Number(r.attempts ?? 0) + 1 };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function heartbeat(db: Db, jobId: string) {
  db.prepare("UPDATE jobs SET heartbeat_at=?, lease_until=? WHERE job_id=? AND status='running'")
    .run(now(), new Date(Date.now() + 5 * 60_000).toISOString(), jobId);
}

/**
 * outcome:
 *  - published: content passed and was published
 *  - held: editorial decision, not a system failure and never retried
 *  - failed: system failure; retried until max_attempts, then dead
 */
export function finishJob(db: Db, jobId: string, status: 'ok' | 'error', result: unknown, error?: string, outcome?: 'published' | 'held' | 'failed') {
  const r = db.prepare('SELECT attempts,max_attempts FROM jobs WHERE job_id=?').get(jobId) as { attempts: number; max_attempts: number } | undefined;
  const attempts = Number(r?.attempts ?? 1);
  const max = Number(r?.max_attempts ?? 2);
  const resolvedOutcome = outcome ?? (status === 'ok' ? 'published' : 'failed');
  if (status === 'error' && attempts < max) {
    const delay = 60_000 * attempts;
    db.prepare("UPDATE jobs SET status='queued', outcome=?, result_json=?, error=?, next_run_at=?, lease_until=NULL, finished_at=NULL WHERE job_id=?")
      .run(resolvedOutcome, result ? JSON.stringify(result) : null, error ?? null, new Date(Date.now() + delay).toISOString(), jobId);
    return;
  }
  const dead = status === 'error';
  db.prepare("UPDATE jobs SET status=?, outcome=?, result_json=?, error=?, finished_at=?, next_run_at=NULL, lease_until=NULL, dead_letter_reason=? WHERE job_id=?")
    .run(dead ? 'dead' : 'ok', resolvedOutcome, result ? JSON.stringify(result) : null, error ?? null, now(), dead ? (error ?? 'retry limit reached') : null, jobId);
}

/** Reclaim jobs whose worker stopped sending heartbeats. */
export function reclaimStale(db: Db, staleMinutes = 10): number {
  const cutoff = new Date(Date.now() - staleMinutes * 60_000).toISOString();
  const rows = db.prepare("SELECT job_id,attempts,max_attempts FROM jobs WHERE status='running' AND COALESCE(heartbeat_at, lease_until, started_at) < ?").all(cutoff) as Array<{ job_id: string; attempts: number; max_attempts: number }>;
  let n = 0;
  for (const r of rows) {
    if (Number(r.attempts) < Number(r.max_attempts)) {
      db.prepare("UPDATE jobs SET status='queued', next_run_at=?, lease_until=NULL, error=? WHERE job_id=?").run(now(), 'worker heartbeat expired; requeued', r.job_id);
    } else {
      db.prepare("UPDATE jobs SET status='dead', finished_at=?, dead_letter_reason=?, error=? WHERE job_id=?").run(now(), 'worker heartbeat expired after max attempts', 'worker heartbeat expired', r.job_id);
    }
    n += 1;
  }
  return n;
}

export function jobStats(db: Db) {
  const byStatus = db.prepare('SELECT status,COUNT(*) n FROM jobs GROUP BY status').all() as Array<{ status: string; n: number }>;
  const byOutcome = db.prepare('SELECT outcome,COUNT(*) n FROM jobs WHERE outcome IS NOT NULL GROUP BY outcome').all() as Array<{ outcome: string; n: number }>;
  const stuck = db.prepare("SELECT COUNT(*) n FROM jobs WHERE status='running' AND COALESCE(heartbeat_at, started_at) < ?").get(new Date(Date.now() - 10 * 60_000).toISOString()) as { n: number };
  const dead = db.prepare("SELECT COUNT(*) n FROM jobs WHERE status='dead'").get() as { n: number };
  return { byStatus, byOutcome, stuck: Number(stuck.n), dead: Number(dead.n) };
}
