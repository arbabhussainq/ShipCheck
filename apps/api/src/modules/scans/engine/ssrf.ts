import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress, normalizeUrl } from '@shipcheck/shared';
import { AppError } from '../../../core/errors.js';

/**
 * SSRF defence (FR-2): resolve DNS and refuse private, loopback, link-local and metadata addresses,
 * re-checking on every redirect. All server-side fetches of user-supplied URLs go through safeFetch.
 */

export class BlockedAddressError extends Error {}

/** Per-scan DNS cache so the browser's request interception doesn't resolve the same host again and again. */
export class HostGuard {
  private readonly cache = new Map<string, Promise<boolean>>();

  /** true when every address the host resolves to is public */
  isPublic(hostname: string): Promise<boolean> {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    let p = this.cache.get(host);
    if (!p) {
      p = (async () => {
        if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
        if (isIP(host)) return !isPrivateAddress(host);
        try {
          const addrs = await lookup(host, { all: true, verbatim: true });
          return addrs.length > 0 && addrs.every((a) => !isPrivateAddress(a.address));
        } catch {
          return true; // unresolvable hosts fail on their own; nothing private is reached
        }
      })();
      this.cache.set(host, p);
    }
    return p;
  }

  async assertPublic(url: string) {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BlockedAddressError(`Blocked protocol ${u.protocol}`);
    if (u.port && u.port !== '80' && u.port !== '443') throw new BlockedAddressError('Blocked port');
    if (!(await this.isPublic(u.hostname))) throw new BlockedAddressError(`Blocked private address for ${u.hostname}`);
  }
}

/** Intake check (FR-1, FR-2): normalize, then make sure the host resolves to public addresses only. */
export async function validateScanUrl(input: string, guard = new HostGuard()) {
  const n = normalizeUrl(input);
  if (!n.ok) throw new AppError('URL_BLOCKED', n.message, { fields: { url: n.message } });
  let resolves = true;
  try {
    await lookup(n.host);
  } catch {
    resolves = false;
  }
  if (!resolves) {
    const message = `We couldn't find ${n.host}. Check the spelling, or make sure the site is published.`;
    throw new AppError('URL_BLOCKED', message, { fields: { url: message } });
  }
  if (!(await guard.isPublic(n.host))) {
    const message = "That link points to a private network address, so we can't scan it. Use your site's public address.";
    throw new AppError('URL_BLOCKED', message, { fields: { url: message } });
  }
  return n;
}

export interface SafeResponse {
  url: string;
  status: number;
  headers: Headers;
  redirects: string[];
  body: string | null;
  bytes: number | null;
}

export const USER_AGENT = 'Mozilla/5.0 (compatible; ShipCheck/1.0; +https://shipcheck.app/bot)';

/** fetch with manual redirects (max 5), each hop re-validated; optional body up to maxBytes. */
export async function safeFetch(
  url: string,
  guard: HostGuard,
  opts: { method?: 'GET' | 'HEAD'; timeoutMs?: number; readBody?: boolean; maxBytes?: number; signal?: AbortSignal } = {},
): Promise<SafeResponse> {
  const redirects: string[] = [];
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    await guard.assertPublic(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 10_000);
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener('abort', onAbort);
    try {
      const res = await fetch(current, {
        method: opts.method ?? 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel().catch(() => undefined);
        const next = new URL(res.headers.get('location')!, current).toString();
        redirects.push(next);
        current = next;
        continue;
      }
      let body: string | null = null;
      let bytes: number | null = Number(res.headers.get('content-length')) || null;
      if (opts.readBody && res.body) {
        const max = opts.maxBytes ?? 3_000_000;
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > max) {
            await reader.cancel().catch(() => undefined);
            break;
          }
          chunks.push(value);
        }
        bytes = total;
        body = Buffer.concat(chunks).toString('utf8');
      } else {
        await res.body?.cancel().catch(() => undefined);
      }
      return { url: current, status: res.status, headers: res.headers, redirects, body, bytes };
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Too many redirects');
}
