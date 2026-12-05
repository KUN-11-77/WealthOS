#!/usr/bin/env node
/** Merge curated quotes with translated Wikiquote imports into content/quotes.json. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const curated = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'quotes.curated.json'), 'utf8'));
const imported = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'quotes.imported.json'), 'utf8'));
const TARGET = Number(process.argv[2] || 1000);

const norm = text => String(text).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
const seen = new Set(curated.map(item => norm(item.text_en)));
const merged = curated.map(item => ({...item, type: item.type || 'quote', provenance: item.provenance || 'curated'}));

for (const item of imported) {
  if (merged.length >= TARGET) break;
  if (!item.text_zh || item.text_zh.length < 4) continue;
  const key = norm(item.text_en);
  if (!key || seen.has(key)) continue;
  seen.add(key);
  merged.push(item);
}

fs.writeFileSync(path.join(ROOT, 'content', 'quotes.json'), JSON.stringify(merged, null, 2));
const counts = merged.reduce((acc, item) => {
  const key = item.type || 'quote';
  acc[key] = (acc[key] || 0) + 1;
  return acc;
}, {});
console.log(`total=${merged.length}`, counts, `authors=${new Set(merged.map(x => x.author)).size}`);
