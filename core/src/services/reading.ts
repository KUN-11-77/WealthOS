import type { Db } from '../infrastructure/db.ts';


type Excerpt = { book: string; bookId: string; page: number; text: string; cue: string; kind: '定义' | '机制' | '例子' | '分歧' };

const CUES = [
  'is defined as', 'refers to', 'is called', 'means that', 'recognizes revenue', 'revenue is recognized',
  'revenue recognition', 'in other words', 'for example', 'the principle', 'under accrual', 'we record',
  'borrow the stock', 'borrowing shares', 'buy them back', 'buy back the shares', 'lend shares', 'short seller',
];

function paragraphs(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n{2,}|(?<=[.!?])\s{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .map((p) => {
      const cut = p.indexOf('. ');
      return cut > 0 && cut < 140 && /^[a-z(“]/.test(p) ? p.slice(cut + 2).trim() : p;
    })
    .filter((p) => p.length >= 180 && p.length <= 1800);
}

function classify(text: string, cue: string): Excerpt['kind'] {
  const t = `${cue} ${text}`.toLowerCase();
  if (/is defined as|refers to|is called|means that|is the process of|is a method|is an accounting|is the recording|is the allocation|is a system of/.test(t)) return '定义';
  if (/for example|for instance|e\.g\.|such as|case of/.test(t)) return '例子';
  if (/however|although|but |limitation|caveat|critic/.test(t)) return '分歧';
  return '机制';
}

function scoreParagraph(p: string, terms: string[]): { score: number; cue: string } {
  const low = p.toLowerCase();
  let hits = 0;
  for (const t of terms) if (t && low.includes(t.toLowerCase())) hits += 1;
  if (!hits) return { score: 0, cue: '' };
  let cue = '';
  for (const c of CUES) if (low.includes(c)) { cue = c; break; }
  const letters = (p.match(/[A-Za-z]/g) ?? []).length;
  const ratio = letters / p.length;
  const toc = /table of contents|review questions|chapter \d|problem set|\.{5,}|\b\d{3}\b.*\b\d{3}\b/i.test(p);
  if (toc) return { score: -10, cue: '' };
  const score = hits * 3 + (cue ? 2 : 0) + (ratio > 0.6 ? 1 : 0) - (toc ? 5 : 0);
  return { score, cue };
}

/** Deterministic close reading: paragraphs from the textbooks that actually discuss the concept. */
export function conceptReading(db: Db, conceptId: string, limit = 4): { concept: string; excerpts: Excerpt[] } {
  const concept = db.prepare('SELECT title, alias, module_id FROM curriculum_concepts WHERE concept_id=?').get(conceptId) as { title?: string; alias?: string | null; module_id?: string } | undefined;
  if (!concept) return { concept: '', excerpts: [] };
  const terms = [concept.title ?? '', concept.alias ?? ''].filter(Boolean);
  const query = terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ');
  let pages: Array<{ book_id: string; page_no: number; text: string; title: string }> = [];
  try {
    pages = db.prepare(
      `SELECT p.book_id, p.page_no, p.text, b.title
       FROM kb_pages_fts f JOIN kb_pages p ON p.rowid = f.rowid JOIN kb_books b ON b.book_id = p.book_id
       WHERE kb_pages_fts MATCH ? LIMIT 60`,
    ).all(query) as typeof pages;
  } catch {
    pages = [];
  }
  const linked = db.prepare(
    `SELECT s.book_id, s.page_no, p.text, b.title
     FROM kb_concept_sources s JOIN kb_pages p ON p.book_id = s.book_id AND p.page_no = s.page_no
     JOIN kb_books b ON b.book_id = s.book_id
     WHERE s.concept_id = ? ORDER BY s.score DESC LIMIT 80`,
  ).all(conceptId) as typeof pages;
  const seen = new Set<string>();
  for (const page of pages) seen.add(`${page.book_id}:${page.page_no}`);
  for (const page of linked) {
    const key = `${page.book_id}:${page.page_no}`;
    if (!seen.has(key)) { seen.add(key); pages.push(page); }
  }
  if (!pages.length) {
    pages = db.prepare(
      `SELECT p.book_id, p.page_no, p.text, b.title FROM kb_pages p JOIN kb_books b ON b.book_id = p.book_id
       WHERE p.text LIKE ? LIMIT 40`,
    ).all(`%${terms[0]}%`) as typeof pages;
  }
  const best = new Map<string, Excerpt & { score: number }>();
  for (const page of pages) {
    let found = false;
    for (const para of paragraphs(page.text)) {
      const { score, cue } = scoreParagraph(para, terms);
      if (score < 2) continue;
      found = true;
      const key = `${page.book_id}:${page.page_no}`;
      const cur = best.get(key);
      if (!cur || score > cur.score) {
        best.set(key, { book: page.title, bookId: page.book_id, page: page.page_no, text: para, cue, kind: classify(para, cue), score });
      }
    }
    if (found) continue;
    // Fallback: a sentence window around the first occurrence on the page.
    const flat = page.text.replace(/\s+/g, ' ').trim();
    const low = flat.toLowerCase();
    let at = -1;
    for (const t of terms) {
      const i = low.indexOf(t.toLowerCase());
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    if (at < 0) continue;
    const start = Math.max(0, at - 260);
    const end = Math.min(flat.length, at + 620);
    let win = flat.slice(start, end).trim();
    const first = win.indexOf('. ');
    if (first > 0 && first < 120) win = win.slice(first + 2);
    if (win.length < 160) continue;
    if (/table of contents|review questions|chapter \d|problem set|\b\d{3}\b.*\b\d{3}\b/i.test(win)) continue;
    const cur = best.get(page.book_id);
    if (!cur) best.set(page.book_id, { book: page.title, bookId: page.book_id, page: page.page_no, text: win, cue: 'context', kind: classify(win, ''), score: 1 });
  }
  const excerpts = [...best.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, ...e }) => e);
  return { concept: concept.title ?? '', excerpts };
}
