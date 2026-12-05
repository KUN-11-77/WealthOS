import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOME = process.env.WEALTHOS_HOME || path.join(process.env.HOME, 'Library', 'Application Support', 'WealthOS');
export const DEV = process.env.WEALTHOS_DEV === '1';
export const DATA_DIR = DEV ? path.join(ROOT, 'data') : path.join(HOME, 'data');
export const REPORT_DIR = DEV ? path.join(ROOT, 'reports') : path.join(HOME, 'reports');
export const LOG_DIR = DEV ? path.join(ROOT, 'logs') : path.join(HOME, 'logs');
export const WEB_DIR = path.join(ROOT, 'web');
export const CONTENT_DIR = path.join(ROOT, 'content');
export const PORT = Number(process.env.PORT || 8765);
export const VERSION = '0.2.0';
export const TZ = 'Asia/Shanghai';
export const UA = 'WealthOS/0.2 (personal research terminal; contact: local-user)';
export const SEC_UA = 'WealthOS/0.2 research terminal (local-user@example.com)';
export const VAULT = process.env.WEALTHOS_VAULT || path.join(process.env.HOME, 'Documents', 'WealthOS');

for (const dir of [DATA_DIR, REPORT_DIR, LOG_DIR]) fs.mkdirSync(dir, {recursive: true});

export const SECRET_FILE = path.join(DEV ? ROOT : HOME, '.secret.json');

/** RSS feeds. `enabled` mirrors the reviewed set; failures show up in the diagnostics panel. */
export const SOURCES = [
  {name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml', category: '宏观政策', grade: 'primary', enabled: true},
  {name: 'European Central Bank', url: 'https://www.ecb.europa.eu/rss/press.html', category: '宏观政策', grade: 'primary', enabled: true},
  {name: 'SEC Press Releases', url: 'https://www.sec.gov/news/pressreleases.rss', category: '监管披露', grade: 'primary', enabled: true},
  {name: 'BIS', url: 'https://www.bis.org/doclist/all_pressrels.rss', category: '宏观政策', grade: 'primary', enabled: true},
  {name: 'CNBC Top News', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', category: '商业金融', grade: 'secondary', enabled: true},
  {name: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml', category: '社会政策', grade: 'secondary', enabled: true},
  {name: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/', category: '科技产业', grade: 'secondary', enabled: true},
  {name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', category: '科技产业', grade: 'secondary', enabled: true},
  {name: 'WIRED', url: 'https://www.wired.com/feed/rss', category: '科技产业', grade: 'secondary', enabled: true},
  {name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', category: '科技产业', grade: 'secondary', enabled: true},
  /* Reviewed and parked: direct TCP timeouts / stale feeds as of 2026-12-05. */
  {name: 'Financial Times', url: 'https://www.ft.com/rss/home', category: '商业金融', grade: 'primary', enabled: false, parked: '直连超时'},
  {name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', category: '商业金融', grade: 'secondary', enabled: false, parked: '直连 TCP 超时'},
  {name: 'The Guardian Business', url: 'https://www.theguardian.com/uk/business/rss', category: '商业金融', grade: 'secondary', enabled: false, parked: '直连超时'},
  {name: 'WSJ Markets', url: 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', category: '商业金融', grade: 'primary', enabled: false, parked: 'RSS 最后条目 2025-01-27'},
];

export const MACRO_SERIES = [
  {id: 'SP500', name: 'S&P 500', unit: 'index', upstream: 'S&P Dow Jones Indices', kind: 'index'},
  {id: 'NASDAQCOM', name: 'Nasdaq Composite', unit: 'index', upstream: 'Nasdaq', kind: 'index'},
  {id: 'DJIA', name: 'Dow Jones Industrial Average', unit: 'index', upstream: 'S&P Dow Jones Indices', kind: 'index'},
  {id: 'VIXCLS', name: 'CBOE Volatility Index', unit: 'index', upstream: 'Cboe', kind: 'index'},
  {id: 'DGS10', name: '10 年期美债收益率', unit: 'percent', upstream: 'U.S. Treasury', kind: 'rate'},
  {id: 'FEDFUNDS', name: '联邦基金有效利率', unit: 'percent', upstream: 'Federal Reserve', kind: 'rate'},
  {id: 'T10Y2Y', name: '10Y–2Y 期限利差', unit: 'percent', upstream: 'U.S. Treasury', kind: 'rate'},
  {id: 'CPIAUCSL', name: 'CPI 城市消费者', unit: 'index', upstream: 'BLS', kind: 'inflation'},
  {id: 'UNRATE', name: '失业率', unit: 'percent', upstream: 'BLS', kind: 'labor'},
  {id: 'PAYEMS', name: '非农就业人数', unit: 'thousand', upstream: 'BLS', kind: 'labor'},
  {id: 'A191RL1Q225SBEA', name: '实际 GDP 环比折年率', unit: 'percent', upstream: 'BEA', kind: 'growth'},
];

export const COMPANIES = [
  {symbol: 'AAPL', name: 'Apple', cik: '0000320193', sector: '消费电子'},
  {symbol: 'MSFT', name: 'Microsoft', cik: '0000789019', sector: '软件与云'},
  {symbol: 'NVDA', name: 'NVIDIA', cik: '0001045810', sector: '半导体'},
  {symbol: 'AMD', name: 'AMD', cik: '0000002488', sector: '半导体'},
  {symbol: 'TSLA', name: 'Tesla', cik: '0001318605', sector: '汽车与能源'},
  {symbol: 'AMZN', name: 'Amazon', cik: '0001018724', sector: '电商与云'},
];

export const INDEX_ETFS = [
  {symbol: 'SPY', name: 'S&P 500 ETF', proxy: 'ETF 代理'},
  {symbol: 'QQQ', name: 'Nasdaq 100 ETF', proxy: 'ETF 代理'},
  {symbol: 'DIA', name: 'Dow 30 ETF', proxy: 'ETF 代理'},
];

export const TOPIC_RULES = [
  {topic: '科技产业', re: /semiconductor|chip|gpu|nvidia|tsmc|asml|apple|microsoft|google|meta|amazon|ai\b|artificial intelligence|cloud|data center|software|cyber|quantum|robot|芯片|半导体|人工智能|科技/i},
  {topic: '宏观政策', re: /federal reserve|fed\b|fomc|ecb|central bank|rate cut|rate hike|inflation|cpi|treasury|yield|tariff|export control|sanction|gdp|unemployment|央行|利率|通胀|关税|出口管制|制裁/i},
  {topic: '商业金融', re: /earnings|revenue|profit|merger|acquisition|ipo|bank|credit|private equity|hedge fund|bond|equity|valuation|market|investor|财报|营收|并购|上市|估值|市场/i},
  {topic: '社会政策', re: /regulation|antitrust|lawsuit|court|policy|government|senate|congress|election|labor|union|health|energy|climate|监管|反垄断|诉讼|政策|政府|就业|能源/i},
];

export function secret() {
  try {
    const raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
    return raw.deepseek_api_key || process.env.DEEPSEEK_API_KEY || '';
  } catch {
    return process.env.DEEPSEEK_API_KEY || '';
  }
}

export function readContent(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, name), 'utf8'));
  } catch (err) {
    console.error(`content/${name} unavailable: ${err.message}`);
    return fallback;
  }
}
