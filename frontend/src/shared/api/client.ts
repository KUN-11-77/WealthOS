export type CommandError = { code: string; message: string; details?: Record<string, unknown> };

export class ApiError extends Error {
  code: string;
  details?: Record<string, unknown>;
  constructor(error: CommandError) {
    super(error.message);
    this.name = 'ApiError';
    this.code = error.code;
    this.details = error.details;
  }
}

export async function cmd<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch('/api/cmd', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, payload }),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError({ code: 'INTERNAL', message: 'The local service returned an unreadable response.' });
  }
  const envelope = body as { ok: boolean; data?: T; error?: CommandError };
  if (!res.ok || !envelope.ok) {
    throw new ApiError(envelope.error ?? { code: 'INTERNAL', message: `Request failed (${res.status})` });
  }
  return envelope.data as T;
}
