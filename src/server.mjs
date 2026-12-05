import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {
  PORT, WEB_DIR, VERSION, DATA_DIR, HOME, DEV, SECRET_FILE,
  SOURCES, MACRO_SERIES, COMPANIES, readContent,
} from './config.mjs';
import {db, migrate, all, get, run, setting, setSetting, backup, log, recordHealth} from './lib/db.mjs';
import {localDate} from './lib/text.mjs';
import {collectNews, testSource} from './collectors/news.mjs';
import {collectMacro, macroSummary, seriesPoints} from './collectors/macro.mjs';
import {collectQuotes, latestQuotes} from './collectors/quotes.mjs';
import {refreshFilings, refreshFinancials, companyData, companyOf} from './collectors/sec.mjs';
import {generateBriefing, researchEvent, selectEvents} from './research/briefing.mjs';
import {aiConfigured, testKey, AIError} from './research/deepseek.mjs';
import {initVault, vaultStatus} from './knowledge.mjs';

migrate();
initVault();

const startedAt = Date.now();
const busy = {news: false, quotes: false, macro: false, briefing: false};

/* ------------------------------------------------------------------ helpers */

const json = (res, data, status = 200) => {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(data));
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.replace(/^\//, ''));
  const target = path.resolve(WEB_DIR, relative);
  if (!target.startsWith(WEB_DIR + path.sep) && target !== path.join(WEB_DIR, 'index.html')) {
    return json(res, {error: 'not found'}, 404);
  }
  let stat;
  try { stat = fs.statSync(target); } catch { return json(res, {error: 'not found'}, 404); }
  if (!stat.isFile()) return json(res, {error: 'not found'}, 404);
  const ext = path.extname(target);
  const cache = ext === '.html' ? 'no-store' : relative.startsWith('vendor/') ? 'public, max-age=86400' : 'no-cache';
  res.writeHead(200, {'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff'});
  fs.createReadStream(target).pipe(res);
}

async function readBody(req, limit = 200_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const err = new Error('请求体过大');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('请求体不是有效 JSON');
    err.status = 400;
    throw err;
  }
}

function checkLink(url) {
  return new Promise(resolve => {
    // No custom UA: several publishers (FRED, SEC) reset connections for non-browser agents.
    execFile('/usr/bin/curl', ['-sS', '--http1.1', '-L', '--max-time', '12', '-o', '/dev/null', '-w', '%{http_code}', url],
      {timeout: 15000}, (err, stdout) => {
        const code = Number(String(stdout).trim()) || 0;
        let status = 'ok';
        if (code >= 200 && code < 400) status = 'ok';
        else if ([401, 403, 429, 451].includes(code)) status = 'blocked';
        else if (code === 0) status = 'unreachable';
        else status = 'broken';
        resolve({url, status, httpStatus: code, note: err ? '连接失败或站点阻止自动检查' : ''});
      });
  });
}

async function runJob(kind, fn) {
  const id = run('INSERT INTO jobs(started,kind,status) VALUES(?,?,?)', new Date().toISOString(), kind, 'running').lastInsertRowid;
  try {
    const detail = await fn();
    run('UPDATE jobs SET finished=?,status=?,detail=? WHERE id=?', new Date().toISOString(), 'ok', JSON.stringify(detail).slice(0, 4000), id);
    return detail;
  } catch (err) {
    run('UPDATE jobs SET finished=?,status=?,detail=? WHERE id=?', new Date().toISOString(), 'failed', err.message.slice(0, 900), id);
    throw err;
  }
}

/* ------------------------------------------------------------------- today */

function cleanExcerpt(markdown = '', limit = 700) {
  const stripped = String(markdown).replace(/^#{1,6}\s+[^\n]*\n+/, '');
  const text = stripped
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[(.+?)\]\((.+?)\)/g, '$1')
    .replace(/^---$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > limit ? `${text.slice(0, limit).trim()}…` : text;
}

function curateToday() {
  const quotes = readContent('quotes.json', []);
  const day = Math.floor(Date.now() / 86400000);
  // Daily card favours short, quotable lines; long passages stay in the library.
  const pool = quotes.filter(item => item.provenance !== 'wikiquote' && String(item.text_zh || '').length <= 220 && item.type !== 'excerpt');
  const quote = pool.length ? pool[day % pool.length] : (quotes.length ? quotes[day % quotes.length] : null);
  const cutoff = new Date(Date.now() - 3 * 86400000).toISOString();
  const raw = all(`SELECT e.id,e.title,e.url,e.source,e.category,e.published,e.summary,d.entities,d.ai_status
    FROM events e LEFT JOIN event_details d ON d.id=e.id WHERE e.published IS NULL OR e.published>=?
    ORDER BY e.score DESC, e.published DESC LIMIT 90`, cutoff);
  const seen = new Set();
  const events = raw.filter(item => {
    const key = item.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const top = [];
  const perSource = new Map();
  for (const item of events) {
    const used = perSource.get(item.source) || 0;
    if (used >= 2 && top.length < 5) continue;
    top.push(item);
    perSource.set(item.source, used + 1);
    if (top.length === 5) break;
  }
  const topics = ['商业金融', '科技产业', '宏观政策', '社会政策'];
  const sections = topics.map(topic => ({topic, items: events.filter(e => e.category === topic).slice(0, 5)}));
  const briefingRow = get("SELECT id,title,created_at,ai_status,body FROM reports WHERE kind='daily' ORDER BY id DESC LIMIT 1");
  const briefing = briefingRow ? {...briefingRow, excerpt: cleanExcerpt(briefingRow.body, 700)} : null;
  const reading = readContent('reading-matrix.json', {books: []});
  const indices = latestQuotes().filter(q => ['SPY', 'QQQ', 'DIA'].includes(q.symbol));
  const companies = latestQuotes().filter(q => q.kind === 'company').slice(0, 5);
  const macro = macroSummary().filter(m => ['SP500', 'DGS10', 'FEDFUNDS', 'VIXCLS'].includes(m.id)).slice(0, 4);
  return {
    date: localDate(), generated_at: new Date().toISOString(), quote,
    top, sections, briefing, indices, companies, macro,
    reading: (reading.books || []).slice(day % 12, (day % 12) + 3),
    counts: {
      events: get('SELECT count(*) n FROM events').n,
      today: get('SELECT count(*) n FROM events WHERE first_seen>=?', new Date().toISOString().slice(0, 10)).n,
      reports: get('SELECT count(*) n FROM reports').n,
      sources: get('SELECT count(*) n FROM sources WHERE enabled=1').n,
    },
  };
}

/* ------------------------------------------------------------------ routes */

const routes = [];
const route = (method, pattern, handler) => routes.push({method, pattern, handler});

route('GET', /^\/api\/health$/, (req, res) => json(res, {ok: true, version: VERSION, uptime: Math.round((Date.now() - startedAt) / 1000)}));

route('GET', /^\/api\/status$/, (req, res) => json(res, {
  now: new Date().toISOString(), version: VERSION, port: PORT, dev: DEV, home: HOME,
  aiConfigured: aiConfigured(), aiModel: setting('ai_model'), vault: vaultStatus(),
  counts: {
    events: get('SELECT count(*) n FROM events').n,
    reports: get('SELECT count(*) n FROM reports').n,
    notes: get('SELECT count(*) n FROM notes').n,
    quotes: get('SELECT count(*) n FROM quotes').n,
    macro: get('SELECT count(*) n FROM macro_observations').n,
    filings: get('SELECT count(*) n FROM filings').n,
  },
  dbBytes: fs.existsSync(path.join(DATA_DIR, 'wealthos.sqlite')) ? fs.statSync(path.join(DATA_DIR, 'wealthos.sqlite')).size : 0,
  sources: {enabled: get('SELECT count(*) n FROM sources WHERE enabled=1').n, total: get('SELECT count(*) n FROM sources').n},
  lastJob: get('SELECT * FROM jobs ORDER BY id DESC LIMIT 1') || null,
  lastBriefing: get("SELECT id,created_at,ai_status FROM reports WHERE kind='daily' ORDER BY id DESC LIMIT 1") || null,
}));

route('GET', /^\/api\/today$/, (req, res) => json(res, curateToday()));

route('GET', /^\/api\/events$/, (req, res, params, url) => {
  const q = (url.searchParams.get('q') || '').trim();
  const topic = url.searchParams.get('topic') || '';
  const source = url.searchParams.get('source') || '';
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') || 7)));
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 60)));
  const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const where = ['(e.published IS NULL OR e.published>=?)'];
  const args = [since];
  if (topic) { where.push('e.category=?'); args.push(topic); }
  if (source) { where.push('e.source=?'); args.push(source); }
  if (q) {
    try {
      const ids = all('SELECT rowid FROM events_fts WHERE events_fts MATCH ? LIMIT 200', `${q.replace(/["*]/g, ' ')}*`).map(r => r.rowid);
      if (!ids.length) return json(res, {items: [], total: 0, q});
      where.push(`e.id IN (${ids.map(() => '?').join(',')})`);
      args.push(...ids);
    } catch {
      where.push('(e.title LIKE ? OR e.summary LIKE ?)');
      args.push(`%${q}%`, `%${q}%`);
    }
  }
  const items = all(`SELECT e.id,e.title,e.url,e.source,e.category,e.grade,e.published,e.summary,e.score,d.entities,d.body_status,d.ai_status
    FROM events e LEFT JOIN event_details d ON d.id=e.id WHERE ${where.join(' AND ')}
    ORDER BY e.published DESC, e.score DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
  json(res, {items, q, total: items.length});
});

route('GET', /^\/api\/events\/(\d+)$/, (req, res, [id]) => {
  const event = get('SELECT e.*,d.topic,d.entities,d.body_status,d.ai_summary,d.ai_status FROM events e LEFT JOIN event_details d ON d.id=e.id WHERE e.id=?', Number(id));
  if (!event) return json(res, {error: '未找到'}, 404);
  const related = all(`SELECT id,title,url,source,published FROM events WHERE id<>? AND (category=? OR source=?) ORDER BY published DESC LIMIT 6`,
    event.id, event.topic, event.source);
  json(res, {...event, related});
});

route('POST', /^\/api\/events\/(\d+)\/research$/, async (req, res, [id]) => {
  try {
    const result = await researchEvent(Number(id));
    json(res, result);
  } catch (err) {
    json(res, {error: err.message}, err instanceof AIError && err.status === 401 ? 401 : 502);
  }
});

route('GET', /^\/api\/market$/, (req, res) => {
  const indices = latestQuotes();
  const macro = macroSummary();
  const charts = Object.fromEntries(['SP500', 'DGS10', 'CPIAUCSL'].map(id => [id, seriesPoints(id, 260)]));
  json(res, {quotes: indices, macro, charts, fetched_at: new Date().toISOString()});
});

route('POST', /^\/api\/market\/refresh$/, async (req, res) => {
  const body = await readBody(req);
  const scope = body.scope || 'all';
  const out = {};
  if (scope === 'quotes' || scope === 'all') { busy.quotes = true; out.quotes = await runJob('quotes', collectQuotes).finally(() => { busy.quotes = false; }); setSetting('last_quote_poll', new Date().toISOString()); }
  if (scope === 'macro' || scope === 'all') { busy.macro = true; out.macro = await runJob('macro', () => collectMacro()).finally(() => { busy.macro = false; }); setSetting('last_macro_poll', new Date().toISOString()); }
  json(res, out);
});

route('GET', /^\/api\/companies$/, (req, res) => json(res, COMPANIES.map(c => ({...c, quote: get('SELECT * FROM quotes WHERE symbol=? ORDER BY captured_at DESC LIMIT 1', c.symbol) || null}))));

route('GET', /^\/api\/companies\/([A-Z.]+)$/, (req, res, [symbol]) => {
  const data = companyData(symbol);
  if (!data) return json(res, {error: '未支持的公司'}, 404);
  const events = all(`SELECT id,title,url,source,published,summary FROM events WHERE title LIKE ? OR summary LIKE ? ORDER BY published DESC LIMIT 8`, `%${data.name}%`, `%${data.name}%`);
  const notes = all('SELECT * FROM notes WHERE symbol=? ORDER BY id DESC LIMIT 10', symbol);
  json(res, {...data, events, notes});
});

route('POST', /^\/api\/companies\/([A-Z.]+)\/refresh$/, async (req, res, [symbol]) => {
  if (!companyOf(symbol)) return json(res, {error: '未支持的公司'}, 404);
  const body = await readBody(req);
  const scope = body.scope || 'both';
  const out = {};
  try {
    if (scope === 'filings' || scope === 'both') out.filings = await runJob(`filings:${symbol}`, () => refreshFilings(symbol));
    if (scope === 'financials' || scope === 'both') out.financials = await runJob(`financials:${symbol}`, () => refreshFinancials(symbol));
    json(res, out);
  } catch (err) {
    json(res, {error: err.message}, 502);
  }
});

route('GET', /^\/api\/reports$/, (req, res, params, url) => {
  const kind = url.searchParams.get('kind');
  const rows = kind
    ? all('SELECT id,created_at,kind,title,ai_status,model FROM reports WHERE kind=? ORDER BY id DESC LIMIT 100', kind)
    : all('SELECT id,created_at,kind,title,ai_status,model FROM reports ORDER BY id DESC LIMIT 100');
  json(res, rows);
});

route('GET', /^\/api\/reports\/(\d+)$/, (req, res, [id]) => {
  const report = get('SELECT * FROM reports WHERE id=?', Number(id));
  if (!report) return json(res, {error: '未找到'}, 404);
  json(res, report);
});

route('POST', /^\/api\/reports\/generate$/, async (req, res) => {
  const body = await readBody(req);
  try {
    const result = await generateBriefing({kind: body.kind === 'weekly' ? 'weekly' : 'daily'});
    json(res, result);
  } catch (err) {
    json(res, {error: err.message}, 502);
  }
});

route('DELETE', /^\/api\/reports\/(\d+)$/, (req, res, [id]) => {
  run('DELETE FROM reports WHERE id=?', Number(id));
  json(res, {ok: true});
});

route('GET', /^\/api\/notes$/, (req, res, params, url) => {
  const symbol = url.searchParams.get('symbol');
  const eventId = url.searchParams.get('event');
  const kind = url.searchParams.get('kind');
  const where = [];
  const args = [];
  if (symbol) { where.push('symbol=?'); args.push(symbol); }
  if (eventId) { where.push('event_id=?'); args.push(Number(eventId)); }
  if (kind) { where.push('kind=?'); args.push(kind); }
  json(res, all(`SELECT * FROM notes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT 100`, ...args));
});

route('POST', /^\/api\/notes$/, async (req, res) => {
  const body = await readBody(req);
  if (!body.body || !String(body.body).trim()) return json(res, {error: '内容不能为空'}, 400);
  const now = new Date().toISOString();
  const title = String(body.title || '').slice(0, 200) || `笔记 ${now.slice(0, 16).replace('T', ' ')}`;
  const info = run('INSERT INTO notes(created_at,updated_at,kind,title,body,event_id,symbol,tags,context) VALUES(?,?,?,?,?,?,?,?,?)',
    now, now, body.kind || 'note', title, String(body.body).slice(0, 40000),
    body.event_id ? Number(body.event_id) : null, body.symbol || null,
    Array.isArray(body.tags) ? body.tags.join(',') : String(body.tags || ''), body.context || null);
  json(res, get('SELECT * FROM notes WHERE id=?', info.lastInsertRowid));
});

route('PUT', /^\/api\/notes\/(\d+)$/, async (req, res, [id]) => {
  const body = await readBody(req);
  const existing = get('SELECT * FROM notes WHERE id=?', Number(id));
  if (!existing) return json(res, {error: '未找到'}, 404);
  run('UPDATE notes SET body=?, title=?, updated_at=? WHERE id=?', String(body.body ?? existing.body), String(body.title ?? existing.title), new Date().toISOString(), Number(id));
  json(res, get('SELECT * FROM notes WHERE id=?', Number(id)));
});

route('DELETE', /^\/api\/notes\/(\d+)$/, (req, res, [id]) => {
  run('DELETE FROM notes WHERE id=?', Number(id));
  json(res, {ok: true});
});

route('GET', /^\/api\/search$/, (req, res, params, url) => {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  if (!q) return json(res, {events: [], reports: [], notes: [], companies: [], reading: [], applications: []});
  let events = [];
  try {
    events = all(`SELECT e.id,e.title,e.source,e.published,e.url FROM events e JOIN events_fts f ON f.rowid=e.id
      WHERE events_fts MATCH ? ORDER BY e.published DESC LIMIT 20`, `${q.replace(/["*]/g, ' ')}*`);
  } catch {
    events = all('SELECT id,title,source,published,url FROM events WHERE title LIKE ? LIMIT 20', `%${q}%`);
  }
  const reports = all('SELECT id,title,created_at,kind FROM reports WHERE title LIKE ? OR body LIKE ? ORDER BY id DESC LIMIT 10', `%${q}%`, `%${q}%`);
  const notes = all('SELECT id,title,created_at FROM notes WHERE title LIKE ? OR body LIKE ? ORDER BY id DESC LIMIT 10', `%${q}%`, `%${q}%`);
  const companies = COMPANIES.filter(c => c.symbol.includes(q.toUpperCase()) || c.name.toLowerCase().includes(q.toLowerCase()));
  const matrix = readContent('reading-matrix.json', {});
  const reading = [];
  for (const [group, items] of Object.entries(matrix)) {
    for (const item of items || []) {
      if (`${item.title} ${item.author}`.toLowerCase().includes(q.toLowerCase())) reading.push({...item, group});
    }
  }
  const apps = readContent('applications.json', []).filter(a => `${a.name} ${a.category}`.toLowerCase().includes(q.toLowerCase()));
  json(res, {events, reports, notes, companies, reading: reading.slice(0, 8), applications: apps.slice(0, 6)});
});

route('GET', /^\/api\/curated\/quotes$/, (req, res) => json(res, readContent('quotes.json', [])));
route('GET', /^\/api\/applications$/, (req, res) => json(res, readContent('applications.json', [])));
route('GET', /^\/api\/reading-matrix$/, (req, res) => {
  const matrix = readContent('reading-matrix.json', {});
  const checks = Object.fromEntries(all('SELECT url,status,checked_at FROM link_checks').map(r => [r.url, r]));
  const withStatus = Object.fromEntries(Object.entries(matrix).map(([group, items]) => [group, (items || []).map(item => ({...item, check: checks[item.url] || null}))]));
  json(res, withStatus);
});

route('POST', /^\/api\/links\/check$/, async (req, res) => {
  const body = await readBody(req);
  const urls = [...new Set((body.urls || []).filter(u => typeof u === 'string' && /^https?:\/\//.test(u)))].slice(0, 12);
  const results = [];
  for (const url of urls) {
    const result = await checkLink(url);
    run('INSERT OR REPLACE INTO link_checks(url,checked_at,status,http_status,note) VALUES(?,?,?,?,?)',
      url, new Date().toISOString(), result.status, result.httpStatus, result.note);
    results.push(result);
  }
  json(res, {checked: results.length, results});
});

route('GET', /^\/api\/sources$/, (req, res) => json(res, all('SELECT * FROM sources ORDER BY enabled DESC, category, name')));
route('POST', /^\/api\/sources\/(.+)\/toggle$/, async (req, res, [name]) => {
  const source = all('SELECT * FROM sources WHERE name=?', decodeURIComponent(name))[0];
  if (!source) return json(res, {error: '未知来源'}, 404);
  run('UPDATE sources SET enabled=? WHERE name=?', source.enabled ? 0 : 1, source.name);
  json(res, {name: source.name, enabled: !source.enabled});
});
route('POST', /^\/api\/sources\/(.+)\/test$/, async (req, res, [name]) => json(res, await testSource(decodeURIComponent(name))));

route('POST', /^\/api\/collect$/, async (req, res) => {
  const body = await readBody(req);
  const scope = body.scope || 'all';
  const out = {};
  if ((scope === 'news' || scope === 'all') && !busy.news) {
    busy.news = true;
    out.news = await runJob('news', () => collectNews()).finally(() => { busy.news = false; });
    setSetting('last_news_poll', new Date().toISOString());
  }
  if ((scope === 'quotes' || scope === 'all') && !busy.quotes) {
    busy.quotes = true;
    out.quotes = await runJob('quotes', collectQuotes).finally(() => { busy.quotes = false; });
    setSetting('last_quote_poll', new Date().toISOString());
  }
  if ((scope === 'macro' || scope === 'all') && !busy.macro) {
    busy.macro = true;
    out.macro = await runJob('macro', () => collectMacro()).finally(() => { busy.macro = false; });
    setSetting('last_macro_poll', new Date().toISOString());
  }
  json(res, out);
});

route('GET', /^\/api\/usage$/, (req, res) => json(res, all('SELECT substr(at,1,10) day, model, sum(prompt_tokens) prompt, sum(completion_tokens) completion, sum(estimated_usd) usd, count(*) calls FROM usage GROUP BY day, model ORDER BY day DESC LIMIT 60')));

route('GET', /^\/api\/settings$/, (req, res) => {
  const values = Object.fromEntries(all('SELECT key,value FROM settings').map(r => [r.key, r.value]));
  json(res, {...values, aiConfigured: aiConfigured(), keyHint: aiConfigured() ? `已配置（${setting('ai_model')}）` : '未配置', secretPath: SECRET_FILE, vault: vaultStatus()});
});

route('POST', /^\/api\/settings$/, async (req, res) => {
  const body = await readBody(req);
  const allowed = new Set(['theme', 'news_interval_min', 'quote_interval_min', 'auto_briefing', 'ai_model', 'ai_base', 'ai_timeout_s', 'ai_max_tokens', 'auto_edit', 'notifications']);
  for (const [key, value] of Object.entries(body)) {
    if (!allowed.has(key)) continue;
    if (key.endsWith('_min')) {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 10 || n > 1440) return json(res, {error: `${key} 需要在 10–1440 分钟之间`}, 400);
    }
    setSetting(key, String(value));
  }
  json(res, {ok: true});
});

route('POST', /^\/api\/ai\/test$/, async (req, res) => {
  try {
    json(res, await testKey());
  } catch (err) {
    json(res, {error: err.message}, err.status === 401 ? 401 : 502);
  }
});

route('POST', /^\/api\/backup$/, (req, res) => json(res, {ok: true, path: backup()}));

route('GET', /^\/api\/export$/, (req, res) => {
  json(res, {
    exported_at: new Date().toISOString(), version: VERSION,
    reports: all('SELECT * FROM reports'), notes: all('SELECT * FROM notes'),
    settings: all("SELECT key,value FROM settings WHERE key NOT LIKE '%key%'"),
  });
});

/* ------------------------------------------------------------------ server */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");

  const host = req.headers.host || '';
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return json(res, {error: 'host not allowed'}, 403);
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin)) {
    return json(res, {error: 'origin denied'}, 403);
  }

  if (url.pathname.startsWith('/api/')) {
    for (const entry of routes) {
      if (entry.method !== req.method) continue;
      const match = url.pathname.match(entry.pattern);
      if (!match) continue;
      try {
        await entry.handler(req, res, match.slice(1), url);
      } catch (err) {
        log('route error', url.pathname, err.message);
        if (!res.headersSent) json(res, {error: err.message.slice(0, 300)}, err.status || 500);
      }
      return;
    }
    return json(res, {error: 'not found'}, 404);
  }
  serveStatic(req, res, url.pathname);
});

/* --------------------------------------------------------------- scheduler */

async function tick() {
  const now = Date.now();
  const newsInterval = Number(setting('news_interval_min', '10')) * 60000;
  const quoteInterval = Number(setting('quote_interval_min', '10')) * 60000;
  const lastNews = Date.parse(setting('last_news_poll', '') || '') || 0;
  const lastQuote = Date.parse(setting('last_quote_poll', '') || '') || 0;
  const lastMacro = Date.parse(setting('last_macro_poll', '') || '') || 0;

  if (!busy.news && now - lastNews > newsInterval) {
    busy.news = true;
    runJob('news', () => collectNews()).then(() => setSetting('last_news_poll', new Date().toISOString()))
      .catch(err => log('scheduled news failed', err.message)).finally(() => { busy.news = false; });
  }
  if (!busy.quotes && now - lastQuote > quoteInterval) {
    busy.quotes = true;
    runJob('quotes', collectQuotes).then(() => setSetting('last_quote_poll', new Date().toISOString()))
      .catch(err => log('scheduled quotes failed', err.message)).finally(() => { busy.quotes = false; });
  }
  if (!busy.macro && now - lastMacro > 86400000) {
    busy.macro = true;
    runJob('macro', () => collectMacro()).then(() => setSetting('last_macro_poll', new Date().toISOString()))
      .catch(err => log('scheduled macro failed', err.message)).finally(() => { busy.macro = false; });
  }
  const local = new Date(new Date().toLocaleString('en-US', {timeZone: 'Asia/Shanghai'}));
  const hhmm = local.getHours() * 60 + local.getMinutes();
  if (!busy.briefing && setting('auto_briefing', '1') === '1' && hhmm >= 450 && setting('last_briefing_date', '') !== localDate() && get('SELECT count(*) n FROM events').n > 0) {
    busy.briefing = true;
    generateBriefing({kind: 'daily'}).catch(err => log('scheduled briefing failed', err.message))
      .finally(() => { busy.briefing = false; });
  }
}

server.listen(PORT, '127.0.0.1', () => {
  log(`listening http://127.0.0.1:${PORT}`, `version=${VERSION}`, `dev=${DEV}`);
  console.log(`WealthOS ${VERSION} → http://127.0.0.1:${PORT}`);
  const empty = get('SELECT count(*) n FROM events').n === 0;
  setTimeout(() => tick(), empty ? 1200 : 8000);
  setInterval(() => tick().catch(err => log('tick failed', err.message)), 60000);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    log('shutdown', signal);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500);
  });
}
