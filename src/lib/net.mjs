import {execFile} from 'node:child_process';
import {UA} from '../config.mjs';

const MAX_BUFFER = 64 * 1024 * 1024;

/** Fetch through the system curl: honours the macOS proxy/TLS setup and gives hard timeouts. */
export function curl(url, {headers = {}, timeout = 25, ua = UA} = {}) {
  const args = ['-fsSL', '--http1.1', '--compressed', '--max-time', String(timeout), '--retry', '2', '--retry-connrefused'];
  if (ua) args.push('-A', ua);
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  args.push(url);
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/curl', args, {maxBuffer: MAX_BUFFER, encoding: 'utf8'}, (err, stdout, stderr) => {
      if (err) {
        const detail = (stderr || err.message || '').trim().replace(/\s+/g, ' ').slice(0, 240);
        reject(new Error(detail || `curl failed (${err.code})`));
        return;
      }
      resolve(stdout);
    });
  });
}

export async function curlJson(url, options) {
  const body = await curl(url, options);
  return JSON.parse(body);
}

export function request(url, {method = 'GET', headers = {}, body = null, timeout = 60, ua = UA} = {}) {
  const args = ['-sS', '--http1.1', '--max-time', String(timeout), '-X', method];
  if (ua) args.push('-A', ua);
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  if (body) args.push('--data-binary', body);
  args.push(url);
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/curl', args, {maxBuffer: MAX_BUFFER, encoding: 'utf8'}, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).slice(0, 240)));
      resolve(stdout);
    });
  });
}
