import path from 'node:path';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {DATA_DIR, LOG_DIR, SOURCES} from '../config.mjs';

export const db = new DatabaseSync(path.join(DATA_DIR, 'wealthos.sqlite'));

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources(
  name TEXT PRIMARY KEY, url TEXT, category TEXT, grade TEXT,
  enabled INTEGER DEFAULT 1, parked TEXT,
  last_checked TEXT, last_success TEXT, last_error TEXT,
  item_count INTEGER DEFAULT 0, latency_ms INTEGER
);

CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
  source TEXT, category TEXT, grade TEXT, published TEXT, first_seen TEXT,
  summary TEXT, content TEXT, language TEXT DEFAULT 'en', score INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS events_url ON events(url);

CREATE TABLE IF NOT EXISTS event_details(
  id INTEGER PRIMARY KEY, topic TEXT, entities TEXT, body_status TEXT DEFAULT 'unknown',
  ai_summary TEXT, ai_status TEXT, updated_at TEXT
);

CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY, created_at TEXT, kind TEXT, title TEXT,
  body TEXT, sources TEXT, ai_status TEXT, model TEXT, prompt_tokens INTEGER DEFAULT 0,
  completion_tokens INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS notes(
  id INTEGER PRIMARY KEY, created_at TEXT, updated_at TEXT, kind TEXT,
  title TEXT, body TEXT, event_id INTEGER, symbol TEXT, tags TEXT, context TEXT
);

CREATE TABLE IF NOT EXISTS jobs(
  id INTEGER PRIMARY KEY, started TEXT, finished TEXT, kind TEXT, status TEXT, detail TEXT
);

CREATE TABLE IF NOT EXISTS source_health(
  name TEXT PRIMARY KEY, category TEXT, url TEXT, last_checked TEXT,
  last_success TEXT, last_error TEXT, item_count INTEGER DEFAULT 0, latency_ms INTEGER
);

CREATE TABLE IF NOT EXISTS quotes(
  symbol TEXT, captured_at TEXT, trade_at TEXT, price REAL, change_pct REAL,
  market_status TEXT, source TEXT, quote_kind TEXT,
  PRIMARY KEY(symbol, trade_at)
);
CREATE INDEX IF NOT EXISTS quotes_recent ON quotes(symbol, captured_at DESC);

CREATE TABLE IF NOT EXISTS macro_observations(
  series TEXT, observation_date TEXT, value REAL, captured_at TEXT,
  source_url TEXT, upstream TEXT, PRIMARY KEY(series, observation_date)
);
CREATE INDEX IF NOT EXISTS macro_recent ON macro_observations(series, observation_date DESC);

CREATE TABLE IF NOT EXISTS filings(
  symbol TEXT, filing_date TEXT, report_date TEXT, report_type TEXT,
  report_url TEXT, description TEXT, accession TEXT, captured_at TEXT,
  PRIMARY KEY(accession)
);
CREATE INDEX IF NOT EXISTS filings_symbol ON filings(symbol, filing_date DESC);

CREATE TABLE IF NOT EXISTS financials(
  symbol TEXT, period_ending TEXT, fiscal_year TEXT, revenue REAL,
  operating_income REAL, net_income REAL, operating_cash REAL, capex REAL,
  assets REAL, liabilities REAL, cash REAL, filing_url TEXT, captured_at TEXT,
  PRIMARY KEY(symbol, period_ending)
);

CREATE TABLE IF NOT EXISTS link_checks(
  url TEXT PRIMARY KEY, checked_at TEXT, status TEXT, http_status INTEGER, note TEXT
);

CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS usage(
  id INTEGER PRIMARY KEY, at TEXT, model TEXT, prompt_tokens INTEGER,
  completion_tokens INTEGER, estimated_usd REAL, kind TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(title, summary, content, content='events', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS events_ai AFTER INSERT ON events BEGIN
  INSERT INTO events_fts(rowid, title, summary, content) VALUES (new.id, new.title, new.summary, new.content);
END;
CREATE TRIGGER IF NOT EXISTS events_ad AFTER DELETE ON events BEGIN
  INSERT INTO events_fts(events_fts, rowid, title, summary, content) VALUES('delete', old.id, old.title, old.summary, old.content);
END;
CREATE TRIGGER IF NOT EXISTS events_au AFTER UPDATE ON events BEGIN
  INSERT INTO events_fts(events_fts, rowid, title, summary, content) VALUES('delete', old.id, old.title, old.summary, old.content);
  INSERT INTO events_fts(rowid, title, summary, content) VALUES (new.id, new.title, new.summary, new.content);
END;
`;

export function migrate() {
  db.exec(SCHEMA);
  seedSources();
  seedSettings();
}

export function seedSources() {
  const stmt = db.prepare(`INSERT INTO sources(name,url,category,grade,enabled,parked) VALUES(?,?,?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET url=excluded.url, category=excluded.category, grade=excluded.grade, parked=excluded.parked`);
  for (const s of SOURCES) stmt.run(s.name, s.url, s.category, s.grade, s.enabled ? 1 : 0, s.parked || null);
}

export function seedSettings() {
  const defaults = {
    theme: 'system',
    news_interval_min: '10',
    quote_interval_min: '10',
    auto_briefing: '1',
    ai_model: 'deepseek-chat',
    ai_base: 'https://api.deepseek.com',
    ai_timeout_s: '90',
    ai_max_tokens: '4096',
    auto_edit: '0',
    notifications: '0',
    last_news_poll: '',
    last_quote_poll: '',
    last_macro_poll: '',
    last_briefing_date: '',
  };
  const stmt = db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING");
  for (const [k, v] of Object.entries(defaults)) stmt.run(k, v);
}

export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);

export function setting(key, fallback = '') {
  return get('SELECT value FROM settings WHERE key=?', key)?.value ?? fallback;
}

export function setSetting(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
}

export function backup() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, {recursive: true});
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const target = path.join(dir, `wealthos-${stamp}.sqlite`);
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sqlite')).sort();
  for (const old of files.slice(0, Math.max(0, files.length - 20))) fs.rmSync(path.join(dir, old));
  return target;
}

export function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.map(p => typeof p === 'string' ? p : JSON.stringify(p)).join(' ')}\n`;
  fs.appendFileSync(path.join(LOG_DIR, 'service.log'), line);
}

export function recordHealth(name, {category = '', url = '', ok = true, count = 0, error = null, latency = 0}) {
  const now = new Date().toISOString();
  run(`INSERT INTO source_health(name,category,url,last_checked,last_success,last_error,item_count,latency_ms)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(name) DO UPDATE SET last_checked=excluded.last_checked,
         last_success=COALESCE(excluded.last_success, source_health.last_success),
         last_error=excluded.last_error, item_count=excluded.item_count, latency_ms=excluded.latency_ms`,
    name, category, url, now, ok ? now : null, error, count, latency);
}
