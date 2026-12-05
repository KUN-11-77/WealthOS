import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import type { Db } from '../infrastructure/db.ts';
import { CommandFailure, handlers } from '../commands/handlers.ts';
import { log } from '../infrastructure/log.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(payload);
}

function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new CommandFailure('VALIDATION', 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createCoreServer(db: Db, opts: { staticDir?: string } = {}) {
  const staticDir = opts.staticDir ?? resolve(process.cwd(), 'frontend', 'dist');

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const host = (req.headers.host ?? '').split(':')[0];
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
      json(res, 403, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Local-only service: unexpected Host header' } });
      return;
    }

    if (url.pathname === '/api/health') {
      json(res, 200, { ok: true, data: { status: 'ok', uptime: process.uptime() } });
      return;
    }

    if (url.pathname === '/api/cmd' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        let parsed: { name?: string; payload?: Record<string, unknown> };
        try {
          parsed = JSON.parse(body) as { name?: string; payload?: Record<string, unknown> };
        } catch {
          json(res, 400, { ok: false, error: { code: 'VALIDATION', message: 'Request body must be valid JSON: { name, payload }' } });
          return;
        }
        if (!parsed || typeof parsed !== 'object' || typeof parsed.name !== 'string' || !parsed.name) {
          json(res, 400, { ok: false, error: { code: 'VALIDATION', message: 'Missing command name' } });
          return;
        }
        const name = parsed.name;
        const handler = handlers[name];
        if (!handler) {
          json(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: `Unknown command: ${name}` } });
          return;
        }
        const payload = parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {};
        const data = await handler(db, payload);
        if (data && typeof data === 'object' && (data as { ok?: boolean }).ok === false && 'error' in (data as object)) {
          json(res, 400, data);
          return;
        }
        json(res, 200, { ok: true, data });
      } catch (error) {
        if (error instanceof CommandFailure) {
          json(res, error.code === 'NOT_FOUND' ? 404 : 400, { ok: false, error: { code: error.code, message: error.message, details: error.details } });
          return;
        }
        log('error', 'api.command.fail', { error: (error as Error).message });
        json(res, 500, { ok: false, error: { code: 'INTERNAL', message: 'Internal error — see local logs' } });
      }
      return;
    }

    // Static hosting for the built frontend (SPA fallback).
    if (req.method === 'GET' || req.method === 'HEAD') {
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      let filePath = join(staticDir, relative);
      if (!filePath.startsWith(staticDir)) {
        json(res, 403, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Path outside static root' } });
        return;
      }
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(staticDir, 'index.html');
      if (!existsSync(filePath)) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Frontend build not found. Run: pnpm --prefix frontend build\n');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      createReadStream(filePath).pipe(res);
      return;
    }

    json(res, 405, { ok: false, error: { code: 'VALIDATION', message: 'Method not allowed' } });
  });
}
