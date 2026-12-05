import {curlJson} from '../lib/net.mjs';
import {run, all, recordHealth, log, get} from '../lib/db.mjs';
import {COMPANIES, SEC_UA} from '../config.mjs';

const HEADERS = {Accept: 'application/json', 'User-Agent': SEC_UA};

export function companyOf(symbol) {
  return COMPANIES.find(c => c.symbol === String(symbol).toUpperCase()) || null;
}

function filingUrl(cik, accession, document) {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/${document}`;
}

export async function refreshFilings(symbol) {
  const company = companyOf(symbol);
  if (!company) throw new Error('未支持的公司');
  const started = Date.now();
  const url = `https://data.sec.gov/submissions/CIK${company.cik}.json`;
  const payload = await curlJson(url, {headers: HEADERS, timeout: 30});
  const recent = payload?.filings?.recent;
  if (!recent?.form) throw new Error('SEC submissions 结构变化');
  let inserted = 0;
  const wanted = new Set(['10-K', '10-Q', '8-K', 'DEF 14A', '20-F', '6-K']);
  for (let i = 0; i < recent.form.length; i += 1) {
    const form = recent.form[i];
    if (!wanted.has(form)) continue;
    const accession = recent.accessionNumber[i];
    const document = recent.primaryDocument[i];
    if (!accession || !document) continue;
    const info = run(`INSERT OR REPLACE INTO filings(symbol,filing_date,report_date,report_type,report_url,description,accession,captured_at)
      VALUES(?,?,?,?,?,?,?,?)`,
      company.symbol, recent.filingDate[i], recent.reportDate[i] || null, form,
      filingUrl(company.cik, accession, document),
      recent.primaryDocDescription[i] || form, accession, new Date().toISOString());
    if (info.changes > 0) inserted += 1;
    if (inserted >= 24) break;
  }
  recordHealth(`SEC EDGAR · ${company.symbol}`, {category: '公司披露', url, ok: true, count: inserted, latency: Date.now() - started});
  log('SEC filings', company.symbol, `inserted=${inserted}`);
  return {symbol: company.symbol, inserted};
}

const FLOW = {
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
  operating_income: ['OperatingIncomeLoss'],
  net_income: ['NetIncomeLoss'],
  operating_cash: ['NetCashProvidedByUsedInOperatingActivities'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
};
const STOCK = {
  assets: ['Assets'],
  liabilities: ['Liabilities'],
  cash: ['CashAndCashEquivalentsAtCarryingValue'],
};

function annualValues(facts, tag, flow) {
  const units = facts?.facts?.['us-gaap']?.[tag]?.units?.USD;
  if (!Array.isArray(units)) return [];
  const rows = units.filter(row => row.form === '10-K' && row.fp === 'FY' && row.end && Number.isFinite(row.val));
  const filtered = flow
    ? rows.filter(row => row.start && (Date.parse(row.end) - Date.parse(row.start)) > 300 * 86400000)
    : rows.filter(row => !row.start);
  const byEnd = new Map();
  for (const row of filtered) {
    const current = byEnd.get(row.end);
    if (!current || String(row.filed) > String(current.filed)) byEnd.set(row.end, row);
  }
  return [...byEnd.values()].sort((a, b) => a.end.localeCompare(b.end));
}

export async function refreshFinancials(symbol) {
  const company = companyOf(symbol);
  if (!company) throw new Error('未支持的公司');
  const started = Date.now();
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${company.cik}.json`;
  const facts = await curlJson(url, {headers: HEADERS, timeout: 90});
  const pick = (map, flow) => {
    for (const tag of map) {
      const rows = annualValues(facts, tag, flow);
      if (rows.length) return rows;
    }
    return [];
  };
  const flows = Object.fromEntries(Object.entries(FLOW).map(([key, tags]) => [key, pick(tags, true)]));
  const stocks = Object.fromEntries(Object.entries(STOCK).map(([key, tags]) => [key, pick(tags, false)]));
  const periods = [...new Set(Object.values(flows).flat().map(r => r.end))].sort().slice(-4);
  let inserted = 0;
  for (const period of periods) {
    const valueOf = (rows) => rows.find(r => r.end === period)?.val ?? null;
    const filing = get("SELECT report_url FROM filings WHERE symbol=? AND report_type='10-K' AND report_date=? ORDER BY filing_date DESC LIMIT 1", company.symbol, period);
    run(`INSERT OR REPLACE INTO financials(symbol,period_ending,fiscal_year,revenue,operating_income,net_income,operating_cash,capex,assets,liabilities,cash,filing_url,captured_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      company.symbol, period, period.slice(0, 4), valueOf(flows.revenue), valueOf(flows.operating_income),
      valueOf(flows.net_income), valueOf(flows.operating_cash), valueOf(flows.capex),
      valueOf(stocks.assets), valueOf(stocks.liabilities), valueOf(stocks.cash), filing?.report_url || null, new Date().toISOString());
    inserted += 1;
  }
  recordHealth(`SEC XBRL · ${company.symbol}`, {category: '公司财务', url, ok: inserted > 0, count: inserted, latency: Date.now() - started});
  log('SEC financials', company.symbol, `periods=${inserted}`);
  return {symbol: company.symbol, inserted};
}

export function companyData(symbol) {
  const company = companyOf(symbol);
  if (!company) return null;
  return {
    ...company,
    filings: all('SELECT * FROM filings WHERE symbol=? ORDER BY filing_date DESC LIMIT 12', company.symbol),
    financials: all('SELECT * FROM financials WHERE symbol=? ORDER BY period_ending DESC LIMIT 4', company.symbol),
    quote: all('SELECT * FROM quotes WHERE symbol=? ORDER BY captured_at DESC LIMIT 1', company.symbol)[0] || null,
  };
}
