#!/usr/bin/env node
/**
 * Frontend build: esbuild only (no Rollup/Vite native modules), so the build works in
 * sandboxed runtimes where dlopen of unsigned native addons is blocked.
 *
 *   node scripts/build-frontend.mjs [--watch]
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const frontend = join(root, 'frontend');
// esbuild lives in the frontend workspace; resolve it from there explicitly.
const { build, context } = createRequire(join(frontend, 'package.json'))('esbuild');
const outdir = join(frontend, 'dist');
const watch = process.argv.includes('--watch');

mkdirSync(outdir, { recursive: true });

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: [join(frontend, 'src', 'main.tsx')],
  bundle: true,
  outdir,
  entryNames: 'app',
  assetNames: 'assets/[name]-[hash]',
  loader: { '.woff': 'file', '.woff2': 'file', '.png': 'file', '.svg': 'file' },
  jsx: 'automatic',
  target: ['safari17', 'chrome120'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
};

function writeHtml() {
  const html = readFileSync(join(frontend, 'index.html'), 'utf8')
    .replace('<script type="module" src="/src/main.tsx"></script>', '<script type="module" src="/app.js"></script>')
    .replace('</head>', '    <link rel="stylesheet" href="/app.css" />\n  </head>');
  writeFileSync(join(outdir, 'index.html'), html, 'utf8');
  copyFileSync(join(frontend, 'src', 'assets', 'logo-mark.png'), join(outdir, 'favicon.png'));
}

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  writeHtml();
  console.log('watching frontend/src → frontend/dist');
} else {
  await build(options);
  writeHtml();
  console.log('built frontend/dist');
}
