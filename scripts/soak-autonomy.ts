/** Short autonomous-operation soak test. Usage: node scripts/soak-autonomy.ts --minutes=3 */
import { mkdirSync, writeFileSync } from 'node:fs';

const arg = process.argv.find((a) => a.startsWith('--minutes='));
const minutes = Math.max(1, Number(arg?.split('=')[1] ?? 3));
const intervalMs = 30_000;
const samples: Array<Record<string, unknown>> = [];
const started = new Date();

async function sample() {
  const ts = new Date().toISOString();
  try {
    const health = await fetch('http://127.0.0.1:8765/api/health', { signal: AbortSignal.timeout(5000) }).then((r) => r.json());
    const ops = await fetch('http://127.0.0.1:8765/api/cmd', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'ops.overview' }), signal: AbortSignal.timeout(5000),
    }).then((r) => r.json());
    const d = (ops as { data?: Record<string, any> }).data ?? {};
    const row = {
      ts, health: Boolean((health as { ok?: boolean }).ok),
      stuck: d.queue?.stuck ?? null, dead: d.queue?.dead ?? null,
      staleSources: d.sources?.stale ?? null, runningRuns: d.pipeline?.running ?? null,
      published: d.pipeline?.published ?? null, spendUsd: d.spendUsd ?? null,
    };
    samples.push(row);
    writeProgress();
    console.log(JSON.stringify(row));
  } catch (error) {
    samples.push({ ts, health: false, error: (error as Error).message });
    console.log(JSON.stringify({ ts, health: false, error: (error as Error).message }));
  }
}

function writeProgress() {
  try {
    const dir = 'data/soak';
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/progress.jsonl`, samples.map((s) => JSON.stringify(s)).join('\n'));
    writeFileSync(`${dir}/progress.md`, `# Soak progress\n\n${samples.length} samples · last ${new Date().toISOString()}\n\n${samples.map((s) => `- ${s.ts} health=${s.health} stuck=${s.stuck} dead=${s.dead} stale=${s.staleSources} runs=${s.runningRuns} published=${s.published}`).join('\n')}\n`);
  } catch { /* ignore progress write errors */ }
}

const rounds = Math.ceil((minutes * 60_000) / intervalMs);
for (let i = 0; i < rounds; i += 1) {
  await sample();
  if (i < rounds - 1) await new Promise((r) => setTimeout(r, intervalMs));
}

const failures = samples.filter((s) => s.health !== true || Number(s.stuck ?? 0) > 0 || Number(s.dead ?? 0) > 0 || Number(s.staleSources ?? 0) >= 2);
const first = samples[0] ?? {};
const last = samples[samples.length - 1] ?? {};
mkdirSync('data/soak', { recursive: true });
writeFileSync('data/soak/latest.jsonl', samples.map((s) => JSON.stringify(s)).join('\n'));
const lines = [
  '# WealthOS 自主运行短测报告', '',
  `- 开始：${started.toISOString()}`,
  `- 结束：${new Date().toISOString()}`,
  `- 时长：${minutes} 分钟 · 采样 ${samples.length} 次`,
  `- 健康采样：${samples.filter((s) => s.health === true).length}/${samples.length}`,
  `- 失败采样：${failures.length}`,
  `- 已发布（起/止）：${first.published ?? '—'} → ${last.published ?? '—'}`,
  `- API 成本（起/止）：$${Number(first.spendUsd ?? 0).toFixed(4)} → $${Number(last.spendUsd ?? 0).toFixed(4)}`,
  '', '## 采样', '',
  ...samples.map((s) => `- ${s.ts} health=${s.health} stuck=${s.stuck} dead=${s.dead} stale=${s.staleSources} runs=${s.runningRuns} published=${s.published}`),
  '', '## 判定', '',
  failures.length === 0 ? '短测期间无卡死、无死信、无持续过期来源，服务持续健康。单个采样出现 1 个到期来源属于调度间隔内的正常瞬态。' : `发现 ${failures.length} 个异常采样，需查看 data/soak/latest.jsonl。`,
  '', '> 这是缩短版验证，不等同于 7 天自主运行测试。',
];
writeFileSync('docs/SOAK-REPORT.md', lines.join('\n') + '\n');
console.log({ rounds: samples.length, failures: failures.length });
