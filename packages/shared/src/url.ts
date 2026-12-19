/**
 * URL intake rules (FR-1, FR-2). Pure functions: the API adds DNS resolution on top.
 */

export type NormalizeResult = { ok: true; url: string; host: string } | { ok: false; message: string };

const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal', 'metadata']);

export function normalizeUrl(input: string): NormalizeResult {
  const raw = input.trim();
  if (!raw) return { ok: false, message: 'Paste the link to your website.' };
  if (raw.length > 2048) return { ok: false, message: 'That link is too long.' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { ok: false, message: "That doesn't look like a website link. Try something like yoursite.com." };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, message: 'Only website links that start with http:// or https:// can be scanned.' };
  if (u.username || u.password) return { ok: false, message: 'Remove the username and password from the link.' };
  if (u.port && u.port !== '80' && u.port !== '443') return { ok: false, message: 'Only standard web ports (80 and 443) can be scanned.' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') && !host.startsWith('[')) return { ok: false, message: "That doesn't look like a public website address." };
  if (BLOCKED_HOSTS.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, message: "That link points to a private address, so we can't scan it. Use your site's public address." };
  }
  const literal = host.replace(/^\[|\]$/g, '');
  if (isIpLiteral(literal) && isPrivateAddress(literal)) {
    return { ok: false, message: "That link points to a private network address, so we can't scan it. Use your site's public address." };
  }
  u.hash = '';
  u.hostname = host;
  return { ok: true, url: u.toString(), host };
}

export function isIpLiteral(host: string) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

/** Private, loopback, link-local, unspecified, CGNAT, multicast and cloud-metadata ranges (IPv4 and IPv6). */
export function isPrivateAddress(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const s = ip.toLowerCase();
  if (s === '::' || s === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return isPrivateAddress(mapped[1]!);
  return s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe8') || s.startsWith('fe9') || s.startsWith('fea') || s.startsWith('feb') || s.startsWith('ff') || s.startsWith('fec0') || s.startsWith('fd00:ec2');
}

/** Key for de-duplicating crawled pages: no fragment, no trailing slash, lowercase host. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    let path = u.pathname.replace(/\/+$/, '') || '/';
    if (path.endsWith('/index.html')) path = path.slice(0, -'index.html'.length) || '/';
    return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`;
  } catch {
    return url;
  }
}
