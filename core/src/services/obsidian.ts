import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Db } from '../infrastructure/db.ts';
import { conceptReading } from './reading.ts';

const safe = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
const link = (name: string) => `[[${safe(name)}]]`;
const front = (rows: Array<[string, string | number | boolean | null]>) =>
  ['---', ...rows.filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}: ${k === 'tags' || k === 'aliases' ? String(v) : typeof v === 'string' ? JSON.stringify(v) : v}`), '---', ''].join('\n');

const PATHS = [
  { id: 'economy', title: 'Understanding the Economy', lessons: ['rates-and-bond-prices', 'rates-and-equity-values'], modules: ['m-macro'], cases: ['case-stagflation', 'case-dotcom'] },
  { id: 'finance', title: 'Accounting & Corporate Finance', lessons: ['cash-vs-profit', 'growth-and-working-capital', 'capex-and-depreciation', 'rates-and-equity-values', 'pe-multiples', 'leverage'], modules: ['m-accounting', 'm-finance'], cases: ['case-apple97', 'case-vw'] },
  { id: 'markets', title: 'Financial Markets & Investments', lessons: ['rates-and-bond-prices', 'rates-and-equity-values', 'pe-multiples', 'negative-oil'], modules: ['m-valuation', 'm-markets'], cases: ['case-svb', 'case-gme', 'case-wti', 'case-ldi'] },
  { id: 'business', title: 'Business Models & Industry', lessons: ['brand-moat'], modules: ['m-strategy', 'm-marketing', 'm-ops', 'm-tech'], cases: ['case-netflix', 'case-coke', 'case-wti'] },
  { id: 'strategy', title: 'Business Strategy & Governance', lessons: ['brand-moat'], modules: ['m-strategy', 'm-marketing'], cases: ['case-coke', 'case-netflix', 'case-vw'] },
  { id: 'crises', title: 'Financial Crises & Business History', lessons: ['leverage', 'liquidity-vs-solvency', 'negative-oil'], modules: ['m-history', 'm-macro', 'm-markets'], cases: ['case-lehman', 'case-svb', 'case-ldi', 'case-dotcom', 'case-gme', 'case-stagflation'] },
];

export function exportBusinessVault(db: Db, target = join(homedir(), 'Documents', 'Business Knowledge OS'), opts: { force?: boolean } = {}) {
  const base = resolve(target);
  if (existsSync(base) && readdirSync(base).length && !opts.force) throw new Error(`vault path is not empty: ${base}; pass force to update generated files`);
  const dirs = ['00 Dashboard', '01 Domains', '02 Topics', '03 Concepts', '04 Mechanisms', '05 Case Studies', '06 Daily Editions', '07 Textbooks', '08 Learning Paths', '09 Reviews'];
  for (const d of dirs) mkdirSync(join(base, d), { recursive: true });
  const write = (folder: string, name: string, body: string) => { writeFileSync(join(base, folder, `${safe(name)}.md`), body, 'utf8'); return `${folder}/${safe(name)}`; };
  let files = 0;

  const modules = db.prepare('SELECT module_id,title,subtitle FROM curriculum_modules ORDER BY sort').all() as Array<Record<string, unknown>>;
  const concepts = db.prepare('SELECT * FROM curriculum_concepts ORDER BY module_id,level,chapter,title').all() as Array<Record<string, unknown>>;
  const cases = db.prepare('SELECT * FROM case_studies ORDER BY year').all() as Array<Record<string, unknown>>;
  const books = db.prepare('SELECT * FROM kb_books ORDER BY title').all() as Array<Record<string, unknown>>;
  const theory = db.prepare('SELECT case_id,concept_id,question FROM case_theory ORDER BY sort').all() as Array<Record<string, unknown>>;
  const lessons = readdirSync('data/lessons').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join('data/lessons', f), 'utf8')) as Record<string, any>).sort((a, b) => a.order - b.order);
  const lessonById = new Map(lessons.map((l) => [l.id, l]));
  const conceptById = new Map(concepts.map((c) => [String(c.concept_id), c]));
  const caseById = new Map(cases.map((c) => [String(c.case_id), c]));
  const moduleName = new Map(modules.map((m) => [String(m.module_id), String(m.title)]));

  // Domains and topics.
  for (const m of modules) {
    const cs = concepts.filter((c) => c.module_id === m.module_id);
    files += 1; write('01 Domains', String(m.title), front([['type', 'domain'], ['module', String(m.module_id)]]) + `# ${String(m.title)}\n\n${String(m.subtitle)}\n\n## Concepts\n${cs.map((c) => `- ${link(String(c.title))}`).join('\n')}\n\n## Lessons\n${lessons.filter((l) => l.track && String(l.track).includes(String(m.title))).map((l) => `- ${link(l.title)}`).join('\n') || '- —'}\n`);
  }

  // Concepts.
  for (const c of concepts) {
    const id = String(c.concept_id); const title = String(c.title);
    const reading = conceptReading(db, id, 8).excerpts.filter((e) => {
      const urls = (e.text.match(/https?:\/\//g) ?? []).length;
      return urls <= 1 && !/(^|\n)\s*(A\d+|\[\d+\]|References|Bibliography)/i.test(e.text) && !/American Institute of Certified|OpenStax\./i.test(e.text);
    });
    const linked = db.prepare(`SELECT b.title AS book, s.page_no AS page, p.text AS text FROM kb_concept_sources s
      JOIN kb_passages p ON p.passage_id=s.passage_id JOIN kb_books b ON b.book_id=s.book_id WHERE s.concept_id=?`).all(id) as Array<{ book: string; page: number; text: string }>;
    const terms = [String(c.title), String(c.alias ?? '')].filter(Boolean).map((x) => x.toLowerCase());
    const isDef = (text: string) => {
      const t = text.toLowerCase();
      for (const term of terms) {
        const at = t.indexOf(term); if (at < 0) continue;
        const w = t.slice(Math.max(0, at - 120), at + 180);
        if (/is defined as|refers to|is called|means that|is the process of|is a method|is an accounting|is the recording|is the allocation|is a system of|records revenues and expenses|recognizes revenue.*when|records revenue.*when/.test(w)) return true;
      }
      return false;
    };
    const linkedDefs = linked.filter((e) => isDef(e.text)).map((e) => ({ ...e, kind: '定义' }));
    const defs = linkedDefs.length ? linkedDefs : reading.filter((e) => e.kind === '定义');
    const mechanisms = reading.filter((e) => e.kind === '机制');
    const relCases = cases.filter((x) => String(x.concept_ids_json ?? '').includes(id));
    const relLessons = lessons.filter((l) => (l.conceptIds ?? []).includes(id));
    const body = front([['id', id], ['type', 'concept'], ['level', Number(c.level ?? 0)], ['module', moduleName.get(String(c.module_id)) ?? ''], ['tags', '[concept]']]) +
      `# ${title}\n\n${String(c.plain)}\n\n## Definition\n${defs.map((e: any) => `> ${e.text}\n> — ${e.book}, p.${e.page}`).join('\n\n') || '_教材定义缺口_'}\n\n## Mechanism\n${mechanisms.map((e) => `> ${e.text}\n> — ${e.book}, p.${e.page}`).join('\n\n') || '_教材机制缺口_'}\n\n## Formula / Terms\n${c.formula ? `$$\n${String(c.formula)}\n$$\n` : ''}${JSON.parse(String(c.terms_json ?? '[]')).map((t: any) => `- **${t.term}**: ${t.plain}`).join('\n')}\n\n## Misconceptions\n${JSON.parse(String(c.pitfalls_json ?? '[]')).map((p: string) => `- ${p}`).join('\n')}\n\n## Cases\n${relCases.map((x) => `- ${link(String(x.title))}`).join('\n') || '- —'}\n\n## Lessons\n${relLessons.map((l) => `- ${link(l.title)}`).join('\n') || '- —'}\n\n## Textbook Evidence\n${reading.map((e) => `- ${e.book}, p.${e.page} — ${e.kind}`).join('\n') || '- 缺口'}\n`;
    files += 1; write('03 Concepts', title, body);
  }

  // Cases.
  for (const c of cases) {
    const relTheory = theory.filter((t) => t.case_id === c.case_id);
    const relLessons = lessons.filter((l) => (l.caseIds ?? []).includes(String(c.case_id)));
    const body = front([['id', String(c.case_id)], ['type', 'case'], ['year', Number(c.year ?? 0)], ['tags', '[case]']]) +
      `# ${String(c.title)}\n\n${String(c.summary ?? '')}\n\n## Background\n${String(c.background ?? '')}\n\n## Process\n${String(c.process ?? '')}\n\n## Mechanism\n${String(c.mechanism ?? '')}\n\n## Debate\n${String(c.debate ?? '')}\n\n## Impact\n${String(c.impact ?? '')}\n\n## Facts\n${JSON.parse(String(c.facts_json ?? '[]')).map((f: string) => `- ${f}`).join('\n')}\n\n## Theory Map\n${relTheory.map((t) => `- ${link(String(conceptById.get(String(t.concept_id))?.title ?? String(t.concept_id)))} — ${String(t.question)}`).join('\n') || '- —'}\n\n## Lessons\n${relLessons.map((l) => `- ${link(l.title)}`).join('\n') || '- —'}\n\n## Sources\n${JSON.parse(String(c.sources_json ?? '[]')).map((s: any) => `- [${s.label}](${s.url})`).join('\n')}\n`;
    files += 1; write('05 Case Studies', String(c.title), body);
  }

  // Lessons.
  for (const l of lessons) {
    const body = front([['id', l.id], ['type', 'lesson'], ['track', l.track ?? ''], ['order', Number(l.order ?? 0)], ['tags', '[lesson, primer]']]) +
      `# ${l.title}\n\n${l.dek}\n\n## Question\n${l.question}\n\n## Objectives\n${(l.objectives ?? []).map((o: string) => `- ${o}`).join('\n') || '- —'}\n\n## Prerequisites\n${(l.prerequisites ?? []).map((o: string) => `- ${o}`).join('\n') || '- —'}\n\n${l.sections.map((s: any, i: number) => `## ${String(i + 1).padStart(2, '0')} · ${s.title}\n\n${s.body.join('\n\n')}`).join('\n\n')}\n\n## Cases\n${(l.caseIds ?? []).map((id: string) => `- ${link(String(caseById.get(id)?.title ?? id))}`).join('\n') || '- —'}\n\n## Concepts\n${(l.conceptIds ?? []).map((id: string) => `- ${link(String(conceptById.get(id)?.title ?? id))}`).join('\n') || '- —'}\n\n## Sources\n${(l.sources ?? []).map((s: any) => `- [${s.label}](${s.url})`).join('\n')}\n`;
    files += 1; write('02 Topics', l.title, body);
  }

  // Paths.
  for (const p of PATHS) {
    const body = front([['id', p.id], ['type', 'path'], ['tags', '[learning-path]']]) + `# ${p.title}\n\n## Lessons\n${p.lessons.map((id) => `- ${link(String(lessonById.get(id)?.title ?? id))}`).join('\n')}\n\n## Concepts\n${p.modules.flatMap((mid) => concepts.filter((c) => c.module_id === mid)).map((c) => `- ${link(String(c.title))}`).join('\n')}\n\n## Cases\n${p.cases.map((id) => `- ${link(String(caseById.get(id)?.title ?? id))}`).join('\n')}\n`;
    files += 1; write('08 Learning Paths', p.title, body);
  }

  // Daily learning: three ordered lessons, rotating by date.
  const day = new Date().toISOString().slice(0, 10);
  const start = (new Date().getUTCDate() * 3) % lessons.length;
  const today = [0, 1, 2].map((i) => lessons[(start + i) % lessons.length]);
  const daily = `# ${day}\n\n> The Primer · Daily Edition\n\n## Today's Lessons\n${today.map((l, i) => `${i + 1}. ${link(l.title)} — ${l.dek}`).join('\n')}\n\n## Concepts\n${[...new Set(today.flatMap((l) => l.conceptIds ?? []))].map((id) => `- ${link(String(conceptById.get(id)?.title ?? id))}`).join('\n')}\n\n## Cases\n${[...new Set(today.flatMap((l) => l.caseIds ?? []))].map((id) => `- ${link(String(caseById.get(id)?.title ?? id))}`).join('\n')}\n`;
  files += 1; write('06 Daily Editions', day, daily);

  // Dashboards and reviews.
  const home = front([['type', 'dashboard']]) + `# Business Knowledge OS\n\nWealthOS 自动生成的知识网络。\n\n## Daily\n- ${link('Daily Learning')}\n- ${link(day)}\n\n## Paths\n${PATHS.map((p) => `- ${link(p.title)}`).join('\n')}\n\n## Latest Lessons\n${lessons.slice(0, 5).map((l) => `- ${link(l.title)}`).join('\n')}\n`;
  files += 1; write('00 Dashboard', 'Home', home);
  const dailyDash = front([['type', 'dashboard']]) + `# Daily Learning\n\n## Today\n${today.map((l) => `- ${link(l.title)}`).join('\n')}\n\n## All editions\n- ${link(day)}\n`;
  files += 1; write('00 Dashboard', 'Daily Learning', dailyDash);
  const atlas = front([['type', 'dashboard']]) + `# Knowledge Atlas\n\n## Domains\n${modules.map((m) => `- ${link(String(m.title))}`).join('\n')}\n\n## Case library\n${cases.map((c) => `- ${link(String(c.title))}`).join('\n')}\n`;
  files += 1; write('00 Dashboard', 'Knowledge Atlas', atlas);

  const gaps = concepts.filter((c) => {
    const n = (db.prepare('SELECT COUNT(*) n FROM kb_concept_sources WHERE concept_id=?').get(String(c.concept_id)) as { n: number }).n;
    return n < 3;
  });
  const review = front([['type', 'review']]) + `# Knowledge Gaps\n\nGenerated ${new Date().toISOString()}\n\n## Concepts with fewer than 3 source passages\n${gaps.map((c) => `- ${link(String(c.title))} — ${(db.prepare('SELECT COUNT(*) n FROM kb_concept_sources WHERE concept_id=?').get(String(c.concept_id)) as { n: number }).n} passages`).join('\n')}\n`;
  files += 1; write('09 Reviews', 'Knowledge Gaps', review);

  // Textbooks index and per-book notes.
  for (const b of books) {
    files += 1; write('07 Textbooks', String(b.title), front([['type', 'textbook'], ['license', String(b.license ?? '')], ['pages', Number(b.pages ?? 0)]]) + `# ${String(b.title)}\n\n- License: ${String(b.license ?? '—')}\n- Author: ${String(b.author ?? '—')}\n- Publisher: ${String(b.publisher ?? '—')}\n- Year: ${String(b.published_year ?? '—')}\n- Source: ${String(b.source_url ?? '—')}\n`);
  }

  // A simple Canvas: six paths around a central node.
  const canvas = { nodes: [
    { id: 'center', type: 'text', text: 'Business Knowledge OS', x: 0, y: 0, width: 300, height: 120, color: '6' },
    ...PATHS.map((p, i) => ({ id: p.id, type: 'text', text: p.title, x: (i % 3) * 340 - 340, y: Math.floor(i / 3) * 200 + 220, width: 280, height: 110, color: '4' })),
  ], edges: PATHS.map((p) => ({ id: `e-${p.id}`, fromNode: 'center', fromSide: 'bottom', toNode: p.id, toSide: 'top' })) };
  writeFileSync(join(base, '00 Dashboard', 'Knowledge Atlas.canvas'), JSON.stringify(canvas, null, 2), 'utf8'); files += 1;

  db.prepare('INSERT INTO audit_events (actor, action, object_type, object_id, detail_json) VALUES (?,?,?,?,?)').run('user', 'obsidian.export', 'vault', base, JSON.stringify({ files }));
  return { dir: base, files };
}
