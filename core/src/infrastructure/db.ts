import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '..', '..', '..');
export const MIGRATIONS_DIR = join(REPO_ROOT, 'migrations');

export type Db = DatabaseSync;

let db: DatabaseSync | null = null;

/** User-scoped data directory; the repo never holds runtime data. */
export function dataDir(): string {
  if (process.env.WEALTHOS_DATA_DIR) return process.env.WEALTHOS_DATA_DIR;
  const home = process.env.HOME ?? '.';
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'WealthOS', 'data');
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'WealthOS', 'data');
  return join(process.env.XDG_DATA_HOME ?? join(home, '.local', 'share'), 'wealthos', 'data');
}

export function dbPath(): string {
  return process.env.WEALTHOS_DB || join(dataDir(), 'wealthos.sqlite');
}

export function openDb(path = dbPath()): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const conn = new DatabaseSync(path);
  conn.exec('PRAGMA journal_mode = WAL;');
  conn.exec('PRAGMA foreign_keys = ON;');
  conn.exec('PRAGMA busy_timeout = 5000;');
  migrate(conn);
  seedQuotes(conn);
  seedCurriculum(conn);
  return conn;
}

export function getDb(): DatabaseSync {
  if (!db) db = openDb();
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

/** Apply pending SQL migrations in filename order; each file is one transaction. */
export function migrate(conn: DatabaseSync): number[] {
  conn.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
  const applied = new Set(
    (conn.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version,
    ),
  );
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();

  const done: number[] = [];
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    if (applied.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    conn.exec('BEGIN');
    try {
      conn.exec(sql);
      if (version === 1) seedReferenceData(conn);
      conn.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(version, file);
      conn.exec('COMMIT');
      done.push(version);
    } catch (error) {
      conn.exec('ROLLBACK');
      throw new Error(`migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  return done;
}

/**
 * Load the attributed quote library once. Kept out of SQL so the 1,200-entry bilingual
 * corpus stays reviewable as data, not as a migration blob.
 */
export function seedCurriculum(conn: DatabaseSync): number {
  const path = join(REPO_ROOT, 'seeds', 'curriculum.json');
  if (!existsSync(path)) return 0;
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    modules: Array<{ id: string; title: string; subtitle: string; sort: number }>;
    concepts: Array<{ id: string; module: string; title: string; plain: string; textbook: string; url?: string; prereq?: string; en?: string; chapter?: number; level?: number }>;
    cases: Array<{ id: string; title: string; year: number | null; era: string; summary: string; facts: string[]; sources: Array<{ label: string; url: string }>; concepts: string[]; image?: string }>;
  };
  const mod = conn.prepare('INSERT OR IGNORE INTO curriculum_modules (module_id,title,subtitle,sort) VALUES (?,?,?,?)');
  for (const m of data.modules) mod.run(m.id, m.title, m.subtitle, m.sort);
  const con = conn.prepare('INSERT OR IGNORE INTO curriculum_concepts (concept_id,module_id,title,plain,textbook,textbook_url,alias) VALUES (?,?,?,?,?,?,?)');
  const enrich = conn.prepare('UPDATE curriculum_concepts SET chapter=?, objectives_json=?, terms_json=?, pitfalls_json=?, formula=?, alias=? WHERE concept_id=?');
  for (const c of data.concepts) {
    con.run(c.id, c.module, c.title, c.plain, c.textbook, c.url ?? null, c.en ?? null);
    enrich.run(c.chapter ?? 1, JSON.stringify(c.objectives ?? []), JSON.stringify(c.terms ?? []), JSON.stringify(c.pitfalls ?? []), c.formula ?? null, c.en ?? null, c.id);
    conn.prepare('UPDATE curriculum_concepts SET level=? WHERE concept_id=?').run(c.level ?? 3, c.id);
  }
  const edge = conn.prepare('INSERT OR IGNORE INTO concept_edges (from_id,to_id,kind) VALUES (?,?,?)');
  for (const c of data.concepts) if (c.prereq) edge.run(c.prereq, c.id, 'prerequisite');
  const cs = conn.prepare('INSERT OR IGNORE INTO case_studies (case_id,title,year,era,summary,facts_json,sources_json,concept_ids_json,image_url) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const c of data.cases) cs.run(c.id, c.title, c.year, c.era, c.summary, JSON.stringify(c.facts), JSON.stringify(c.sources), JSON.stringify(c.concepts), c.image ?? null);
  return data.concepts.length;
}

export function seedQuotes(conn: DatabaseSync): number {
  const count = (conn.prepare('SELECT COUNT(*) AS n FROM quotes_library').get() as { n: number }).n;
  if (count > 0) return 0;
  const path = join(REPO_ROOT, 'seeds', 'quotes.json');
  if (!existsSync(path)) return 0;
  const rows = JSON.parse(readFileSync(path, 'utf8')) as Array<Record<string, unknown>>;
  const stmt = conn.prepare(
    `INSERT OR IGNORE INTO quotes_library (quote_id, text_zh, text_en, author, source, year, tags_json, note, verified, provenance)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );
  let inserted = 0;
  for (const q of rows) {
    const zh = typeof q.text_zh === 'string' ? q.text_zh : typeof q.text_en === 'string' ? q.text_en : null;
    const author = typeof q.author === 'string' ? q.author : null;
    if (!zh || !author) continue;
    stmt.run(
      String(q.id ?? `${author}-${inserted}`),
      zh,
      typeof q.text_en === 'string' ? q.text_en : null,
      author,
      typeof q.source === 'string' ? q.source : null,
      typeof q.year === 'number' ? q.year : null,
      JSON.stringify(Array.isArray(q.tags) ? q.tags : []),
      typeof q.note === 'string' ? q.note : null,
      q.verified ? 1 : 0,
      typeof q.provenance === 'string' ? q.provenance : null,
    );
    inserted += 1;
  }
  return inserted;
}

/** Seed the source registry (license + refresh are part of the data contract). */
function seedReferenceData(conn: DatabaseSync): void {
  const providers: Array<[string, string, string, string, string]> = [
    ['p-sec', 'SEC EDGAR', 'disclosure', 'public', 'https://data.sec.gov'],
    ['p-rss', 'Publisher RSS', 'news', 'link-only', ''],
    ['p-nasdaq', 'Nasdaq Quote API', 'market', 'public', 'https://api.nasdaq.com'],
    ['p-fred', 'FRED', 'macro', 'public', 'https://fred.stlouisfed.org'],
  ];
  const insP = conn.prepare(
    'INSERT OR IGNORE INTO providers (provider_id, name, kind, license, base_url) VALUES (?,?,?,?,?)',
  );
  for (const p of providers) insP.run(...p);

  const sources: Array<[string, string, string, string, string, number, string]> = [
    ['s-fed', 'p-rss', 'Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 'rss', 900, 'Public press releases; headline + link only'],
    ['s-sec', 'p-sec', 'SEC EDGAR filings', 'https://data.sec.gov/submissions/', 'sec-edgar', 3600, 'Public domain filings; link to sec.gov'],
    ['s-cnbc', 'p-rss', 'CNBC Markets', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', 'rss', 600, 'Headline + summary + link only'],
    ['s-nasdaq', 'p-nasdaq', 'Nasdaq quotes', 'https://api.nasdaq.com/api/quote', 'quote', 600, 'Public endpoint, delayed status reported'],
    ['s-fred', 'p-fred', 'FRED macro series', 'https://fred.stlouisfed.org/graph/fredgraph.csv', 'macro', 86400, 'Public domain macro series'],
  ];
  const insS = conn.prepare(
    'INSERT OR IGNORE INTO sources (source_id, provider_id, name, url, kind, refresh_secs, license_note) VALUES (?,?,?,?,?,?,?)',
  );
  for (const s of sources) insS.run(...s);

  const companies: Array<[string, string, string, string, string, string]> = [
    ['co-aapl', '0000320193', 'Apple Inc.', 'AAPL', 'NASDAQ', 'Technology Hardware'],
    ['co-msft', '0000789019', 'Microsoft Corporation', 'MSFT', 'NASDAQ', 'Software'],
    ['co-nvda', '0001045810', 'NVIDIA Corporation', 'NVDA', 'NASDAQ', 'Semiconductors'],
    ['co-googl', '0001652044', 'Alphabet Inc.', 'GOOGL', 'NASDAQ', 'Interactive Media'],
    ['co-amzn', '0001018724', 'Amazon.com, Inc.', 'AMZN', 'NASDAQ', 'Internet Retail'],
    ['co-tsla', '0001318605', 'Tesla, Inc.', 'TSLA', 'NASDAQ', 'Automobiles'],
  ];
  const insC = conn.prepare(
    'INSERT OR IGNORE INTO companies (company_id, cik, name, ticker, exchange, industry) VALUES (?,?,?,?,?,?)',
  );
  for (const c of companies) insC.run(...c);

  const insI = conn.prepare(
    'INSERT OR IGNORE INTO instruments (instrument_id, company_id, symbol, type) VALUES (?,?,?,?)',
  );
  for (const c of companies) insI.run(`in-${c[3].toLowerCase()}`, c[0], c[3], 'equity');
  insI.run('in-spy', null, 'SPY', 'etf');
  insI.run('in-qqq', null, 'QQQ', 'etf');
  insI.run('in-dia', null, 'DIA', 'etf');

  conn.prepare('INSERT OR IGNORE INTO watchlists (watchlist_id, name) VALUES (?,?)').run('wl-main', 'Core watchlist');
  const items: Array<[string, string, number]> = [
    ['wl-main', 'in-aapl', 0], ['wl-main', 'in-msft', 1], ['wl-main', 'in-nvda', 2],
    ['wl-main', 'in-googl', 3], ['wl-main', 'in-amzn', 4], ['wl-main', 'in-tsla', 5],
    ['wl-main', 'in-spy', 6], ['wl-main', 'in-qqq', 7],
  ];
  const insW = conn.prepare('INSERT OR IGNORE INTO watchlist_items (watchlist_id, instrument_id, position) VALUES (?,?,?)');
  for (const i of items) insW.run(...i);

  const macro: Array<[string, string, string, string, string]> = [
    ['DGS10', '10-Year Treasury Yield', 'percent', 'daily', 's-fred'],
    ['DGS2', '2-Year Treasury Yield', 'percent', 'daily', 's-fred'],
    ['CPIAUCSL', 'Consumer Price Index (SA)', 'index', 'monthly', 's-fred'],
    ['UNRATE', 'Unemployment Rate', 'percent', 'monthly', 's-fred'],
    ['GDPC1', 'Real GDP', 'billions USD', 'quarterly', 's-fred'],
    ['FEDFUNDS', 'Federal Funds Rate', 'percent', 'monthly', 's-fred'],
    ['DEXUSEU', 'USD/EUR', 'rate', 'daily', 's-fred'],
  ];
  const insM = conn.prepare(
    'INSERT OR IGNORE INTO macro_series (series_id, title, unit, frequency, source_id) VALUES (?,?,?,?,?)',
  );
  for (const m of macro) insM.run(...m);

  // One project shell for the vertical slice
  conn.prepare(
    'INSERT OR IGNORE INTO projects (project_id, company_id, title, question) VALUES (?,?,?,?)',
  ).run('pr-aapl', 'co-aapl', 'Apple: services margin durability', 'Can services growth offset hardware cyclicality through FY27?');
}
