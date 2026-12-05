/**
 * Outbound HTTP with explicit timeouts, a descriptive User-Agent (SEC requires one),
 * and no silent retries that could double-count provider usage.
 */

export const USER_AGENT =
  process.env.WEALTHOS_USER_AGENT ||
  'WealthOS/1.0 (personal research workstation; contact: local-user)';

export class ProviderHttpError extends Error {
  status: number;
  url: string;
  constructor(message: string, status: number, url: string) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    this.url = url;
  }
}

export type FetchOpts = { timeoutMs?: number; headers?: Record<string, string> };

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent': USER_AGENT,
        accept: '*/*',
        ...(opts.headers ?? {}),
      },
    });
  } catch (error) {
    const reason = (error as Error).name === 'TimeoutError' ? `timeout after ${timeoutMs}ms` : (error as Error).message;
    throw new ProviderHttpError(reason, 0, url);
  }
  if (!res.ok) throw new ProviderHttpError(`HTTP ${res.status}`, res.status, url);
  return await res.text();
}

export async function fetchJson<T>(url: string, opts: FetchOpts = {}): Promise<T> {
  const text = await fetchText(url, { ...opts, headers: { accept: 'application/json', ...(opts.headers ?? {}) } });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderHttpError('invalid JSON response', 200, url);
  }
}
