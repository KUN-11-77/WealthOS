import {curl} from '../lib/net.mjs';
import {run, recordHealth, log, all} from '../lib/db.mjs';
import {MACRO_SERIES} from '../config.mjs';

function parseCsv(csv) {
  const rows = csv.trim().split(/\r?\n/).slice(1);
  const out = [];
  for (const row of rows) {
    const [date, raw] = row.split(',');
    const value = Number(raw);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(value) || value === 0) continue;
    out.push({date, value});
  }
  return out;
}

export async function collectMacro({days = 730} = {}) {
  const result = {series: 0, points: 0, errors: []};
  const captured = new Date().toISOString();
  for (const series of MACRO_SERIES) {
    const started = Date.now();
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series.id}`;
    try {
      const csv = await curl(url, {timeout: 25, ua: null});
      const points = parseCsv(csv).slice(-days);
      const stmt = run;
      for (const point of points) {
        run(`INSERT INTO macro_observations(series,observation_date,value,captured_at,source_url,upstream)
             VALUES(?,?,?,?,?,?) ON CONFLICT(series,observation_date) DO UPDATE SET value=excluded.value, captured_at=excluded.captured_at`,
          series.id, point.date, point.value, captured, url, series.upstream);
      }
      result.series += 1;
      result.points += points.length;
      recordHealth(`FRED · ${series.name}`, {category: '宏观数据', url, ok: true, count: points.length, latency: Date.now() - started});
    } catch (err) {
      result.errors.push(`${series.id}: ${err.message.slice(0, 120)}`);
      recordHealth(`FRED · ${series.name}`, {category: '宏观数据', url, ok: false, error: err.message.slice(0, 240), latency: Date.now() - started});
    }
  }
  log('macro collected', `series=${result.series}`, `points=${result.points}`, `errors=${result.errors.length}`);
  return result;
}

export function macroSummary() {
  const rows = all(`SELECT series, observation_date, value, captured_at, upstream FROM (
      SELECT *, row_number() OVER (PARTITION BY series ORDER BY observation_date DESC) rn FROM macro_observations
    ) WHERE rn=1`);
  return MACRO_SERIES.map(series => {
    const row = rows.find(r => r.series === series.id);
    const previous = row ? all('SELECT value, observation_date FROM macro_observations WHERE series=? AND observation_date<? ORDER BY observation_date DESC LIMIT 1', series.id, row.observation_date)[0] : null;
    const change = row && previous ? Number((row.value - previous.value).toFixed(4)) : null;
    return {...series, observation_date: row?.observation_date ?? null, value: row?.value ?? null, captured_at: row?.captured_at ?? null, change};
  });
}

export function seriesPoints(id, limit = 400) {
  return all('SELECT observation_date date, value FROM macro_observations WHERE series=? ORDER BY observation_date DESC LIMIT ?', id, limit).reverse();
}
