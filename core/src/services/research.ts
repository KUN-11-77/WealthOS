import type { Db } from '../infrastructure/db.ts';
import { newId, nowIso } from '../infrastructure/log.ts';
import { getBars, getCompanyBySymbol, getQuote } from './market.ts';
import { companyArticles, resolveCompany, type ArticleListItem } from './news.ts';

export type Dossier = {
  company: ReturnType<typeof getCompanyBySymbol>;
  quote: ReturnType<typeof getQuote>;
  bars: ReturnType<typeof getBars>;
  filings: Array<{ filingId: string; formType: string; filedAt: string; period: string | null; url: string; description: string | null }>;
  facts: Array<{ concept: string; label: string; unit: string; value: number; periodEnd: string; periodType: string; fy: number | null }>;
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
      `SELECT concept, label, unit, value, period_end, period_type, fy FROM financial_facts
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
              (SELECT COUNT(*) FROM evidence e WHERE e.project_id = p.project_id) AS evidence_count,
              (SELECT thesis_id FROM theses t WHERE t.project_id = p.project_id ORDER BY version DESC LIMIT 1) AS thesis_id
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
    thesis: r.thesis_id ? null : null,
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
    const facts = db
      .prepare("SELECT label, value, unit, period_end FROM financial_facts WHERE company_id = ? AND period_type = 'FY' ORDER BY period_end DESC LIMIT 12")
      .all(project.company.companyId) as Array<Record<string, unknown>>;
    if (facts.length) {
      lines.push('\n## Financial facts (latest annual, SEC XBRL)');
      lines.push('\n| Metric | Value | Period |\n| --- | ---: | --- |');
      for (const f of facts) {
        lines.push(`| ${String(f.label)} | ${Number(f.value).toLocaleString('en-US')} ${String(f.unit)} | ${String(f.period_end)} |`);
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
