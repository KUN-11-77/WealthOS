import fs from 'node:fs';
import path from 'node:path';
import {VAULT} from './config.mjs';
import {log} from './lib/db.mjs';

const DIRS = ['00 Inbox', '01 Daily', '02 Companies', '03 Research', '04 Sources'];

export function initVault() {
  if (process.env.WEALTHOS_NO_VAULT === '1') return;
  for (const dir of DIRS) fs.mkdirSync(path.join(VAULT, dir), {recursive: true});
  const readme = path.join(VAULT, 'README.md');
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, [
      '# WealthOS 研究库',
      '',
      '本目录由 WealthOS 自动写入研究简报、公司笔记与来源索引。',
      '你可以在 Obsidian 中把本目录作为 Vault 打开；手动编辑的内容不会被覆盖。',
      '',
      `- 生成时间：${new Date().toISOString()}`,
      '- 日报位于 `01 Daily`，公司资料位于 `02 Companies`，事件研究位于 `03 Research`。',
    ].join('\n'));
  }
}

function slug(input) {
  return String(input).replace(/[\\/:*?"<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'note';
}

function frontmatter(data) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) continue;
    lines.push(`${key}: ${typeof value === 'string' ? JSON.stringify(value) : value}`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

export function publishReport(report) {
  if (process.env.WEALTHOS_NO_VAULT === '1') return null;
  initVault();
  const dir = report.kind === 'event' ? '03 Research' : report.kind === 'company' ? '02 Companies' : '01 Daily';
  const date = String(report.created_at || new Date().toISOString()).slice(0, 10);
  const name = `${date} ${slug(report.title)}.md`;
  const target = path.join(VAULT, dir, name);
  let sources = [];
  try { sources = JSON.parse(report.sources || '[]'); } catch {}
  const body = [
    frontmatter({
      title: report.title,
      date: report.created_at,
      kind: report.kind,
      ai_status: report.ai_status,
      model: report.model || null,
      wealthos_id: report.id,
      sources: sources.length,
    }),
    report.body,
    '',
    '## 来源索引',
    '',
    ...sources.slice(0, 30).map((url, index) => `${index + 1}. <${url}>`),
    '',
  ].join('\n');
  fs.writeFileSync(target, body);
  log('vault publish', target);
  return target;
}

export function vaultStatus() {
  return {
    path: VAULT,
    available: fs.existsSync(VAULT),
    files: fs.existsSync(VAULT) ? DIRS.reduce((sum, dir) => sum + (fs.existsSync(path.join(VAULT, dir)) ? fs.readdirSync(path.join(VAULT, dir)).length : 0), 0) : 0,
  };
}
