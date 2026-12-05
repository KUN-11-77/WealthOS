import type { Db } from '../infrastructure/db.ts';
import { newId, nowIso } from '../infrastructure/log.ts';
import { getBars, getCompanyBySymbol, getQuote } from './market.ts';
import { companyArticles, resolveCompany, type ArticleListItem } from './news.ts';

export type Dossier = {
  company: ReturnType<typeof getCompanyBySymbol>;
  quote: ReturnType<typeof getQuote>;
  bars: ReturnType<typeof getBars>;
  filings: Array<{ filingId: string; formType: string; filedAt: string; period: string | null; url: string; description: string | null }>;
  facts: Array<{ concept: string; label: string; unit: string; value: number; periodEnd: string; periodType: string; fy: number | null; accession: string | null }>;
  articles: ArticleListItem[];
  projects: Array<{ projectId: string; title: string; status: string; evidenceCount: number }>;
  dataGaps: string[];
};

export function getDossier(db: Db, symbol: string): Dossier | null {
  const company = resolveCompany(db, symbol);
  if (!company) return null;
  const quote = company.ticker ? getQuote(db, company.ticker) : null;
  const bars = company.ticker ? getBars(db, company.ticker, 260) : [];
  const filings = db
    .prepare('SELECT filing_id, form_type, filed_at, period, url, description FROM filings WHERE company_id = ? ORDER BY filed_at DESC LIMIT 12')
    .all(company.companyId) as Array<Record<string, unknown>>;

  // Latest annual value per concept (prefer 10-K frames).
  const factRows = db
    .prepare(
      `SELECT concept, label, unit, value, period_end, period_type, fy, accession FROM financial_facts
       WHERE company_id = ? AND period_type = 'FY' ORDER BY concept, period_end DESC`,
    )
    .all(company.companyId) as Array<Record<string, unknown>>;
  const seen = new Set<string>();
  const facts: Dossier['facts'] = [];
  const latestPeriod = factRows.reduce((max, f) => (String(f.period_end) > max ? String(f.period_end) : max), '');
  const cutoff = latestPeriod
    ? new Date(Date.parse(latestPeriod) - 400 * 86400_000).toISOString().slice(0, 10)
    : '';
  for (const f of factRows) {
    const concept = String(f.concept);
    if (seen.has(concept)) continue;
    // A concept whose latest filing frame is over a year old is retired (e.g. legacy
    // "Revenues" tags replaced by RevenueFromContractWithCustomer*). Showing it as current
    // would misstate the company, so it is dropped rather than silently re-labelled.
    if (cutoff && String(f.period_end) < cutoff) continue;
    seen.add(concept);
    facts.push({
      concept,
      label: String(f.label ?? concept.split(':')[1] ?? concept),
      unit: String(f.unit),
      value: Number(f.value),
      periodEnd: String(f.period_end),
      periodType: String(f.period_type),
      fy: f.fy === null ? null : Number(f.fy),
      accession: f.accession ? String(f.accession) : null,
    });
  }

  const projects = db
    .prepare(
      `SELECT p.project_id, p.title, p.status,
              (SELECT COUNT(*) FROM evidence e WHERE e.project_id = p.project_id) AS evidence_count
       FROM projects p WHERE p.company_id = ? ORDER BY p.updated_at DESC`,
    )
    .all(company.companyId) as Array<Record<string, unknown>>;

  const gaps: string[] = [];
  if (!quote) gaps.push('无行情快照（运行行情同步）');
  if (!bars.length) gaps.push('无历史 K 线');
  if (!filings.length) gaps.push('无 SEC 申报记录');
  if (!facts.length) gaps.push('无 XBRL 财务事实');
  if (!company.ticker) gaps.push('缺少可交易代码');

  return {
    company,
    quote,
    bars,
    filings: filings.map((f) => ({
      filingId: String(f.filing_id),
      formType: String(f.form_type),
      filedAt: String(f.filed_at),
      period: f.period ? String(f.period) : null,
      url: String(f.url),
      description: f.description ? String(f.description) : null,
    })),
    facts,
    articles: companyArticles(db, company.companyId, 10),
    projects: projects.map((p) => ({
      projectId: String(p.project_id),
      title: String(p.title),
      status: String(p.status),
      evidenceCount: Number(p.evidence_count),
    })),
    dataGaps: gaps,
  };
}

export function listProjects(db: Db) {
  const rows = db
    .prepare(
      `SELECT p.*, c.ticker, c.name AS company_name,
              (SELECT COUNT(*) FROM evidence e WHERE e.project_id = p.project_id) AS evidence_count
       FROM projects p LEFT JOIN companies c ON c.company_id = p.company_id ORDER BY p.updated_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    projectId: String(r.project_id),
    companyId: r.company_id ? String(r.company_id) : null,
    title: String(r.title),
    question: r.question ? String(r.question) : null,
    status: String(r.status),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    evidenceCount: Number(r.evidence_count),
    ticker: r.ticker ? String(r.ticker) : null,
    companyName: r.company_name ? String(r.company_name) : null,
  }));
}

export function getProject(db: Db, projectId: string) {
  const p = db.prepare('SELECT * FROM projects WHERE project_id = ?').get(projectId) as Record<string, unknown> | undefined;
  if (!p) return null;
  const thesis = db
    .prepare('SELECT * FROM theses WHERE project_id = ? ORDER BY version DESC LIMIT 1')
    .get(projectId) as Record<string, unknown> | undefined;
  const evidence = db
    .prepare('SELECT * FROM evidence WHERE project_id = ? ORDER BY added_at DESC')
    .all(projectId) as Array<Record<string, unknown>>;
  const notes = db
    .prepare('SELECT note_id, title, updated_at FROM notes WHERE project_id = ? ORDER BY updated_at DESC')
    .all(projectId) as Array<Record<string, unknown>>;
  const company = p.company_id
    ? (db.prepare('SELECT company_id, ticker, name, cik FROM companies WHERE company_id = ?').get(String(p.company_id)) as Record<string, unknown> | undefined)
    : undefined;
  return {
    projectId,
    title: String(p.title),
    question: p.question ? String(p.question) : null,
    status: String(p.status),
    company: company ? { companyId: String(company.company_id), ticker: String(company.ticker), name: String(company.name), cik: String(company.cik) } : null,
    thesis: thesis
      ? {
          thesisId: String(thesis.thesis_id),
          version: Number(thesis.version),
          statement: String(thesis.statement),
          stance: String(thesis.stance),
          confidence: Number(thesis.confidence),
          invalidation: thesis.invalidation ? String(thesis.invalidation) : null,
          createdAt: String(thesis.created_at),
        }
      : null,
    evidence: evidence.map((e) => ({
      evidenceId: String(e.evidence_id),
      kind: String(e.kind),
      refId: e.ref_id ? String(e.ref_id) : null,
      url: e.url ? String(e.url) : null,
      snippet: e.snippet ? String(e.snippet) : null,
      stance: String(e.stance),
      addedAt: String(e.added_at),
    })),
    notes: notes.map((n) => ({ noteId: String(n.note_id), title: String(n.title), updatedAt: String(n.updated_at) })),
  };
}

export function createProject(db: Db, input: { title: string; symbol?: string; question?: string }) {
  const company = input.symbol ? resolveCompany(db, input.symbol) : null;
  const projectId = newId('pr');
  db.prepare('INSERT INTO projects (project_id, company_id, title, question) VALUES (?,?,?,?)').run(
    projectId, company?.companyId ?? null, input.title, input.question ?? null,
  );
  return { projectId };
}

export function saveThesis(
  db: Db,
  input: { projectId: string; statement: string; stance: 'long' | 'short' | 'neutral'; confidence: number; invalidation?: string },
) {
  const project = db.prepare('SELECT 1 FROM projects WHERE project_id = ?').get(input.projectId);
  if (!project) return null;
  const last = db.prepare('SELECT MAX(version) AS v FROM theses WHERE project_id = ?').get(input.projectId) as { v: number | null };
  const version = (last.v ?? 0) + 1;
  const thesisId = newId('th');
  db.prepare(
    'INSERT INTO theses (thesis_id, project_id, version, statement, stance, confidence, invalidation) VALUES (?,?,?,?,?,?,?)',
  ).run(thesisId, input.projectId, version, input.statement, input.stance, input.confidence, input.invalidation ?? null);
  db.prepare('UPDATE projects SET updated_at = ? WHERE project_id = ?').run(nowIso(), input.projectId);
  return { thesisId, version };
}

export function addEvidence(
  db: Db,
  input: { projectId: string; kind: string; refId?: string; url?: string; snippet?: string; stance?: 'support' | 'counter' | 'context' },
) {
  const project = db.prepare('SELECT 1 FROM projects WHERE project_id = ?').get(input.projectId);
  if (!project) return null;
  const evidenceId = newId('evd');
  const thesis = db.prepare('SELECT thesis_id FROM theses WHERE project_id = ? ORDER BY version DESC LIMIT 1').get(input.projectId) as { thesis_id: string } | undefined;
  db.prepare(
    'INSERT INTO evidence (evidence_id, project_id, thesis_id, kind, ref_id, url, snippet, stance) VALUES (?,?,?,?,?,?,?,?)',
  ).run(evidenceId, input.projectId, thesis?.thesis_id ?? null, input.kind, input.refId ?? null, input.url ?? null, input.snippet ?? null, input.stance ?? 'support');
  db.prepare('UPDATE projects SET updated_at = ? WHERE project_id = ?').run(nowIso(), input.projectId);
  return { evidenceId };
}

/** Markdown memo: every claim keeps its source link; missing data is stated, not filled. */
export function renderMemo(db: Db, projectId: string): string | null {
  const project = getProject(db, projectId);
  if (!project) return null;
  const lines: string[] = [];
  lines.push(`# ${project.title}`);
  if (project.company) lines.push(`\n**${project.company.name} (${project.company.ticker})** · CIK ${project.company.cik}`);
  lines.push(`\n_Generated ${new Date().toISOString()} · WealthOS research memo_`);
  if (project.question) lines.push(`\n## Research question\n\n${project.question}`);
  if (project.thesis) {
    lines.push(`\n## Thesis v${project.thesis.version} (${project.thesis.stance}, confidence ${project.thesis.confidence}/5)\n\n${project.thesis.statement}`);
    if (project.thesis.invalidation) lines.push(`\n**Invalidation:** ${project.thesis.invalidation}`);
  } else {
    lines.push('\n## Thesis\n\n_Not yet recorded._');
  }

  const support = project.evidence.filter((e) => e.stance === 'support');
  const counter = project.evidence.filter((e) => e.stance === 'counter');
  const context = project.evidence.filter((e) => e.stance === 'context');
  const renderList = (title: string, list: typeof support) => {
    lines.push(`\n### ${title} (${list.length})`);
    if (!list.length) {
      lines.push('\n_None recorded._');
      return;
    }
    for (const e of list) {
      const link = e.url ? `[${e.kind}](${e.url})` : e.kind;
      lines.push(`\n- ${e.snippet ?? link}${e.url ? ` — ${link}` : ''}`);
    }
  };
  renderList('Supporting evidence', support);
  renderList('Counter-evidence', counter);
  renderList('Context', context);

  if (project.company) {
    // Memo tables must show one coherent period: latest FY only, one row per concept.
    const allFacts = db
      .prepare(
        `SELECT concept, label, unit, value, period_end, accession FROM financial_facts
         WHERE company_id = ? AND period_type = 'FY' ORDER BY period_end DESC`,
      )
      .all(project.company.companyId) as Array<Record<string, unknown>>;
    const latestPeriod = allFacts.length ? String(allFacts[0].period_end) : '';
    const byConcept = new Map<string, Record<string, unknown>>();
    for (const f of allFacts) {
      if (String(f.period_end) !== latestPeriod) continue;
      if (!byConcept.has(String(f.concept))) byConcept.set(String(f.concept), f);
    }
    const facts = [...byConcept.values()];
    if (facts.length) {
      lines.push(`\n## Financial facts (FY ${latestPeriod}, SEC XBRL)`);
      lines.push('\n| Metric | Value | Unit | Period | Source |\n| --- | ---: | --- | --- | --- |');
      for (const f of facts) {
        const accession = f.accession ? String(f.accession).replace(/-/g, '') : '';
        const link = accession
          ? `[${String(f.accession)}](https://www.sec.gov/Archives/edgar/data/${Number(project.company.cik)}/${accession}/)`
          : '—';
        lines.push(
          `| ${String(f.label)} | ${Number(f.value).toLocaleString('en-US')} | ${String(f.unit)} | ${String(f.period_end)} | ${link} |`,
        );
      }
    }
    const filings = db
      .prepare('SELECT form_type, filed_at, url FROM filings WHERE company_id = ? ORDER BY filed_at DESC LIMIT 6')
      .all(project.company.companyId) as Array<Record<string, unknown>>;
    if (filings.length) {
      lines.push('\n## Recent filings');
      for (const f of filings) lines.push(`- ${String(f.form_type)} · ${String(f.filed_at)} · ${String(f.url)}`);
    }
  }
  lines.push('\n## Data gaps\n');
  const gaps: string[] = [];
  if (!project.evidence.length) gaps.push('No evidence attached yet.');
  if (!project.thesis) gaps.push('No thesis recorded (a memo without a thesis is a note, not a decision).');
  lines.push(gaps.length ? gaps.map((g) => `- ${g}`).join('\n') : '- None detected.');
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Financial statements, ratios and deterministic valuation
// ---------------------------------------------------------------------------

const INCOME_LINES: Array<{ keys: string[]; label: string; unit?: string }> = [
  { keys: ['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:Revenues'], label: '收入' },
  { keys: ['us-gaap:CostOfRevenue'], label: '收入成本' },
  { keys: ['us-gaap:GrossProfit'], label: '毛利' },
  { keys: ['us-gaap:OperatingExpenses'], label: '运营费用' },
  { keys: ['us-gaap:ResearchAndDevelopmentExpense'], label: '研发费用' },
  { keys: ['us-gaap:SellingGeneralAndAdministrativeExpense'], label: '销售及管理费用' },
  { keys: ['us-gaap:OperatingIncomeLoss'], label: '营业利润' },
  { keys: ['us-gaap:NetIncomeLoss'], label: '净利润' },
  { keys: ['us-gaap:EarningsPerShareDiluted'], label: '稀释 EPS', unit: 'USD/shares' },
  { keys: ['us-gaap:EarningsPerShareBasic'], label: '基本 EPS', unit: 'USD/shares' },
];

const BALANCE_LINES: Array<{ keys: string[]; label: string }> = [
  { keys: ['us-gaap:Assets'], label: '总资产' },
  { keys: ['us-gaap:Liabilities'], label: '总负债' },
  { keys: ['us-gaap:StockholdersEquity'], label: '股东权益' },
  { keys: ['us-gaap:CashAndCashEquivalentsAtCarryingValue'], label: '现金及等价物' },
  { keys: ['us-gaap:LongTermDebtNoncurrent', 'us-gaap:LongTermDebt'], label: '长期债务' },
  { keys: ['us-gaap:DebtCurrent'], label: '短期债务' },
  { keys: ['us-gaap:InventoryNet'], label: '存货' },
  { keys: ['us-gaap:AccountsReceivableNetCurrent'], label: '应收账款' },
];

const CASH_LINES: Array<{ keys: string[]; label: string }> = [
  { keys: ['us-gaap:NetCashProvidedByUsedInOperatingActivities'], label: '经营现金流' },
  { keys: ['us-gaap:DepreciationDepletionAndAmortization'], label: '折旧摊销' },
  { keys: ['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment'], label: '资本开支' },
  { keys: ['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding'], label: '稀释股本' },
  { keys: ['us-gaap:ShareBasedCompensation'], label: '股权激励' },
  { keys: ['us-gaap:PaymentsForRepurchaseOfCommonStock'], label: '股票回购' },
  { keys: ['us-gaap:PaymentsOfDividends'], label: '现金分红' },
  { keys: ['us-gaap:NetCashProvidedByUsedInInvestingActivities'], label: '投资现金流' },
  { keys: ['us-gaap:NetCashProvidedByUsedInFinancingActivities'], label: '融资现金流' },
];

type FactRow = { concept: string; value: number; period_end: string; period_type: string; unit: string };

export type CompRow = {
  symbol: string;
  name: string;
  industry: string | null;
  price: number | null;
  marketCap: number | null;
  pe: number | null;
  ps: number | null;
  roe: number | null;
  revenueGrowth: number | null;
  isTarget: boolean;
};

/**
 * Peer comparison from stored annual facts + latest quotes. Multiples are computed only
 * when both inputs exist; missing data stays null instead of being approximated.
 */
export function getComps(db: Db, symbol: string, maxPeers = 6) {
  const target = resolveCompany(db, symbol);
  if (!target) return null;

  const latestFact = (companyId: string, concepts: string[]): number | null => {
    for (const concept of concepts) {
      const row = db
        .prepare(
          `SELECT value FROM financial_facts WHERE company_id = ? AND concept = ? AND period_type = 'FY'
           ORDER BY period_end DESC LIMIT 1`,
        )
        .get(companyId, concept) as { value: number } | undefined;
      if (row) return row.value;
    }
    return null;
  };

  const build = (row: { company_id: string; name: string; ticker: string | null; industry: string | null }): CompRow => {
    const price = row.ticker ? getQuote(db, row.ticker)?.price ?? null : null;
    const shares = latestFact(row.company_id, [
      'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding',
      'us-gaap:CommonStockSharesOutstanding',
    ]);
    const eps = latestFact(row.company_id, ['us-gaap:EarningsPerShareDiluted', 'us-gaap:EarningsPerShareBasic']);
    const revenue = latestFact(row.company_id, [
      'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax',
      'us-gaap:Revenues',
    ]);
    const netIncome = latestFact(row.company_id, ['us-gaap:NetIncomeLoss']);
    const equity = latestFact(row.company_id, ['us-gaap:StockholdersEquity']);
    const marketCap = price !== null && shares !== null ? price * shares : null;
    return {
      symbol: row.ticker ?? row.company_id,
      name: row.name,
      industry: row.industry,
      price,
      marketCap,
      pe: price !== null && eps ? Number((price / eps).toFixed(1)) : null,
      ps: marketCap !== null && revenue ? Number((marketCap / revenue).toFixed(2)) : null,
      roe: netIncome !== null && equity ? Number(((netIncome / equity) * 100).toFixed(1)) : null,
      revenueGrowth: null,
      isTarget: row.company_id === target.companyId,
    };
  };

  let sameIndustry = db
    .prepare(
      `SELECT company_id, name, ticker, industry FROM companies
       WHERE industry = ? AND company_id != ? AND ticker IS NOT NULL LIMIT ?`,
    )
    .all(target.industry ?? '', target.companyId, maxPeers) as Array<{ company_id: string; name: string; ticker: string | null; industry: string | null }>;

  // Small industries (e.g. Apple alone in "Technology Hardware") need a labelled fallback;
  // we never silently compare against an unrelated sector without saying so.
  let peerBasis = 'same-industry';
  if (sameIndustry.length < 2) {
    const exclude = [target.companyId, ...sameIndustry.map((p) => p.company_id)];
    sameIndustry = db
      .prepare(
        `SELECT company_id, name, ticker, industry FROM companies
         WHERE ticker IS NOT NULL AND company_id NOT IN (${exclude.map(() => '?').join(',')})
         ORDER BY CASE WHEN industry IN ('Software','Semiconductors','Interactive Media','Internet Retail') THEN 0 ELSE 1 END
         LIMIT ?`,
      )
      .all(...exclude, maxPeers) as typeof sameIndustry;
    peerBasis = 'large-cap-fallback';
  }

  const targetRow = db
    .prepare('SELECT company_id, name, ticker, industry FROM companies WHERE company_id = ?')
    .get(target.companyId) as { company_id: string; name: string; ticker: string | null; industry: string | null };

  const rows = [build(targetRow), ...sameIndustry.map(build)].filter((r) => r.symbol);
  return {
    target: target.symbol,
    industry: target.industry,
    peers: rows,
    basis: peerBasis,
    note:
      peerBasis === 'same-industry'
        ? '同行业可比；倍数由本地已存年度事实与最新延迟报价计算，缺失输入显示 —。'
        : '同行业样本不足，补充大盘可比（非严格同业）；倍数同样只来自本地事实与报价。',
  };
}

export function getStatements(db: Db, symbol: string, periodType: 'FY' | 'Q' = 'FY', periods = 5) {
  const company = resolveCompany(db, symbol);
  if (!company) return null;
  const rows = db
    .prepare(
      `SELECT concept, value, period_end, period_type, unit FROM financial_facts
       WHERE company_id = ? AND period_type = ? ORDER BY period_end DESC`,
    )
    .all(company.companyId, periodType) as FactRow[];

  const byConcept = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!byConcept.has(row.concept)) byConcept.set(row.concept, new Map());
    byConcept.get(row.concept)!.set(row.period_end, row.value);
  }

  // Periods come from statement anchors (balance sheet + net income). Legacy or partial
  // tags with odd dates must not create phantom columns in the statement tables.
  const anchors = new Set(['us-gaap:Assets', 'us-gaap:NetIncomeLoss', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax']);
  const allPeriods = [...new Set(rows.filter((r) => anchors.has(r.concept)).map((r) => r.period_end))]
    .sort()
    .reverse()
    .slice(0, periods);
  const build = (lines: typeof INCOME_LINES) =>
    lines
      .map((line) => {
        const present = line.keys.find((k) => byConcept.has(k));
        if (!present) return null;
        const series = byConcept.get(present)!;
        return {
          label: line.label,
          unit: line.unit ?? 'USD',
          values: allPeriods.map((p) => series.get(p) ?? null),
        };
      })
      .filter((x): x is { label: string; unit: string; values: Array<number | null> } => x !== null);

  const value = (concepts: string[], period: string): number | null => {
    for (const c of concepts) {
      const v = byConcept.get(c)?.get(period);
      if (typeof v === 'number') return v;
    }
    return null;
  };
  const income = build(INCOME_LINES);
  const balance = build(BALANCE_LINES);
  const cash = build(CASH_LINES);
  const ratios = allPeriods.map((period, i) => {
    const revenue = value(['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:Revenues'], period);
    const gross = value(['us-gaap:GrossProfit'], period);
    const operating = value(['us-gaap:OperatingIncomeLoss'], period);
    const net = value(['us-gaap:NetIncomeLoss'], period);
    const equity = value(['us-gaap:StockholdersEquity'], period);
    const liabilities = value(['us-gaap:Liabilities'], period);
    const ocf = value(['us-gaap:NetCashProvidedByUsedInOperatingActivities'], period);
    const capex = value(['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment'], period);
    const pct = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : Number(((a / b) * 100).toFixed(2)));
    return {
      period,
      grossMargin: pct(gross, revenue),
      operatingMargin: pct(operating, revenue),
      netMargin: pct(net, revenue),
      roe: pct(net, equity),
      debtToEquity: pct(liabilities, equity),
      fcf: ocf !== null && capex !== null ? ocf - Math.abs(capex) : null,
      revenue,
      netIncome: net,
    };
  });

  return {
    company,
    periodType,
    periods: allPeriods,
    statements: { income, balance, cash },
    ratios,
  };
}

export type DcfInputs = {
  baseFcf: number;
  growth: number;
  years: number;
  discount: number;
  terminalGrowth: number;
  cash: number;
  debt: number;
  shares: number;
};

export type DcfResult = {
  projections: Array<{ year: number; fcf: number; pv: number }>;
  pvExplicit: number;
  terminalValue: number;
  pvTerminal: number;
  enterpriseValue: number;
  equityValue: number;
  perShare: number | null;
  sensitivity: Array<{ discount: number; growth: number; perShare: number | null }>;
  warnings: string[];
};

/** Deterministic DCF: every number can be recomputed by hand from the inputs. */
export function computeDcf(inputs: DcfInputs): DcfResult {
  const warnings: string[] = [];
  const { baseFcf, growth, years, discount, terminalGrowth, cash, debt, shares } = inputs;
  if (discount <= terminalGrowth) warnings.push('折现率必须高于永续增长率，否则终值无意义。');
  if (baseFcf <= 0) warnings.push('基期自由现金流为负，DCF 结果不应作为估值结论。');
  if (!shares || shares <= 0) warnings.push('缺少稀释股本，无法计算每股价值。');

  const projections: Array<{ year: number; fcf: number; pv: number }> = [];
  let pvExplicit = 0;
  for (let year = 1; year <= years; year += 1) {
    const fcf = baseFcf * (1 + growth) ** year;
    const pv = fcf / (1 + discount) ** year;
    pvExplicit += pv;
    projections.push({ year, fcf: Number(fcf.toFixed(2)), pv: Number(pv.toFixed(2)) });
  }
  const finalFcf = baseFcf * (1 + growth) ** years;
  const terminalValue = discount > terminalGrowth ? (finalFcf * (1 + terminalGrowth)) / (discount - terminalGrowth) : 0;
  const pvTerminal = terminalValue / (1 + discount) ** years;
  const enterpriseValue = pvExplicit + pvTerminal;
  const equityValue = enterpriseValue + cash - debt;
  const perShare = shares > 0 ? equityValue / shares : null;

  const sensitivity: DcfResult['sensitivity'] = [];
  for (const d of [-0.02, 0, 0.02]) {
    for (const g of [-0.03, 0, 0.03]) {
      const nextDiscount = discount + d;
      const nextGrowth = growth + g;
      if (nextDiscount <= terminalGrowth) continue;
      let pv = 0;
      for (let year = 1; year <= years; year += 1) pv += (baseFcf * (1 + nextGrowth) ** year) / (1 + nextDiscount) ** year;
      const tv = ((baseFcf * (1 + nextGrowth) ** years) * (1 + terminalGrowth)) / (nextDiscount - terminalGrowth);
      const ev = pv + tv / (1 + nextDiscount) ** years;
      sensitivity.push({
        discount: Number(nextDiscount.toFixed(4)),
        growth: Number(nextGrowth.toFixed(4)),
        perShare: shares > 0 ? Number(((ev + cash - debt) / shares).toFixed(2)) : null,
      });
    }
  }

  return {
    projections,
    pvExplicit: Number(pvExplicit.toFixed(2)),
    terminalValue: Number(terminalValue.toFixed(2)),
    pvTerminal: Number(pvTerminal.toFixed(2)),
    enterpriseValue: Number(enterpriseValue.toFixed(2)),
    equityValue: Number(equityValue.toFixed(2)),
    perShare: perShare === null ? null : Number(perShare.toFixed(2)),
    sensitivity,
    warnings,
  };
}

/** Default assumptions come from the latest annual filing, never from thin air. */
export function getValuationDefaults(db: Db, symbol: string) {
  const company = resolveCompany(db, symbol);
  if (!company) return null;
  const latest = (concepts: string[]): number | null => {
    for (const concept of concepts) {
      const row = db
        .prepare(
          `SELECT value FROM financial_facts WHERE company_id = ? AND concept = ?
           AND period_type = 'FY' ORDER BY period_end DESC LIMIT 1`,
        )
        .get(company.companyId, concept) as { value: number } | undefined;
      if (row) return row.value;
    }
    return null;
  };
  const ocf = latest(['us-gaap:NetCashProvidedByUsedInOperatingActivities']);
  const capex = latest(['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment']);
  const cash = latest(['us-gaap:CashAndCashEquivalentsAtCarryingValue']) ?? 0;
  const debt = latest(['us-gaap:LongTermDebtNoncurrent']) ?? 0;
  const shares = latest(['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding']);
  const baseFcf = ocf !== null && capex !== null ? ocf - Math.abs(capex) : null;
  return {
    company,
    baseFcf,
    cash,
    debt,
    shares,
    price: company.ticker ? getQuote(db, company.ticker)?.price ?? null : null,
    gaps: [
      baseFcf === null ? '缺少经营现金流或资本开支，无法得到基期 FCF。' : null,
      shares === null ? '缺少稀释股本。' : null,
    ].filter((x): x is string => x !== null),
  };
}

/** Red-team checklist: deterministic coverage audit, not a generated risk list. */
export function redTeam(db: Db, projectId: string) {
  const project = getProject(db, projectId);
  if (!project) return null;
  const counter = project.evidence.filter((e) => e.stance === 'counter');
  const support = project.evidence.filter((e) => e.stance === 'support');
  const checks = [
    { key: 'thesis', label: '结论已写成可证伪的 Thesis', passed: Boolean(project.thesis), detail: project.thesis ? `v${project.thesis.version}` : '缺少 Thesis' },
    { key: 'invalidation', label: '定义了失效条件', passed: Boolean(project.thesis?.invalidation), detail: project.thesis?.invalidation ?? '未填写失效条件' },
    { key: 'support', label: '至少 2 条支撑证据', passed: support.length >= 2, detail: `${support.length} 条` },
    { key: 'counter', label: '至少 1 条反证', passed: counter.length >= 1, detail: `${counter.length} 条` },
    { key: 'filing', label: '引用了监管申报或财务事实', passed: project.evidence.some((e) => e.kind === 'filing' || e.kind === 'fact') || support.some((e) => (e.url ?? '').includes('sec.gov')), detail: '需要至少一条可核验原始材料' },
    { key: 'memo', label: '已生成研究备忘录', passed: Boolean(renderMemo(db, projectId)), detail: '可随时重新生成' },
  ];
  return {
    projectId,
    thesis: project.thesis,
    checks,
    score: Math.round((checks.filter((c) => c.passed).length / checks.length) * 100),
    nextActions: checks.filter((c) => !c.passed).map((c) => c.label),
  };
}

// ---------------------------------------------------------------------------
// Explainable research brief: market + news + fundamentals, rule-based signals
// ---------------------------------------------------------------------------

export type BriefEvidence = { kind: 'article' | 'fact' | 'peer' | 'quote' | 'event'; label: string; ref: string | null; url?: string | null };
export type BriefSignal = {
  id: string;
  title: string;
  finding: string;
  direction: 'positive' | 'negative' | 'neutral' | 'mixed';
  strength: 'weak' | 'moderate' | 'strong';
  evidence: BriefEvidence[];
  caveat: string;
};

function pctChange(bars: Array<{ ts: string; close: number }>, days: number): number | null {
  if (bars.length < 2) return null;
  const end = bars[bars.length - 1].close;
  const startIdx = Math.max(0, bars.length - 1 - days);
  const start = bars[startIdx].close;
  if (!start) return null;
  return Number((((end - start) / start) * 100).toFixed(2));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function getResearchBrief(db: Db, symbol: string) {
  const company = resolveCompany(db, symbol);
  if (!company) return null;
  const quote = company.ticker ? getQuote(db, company.ticker) : null;
  const bars = company.ticker ? getBars(db, company.ticker, 260) : [];
  const returns = {
    d1: pctChange(bars, 1),
    d5: pctChange(bars, 5),
    d20: pctChange(bars, 20),
    d60: pctChange(bars, 60),
  };

  // Peers: same industry first, otherwise labelled large-cap fallback.
  const peers = getComps(db, symbol, 6)?.peers.filter((p) => !p.isTarget) ?? [];
  const peerReturns = peers
    .map((p) => ({ symbol: p.symbol, name: p.name, r5: pctChange(getBars(db, p.symbol, 260), 5), r20: pctChange(getBars(db, p.symbol, 260), 20), pe: p.pe, ps: p.ps }))
    .filter((p) => p.r5 !== null || p.r20 !== null);

  const articles = db
    .prepare(
      `SELECT a.article_id, a.title, a.url, a.published_at, a.source_id, s.name AS source, a.summary
       FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
       JOIN sources s ON s.source_id = a.source_id
       WHERE ae.entity_type = 'company' AND ae.entity_id = ?
       ORDER BY a.published_at DESC LIMIT 20`,
    )
    .all(company.companyId) as Array<Record<string, unknown>>;

  const events = db
    .prepare(
      `SELECT e.event_id, e.type, e.title, e.occurred_at, e.importance
       FROM events e
       WHERE e.event_id IN (
         SELECT ae.entity_id FROM article_entities ae WHERE ae.entity_type = 'event'
           AND ae.article_id IN (SELECT article_id FROM article_entities WHERE entity_type = 'company' AND entity_id = ?)
       ) ORDER BY e.occurred_at DESC LIMIT 12`,
    )
    .all(company.companyId) as Array<Record<string, unknown>>;

  const latestTwo = (concepts: string[]) =>
    db
      .prepare(
        `SELECT concept, value, period_end FROM financial_facts
         WHERE company_id = ? AND concept IN (${concepts.map(() => '?').join(',')}) AND period_type = 'FY'
         ORDER BY period_end DESC LIMIT 40`,
      )
      .all(company.companyId, ...concepts) as Array<{ concept: string; value: number; period_end: string }>;

  const rev = latestTwo(['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:Revenues']);
  const gross = latestTwo(['us-gaap:GrossProfit']);
  const net = latestTwo(['us-gaap:NetIncomeLoss']);
  const revenueByPeriod = new Map<string, number>();
  for (const r of rev) if (!revenueByPeriod.has(r.period_end)) revenueByPeriod.set(r.period_end, r.value);
  const revSeries = [...revenueByPeriod.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const revenueGrowth = revSeries.length >= 2 && revSeries[1][1] ? Number((((revSeries[0][1] - revSeries[1][1]) / revSeries[1][1]) * 100).toFixed(2)) : null;
  const marginByPeriod = (rows: Array<{ value: number; period_end: string }>, revMap: Map<string, number>) => {
    const map = new Map<string, number>();
    for (const r of rows) if (!map.has(r.period_end) && revMap.has(r.period_end)) map.set(r.period_end, (r.value / revMap.get(r.period_end)!) * 100);
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  };
  const grossSeries = marginByPeriod(gross, revenueByPeriod);
  const netSeries = marginByPeriod(net, revenueByPeriod);
  const grossDelta = grossSeries.length >= 2 ? Number((grossSeries[0][1] - grossSeries[1][1]).toFixed(2)) : null;
  const netDelta = netSeries.length >= 2 ? Number((netSeries[0][1] - netSeries[1][1]).toFixed(2)) : null;

  const pe = peers.find((p) => p.symbol === company.ticker)?.pe ?? null;
  const peerPe = median(peers.map((p) => p.pe).filter((v): v is number => v !== null));

  const signals: BriefSignal[] = [];
  const newsEvidence = (limit = 3): BriefEvidence[] =>
    articles.slice(0, limit).map((a) => ({ kind: 'article' as const, label: `${String(a.source)} · ${String(a.title).slice(0, 48)}`, ref: String(a.article_id), url: String(a.url) }));

  if (returns.d20 !== null && peerReturns.length) {
    const peerMedian20 = median(peerReturns.map((p) => p.r20).filter((v): v is number => v !== null));
    if (peerMedian20 !== null) {
      const gap = Number((returns.d20 - peerMedian20).toFixed(2));
      signals.push({
        id: 'relative-strength',
        title: gap >= 0 ? '近 20 日跑赢同业' : '近 20 日跑输同业',
        finding: `本标的 20 日 ${returns.d20}% ，同业中位数 ${peerMedian20}%，差 ${gap > 0 ? '+' : ''}${gap} 个百分点。`,
        direction: gap >= 1 ? 'positive' : gap <= -1 ? 'negative' : 'neutral',
        strength: Math.abs(gap) > 5 ? 'strong' : Math.abs(gap) > 2 ? 'moderate' : 'weak',
        evidence: [
          { kind: 'quote', label: `${company.ticker} 20 日收益 ${returns.d20}%`, ref: company.ticker },
          ...peerReturns.slice(0, 3).map((p) => ({ kind: 'peer' as const, label: `${p.symbol} 20 日 ${p.r20}%`, ref: p.symbol })),
        ],
        caveat: '相对强弱只描述价格，不说明原因；同业样本与分类口径会影响结论。',
      });
    }
  }

  if (articles.length && returns.d5 !== null && Math.abs(returns.d5) >= 1.5) {
    const recent = articles.filter((a) => a.published_at && Date.now() - Date.parse(String(a.published_at)) < 7 * 86400_000);
    if (recent.length) {
      const sameDirection = (returns.d5 > 0 && recent.some((a) => /beat|raise|surge|record|growth/i.test(String(a.title)))) || (returns.d5 < 0 && recent.some((a) => /miss|cut|fall|probe|lawsuit|weak/i.test(String(a.title))));
      signals.push({
        id: 'news-price-alignment',
        title: sameDirection ? '消息面与价格方向一致' : '消息面与价格方向不一致',
        finding: `近 5 日 ${recent.length} 篇相关报道，股价 ${returns.d5}%。`,
        direction: sameDirection ? (returns.d5 > 0 ? 'positive' : 'negative') : 'mixed',
        strength: recent.length >= 3 ? 'moderate' : 'weak',
        evidence: newsEvidence(3),
        caveat: '时间相邻不等于因果；报道可能只是解释已发生的价格，也可能滞后。',
      });
    }
  }

  const earnings = events.filter((e) => e.type === 'earnings');
  if (earnings.length) {
    const ev = earnings[0];
    const evDate = Date.parse(String(ev.occurred_at));
    const after = bars.filter((b) => Date.parse(b.ts) >= evDate).slice(0, 4);
    if (after.length >= 2) {
      const move = Number((((after[after.length - 1].close - after[0].close) / after[0].close) * 100).toFixed(2));
      signals.push({
        id: 'earnings-reaction',
        title: `财报事件后 ${after.length - 1} 个交易日 ${move > 0 ? '上涨' : '下跌'}`,
        finding: `「${String(ev.title).slice(0, 40)}」之后，价格从 ${after[0].close} 到 ${after[after.length - 1].close}（${move}%）。`,
        direction: move > 0 ? 'positive' : 'negative',
        strength: Math.abs(move) > 5 ? 'strong' : 'moderate',
        evidence: [{ kind: 'event', label: String(ev.title).slice(0, 60), ref: String(ev.event_id) }, ...newsEvidence(2)],
        caveat: '同期大盘与行业也会影响价格，不能把全部变动归因于财报。',
      });
    }
  }

  if (pe !== null && peerPe !== null) {
    const premium = Number((((pe - peerPe) / peerPe) * 100).toFixed(1));
    signals.push({
      id: 'valuation-vs-peers',
      title: Math.abs(premium) < 10 ? '估值接近同业' : premium > 0 ? '估值高于同业' : '估值低于同业',
      finding: `P/E ${pe}x，同业中位数 ${peerPe.toFixed(1)}x（${premium > 0 ? '+' : ''}${premium}%）。`,
      direction: 'neutral',
      strength: Math.abs(premium) > 30 ? 'moderate' : 'weak',
      evidence: [{ kind: 'peer', label: `同业中位数 ${peerPe.toFixed(1)}x`, ref: 'peers' }, ...peers.slice(0, 3).map((p) => ({ kind: 'peer' as const, label: `${p.symbol} P/E ${p.pe ?? '—'}`, ref: p.symbol }))],
      caveat: 'P/E 受会计口径与一次性损益影响；跨行业比较意义有限。',
    });
  }

  if (revenueGrowth !== null || grossDelta !== null) {
    signals.push({
      id: 'fundamental-trend',
      title: revenueGrowth !== null && revenueGrowth > 0 ? '收入仍在增长' : '收入增长承压',
      finding: [
        revenueGrowth !== null ? `最新财年收入同比 ${revenueGrowth}%` : null,
        grossDelta !== null ? `毛利率同比变化 ${grossDelta > 0 ? '+' : ''}${grossDelta}pt` : null,
        netDelta !== null ? `净利率同比变化 ${netDelta > 0 ? '+' : ''}${netDelta}pt` : null,
      ].filter(Boolean).join('；') + '。',
      direction: (revenueGrowth ?? 0) > 0 && (grossDelta ?? 0) >= 0 ? 'positive' : 'mixed',
      strength: 'moderate',
      evidence: [{ kind: 'fact', label: `FY ${revSeries[0]?.[0] ?? '—'} 收入 ${revSeries[0] ? Math.round(revSeries[0][1] / 1e9) + 'B' : '—'}`, ref: 'financial_facts' }],
      caveat: '年度数据滞后，且可能被重述；同比受基数影响。',
    });
  }

  return {
    company,
    quote,
    returns,
    asOf: new Date().toISOString(),
    articles: articles.map((a) => ({
      articleId: String(a.article_id),
      title: String(a.title),
      source: String(a.source),
      url: String(a.url),
      publishedAt: a.published_at ? String(a.published_at) : null,
    })),
    events: events.map((e) => ({ eventId: String(e.event_id), type: String(e.type), title: String(e.title), occurredAt: String(e.occurred_at), importance: Number(e.importance) })),
    peers: peerReturns,
    fundamentals: {
      revenueGrowth,
      grossMargin: grossSeries[0]?.[1] ?? null,
      grossDelta,
      netMargin: netSeries[0]?.[1] ?? null,
      netDelta,
      latestPeriod: revSeries[0]?.[0] ?? null,
    },
    signals,
    caveats: [
      '本简报由确定性规则生成，只陈述可核验的价格、新闻与财报事实及其时间关系，不构成因果判断。',
      '行情为延迟/收盘数据；新闻仅保留标题与摘要，可能滞后或缺失。',
      '任何结论都应回到原始链接与申报文件核对。',
    ],
  };
}
