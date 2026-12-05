#!/usr/bin/env node
/**
 * Short soak test: boot the core against a temp data dir, poll health and a read-only
 * command, then report latency, failures and whether the process survived.
 *
 *   node scripts/soak.mjs [seconds=60]
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const seconds = Number(process.argv[2] ?? 60);
const dir = mkdtempSync(join(tmpdir(), 'wealthos-soak-'));
const port = 8798;
const child = spawn(process.execPath, ['core/src/main.ts', '--no-bootstrap-sync', '--no-scheduler'], {
  env: { ...process.env, WEALTHOS_DATA_DIR: dir, WEALTHOS_PORT: String(port) },
  stdio: ['ignore', 'ignore', 'inherit'],
});

const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const deadline = Date.now() + seconds * 1000;
let up = false;
for (let i = 0; i < 60; i += 1) {
  try {
    const res = await fetch(`${base}/api/health`);
    if (res.ok) { up = true; break; }
  } catch { /* not ready */ }
  await sleep(250);
}
if (!up) {
  console.error('soak: server never became ready');
  child.kill('SIGKILL');
  process.exit(1);
}

let checks = 0;
let failures = 0;
const latencies = [];
while (Date.now() < deadline) {
  const started = performance.now();
  try {
    const res = await fetch(`${base}/api/cmd`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'system.status', payload: {} }),
    });
    if (!res.ok) failures += 1;
    await res.json();
    checks += 1;
    latencies.push(performance.now() - started);
  } catch {
    failures += 1;
  }
  await sleep(250);
}

const alive = child.exitCode === null;
child.kill('SIGTERM');
await sleep(300);
if (child.exitCode === null) child.kill('SIGKILL');
rmSync(dir, { recursive: true, force: true });

latencies.sort((a, b) => a - b);
const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
console.log(JSON.stringify({
  seconds,
  checks,
  failures,
  survived: alive,
  p50ms: Number(p50.toFixed(1)),
  p95ms: Number(p95.toFixed(1)),
}, null, 2));
process.exit(failures === 0 && alive ? 0 : 1);
