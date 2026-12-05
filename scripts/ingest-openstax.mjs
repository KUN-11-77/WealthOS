#!/usr/bin/env node
// Fetch OpenStax web chapters (public, no login) into the local knowledge base.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const BOOKS = [
  { slug: 'principles-finance', title: 'Principles of Finance', license: 'CC BY 4.0' },
  { slug: 'principles-financial-accounting', title: 'Principles of Accounting, Vol. 1', license: 'CC BY 4.0' },
  { slug: 'principles-economics-3e', title: 'Principles of Economics 3e', license: 'CC BY 4.0' },
  { slug: 'introduction-business', title: 'Introduction to Business', license: 'CC BY 4.0' },
];
const limit = Number(process.env.KB_LIMIT ?? 40);
const dataDir = process.env.WEALTHOS_DATA_DIR || join(homedir(), 'Library', 'Application Support', 'WealthOS', 'data');
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(join(dataDir, 'wealthos.sqlite'));
db.exec('PRAGMA journal_mode=WAL;');

const insertBook = db.prepare('INSERT OR REPLACE INTO kb_books (book_id,title,slug,license,source_url,fetched_at) VALUES (?,?,?,?,?,?)');
const insertSec = db.prepare('INSERT OR REPLACE INTO kb_sections (section_id,book_id,chapter,slug,title,text) VALUES (?,?,?,?,?,?)');
const deleteFts = db.prepare('DELETE FROM kb_fts WHERE section_id = ?');
const insertFts = db.prepare('INSERT INTO kb_fts (section_id,title,text) VALUES (?,?,?)');

function clean(html) {
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html;
  let t = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  t = t.replace(/<[^>]+>/g, '\n');
  t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return t.split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
}

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 WealthOS study ingestion' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

for (const book of BOOKS) {
  const base = `https://openstax.org/books/${book.slug}/pages/`;
  let slugs = [];
  try {
    const first = await get(base + 'preface');
    slugs = [...new Set([...first.matchAll(/"slug":"([a-z0-9-]+)"/g)].map((m) => m[1]))]
      .filter((s) => /^(\d+-|preface$|appendix)/.test(s) && s !== book.slug);
  } catch (e) {
    console.log(`SKIP ${book.slug}: ${e.message}`);
    continue;
  }
  slugs = slugs.slice(0, limit);
  insertBook.run(book.slug, book.title, book.slug, book.license, base + 'preface', new Date().toISOString());
  let saved = 0;
  for (const slug of slugs) {
    try {
      const html = await get(base + slug);
      const text = clean(html);
      if (text.length < 500) continue;
      const title = (html.match(/<title>(.*?)<\/title>/)?.[1] ?? slug).replace(/ \| OpenStax$/, '').replace(/&amp;/g, '&');
      const chapter = Number(slug.match(/^(\d+)/)?.[1] ?? 0) || null;
      const id = `${book.slug}:${slug}`;
      db.exec('BEGIN');
      insertSec.run(id, book.slug, chapter, slug, title, text);
      deleteFts.run(id);
      insertFts.run(id, title, text);
      db.exec('COMMIT');
      saved += 1;
      if (saved % 10 === 0) console.log(`  ${book.slug}: ${saved} sections`);
    } catch (e) {
      console.log(`  fail ${slug}: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`${book.title}: ${saved} sections ingested`);
}
console.log('done');
