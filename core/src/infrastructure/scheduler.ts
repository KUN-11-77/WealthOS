/**
 * In-process refresh scheduler (blueprint §18.2 "OS Worker" deployment tier).
 *
 * It only runs while the app process is alive — we do not pretend to have a cloud
 * scheduler. Due times come from each source's declared refresh_secs, so the registry
 * stays the single source of truth for freshness expectations.
 */
import type { Db } from './db.ts';
import { runSync, type SyncKind } from './sync.ts';
import { log } from './log.ts';

export type SchedulerState = {
  enabled: boolean;
  running: boolean;
  lastTickAt: string | null;
  lastRun: { kinds: SyncKind[]; at: string; ok: boolean; items: number } | null;
  nextDueAt: string | null;
};

const state: SchedulerState = {
  enabled: false,
  running: false,
  lastTickAt: null,
  lastRun: null,
  nextDueAt: null,
};

export function schedulerState(): SchedulerState {
  return { ...state };
}

type SourceRow = { source_id: string; kind: string; refresh_secs: number; last_fetch_at: string | null; next_retry_at: string | null };

export function computeDueKinds(db: Db, now = Date.now()): SyncKind[] {
  const sources = db
    .prepare("SELECT source_id, kind, refresh_secs, last_fetch_at, next_retry_at FROM sources WHERE enabled = 1")
    .all() as SourceRow[];
  const due = new Set<SyncKind>();
  for (const s of sources) {
    const last = s.last_fetch_at ? Date.parse(s.last_fetch_at) : 0;
    const backoff = s.next_retry_at ? Date.parse(s.next_retry_at) : 0;
    if ((!last || now - last >= s.refresh_secs * 1000) && (!backoff || backoff <= now)) {
      if (s.kind === 'rss') due.add('news');
      else if (s.kind === 'quote') due.add('quotes');
      else if (s.kind === 'macro') due.add('macro');
      else if (s.kind === 'sec-edgar') {
        // Filings refresh with the source interval; XBRL facts are far heavier, once a day.
        due.add('filings');
        const factsLast = db
          .prepare("SELECT MAX(finished_at) AS t FROM sync_jobs WHERE kind = 'facts' AND status = 'ok'")
          .get() as { t: string | null };
        if (!factsLast.t || now - Date.parse(factsLast.t) > 86_400_000) due.add('facts');
      }
    }
  }
  return [...due];
}

export function nextDue(db: Db, now = Date.now()): string | null {
  const next = db
    .prepare("SELECT MIN(datetime(last_fetch_at, '+' || refresh_secs || ' seconds')) AS t FROM sources WHERE enabled = 1 AND last_fetch_at IS NOT NULL")
    .get() as { t: string | null };
  if (!next.t) return null;
  const ts = Date.parse(`${next.t.replace(' ', 'T')}Z`);
  if (Number.isNaN(ts)) return null;
  return new Date(Math.max(ts, now)).toISOString();
}

export function startScheduler(db: Db, intervalMs = 60_000): NodeJS.Timeout {
  state.enabled = true;
  const tick = async (): Promise<void> => {
    if (state.running) return;
    state.lastTickAt = new Date().toISOString();
    state.nextDueAt = nextDue(db);
    const kinds = computeDueKinds(db);
    if (!kinds.length) return;
    state.running = true;
    try {
      const results = await runSync(db, kinds);
      state.lastRun = {
        kinds,
        at: new Date().toISOString(),
        ok: results.every((r) => r.ok),
        items: results.reduce((n, r) => n + r.items, 0),
      };
      log('info', 'scheduler.run', { kinds, items: state.lastRun.items, ok: state.lastRun.ok });
    } catch (error) {
      log('error', 'scheduler.fail', { error: (error as Error).message });
      state.lastRun = { kinds, at: new Date().toISOString(), ok: false, items: 0 };
    } finally {
      state.running = false;
      state.nextDueAt = nextDue(db);
    }
  };
  // First tick shortly after boot so the bootstrap sync is not duplicated.
  setTimeout(() => void tick(), 30_000).unref();
  const handle = setInterval(() => void tick(), intervalMs);
  handle.unref();
  return handle;
}
