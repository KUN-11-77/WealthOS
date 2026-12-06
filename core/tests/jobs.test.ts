import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/infrastructure/db.ts';
import { claimNext, finishJob, getJob, reclaimStale, submitJob } from '../src/services/jobs.ts';
import { reclaimStaleRuns } from '../src/services/pipeline.ts';
import { touchSource } from '../src/infrastructure/sync.ts';

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-jobs-'));
  const db = openDb(join(dir, 'test.sqlite'));
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('jobs: system error retries once then dead-letters', () => {
  const { db, cleanup } = freshDb();
  try {
    const { jobId } = submitJob(db, 'analysis', { ref: 'TEST' });
    const first = claimNext(db);
    assert.equal(first?.jobId, jobId);
    finishJob(db, jobId, 'error', { message: 'boom' }, 'boom');
    const afterFirst = getJob(db, jobId);
    assert.equal(afterFirst?.status, 'queued');
    assert.equal(afterFirst?.attempts, 1);
    // Make the retry immediately runnable.
    db.prepare('UPDATE jobs SET next_run_at=? WHERE job_id=?').run(new Date(0).toISOString(), jobId);
    assert.equal(claimNext(db)?.jobId, jobId);
    finishJob(db, jobId, 'error', { message: 'boom' }, 'boom');
    const dead = getJob(db, jobId);
    assert.equal(dead?.status, 'dead');
    assert.ok(dead?.deadLetterReason);
  } finally { cleanup(); }
});

test('jobs: editorial hold is completed, never retried', () => {
  const { db, cleanup } = freshDb();
  try {
    const { jobId } = submitJob(db, 'analysis', { ref: 'TEST' });
    claimNext(db);
    finishJob(db, jobId, 'ok', { status: 'held' }, 'not good enough', 'held');
    const job = getJob(db, jobId);
    assert.equal(job?.status, 'ok');
    assert.equal(job?.outcome, 'held');
    assert.equal(job?.attempts, 1);
  } finally { cleanup(); }
});

test('jobs: stale running job is requeued, idempotency dedupes', () => {
  const { db, cleanup } = freshDb();
  try {
    const a = submitJob(db, 'analysis', { ref: 'TEST' }, 'idem-1');
    const b = submitJob(db, 'analysis', { ref: 'TEST' }, 'idem-1');
    assert.equal(a.jobId, b.jobId);
    const claimed = claimNext(db);
    assert.equal(claimed?.jobId, a.jobId);
    db.prepare('UPDATE jobs SET heartbeat_at=?, started_at=? WHERE job_id=?')
      .run('2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', a.jobId);
    assert.equal(reclaimStale(db), 1);
    const job = getJob(db, a.jobId);
    assert.equal(job?.status, 'queued');
  } finally { cleanup(); }
});

test('pipeline: stale started runs are abandoned', () => {
  const { db, cleanup } = freshDb();
  try {
    db.prepare("INSERT INTO pipeline_runs (run_id,topic_kind,topic_ref,status,created_at) VALUES ('r-old','event','x','started','2020-01-01T00:00:00.000Z')").run();
    assert.equal(reclaimStaleRuns(db), 1);
    const r = db.prepare("SELECT status FROM pipeline_runs WHERE run_id='r-old'").get() as { status: string };
    assert.equal(r.status, 'abandoned');
  } finally { cleanup(); }
});

test('sources: failures back off and success resets', () => {
  const { db, cleanup } = freshDb();
  try {
    touchSource(db, 's-cnbc', 'error', 'timeout');
    const first = db.prepare("SELECT error_streak,next_retry_at FROM sources WHERE source_id='s-cnbc'").get() as { error_streak: number; next_retry_at: string };
    assert.equal(first.error_streak, 1);
    assert.ok(first.next_retry_at);
    touchSource(db, 's-cnbc', 'error', 'timeout');
    const second = db.prepare("SELECT error_streak FROM sources WHERE source_id='s-cnbc'").get() as { error_streak: number };
    assert.equal(second.error_streak, 2);
    touchSource(db, 's-cnbc', 'ok');
    const reset = db.prepare("SELECT error_streak,next_retry_at FROM sources WHERE source_id='s-cnbc'").get() as { error_streak: number; next_retry_at: string | null };
    assert.equal(reset.error_streak, 0);
    assert.equal(reset.next_retry_at, null);
  } finally { cleanup(); }
});
