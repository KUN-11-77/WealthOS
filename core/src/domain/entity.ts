/** Entity engine: stable internal ids resolve company/instrument identity across modules. */
import type { Db } from '../db.ts';

export type EntityMatch = { type: 'company' | 'instrument'; id: string; name: string; confidence: number };

type CompanyRow = { company_id: string; name: string; ticker: string | null; aliases_json: string };

const STOPWORDS = new Set(['the', 'inc', 'corp', 'corporation', 'company', 'co', 'ltd', 'plc', 'group', 'holdings', 'sa', 'ag', 'nv']);

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function companyTokens(name: string): string[] {
  return normalize(name)
    .split(' ')
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Resolve companies mentioned in a headline/summary. Ticker mentions only count when
 * written as a standalone uppercase token (e.g. "$AAPL" or "(NASDAQ: AAPL)") to avoid
 * matching ordinary words.
 */
export function matchEntities(db: Db, text: string): EntityMatch[] {
  const companies = db
    .prepare('SELECT company_id, name, ticker, aliases_json FROM companies')
    .all() as CompanyRow[];
  const haystack = ` ${normalize(text)} `;
  const raw = text;
  const matches: EntityMatch[] = [];
  for (const c of companies) {
    let score = 0;
    const tokens = companyTokens(c.name);
    if (tokens.length && tokens.every((t) => haystack.includes(` ${t} `) || haystack.includes(` ${t}s `))) {
      score = tokens.length > 1 ? 0.9 : 0.7;
    }
    const aliases: string[] = JSON.parse(c.aliases_json ?? '[]');
    for (const alias of aliases) {
      const a = normalize(alias);
      if (a && haystack.includes(` ${a} `)) score = Math.max(score, 0.8);
    }
    if (!score && c.ticker) {
      const tickerRe = new RegExp(`(\\$|NASDAQ:\\s*|NYSE:\\s*|\\()${c.ticker}(\\b|\\))`, '');
      if (tickerRe.test(raw) && c.ticker.length >= 2) score = 0.95;
    }
    if (score > 0) {
      matches.push({ type: 'company', id: c.company_id, name: c.name, confidence: score });
      const inst = db
        .prepare('SELECT instrument_id FROM instruments WHERE company_id = ? LIMIT 1')
        .get(c.company_id) as { instrument_id: string } | undefined;
      if (inst) matches.push({ type: 'instrument', id: inst.instrument_id, name: c.ticker ?? c.name, confidence: score });
    }
  }
  return matches.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
}
