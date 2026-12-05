#!/usr/bin/env node
/** Extract chapter passages from Chinese classics (Wikisource) and pair with public-domain translations. */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'data', 'books');

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.json'));
const readJson = name => JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));

function cleanZh(text) {
  return text
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/'''?/g, '')
    .replace(/^\s*[：:]\s*/gm, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function dao() {
  const file = files.find(f => readJson(f).parse?.title === '道德經 (王弼本)');
  const text = readJson(file).parse.wikitext;
  const chapters = text.split(/^==\s*([一二三四五六七八九十百]+)章\s*==$/m);
  const out = [];
  for (let i = 1; i < chapters.length; i += 2) {
    const label = chapters[i];
    const body = chapters[i + 1] || '';
    const lines = body.split('\n').filter(line => line.trim() && !line.trim().startsWith(':'));
    const content = cleanZh(lines.join(''));
    if (content.length < 12) continue;
    const index = out.length + 1;
    out.push({
      id: `dao-chapter-${index}`,
      type: 'excerpt',
      text_en: '',
      text_zh: content,
      author: '老子',
      work: '道德經',
      source: `道德經·第${label}章`,
      locator: `第${label}章`,
      year: null,
      tags: ['uncertainty', 'psychology'],
      note: '',
      verified: true,
      provenance: 'public-domain',
    });
  }
  return out;
}

function artOfWar() {
  const zhFile = files.find(f => readJson(f).parse?.title === '孫子兵法');
  const zhText = readJson(zhFile).parse.wikitext;
  const giles = fs.readFileSync(path.join(DIR, '132.txt'), 'utf8');

  const zhChapters = [];
  const parts = zhText.split(/^==\s*([^=]+?)\s*==$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const title = parts[i].trim();
    if (!/第/.test(title)) continue;
    const paragraphs = parts[i + 1].split(/\n\s*\n/).map(p => cleanZh(p)).filter(p => p.length > 20);
    if (!paragraphs.length) continue;
    zhChapters.push({title, text: paragraphs.slice(0, 2).join('\n')});
  }

  const enChapters = [];
  const enParts = giles.split(/^Chapter (I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII)\.\s*(.+)$/m);
  for (let i = 1; i < enParts.length; i += 3) {
    const numeral = enParts[i];
    const title = enParts[i + 1].trim();
    const body = enParts[i + 2] || '';
    const paragraphs = body.split(/\n\s*\n/).map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length > 60 && !/^\s*\[/.test(p));
    enChapters.push({numeral, title, text: paragraphs.slice(0, 2).join('\n\n')});
  }

  return zhChapters.slice(0, 13).map((chapter, index) => {
    const en = enChapters[index];
    return {
      id: `art-of-war-chapter-${index + 1}`,
      type: 'excerpt',
      text_en: en ? en.text.slice(0, 1200) : '',
      text_zh: chapter.text.slice(0, 900),
      author: '孫武',
      work: '孫子兵法',
      source: `孫子兵法·${chapter.title}${en ? ` / The Art of War, Chapter ${en.numeral}` : ''}`,
      locator: chapter.title,
      year: null,
      tags: ['competition', 'management'],
      note: '',
      verified: true,
      provenance: 'public-domain',
    };
  });
}

const all = [...dao(), ...artOfWar()];
fs.writeFileSync(path.join(ROOT, 'data', 'quotes-classics-raw.json'), JSON.stringify(all, null, 2));
console.log(`Dao chapters: ${dao().length}; Art chapters: ${artOfWar().length}; total ${all.length}`);
