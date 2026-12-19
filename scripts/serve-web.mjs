/**
 * Share-mode web server (`npm run share`): serves the built site (apps/web/dist) compressed, with production security
 * headers, and forwards /api to the API on the same origin, so cookies, downloads and the live scan stream work
 * through the Cloudflare tunnel. Node built-ins only.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'apps', 'web', 'dist');
const PORT = Number(process.env.WEB_PORT ?? 5190);
const API = { host: '127.0.0.1', port: Number(process.env.API_PORT ?? 4100) };
if (!existsSync(join(dist, 'index.html'))) {
  console.error('apps/web/dist is missing. Run `npm run share` (it builds the site first).');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.webmanifest']);

// The build is small, so every file is read and compressed once at start-up.
const files = new Map();
(function load(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      load(full);
      continue;
    }
    const body = readFileSync(full);
    const ext = extname(name).toLowerCase();
    const f = { body, type: TYPES[ext] ?? 'application/octet-stream' };
    if (COMPRESSIBLE.has(ext) && body.length > 1024) {
      f.br = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
      f.gz = gzipSync(body, { level: 9 });
    }
    files.set('/' + full.slice(dist.length + 1).split(sep).join('/'), f);
  }
})(dist);

// The CSP allows the one inline script in index.html (the theme switch that runs before paint) by its hash.
const inline = [...files.get('/index.html').body.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)];
const hashes = inline.map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${hashes}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
const SECURITY = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function proxy(req, res) {
  // Cloudflare puts the visitor's address in CF-Connecting-IP; pass only that on, so rate limits count per visitor
  // and a visitor cannot pick their own address with a forged X-Forwarded-For.
  const headers = { ...req.headers };
  const visitor = req.headers['cf-connecting-ip'];
  headers['x-forwarded-for'] = typeof visitor === 'string' ? visitor : (req.socket.remoteAddress ?? '');
  headers['x-forwarded-proto'] = visitor ? 'https' : 'http';
  const up = request({ ...API, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'UNAVAILABLE', message: 'ShipCheck is starting up. Try again in a few seconds.' } }));
  });
  // If the visitor goes away (say, closes a live scan page), stop the request to the API too.
  res.on('close', () => {
    if (!res.writableFinished) up.destroy();
  });
  req.pipe(up);
}

function find(pathname) {
  let clean;
  try {
    clean = normalize(decodeURIComponent(pathname)).split(sep).join('/');
  } catch {
    return null;
  }
  if (clean.includes('..')) return null;
  // Single-page app: any path that is not a file gets index.html, except missing files under /assets.
  return files.get(clean) ?? (clean.startsWith('/assets/') ? null : files.get('/index.html'));
}

createServer((req, res) => {
  const url = req.url ?? '/';
  if (/^\/api(\/|$)/.test(url)) return proxy(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const pathname = url.split('?')[0];
  const f = find(pathname);
  const headers = { ...SECURITY };
  if (req.headers['cf-connecting-ip']) headers['Strict-Transport-Security'] = 'max-age=31536000';
  if (!f) {
    res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  headers['Content-Type'] = f.type;
  // no-transform: Cloudflare must not rewrite pages (on skinetic.tech it would inject its Web Analytics beacon, which
  // the CSP blocks and which would track visitors).
  headers['Cache-Control'] = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable, no-transform' : 'no-cache, no-transform';
  headers.Vary = 'Accept-Encoding';
  const accept = String(req.headers['accept-encoding'] ?? '');
  let body = f.body;
  if (f.br && /\bbr\b/.test(accept)) [body, headers['Content-Encoding']] = [f.br, 'br'];
  else if (f.gz && /\bgzip\b/.test(accept)) [body, headers['Content-Encoding']] = [f.gz, 'gzip'];
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
// WEB_HOST=0.0.0.0 inside Docker, so the tunnel container can reach it; localhost-only everywhere else.
}).listen(PORT, process.env.WEB_HOST ?? '127.0.0.1', () => console.log(`web: serving the built site on port ${PORT}`));
