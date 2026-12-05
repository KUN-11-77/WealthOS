#!/usr/bin/env node
/** Extract chapter-located passages from public-domain Gutenberg texts. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BOOKS = [
  {
    file: '3300.txt', work: 'The Wealth of Nations', author: 'Adam Smith', year: 1776,
    tags: ['capital-allocation', 'competition', 'incentives'], limit: 70,
    heading: /^(BOOK [IVX]+\.|CHAPTER [IVX]+\.)$/,
  },
  {
    file: '2680.txt', work: 'Meditations', author: 'Marcus Aurelius', year: 180,
    tags: ['psychology', 'uncertainty'], limit: 60,
    heading: /^THE (FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH) BOOK$/,
  },
  {
    file: '1232.txt', work: 'The Prince', author: 'Niccolò Machiavelli', year: 1532,
    tags: ['management', 'incentives'], limit: 35,
    heading: /^CHAPTER [IVX]+\.$/,
  },
];

function body(text) {
  const start = text.search(/\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG/);
  const end = text.search(/\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG/);
  return text.slice(start >= 0 ? text.indexOf('\n', start) : 0, end > 0 ? end : undefined);
}

function paragraphs(text, headingRe) {
  const lines = text.split('\n');
  const out = [];
  let buffer = [];
  const flush = () => {
    const joined = buffer.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) out.push(joined);
    buffer = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (headingRe && headingRe.test(trimmed)) { flush(); out.push(trimmed); continue; }
    if (/^\s*$/.test(line)) flush();
    else buffer.push(trimmed);
  }
  flush();
  return out;
}

function slug(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function extract(book) {
  const raw = fs.readFileSync(path.join(ROOT, 'data', 'books', book.file), 'utf8');
  const blocks = paragraphs(body(raw), book.heading);
  let location = '';
  let bookPart = '';
  let chapterPart = '';
  const picked = [];
  const seen = new Set();
  for (const block of blocks) {
    const clean = block.trim();
    if (book.heading.test(clean)) {
      if (/^BOOK [IVX]+\.$/.test(clean)) bookPart = clean.replace(/\.$/, '').replace(/^BOOK\b/, 'Book');
      else if (/^CHAPTER [IVX]+\.$/.test(clean)) chapterPart = clean.replace(/\.$/, '').replace(/^CHAPTER\b/, 'Chapter');
      else bookPart = clean.replace(/^THE /, '');
      location = [bookPart, chapterPart].filter(Boolean).join(', ');
      continue;
    }
    if (!location) continue;
    if (clean.length < 180 || clean.length > 900) continue;
    if (/project gutenberg|gutenberg\.org|transcriber|footnote|\[\d+\]/i.test(clean)) continue;
    if (/^[A-Z\s.,;:'"()-]+$/.test(clean)) continue;
    if (!/[.!?]/.test(clean)) continue;
    if ((clean.match(/[.!?]/g) || []).length < 2) continue;
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    const ROMAN = {FIRST: 'I', SECOND: 'II', THIRD: 'III', FOURTH: 'IV', FIFTH: 'V', SIXTH: 'VI', SEVENTH: 'VII', EIGHTH: 'VIII', NINTH: 'IX', TENTH: 'X', ELEVENTH: 'XI', TWELFTH: 'XII'};
    const bookMatch = bookPart.match(/^(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH) BOOK$/);
    const locator = bookMatch ? `Book ${ROMAN[bookMatch[1]]}` : location;
    picked.push({text: clean, locator});
    if (picked.length >= book.limit) break;
  }
  return picked.map((item, index) => ({
    id: `gutenberg-${slug(book.work)}-${index + 1}`,
    type: 'excerpt',
    text_en: item.text,
    text_zh: '',
    author: book.author,
    work: book.work,
    source: `${book.work}, ${item.locator}`,
    locator: item.locator,
    year: book.year,
    tags: book.tags,
    note: '',
    verified: true,
    provenance: 'gutenberg',
  }));
}

const all = [];
for (const book of BOOKS) {
  const items = extract(book);
  console.log(`${book.work}: ${items.length}`);
  all.push(...items);
}
fs.writeFileSync(path.join(ROOT, 'data', 'quotes-gutenberg-raw.json'), JSON.stringify(all, null, 2));
console.log(`total ${all.length}`);
