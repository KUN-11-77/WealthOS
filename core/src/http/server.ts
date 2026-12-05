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
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

class BodyTooLarge extends Error {}

function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    let overflow = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      if (overflow) return;
      size += chunk.length;
      if (size > limit) {
        overflow = true;
        // Keep draining instead of destroying the socket, so the client gets a real 413
        // rather than a connection reset.
        chunks.length = 0;
        reject(new BodyTooLarge('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!overflow) resolvePromise(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

export function createCoreServer(db: Db, opts: { staticDir?: string } = {}) {
  const staticDir = opts.staticDir ?? resolve(process.cwd(), 'frontend', 'dist');

  return createServer(async (req, res) => {
    const host = (req.headers.host ?? '').split(':')[0];
    if (!['127.0.0.1', 'localhost', '[::1]', ''].includes(host)) {
      json(res, 403, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Local-only service: unexpected Host header' } });
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      json(res, 400, { ok: false, error: { code: 'VALIDATION', message: 'Malformed request URL' } });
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
        if (error instanceof BodyTooLarge) {
          json(res, 413, { ok: false, error: { code: 'VALIDATION', message: 'Request body too large (limit 1 MB)' } });
          return;
        }
        if (error instanceof CommandFailure) {
          json(res, error.code === 'NOT_FOUND' ? 404 : 400, { ok: false, error: { code: error.code, message: error.message, details: error.details } });
          return;
        }
        log('error', 'api.command.fail', { error: (error as Error).message });
        json(res, 500, { ok: false, error: { code: 'INTERNAL', message: 'Internal error — see local logs' } });
      }
      return;
    }

    // Unknown API surface must not fall through to the SPA shell.
    if (url.pathname.startsWith('/api/')) {
      json(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: `Unknown endpoint: ${url.pathname}` } });
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      let decoded: string;
      try {
        decoded = decodeURIComponent(url.pathname);
      } catch {
        json(res, 400, { ok: false, error: { code: 'VALIDATION', message: 'Malformed URL encoding' } });
        return;
      }
      if (decoded.split('/').includes('..')) {
        json(res, 400, { ok: false, error: { code: 'VALIDATION', message: 'Path traversal is not allowed' } });
        return;
      }
      const relative = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
      let filePath = join(staticDir, relative);
      if (!filePath.startsWith(staticDir)) {
        json(res, 403, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Path outside static root' } });
        return;
      }
      const isMiss = !existsSync(filePath) || statSync(filePath).isDirectory();
      // Only extension-less routes get the SPA shell; a missing .sqlite/.json must 404.
      if (isMiss) {
        if (extname(relative)) {
          json(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: `No such file: ${relative}` } });
          return;
        }
        filePath = join(staticDir, 'index.html');
      }
      if (!existsSync(filePath)) {
        res.writeHead(503, { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
        res.end('Frontend build not found. Run: node scripts/build-frontend.mjs\n');
        return;
      }
      const headers = {
        ...SECURITY_HEADERS,
        'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      };
      res.writeHead(200, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(filePath).pipe(res);
      return;
    }

    json(res, 405, { ok: false, error: { code: 'VALIDATION', message: 'Method not allowed' } });
  });
}
