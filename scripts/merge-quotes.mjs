#!/usr/bin/env node
/** Merge curated, public-domain classics, Gutenberg excerpts and Wikiquote imports. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = name => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', name), 'utf8'));
const curated = read('quotes.curated.json');
const classics = read('quotes.classics.json');
const gutenberg = read('quotes.gutenberg.json');
const imported = read('quotes.imported.json');
const TARGET = Number(process.argv[2] || 1200);

const norm = text => String(text).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();

// Imported Wikiquote material can include political soundbites and meta commentary.
// Keep the library about investing/business/thinking: drop those from the default set.
const LOW_QUALITY = [
  /\b(hillary|biden|hunter biden)\b/i,
  /\btrump\b(?!\s+(statistics|card))/i,
  /(this is often quoted|is often quoted|often quoted as|note that |see also|wikiquote)/i,
  /^(as quoted in|quoted in)\b/i,
];
const LOW_QUALITY_SOURCE = /(political fundraiser|election|democrat|republican|referendum)/i;
const OFF_TOPIC_AUTHORS = new Set(['Jared Diamond']);
function isLowQuality(item) {
  if (item.provenance !== 'wikiquote') return false;
  const text = `${item.text_en || ''} ${item.text_zh || ''}`;
  if (LOW_QUALITY.some(re => re.test(text))) return true;
  if (LOW_QUALITY_SOURCE.test(item.source || '')) return true;
  if (OFF_TOPIC_AUTHORS.has(item.author)) return true;
  if (/^attributed to\b/i.test(item.source || '')) return true;
  return false;
}
const seen = new Set();
const merged = [];

function add(item) {
  if (merged.length >= TARGET) return;
  const key = norm(item.text_en || item.text_zh);
  if (!key || seen.has(key)) return;
  if (!item.text_zh || item.text_zh.length < 4) return;
  seen.add(key);
  merged.push({...item, type: item.type || 'quote', provenance: item.provenance || 'curated'});
}

for (const item of curated) add(item);
for (const item of classics) add(item);
for (const item of gutenberg) add(item);
let dropped = 0;
for (const item of imported) {
  if (isLowQuality(item)) { dropped += 1; continue; }
  add(item);
}
console.log(`dropped low-quality imports: ${dropped}`);

fs.writeFileSync(path.join(ROOT, 'content', 'quotes.json'), JSON.stringify(merged, null, 2));
const counts = merged.reduce((acc, item) => { const k = item.type || 'quote'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
const prov = merged.reduce((acc, item) => { const k = item.provenance || 'curated'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
console.log(`total=${merged.length}`, counts, prov, `authors=${new Set(merged.map(x => x.author)).size}`);
