/** SEC EDGAR adapters: submissions (filings) and companyfacts (XBRL). Public domain data. */
import { fetchJson } from '../http.ts';

const CIK_PAD = (cik: string) => `CIK${cik.padStart(10, '0')}`;

export type SecFiling = {
  accession: string;
  formType: string;
  filedAt: string;
  period: string | null;
  url: string;
  description: string | null;
};

type SubmissionsResponse = {
  cik: string;
  name: string;
  tickers?: string[];
  sicDescription?: string;
  filings?: {
    recent?: {
      accessionNumber: string[];
      form: string[];
      filingDate: string[];
      reportDate: string[];
      primaryDocument: string[];
      primaryDocDescription: string[];
    };
  };
};

export async function fetchFilings(cik: string, limit = 25): Promise<{ companyName: string; filings: SecFiling[] }> {
  const url = `https://data.sec.gov/submissions/${CIK_PAD(cik)}.json`;
  const data = await fetchJson<SubmissionsResponse>(url);
  const recent = data.filings?.recent;
  if (!recent) return { companyName: data.name, filings: [] };
  const out: SecFiling[] = [];
  const cikInt = String(Number(cik));
  for (let i = 0; i < recent.form.length && out.length < limit; i += 1) {
    const accession = recent.accessionNumber[i];
    if (!accession) continue;
    const doc = recent.primaryDocument[i] ?? '';
    const accNoDash = accession.replace(/-/g, '');
    out.push({
      accession,
      formType: recent.form[i],
      filedAt: recent.filingDate[i],
      period: recent.reportDate[i] || null,
      url: `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accNoDash}/${doc}`,
      description: recent.primaryDocDescription[i] || null,
    });
  }
  return { companyName: data.name, filings: out };
}

export type SecFact = {
  concept: string;
  label: string;
  unit: string;
  value: number;
  periodEnd: string;
  periodType: 'FY' | 'Q';
  fy: number | null;
  fp: string | null;
  form: string | null;
  accession: string | null;
  filedAt: string | null;
};

export const CORE_CONCEPTS = [
  'Revenues',
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'GrossProfit',
  'OperatingIncomeLoss',
  'NetIncomeLoss',
  'EarningsPerShareDiluted',
  'Assets',
  'Liabilities',
  'StockholdersEquity',
  'NetCashProvidedByUsedInOperatingActivities',
  'CostOfRevenue',
  'OperatingExpenses',
  'ResearchAndDevelopmentExpense',
  'IncomeTaxExpenseBenefit',
  'CashAndCashEquivalentsAtCarryingValue',
  'LongTermDebtNoncurrent',
  'DepreciationDepletionAndAmortization',
  'PaymentsToAcquirePropertyPlantAndEquipment',
  'WeightedAverageNumberOfDilutedSharesOutstanding',
  'EarningsPerShareBasic',
  'WeightedAverageNumberOfSharesOutstandingBasic',
  'SellingGeneralAndAdministrativeExpense',
  'InventoryNet',
  'AccountsReceivableNetCurrent',
  'LongTermDebt',
  'DebtCurrent',
  'PaymentsOfDividends',
  'PaymentsForRepurchaseOfCommonStock',
  'ShareBasedCompensation',
  'NetCashProvidedByUsedInInvestingActivities',
  'NetCashProvidedByUsedInFinancingActivities',
  'CommonStockSharesOutstanding',
] as const;

type FactsResponse = {
  facts?: Record<string, Record<string, { label?: string; units?: Record<string, Array<Record<string, unknown>>> }>>;
};

export async function fetchCoreFacts(cik: string): Promise<SecFact[]> {
  const url = `https://data.sec.gov/api/xbrl/companyfacts/${CIK_PAD(cik)}.json`;
  const data = await fetchJson<FactsResponse>(url);
  const facts: SecFact[] = [];
  const groups = data.facts ?? {};
  for (const [taxonomy, concepts] of Object.entries(groups)) {
    for (const concept of CORE_CONCEPTS) {
      const entry = concepts[concept];
      if (!entry?.units) continue;
      for (const [unit, values] of Object.entries(entry.units)) {
        if (!['USD', 'USD/shares', 'shares'].includes(unit)) continue;
        // Only annual (10-K) and quarterly (10-Q) frames, most recent 8 per concept.
        const filtered = values
          .filter((v) => typeof v.val === 'number' && typeof v.end === 'string')
          .filter((v) => v.form === '10-K' || v.form === '10-Q')
          .sort((a, b) => String(b.end).localeCompare(String(a.end)))
          .slice(0, 32);
        for (const v of filtered) {
          facts.push({
            concept: `${taxonomy}:${concept}`,
            label: entry.label ?? concept,
            unit,
            value: Number(v.val),
            periodEnd: String(v.end),
            periodType: v.fp === 'FY' || v.form === '10-K' ? 'FY' : 'Q',
            fy: typeof v.fy === 'number' ? v.fy : null,
            fp: typeof v.fp === 'string' ? v.fp : null,
            form: typeof v.form === 'string' ? v.form : null,
            accession: typeof v.accn === 'string' ? v.accn : null,
            filedAt: typeof v.filed === 'string' ? v.filed : null,
          });
        }
      }
    }
  }
  return facts;
}
