import type { AuthResponse } from '@shipcheck/shared/auth';

/**
 * Typed fetch for /api/v1. The access token lives only in memory; the refresh token is an httpOnly
 * cookie scoped to /api/v1/auth. A 401 triggers one shared refresh, then a single retry.
 */
const BASE = '/api/v1';
let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;
const listeners = new Set<(r: AuthResponse | null) => void>();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { fields?: Record<string, string>; retryAfterSeconds?: number; attemptsLeft?: number; scanId?: string; retryAt?: string },
  ) {
    super(message);
  }
  get fields() {
    return this.details?.fields ?? {};
  }
}

export const getAccessToken = () => accessToken;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const onSession = (fn: (r: AuthResponse | null) => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

async function parse(res: Response) {
  if (res.status === 204) return null;
  const text = await res.text();
  let body: { code?: string; message?: string; details?: ApiError['details'] } | null = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) throw new ApiError(res.status, body?.code ?? 'INTERNAL', body?.message ?? 'Something went wrong. Please try again.', body?.details);
  return body;
}

export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-ShipCheck-Client': 'web' } })
    .then(async (res) => (res.ok ? ((await res.json()) as AuthResponse) : null))
    .catch(() => null)
    .then((r) => {
      setAccessToken(r?.accessToken ?? null);
      listeners.forEach((fn) => fn(r));
      return r;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  noRetry?: boolean;
  signal?: AbortSignal;
}

export async function raw(path: string, opts: Options = {}): Promise<Response> {
  const send = () =>
    fetch(`${BASE}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      credentials: 'include',
      signal: opts.signal,
      headers: {
        'X-ShipCheck-Client': 'web',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  let res: Response;
  try {
    res = await send();
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', "We couldn't reach ShipCheck. Check your connection and try again.");
  }
  if (res.status === 401 && !opts.noRetry && accessToken !== null) {
    const r = await refreshSession();
    if (r) res = await send();
  }
  return res;
}

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  return parse(await raw(path, opts)) as Promise<T>;
}

/** Downloads go through fetch with the token in a header, never in the URL. */
export async function download(path: string, fallbackName: string) {
  const res = await raw(path);
  if (!res.ok) await parse(res);
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Server-Sent Events over fetch, so the access token stays in a header. Calls onEvent per event; resolves when the stream ends. */
export async function streamEvents<T>(path: string, onEvent: (type: string, data: T) => void, signal: AbortSignal) {
  const res = await raw(path, { signal });
  if (!res.ok || !res.body) await parse(res);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let type = 'message';
      let data = '';
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event: ')) type = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (data) onEvent(type, JSON.parse(data) as T);
    }
  }
}
