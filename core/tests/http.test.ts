import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { openDb } from '../src/infrastructure/db.ts';
import { createCoreServer } from '../src/http/server.ts';

async function withServer(fn: (base: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'wealthos-http-'));
  const db = openDb(join(dir, 'test.sqlite'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>ok</title>', 'utf8');
  const server = createCoreServer(db, { staticDir: dir });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('http: malformed percent-encoding returns 400 instead of crashing', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/%E0%A4%A`);
    assert.equal(res.status, 400);
    const body = await res.json() as { ok: boolean };
    assert.equal(body.ok, false);
  });
});

test('http: oversized body returns 413 and keeps the server alive', async () => {
  await withServer(async (base) => {
    const huge = JSON.stringify({ name: 'system.status', payload: { x: 'a'.repeat(1_200_000) } });
    const res = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: huge });
    assert.equal(res.status, 413);
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
  });
});

test('http: unknown api routes and missing static assets never fall back to the SPA', async () => {
  await withServer(async (base) => {
    const api = await fetch(`${base}/api/cmd`);
    assert.equal(api.status, 404);
    assert.match(api.headers.get('content-type') ?? '', /application\/json/);

    const dbFile = await fetch(`${base}/data/wealthos.sqlite`);
    assert.equal(dbFile.status, 404);

    const page = await fetch(`${base}/news`);
    assert.equal(page.status, 200, 'extension-less routes still serve the SPA shell');
  });
});

test('http: foreign Host header is rejected', async () => {
  await withServer(async (base) => {
    const url = new URL(`${base}/api/health`);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        { hostname: url.hostname, port: url.port, path: url.pathname, headers: { host: 'evil.example.com' } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 403);
  });
});

test('http: commands execute and security headers are present', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/cmd`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'system.status', payload: {} }),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { ok: boolean; data: { version: string } };
    assert.equal(body.ok, true);
    assert.equal(body.data.version, '1.0.0');
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  });
});

test('http: path traversal outside the static root is refused', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/..%2F..%2Fetc%2Fpasswd`);
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.ok(!text.includes('root:'), 'must never read outside the static root');
  });
});
