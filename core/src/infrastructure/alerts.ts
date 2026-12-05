import type { Db } from './db.ts';

export type AlertEvaluation = { checked: number; triggered: number };

/**
 * Evaluate price alerts against the latest stored quote. Edge-based: an alert already on
 * the same side of the threshold does not re-fire on every sync.
 */
export function evaluateAlerts(db: Db): AlertEvaluation {
  const rows = db
    .prepare(
      `SELECT a.alert_id, a.direction, a.threshold, a.last_state,
              (SELECT q.price FROM quotes q WHERE q.instrument_id = a.instrument_id ORDER BY q.ts DESC LIMIT 1) AS price
       FROM alerts a WHERE a.enabled = 1`,
    )
    .all() as Array<{ alert_id: string; direction: string; threshold: number; last_state: string | null; price: number | null }>;
  let triggered = 0;
  for (const row of rows) {
    if (row.price === null || row.price === undefined) continue;
    const side = row.direction === 'above' ? row.price >= row.threshold : row.price <= row.threshold;
    const state = side ? 'triggered' : 'armed';
    if (side && row.last_state !== 'triggered') triggered += 1;
    db.prepare('UPDATE alerts SET last_checked_at = ?, last_state = ?, last_triggered_at = ? WHERE alert_id = ?').run(
      new Date().toISOString(),
      state,
      side ? new Date().toISOString() : null,
      row.alert_id,
    );
  }
  return { checked: rows.length, triggered };
}
