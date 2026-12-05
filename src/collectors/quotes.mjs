import {curlJson} from '../lib/net.mjs';
import {run, recordHealth, log, all} from '../lib/db.mjs';
import {COMPANIES, INDEX_ETFS} from '../config.mjs';

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

export const QUOTE_UNIVERSE = [
  ...COMPANIES.map(c => ({symbol: c.symbol, name: c.name, kind: 'company'})),
  ...INDEX_ETFS.map(i => ({symbol: i.symbol, name: i.name, kind: 'etf'})),
];

function toNumber(value) {
  if (value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(/[$,%\s,]/g, '').replace(/^\+/, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export async function collectQuotes() {
  const captured = new Date().toISOString();
  const result = {items: [], errors: []};
  const started = Date.now();
  for (const entry of QUOTE_UNIVERSE) {
    try {
      const url = `https://api.nasdaq.com/api/quote/${entry.symbol}/info?assetclass=${entry.kind === 'etf' ? 'etf' : 'stocks'}`;
      const payload = await curlJson(url, {
        timeout: 18,
        ua: BROWSER_UA,
        headers: {Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9'},
      });
      const primary = payload?.data?.primaryData;
      const price = toNumber(primary?.lastSalePrice);
      const tradeAt = primary?.lastTradeTimestamp ? String(primary.lastTradeTimestamp) : '';
      if (!Number.isFinite(price) || !tradeAt) throw new Error('报价缺少真实时间戳');
      const change = toNumber(primary?.percentageChange);
      const status = payload?.data?.marketStatus || 'Unknown';
      const realtime = primary?.isRealTime === true;
      run(`INSERT INTO quotes(symbol,captured_at,trade_at,price,change_pct,market_status,source,quote_kind)
           VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(symbol,trade_at) DO UPDATE SET captured_at=excluded.captured_at`,
        entry.symbol, captured, tradeAt, price, change, status, 'Nasdaq', realtime ? 'realtime' : 'delayed');
      result.items.push({...entry, price, change, tradeAt, status, realtime, captured_at: captured, source: 'Nasdaq'});
    } catch (err) {
      result.errors.push(`${entry.symbol}: ${err.message.slice(0, 90)}`);
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  recordHealth('Nasdaq Quotes', {
    category: '行情', url: 'https://api.nasdaq.com/api/quote/', ok: result.items.length > 0,
    count: result.items.length, error: result.errors.length ? result.errors.join('; ').slice(0, 240) : null,
    latency: Date.now() - started,
  });
  log('quotes collected', `items=${result.items.length}`, `errors=${result.errors.length}`);
  return result;
}

export function latestQuotes() {
  const rows = all(`SELECT symbol, captured_at, trade_at, price, change_pct, market_status, source, quote_kind
    FROM (SELECT *, row_number() OVER (PARTITION BY symbol ORDER BY captured_at DESC) rn FROM quotes) WHERE rn=1`);
  return QUOTE_UNIVERSE.map(entry => {
    const row = rows.find(r => r.symbol === entry.symbol);
    return row ? {...entry, ...row} : {...entry, price: null, captured_at: null, trade_at: null, change_pct: null};
  });
}
