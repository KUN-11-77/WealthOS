#!/usr/bin/env node
/**
 * Import sourced quotations from English Wikiquote (CC BY-SA) into a raw JSON file.
 * Usage: node scripts/import-quotes.mjs [limitPerAuthor]
 * Output: data/quotes-wikiquote-raw.json
 */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const LIMIT = Number(process.argv[2] || 22);
const OUT = process.env.WQ_OUT ? path.resolve(process.env.WQ_OUT) : path.join(ROOT, 'data', 'quotes-wikiquote-raw.json');
const ONLY = process.env.WQ_ONLY ? new Set(process.env.WQ_ONLY.split('|')) : null;
const PROXY = process.env.WQ_PROXY === 'off' ? '' : (process.env.WQ_PROXY || 'http://127.0.0.1:7890');

function fetchJson(url) {
  const args = ['-sS', '--http1.1', '--max-time', '20', '--retry', '2'];
  if (PROXY) args.push('-x', PROXY);
  args.push('-A', 'WealthOS/0.2 quote importer (local research)', url);
  const body = execFileSync('/usr/bin/curl', args, {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  return JSON.parse(body);
}

const AUTHORS = [
  // investing
  ['Warren Buffett', ['long-term', 'capital-allocation']],
  ['Charlie Munger', ['psychology', 'risk']],
  ['Benjamin Graham', ['margin-of-safety']],
  ['Howard Marks', ['risk', 'uncertainty']],
  ['Ray Dalio', ['uncertainty', 'risk']],
  ['Peter Lynch', ['circles-of-competence']],
  ['Philip Fisher', ['long-term']],
  ['John Maynard Keynes', ['uncertainty']],
  ['John Templeton', ['psychology']],
  ['George Soros', ['risk']],
  ['John Bogle', ['long-term', 'capital-allocation']],
  ['Seth Klarman', ['margin-of-safety']],
  ['Joel Greenblatt', ['capital-allocation']],
  ['Bill Ackman', ['capital-allocation']],
  ['Stanley Druckenmiller', ['risk']],
  ['Mohnish Pabrai', ['margin-of-safety']],
  ['Nassim Nicholas Taleb', ['uncertainty', 'risk']],
  ['Aswath Damodaran', ['capital-allocation']],
  ['Bernard Baruch', ['risk']],
  ['J. P. Morgan', ['risk']],
  // business
  ['Peter Drucker', ['management']],
  ['Michael Porter', ['competition']],
  ['Clayton Christensen', ['innovation']],
  ['Andy Grove', ['management']],
  ['Steve Jobs', ['innovation']],
  ['Jeff Bezos', ['long-term', 'innovation']],
  ['Bill Gates', ['management', 'innovation']],
  ['Jack Welch', ['management']],
  ['Sam Walton', ['management']],
  ['Henry Ford', ['management']],
  ['Alfred P. Sloan', ['management']],
  ['Richard Branson', ['management']],
  ['Elon Musk', ['innovation']],
  ['Reed Hastings', ['management']],
  ['Ben Horowitz', ['management']],
  ['Paul Graham', ['innovation']],
  ['Reid Hoffman', ['innovation']],
  ['Peter Thiel', ['competition']],
  ['Marc Andreessen', ['innovation']],
  ['Konosuke Matsushita', ['management']],
  ['Kazuo Inamori', ['management']],
  ['Akio Morita', ['management']],
  ['Soichiro Honda', ['management']],
  ['Ray Kroc', ['management']],
  ['Walt Disney', ['innovation']],
  ['Andrew Carnegie', ['management']],
  ['John D. Rockefeller', ['management']],
  ['Thomas J. Watson', ['management']],
  // thinking
  ['Daniel Kahneman', ['psychology']],
  ['Richard Feynman', ['uncertainty']],
  ['Bertrand Russell', ['reading']],
  ['Seneca', ['psychology']],
  ['Marcus Aurelius', ['psychology']],
  ['Epictetus', ['psychology']],
  ['Sun Tzu', ['competition']],
  ['Laozi', ['uncertainty']],
  ['Adam Smith', ['competition']],
  ['Friedrich Hayek', ['uncertainty']],
  ['John Stuart Mill', ['reading']],
  ['Karl Popper', ['uncertainty']],
  ['Thomas Sowell', ['uncertainty']],
  ['Milton Friedman', ['incentives']],
  ['Morgan Housel', ['psychology']],
  ['Annie Duke', ['psychology']],
  ['Robert Cialdini', ['incentives']],
  ['James Clear', ['reading']],
  ['Ryan Holiday', ['reading']],
  ['Nicolas Chamfort', ['psychology']],
  ['Philip A. Fisher', ['long-term']],
  ['Walter Schloss', ['margin-of-safety']],
  ['Burton Malkiel', ['long-term']],
  ['Jeremy Siegel', ['long-term']],
  ['Robert Shiller', ['uncertainty']],
  ['Richard Thaler', ['psychology']],
  ['Dan Ariely', ['psychology']],
  ['Jim Collins', ['management']],
  ['Tom Peters', ['management']],
  ['Michael Lewis', ['uncertainty']],
  ['Malcolm Gladwell', ['psychology']],
  ['Adam Grant', ['management']],
  ['Daniel Pink', ['incentives']],
  ['Cal Newport', ['reading']],
  ['Simon Sinek', ['management']],
  ['Seth Godin', ['innovation']],
  ['Naval Ravikant', ['long-term']],
  ['Sam Altman', ['innovation']],
  ['Paul Krugman', ['uncertainty']],
  ['Thomas Piketty', ['uncertainty']],
  ['Niall Ferguson', ['uncertainty']],
  ['Yuval Noah Harari', ['uncertainty']],
  ['Jared Diamond', ['uncertainty']],
  ['Philip Tetlock', ['uncertainty']],
  ['Nate Silver', ['uncertainty']],
  ['Howard Schultz', ['management']],
  ['Phil Knight', ['management']],
];

const SKIP_SECTION = /(misattributed|disputed|external links|see also|quotes about|references|sources|further reading|film|interviews|speeches|media)/i;

function clean(line) {
  let text = line;
  text = text.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  text = text.replace(/<ref[^>]*\/>/gi, '');
  text = text.replace(/\{\{[^{}]*\}\}/g, '');
  text = text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  text = text.replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1');
  text = text.replace(/\[https?:\/\/\S+\]/g, '');
  text = text.replace(/'''?/g, '');
  text = text.replace(/<[^>]+>/g, '');
  text = text.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return text.replace(/\s+/g, ' ').trim();
}

function yearOf(text) {
  const match = String(text).match(/\b(1[89]\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function slug(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function extract(wikitext, author, tags) {
  const lines = wikitext.split('\n');
  const quotes = [];
  let section = '';
  let current = null;
  const flush = () => {
    if (!current) return;
    const text = clean(current.text);
    if (text.length < 30 || text.length > 400) { current = null; return; }
    if (!/[a-zA-Z]/.test(text) || /^[a-z]/.test(text)) { current = null; return; }
    if (/wikiquote|category:|file:|image:|template:|https?:/i.test(text)) { current = null; return; }
    if (text.split(' ').length < 5) { current = null; return; }
    const source = clean(current.source) || 'Wikiquote（未标注出处）';
    const rawSource = current.rawSource || '';
    const workMatch = rawSource.match(/''([^']{3,90})''/);
    const work = workMatch ? clean(workMatch[1]).replace(/[.,;:]$/, '') : '';
    if (/^(ISBN|OCLC|doi)/i.test(source)) { current = null; return; }
    quotes.push({text, source, year: yearOf(source), section: current.section, work});
    current = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = line.match(/^==+\s*(.*?)\s*==+$/);
    if (heading) { flush(); section = heading[1]; continue; }
    if (/^\*\s+/.test(line)) {
      flush();
      if (SKIP_SECTION.test(section)) continue;
      current = {text: line.replace(/^\*\s+/, ''), source: '', section};
      continue;
    }
    if (/^\*\*\s+/.test(line) && current) {
      const part = line.replace(/^\*\*\s+/, '');
      if (!current.source && part) current.source = part;
      if (!current.rawSource) current.rawSource = part;
      continue;
    }
    if (/^\*[^*]/.test(line)) flush();
  }
  flush();
  const seen = new Set();
  const unique = [];
  for (const quote of quotes) {
    const key = quote.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(quote);
    if (unique.length >= LIMIT) break;
  }
  return unique.map((quote, index) => ({
    id: `wq-${slug(author)}-${index + 1}`,
    type: quote.work ? 'excerpt' : 'quote',
    text_en: quote.text,
    text_zh: '',
    author,
    work: quote.work || '',
    source: quote.source.slice(0, 180),
    year: quote.year,
    tags,
    note: '',
    verified: false,
    provenance: 'wikiquote',
  }));
}

const result = [];
const stats = [];
for (const [author, tags] of AUTHORS) {
  if (ONLY && !ONLY.has(author)) continue;
  const url = `https://en.wikiquote.org/w/api.php?action=parse&page=${encodeURIComponent(author)}&prop=wikitext&format=json&formatversion=2&redirects=1`;
  try {
    const payload = fetchJson(url);
    if (payload.error) throw new Error(payload.error.code);
    const items = extract(payload.parse.wikitext, author, tags);
    result.push(...items);
    stats.push(`${author}: ${items.length}`);
    console.log(`${author}: ${items.length}`);
  } catch (err) {
    stats.push(`${author}: FAILED ${err.message}`);
    console.log(`${author}: FAILED ${err.message}`);
  }
  await new Promise(resolve => setTimeout(resolve, 120));
}

fs.mkdirSync(path.dirname(OUT), {recursive: true});
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(stats.join('\n'));
console.log(`\ntotal imported: ${result.length} from ${AUTHORS.length} authors -> ${OUT}`);
