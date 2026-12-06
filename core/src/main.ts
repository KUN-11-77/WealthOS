import { openDb, dbPath } from './infrastructure/db.ts';
import { createCoreServer } from './http/server.ts';
import { log } from './infrastructure/log.ts';
import { markStaleJobs, runSync } from './infrastructure/sync.ts';
import { startScheduler } from './infrastructure/scheduler.ts';
import { ensureAnalysisCadence, ensureDailyBriefings } from './services/briefing.ts';
import { reclaimStaleRuns } from './services/pipeline.ts';
import { ensureLessonCadence } from './services/lesson.ts';
import { ensureEditions } from './services/edition.ts';
import { claimNext, finishJob, reclaimStale } from './services/jobs.ts';
import { generateAnalysis } from './services/briefing.ts';

const port = Number(process.env.WEALTHOS_PORT ?? 8787);
const host = '127.0.0.1';

const db = openDb();
const stale = markStaleJobs(db, 5);
if (stale) log('warn', 'sync.stale_jobs_marked', { count: stale });
const runs = reclaimStaleRuns(db);
if (runs) log('warn', 'pipeline.stale_runs_marked', { count: runs });
const server = createCoreServer(db);

server.listen(port, host, () => {
  log('info', 'core.started', { url: `http://${host}:${port}`, db: dbPath() });
  const articles = (db.prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }).n;
  const quotes = (db.prepare('SELECT COUNT(*) AS n FROM quotes').get() as { n: number }).n;
  if ((articles === 0 || quotes === 0) && !process.argv.includes('--no-bootstrap-sync')) {
    log('info', 'core.bootstrap_sync.start', {});
    runSync(db, ['news', 'quotes', 'macro', 'filings', 'facts'])
      .then((results) => log('info', 'core.bootstrap_sync.done', { results }))
      .catch((error: Error) => log('error', 'core.bootstrap_sync.fail', { error: error.message }));
  }
  if (!process.argv.includes('--no-scheduler')) startScheduler(db);
  if (!process.argv.includes('--no-analysis')) {
    const tick = () => ensureAnalysisCadence(db).catch((error: Error) => log('warn', 'analysis.failed', { error: error.message }));
    setTimeout(tick, 60_000).unref();
    setInterval(tick, 15 * 60_000).unref();
  }
  const reclaim = () => {
    const n = reclaimStale(db);
    if (n) log('warn', 'jobs.reclaimed', { count: n });
    const s = markStaleJobs(db, 10);
    if (s) log('warn', 'sync.stale_jobs_marked', { count: s });
    const r = reclaimStaleRuns(db);
    if (r) log('warn', 'pipeline.stale_runs_marked', { count: r });
  };
  reclaim();
  setInterval(reclaim, 60_000).unref();
  let jobBusy = false;
  setInterval(async () => {
    if (jobBusy) return;
    const job = claimNext(db);
    if (!job) return;
    jobBusy = true;
    try {
      if (job.kind === 'analysis') {
        const p = job.payload as { ref: string; kind?: string; title?: string };
        const result = await generateAnalysis(db, { kind: (p.kind ?? 'mover') as 'mover' | 'event' | 'sector' | 'macro', ref: p.ref, title: p.title ?? p.ref });
        if (result.status === 'ok') finishJob(db, job.jobId, 'ok', result, undefined, 'published');
        else if (result.status === 'held' || result.status === 'insufficient') finishJob(db, job.jobId, 'ok', result, result.message, 'held');
        else finishJob(db, job.jobId, 'error', result, result.message, 'failed');
      } else {
        finishJob(db, job.jobId, 'error', null, `unknown job kind ${job.kind}`);
      }
    } catch (error) {
      finishJob(db, job.jobId, 'error', null, (error as Error).message);
    } finally {
      jobBusy = false;
    }
  }, 5_000).unref();

  if (!process.argv.includes('--no-editions')) {
    const tick = () => ensureEditions(db).catch((error: Error) => log('warn', 'edition.failed', { error: error.message }));
    setInterval(tick, 10 * 60_000).unref();
  }
  if (!process.argv.includes('--no-lessons')) {
    const tick = () => ensureLessonCadence(db).catch((error: Error) => log('warn', 'lesson.failed', { error: error.message }));
    setTimeout(tick, 45_000).unref();
    setInterval(tick, 15 * 60_000).unref();
  }
  if (!process.argv.includes('--no-briefings')) {
    setTimeout(() => {
      ensureDailyBriefings(db, 2)
        .then((n) => n && log('info', 'briefing.generated', { count: n }))
        .catch((error: Error) => log('warn', 'briefing.generate_failed', { error: error.message }));
    }, 20_000).unref();
  }
});

function shutdown(signal: string): void {
  log('info', 'core.shutdown', { signal });
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
