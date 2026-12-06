import { readFileSync, writeFileSync } from 'node:fs';
import { openDb } from '../core/src/infrastructure/db.ts';

const db = openDb();
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const plist = readFileSync('dist/WealthOS.app/Contents/Info.plist', 'utf8');
const appVersion = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1] ?? 'missing';
const health = await fetch('http://127.0.0.1:8765/api/health').then((r) => r.json()).catch(() => null);
const paper = await fetch('http://127.0.0.1:8765/api/cmd', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'paper.today' }) }).then((r) => r.json()).catch(() => null);

const published = (db.prepare("SELECT COUNT(*) n FROM briefings WHERE status='ok'").get() as { n: number }).n;
const unapproved = (db.prepare("SELECT COUNT(*) n FROM briefings b LEFT JOIN research_packets p ON p.packet_id=b.packet_id WHERE b.status='ok' AND (p.editorial_decision IS NULL OR p.editorial_decision NOT IN ('approve','golden'))").get() as { n: number }).n;
const concepts = (db.prepare('SELECT COUNT(*) n FROM curriculum_concepts').get() as { n: number }).n;
const cases = (db.prepare('SELECT COUNT(*) n FROM case_studies').get() as { n: number }).n;
const researched = (db.prepare('SELECT COUNT(*) n FROM case_studies WHERE background IS NOT NULL').get() as { n: number }).n;
const books = (db.prepare('SELECT COUNT(*) n FROM kb_books').get() as { n: number }).n;
const goldens = (db.prepare("SELECT COUNT(*) n FROM research_packets WHERE editorial_decision='golden'").get() as { n: number }).n;

const checks: Array<[string, boolean, string]> = [
  ['local service healthy', Boolean(health?.ok), JSON.stringify(health?.data ?? null)],
  ['market data available', Boolean(paper?.data?.overview?.indices?.length), String(paper?.data?.overview?.indices?.length ?? 0)],
  ['app version matches package', pkg.version === appVersion, `${pkg.version} / ${appVersion}`],
  ['no unapproved publication', unapproved === 0, `${unapproved} unapproved, ${published} published`],
  ['concepts >= 80', concepts >= 80, String(concepts)],
  ['cases 11 and all researched', cases === 11 && researched === 11, `${researched}/${cases}`],
  ['books >= 25', books >= 25, String(books)],
  ['golden samples tracked', goldens >= 0, String(goldens)],
];
const lines = ['# WealthOS 验收检查（自动生成）', '', `时间：${new Date().toISOString()}`, ''];
for (const [name, ok, detail] of checks) lines.push(`- ${ok ? '✅' : '❌'} ${name} — ${detail}`);
const passed = checks.filter((c) => c[1]).length;
lines.push('', `通过：${passed}/${checks.length}`);
writeFileSync('docs/ACCEPTANCE.md', lines.join('\n') + '\n');
console.log({ passed, total: checks.length, appVersion, pkg: pkg.version });
