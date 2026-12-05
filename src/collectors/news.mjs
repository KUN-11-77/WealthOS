import {curl} from '../lib/net.mjs';
import {all, run, recordHealth, log} from '../lib/db.mjs';
import {stripTags, parseDate, canonicalUrl, xmlTag, xmlAttr, truncate, daysAgo} from '../lib/text.mjs';
import {TOPIC_RULES} from '../config.mjs';

const PROMOTIONAL = [
  /\bon sale\b/i, /\d+% off\b/i, /\bdeal of the day\b/i, /\bbest deals?\b/i, /\bgift guide\b/i,
  /\bbuying guide\b/i, /\bprime day\b/i, /\bblack friday\b/i, /\bcyber monday\b/i, /\bcoupon\b/i,
  /\bpromo code\b/i, /\bsave up to\b/i, /\bwe tested\b/i, /\bi tested\b/i, /\bhands-on with\b/i,
  /\bdeals?:/i, /\breview roundup\b/i, /\bwhere to buy\b/i, /\bpreorder\b/i,
];

const OFF_TOPIC = /\b(kardashian|taylor swift|celebrity|royal family|nfl|nba|mlb|nhl|olympics?|world cup|recipe|horoscope|weather forecast|obituary|murder|shooting|lottery|box office|streaming guide|video game review)\b/i;

const BUSINESS = /\b(market|stock|bond|yield|earnings|revenue|profit|inflation|rate|fed|ecb|bank|credit|merger|acquisition|ipo|investor|economy|economic|trade|tariff|semiconductor|chip|ai\b|cloud|software|regulation|antitrust|lawsuit|gdp|jobs|unemployment|currency|dollar|oil|energy|housing|consumer)\b/i;

const OPINION = /\b(speech|remarks|opening remarks|keynote|interview|podcast|opinion|column|essay|commentary|testimony|hearing|town hall)\b/i;
const NAME_PREFIX = /^[\p{Lu}][\p{L}\p{M}'’.-]+(?:\s+[\p{Lu}][\p{L}\p{M}'’.-]+){1,2}:/u;
const SOFT_TAKE = /\b(opportunity|outlook|perspective|what it means|lessons|why it matters)\b/i;
const HARD_NEWS = /\b(charges|sues|lawsuit|fines|approves|blocks|cuts|raises|slashes|recalls|files for|warns|plunges|surges|acquires|merger|to buy|layoffs|bankruptcy|default|downgrade|upgrade|tariff|sanction)\b/i;

const ENTITY_TERMS = {
  AAPL: /\bapple\b|\baapl\b/i, MSFT: /\bmicrosoft\b|\bmsft\b/i, NVDA: /\bnvidia\b|\bnvda\b/i,
  AMD: /\bamd\b/i, TSLA: /\btesla\b|\btsla\b/i, AMZN: /\bamazon\b|\bamzn\b/i,
  FED: /federal reserve|\bfed\b|fomc/i, ECB: /european central bank|\becb\b/i,
  SEMI: /semiconductor|chip|gpu|foundry|tsmc|asml/i, AI: /artificial intelligence|\bai\b|machine learning/i,
  TRADE: /tariff|export control|trade policy|sanction/i, CRYPTO: /bitcoin|crypto|stablecoin/i,
};

export function entitiesOf(text) {
  return Object.entries(ENTITY_TERMS).filter(([, re]) => re.test(text)).map(([key]) => key);
}

export function classify(title, summary, source) {
  const text = `${title} ${summary}`;
  const topic = TOPIC_RULES.find(rule => rule.re.test(text))?.topic || source.category || '商业金融';
  return {topic, entities: entitiesOf(text)};
}

export function isPromotional(item) {
  const text = `${item.title} ${item.summary}`;
  return PROMOTIONAL.some(re => re.test(text));
}

export function isRelevant(item, source) {
  const text = `${item.title} ${item.summary}`;
  if (isPromotional(item) || OFF_TOPIC.test(text)) return false;
  if (source.grade === 'primary') return true;
  return BUSINESS.test(text) || entitiesOf(text).length > 0;
}

export function scoreOf(item, source) {
  const text = `${item.title} ${item.summary}`;
  let score = source.grade === 'primary' ? 40 : 18;
  score += Math.min(24, entitiesOf(text).length * 12);
  if (BUSINESS.test(text)) score += 14;
  const age = daysAgo(item.published);
  if (age < 1) score += 12;
  else if (age < 2) score += 8;
  else if (age < 4) score += 4;
  if (item.title.length > 40) score += 2;
  if (OPINION.test(item.title)) score -= 22;
  if (NAME_PREFIX.test(item.title)) score -= 30;
  if (SOFT_TAKE.test(item.title)) score -= 6;
  if (HARD_NEWS.test(item.title)) score += 10;
  return Math.max(1, score);
}

function parseFeed(xml, source) {
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map(m => m[0]);
  const items = [];
  for (const block of blocks) {
    const title = xmlTag(block, 'title');
    const link = xmlTag(block, 'link') || xmlAttr(block, 'link', 'href') || xmlTag(block, 'guid');
    const url = canonicalUrl(link);
    if (!title || !url) continue;
    const summaryRaw = xmlTag(block, 'description', 'summary', 'content:encoded', 'content');
    const summary = truncate(stripTags(summaryRaw), 400);
    const published = parseDate(xmlTag(block, 'pubDate', 'published', 'updated', 'dc:date'));
    items.push({title: stripTags(title), url, summary, published, source});
  }
  return items;
}

export async function collectNews({limit = 60} = {}) {
  const sources = all('SELECT * FROM sources WHERE enabled=1');
  const result = {scanned: 0, inserted: 0, skipped: 0, errors: [], sources: 0};
  for (const source of sources) {
    const started = Date.now();
    try {
      const xml = await curl(source.url, {timeout: 22});
      const items = parseFeed(xml, source);
      result.scanned += items.length;
      result.sources += 1;
      let inserted = 0;
      for (const item of items.slice(0, limit)) {
        if (!isRelevant(item, source)) { result.skipped += 1; continue; }
        const {topic, entities} = classify(item.title, item.summary, source);
        const score = scoreOf(item, source);
        const info = run(`INSERT OR IGNORE INTO events(title,url,source,category,grade,published,first_seen,summary,content,language,score)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          item.title, item.url, source.name, topic, source.grade, item.published || null, new Date().toISOString(),
          item.summary, item.summary, /[\u4e00-\u9fff]/.test(item.title) ? 'zh' : 'en', score);
        if (info.changes > 0) {
          const row = all('SELECT id FROM events WHERE url=?', item.url)[0];
          run('INSERT OR REPLACE INTO event_details(id,topic,entities,body_status,updated_at) VALUES(?,?,?,?,?)',
            row.id, topic, entities.join(','), item.summary.length > 600 ? 'full' : 'summary', new Date().toISOString());
          inserted += 1;
        }
      }
      result.inserted += inserted;
      recordHealth(`RSS · ${source.name}`, {category: source.category, url: source.url, ok: true, count: inserted, latency: Date.now() - started});
      run(`UPDATE sources SET last_checked=?, last_success=?, last_error=NULL, item_count=?, latency_ms=? WHERE name=?`,
        new Date().toISOString(), new Date().toISOString(), inserted, Date.now() - started, source.name);
    } catch (err) {
      const message = err.message.slice(0, 240);
      result.errors.push(`${source.name}: ${message}`);
      recordHealth(`RSS · ${source.name}`, {category: source.category, url: source.url, ok: false, error: message, latency: Date.now() - started});
      run('UPDATE sources SET last_checked=?, last_error=?, latency_ms=? WHERE name=?', new Date().toISOString(), message, Date.now() - started, source.name);
    }
  }
  log('news collected', `scanned=${result.scanned}`, `inserted=${result.inserted}`, `errors=${result.errors.length}`);
  return result;
}

export function rescoreAll() {
  const rows = all('SELECT e.id,e.title,e.summary,e.published,e.grade,s.category FROM events e LEFT JOIN sources s ON s.name=e.source');
  let updated = 0;
  for (const row of rows) {
    const score = scoreOf({title: row.title, summary: row.summary || '', published: row.published}, {grade: row.grade || 'secondary', category: row.category || ''});
    run('UPDATE events SET score=? WHERE id=?', score, row.id);
    updated += 1;
  }
  return updated;
}

export async function testSource(name) {
  const source = all('SELECT * FROM sources WHERE name=?', name)[0];
  if (!source) throw new Error('未知来源');
  const started = Date.now();
  try {
    const xml = await curl(source.url, {timeout: 20});
    const items = parseFeed(xml, source);
    const fresh = items.filter(x => daysAgo(x.published) < 30).length;
    recordHealth(`RSS · ${source.name}`, {category: source.category, url: source.url, ok: true, count: items.length, latency: Date.now() - started});
    run('UPDATE sources SET last_checked=?, last_success=?, last_error=NULL, item_count=?, latency_ms=? WHERE name=?',
      new Date().toISOString(), new Date().toISOString(), items.length, Date.now() - started, name);
    return {ok: true, items: items.length, fresh, latency: Date.now() - started};
  } catch (err) {
    const message = err.message.slice(0, 240);
    recordHealth(`RSS · ${source.name}`, {category: source.category, url: source.url, ok: false, error: message, latency: Date.now() - started});
    run('UPDATE sources SET last_checked=?, last_error=?, latency_ms=? WHERE name=?', new Date().toISOString(), message, Date.now() - started, name);
    return {ok: false, error: message, latency: Date.now() - started};
  }
}
