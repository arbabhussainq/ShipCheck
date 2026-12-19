import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import { AXE_IMPACT, isPrivateAddress, pageKey } from '@shipcheck/shared';
import type { Logger } from '../../../core/logger.js';
import { clip, type RawFinding } from './normalize.js';
import type { FoundLink } from './links.js';
import { USER_AGENT, type HostGuard } from './ssrf.js';

/**
 * Browser checks (FR-3, FR-5 to FR-10) with Playwright and Chromium. Each scan gets a fresh context: no
 * persistent cookies, no downloads, no service workers. Every request is intercepted and refused when its
 * host resolves to a private address. Passive only: no clicks, no form submissions.
 */

let shared: Promise<Browser> | null = null;
export function getBrowser(): Promise<Browser> {
  if (!shared) {
    shared = chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-first-run', '--disable-extensions'] });
    shared.then((b) => b.on('disconnected', () => (shared = null))).catch(() => (shared = null));
  }
  return shared;
}
export async function closeBrowser() {
  if (shared) await (await shared).close().catch(() => undefined);
  shared = null;
}

export class ScanFailure extends Error {}

export interface PageInfo {
  url: string;
  title: string;
  httpStatus: number | null;
  loadMs: number | null;
}

export interface Shot {
  device: 'mobile' | 'tablet' | 'desktop';
  width: number;
  height: number;
  pageWidth: number;
  file: string;
}

export interface BrowserResult {
  origin: string;
  homeUrl: string;
  pages: PageInfo[];
  findings: RawFinding[];
  links: FoundLink[];
  screenshots: Shot[];
  notes: string[];
  blockedByBot: boolean;
  statusByUrl: Map<string, number>;
}

const DEVICES = [
  { device: 'mobile' as const, width: 375, height: 812 },
  { device: 'tablet' as const, width: 768, height: 1024 },
  { device: 'desktop' as const, width: 1366, height: 768 },
];

const SKIP_EXT = /\.(pdf|zip|rar|7z|gz|tar|dmg|exe|msi|apk|docx?|xlsx?|pptx?|csv|mp3|mp4|mov|avi|webm|wav|jpe?g|png|gif|webp|svg|ico|woff2?|ttf|otf|xml|json|rss|txt)$/i;

/** Basic, well-known key formats only (PRD 5.2). Google browser keys are public by design, so they are skipped. */
const KEY_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Stripe secret key', re: /\b[sr]k_live_[0-9a-zA-Z]{20,}\b/g },
  { name: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'OpenAI API key', re: /\bsk-(?:proj-)?(?!ant-)[A-Za-z0-9_-]{32,}\b/g },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'Private key', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
];
export const maskKey = (k: string) => (k.length <= 10 ? `${k.slice(0, 3)}…` : `${k.slice(0, 6)}${'•'.repeat(6)}${k.slice(-2)}`);

const BOT_MARKERS = /just a moment|attention required|cf-chl|captcha|verify you are human|access denied|ddos protection/i;

interface Emit {
  (type: 'crawl.progress' | 'page.done' | 'check.done', message: string, detail?: string): void;
}

export async function runBrowserChecks(opts: {
  startUrl: string;
  guard: HostGuard;
  maxPages: number;
  signal: AbortSignal;
  shotsDir: string;
  emit: Emit;
  logger: Logger;
}): Promise<BrowserResult> {
  const { guard, signal, emit } = opts;
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: `${USER_AGENT}`,
    viewport: { width: 1366, height: 768 },
    acceptDownloads: false,
    serviceWorkers: 'block',
    locale: 'en-US',
  });
  // tsx/esbuild wraps named functions in __name(); code passed to page.evaluate needs it to exist in the page too.
  await context.addInitScript('globalThis.__name = globalThis.__name || ((fn) => fn);');
  let blockedRequests = 0;
  await context.route('**/*', async (route) => {
    const u = route.request().url();
    if (!/^https?:/i.test(u)) return route.continue();
    try {
      await guard.assertPublic(u);
      await route.continue();
    } catch {
      blockedRequests++;
      await route.abort('blockedbyclient').catch(() => undefined);
    }
  });
  signal.addEventListener('abort', () => void context.close().catch(() => undefined), { once: true });

  const result: BrowserResult = { origin: new URL(opts.startUrl).origin, homeUrl: opts.startUrl, pages: [], findings: [], links: [], screenshots: [], notes: [], blockedByBot: false, statusByUrl: new Map() };
  const seen = new Set<string>();
  const queue: { url: string; depth: number }[] = [{ url: opts.startUrl, depth: 0 }];
  seen.add(pageKey(opts.startUrl));
  const scriptBodies: { url: string; text: Promise<string | null> }[] = [];

  try {
    while (queue.length && result.pages.length < opts.maxPages && !signal.aborted) {
      const { url, depth } = queue.shift()!;
      const isHome = result.pages.length === 0;
      emit('crawl.progress', `Opening ${pathOf(url)}`, `Page ${result.pages.length + 1} of up to ${opts.maxPages}`);
      const page = await context.newPage();
      try {
        const out = await checkPage(page, url, isHome, result, scriptBodies, opts);
        if (!out) continue;
        if (result.blockedByBot) break;
        for (const l of out.sameOrigin) {
          const key = pageKey(l);
          if (depth + 1 <= 2 && !seen.has(key) && seen.size < 60) {
            seen.add(key);
            queue.push({ url: l, depth: depth + 1 });
          }
        }
        emit('page.done', `Checked ${pathOf(out.finalUrl)}`, out.summary);
      } catch (err) {
        if (err instanceof ScanFailure) throw err;
        if (signal.aborted) break;
        if (isHome) {
          opts.logger.warn({ url, err: err instanceof Error ? err.message : String(err) }, 'homepage check failed');
          throw new ScanFailure(`We couldn't test ${new URL(url).host}: ${friendlyError(err)}. Check the site opens in your browser, then scan again.`);
        }
        opts.logger.warn({ url, err: err instanceof Error ? err.message : String(err) }, 'page check failed');
        result.notes.push(`${pathOf(url)} could not be fully checked (${friendlyError(err)}).`);
      } finally {
        await page.close().catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, 200)); // polite pause between pages
    }

    // Key-like strings in loaded JavaScript (SL-008)
    const seenKeys = new Set<string>();
    for (const s of scriptBodies) {
      const text = await s.text.catch(() => null);
      if (!text) continue;
      for (const p of KEY_PATTERNS) {
        for (const m of text.matchAll(p.re)) {
          if (seenKeys.has(m[0])) continue;
          seenKeys.add(m[0]);
          const at = m.index ?? 0;
          const around = text.slice(Math.max(0, at - 60), Math.min(text.length, at + m[0].length + 30)).replace(m[0], maskKey(m[0]));
          result.findings.push({ ruleId: 'SL-008', pageUrl: result.homeUrl, subject: p.name, evidence: [`${p.name} pattern found in ${s.url}: ${maskKey(m[0])}`], snippets: [around.replace(/\s+/g, ' ')] });
        }
      }
    }
    emit('check.done', 'Scanned public JavaScript for exposed keys', `${scriptBodies.length} script${scriptBodies.length === 1 ? '' : 's'} checked`);
    if (blockedRequests) result.notes.push(`${blockedRequests} request${blockedRequests === 1 ? ' was' : 's were'} blocked because ${blockedRequests === 1 ? 'it pointed' : 'they pointed'} at private network addresses.`);
  } finally {
    await context.close().catch(() => undefined);
  }
  return result;
}

const pathOf = (u: string) => {
  try {
    const x = new URL(u);
    return x.pathname === '/' ? x.host : x.pathname + x.search;
  } catch {
    return u;
  }
};

function friendlyError(err: unknown) {
  const m = err instanceof Error ? err.message : String(err);
  if (/Timeout/i.test(m)) return 'it took longer than 20 seconds to load';
  if (/ERR_NAME_NOT_RESOLVED/.test(m)) return 'the address could not be found';
  if (/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED/.test(m)) return 'the server refused the connection';
  if (/ERR_CERT|SSL/.test(m)) return 'its security certificate is not valid';
  if (/blockedbyclient|ERR_BLOCKED_BY_CLIENT/i.test(m)) return 'it points to a private address';
  return 'the page did not load';
}

async function checkPage(
  page: Page,
  url: string,
  isHome: boolean,
  result: BrowserResult,
  scriptBodies: { url: string; text: Promise<string | null> }[],
  opts: { signal: AbortSignal; shotsDir: string; guard: HostGuard; emit: Emit },
) {
  const consoleErrors: string[] = [];
  const failed: { url: string; status: number | string; type: string }[] = [];
  const brokenImages = new Map<string, string>();
  const bigImages = new Map<string, number>();
  const insecure = new Set<string>();
  let privateHit = false;

  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|ERR_BLOCKED_BY_CLIENT|net::ERR_/i.test(t)) return; // covered by SL-013 / SL-003
    consoleErrors.push(t.slice(0, 300));
  });
  page.on('pageerror', (e) => consoleErrors.push(`Uncaught ${e.name}: ${e.message}`.slice(0, 300)));
  page.on('request', (req) => {
    if (page.url().startsWith('https:') && req.url().startsWith('http:')) insecure.add(req.url());
  });
  page.on('requestfailed', (req) => {
    const f = req.failure()?.errorText ?? 'failed';
    if (/ERR_ABORTED|blockedbyclient|BLOCKED_BY_CLIENT/i.test(f)) return;
    if (req.resourceType() === 'image') brokenImages.set(req.url(), `failed to load (${f})`);
    else if (req.resourceType() !== 'document') failed.push({ url: req.url(), status: f, type: req.resourceType() });
  });
  page.on('response', (res: Response) => {
    void (async () => {
      const addr = await res.serverAddr().catch(() => null);
      if (addr && isPrivateAddress(addr.ipAddress)) privateHit = true;
      const type = res.request().resourceType();
      const status = res.status();
      if (status >= 400) {
        if (type === 'image') brokenImages.set(res.url(), `returned HTTP ${status}`);
        else if (type !== 'document') failed.push({ url: res.url(), status, type });
      }
      if (type === 'image' && status < 300) {
        const len = Number(res.headers()['content-length'] ?? 0) || (await res.body().then((b) => b.length).catch(() => 0));
        if (len > 500 * 1024) bigImages.set(res.url(), len);
      }
      if (type === 'script' && status < 300 && scriptBodies.length < 40) {
        scriptBodies.push({ url: res.url(), text: res.text().then((t) => (t.length > 3_000_000 ? t.slice(0, 3_000_000) : t)).catch(() => null) });
      }
    })();
  });

  const started = Date.now();
  let response: Response | null;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  } catch (err) {
    if (isHome) throw new ScanFailure(homeFailureMessage(url, err));
    result.pages.push({ url, title: '', httpStatus: null, loadMs: null });
    result.notes.push(`${pathOf(url)} could not be loaded (${friendlyError(err)}).`);
    return null;
  }
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
  const loadMs = Date.now() - started;
  if (privateHit) {
    result.notes.push(`${pathOf(url)} was skipped because it led to a private network address.`);
    return null;
  }
  const finalUrl = page.url();
  const status = response?.status() ?? null;
  if (status !== null) result.statusByUrl.set(url, status);

  if (isHome) {
    result.origin = new URL(finalUrl).origin;
    result.homeUrl = finalUrl;
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 3000) ?? '').catch(() => '');
    const title = await page.title().catch(() => '');
    if (status !== null && [401, 403, 429, 503].includes(status) && BOT_MARKERS.test(`${title} ${bodyText}`)) {
      result.blockedByBot = true;
      result.pages.push({ url: finalUrl, title, httpStatus: status, loadMs });
      result.notes.push(`${new URL(finalUrl).host} showed a bot check (HTTP ${status}) to our test browser, so only the first page could be looked at. Results are partial.`);
      return null;
    }
    if (status !== null && status >= 400) throw new ScanFailure(`${new URL(finalUrl).host} answered with HTTP ${status}, so there was nothing to test. Check that the address opens in your browser.`);
    if (finalUrl.startsWith('http:')) result.findings.push({ ruleId: 'SL-005', pageUrl: finalUrl, evidence: [`The homepage loaded over plain HTTP: ${finalUrl}`] });
    const headers = (await response?.allHeaders().catch(() => ({}))) as Record<string, string>;
    const csp = headers['content-security-policy'] ?? '';
    const missing: [string, string][] = [];
    if (!csp) missing.push(['Content-Security-Policy', 'No Content-Security-Policy header']);
    if (finalUrl.startsWith('https:') && !headers['strict-transport-security']) missing.push(['Strict-Transport-Security', 'No Strict-Transport-Security (HSTS) header']);
    if ((headers['x-content-type-options'] ?? '').toLowerCase() !== 'nosniff') missing.push(['X-Content-Type-Options', 'No X-Content-Type-Options: nosniff header']);
    if (!headers['referrer-policy']) missing.push(['Referrer-Policy', 'No Referrer-Policy header']);
    if (!headers['x-frame-options'] && !/frame-ancestors/i.test(csp)) missing.push(['Frame protection', 'No X-Frame-Options header and no CSP frame-ancestors rule']);
    for (const [subject, line] of missing) result.findings.push({ ruleId: 'SL-007', pageUrl: finalUrl, subject, evidence: [`${line} on ${finalUrl} (HTTP ${status ?? '?'})`] });
  } else if (new URL(finalUrl).origin !== result.origin) {
    return null; // redirected off-site: not part of this site
  } else if (status !== null && status >= 400) {
    // A missing page is reported by the link checker (SL-001) with the page that links to it.
    result.pages.push({ url: finalUrl, title: await page.title().catch(() => ''), httpStatus: status, loadMs });
    return null;
  }

  // Trigger lazy-loaded images
  await page
    .evaluate(async () => {
      const step = Math.max(400, window.innerHeight);
      for (let y = 0; y < Math.min(document.body.scrollHeight, 15000); y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    })
    .catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => undefined);

  const dom = await page.evaluate(() => {
    const clipHtml = (el: Element, n = 300) => {
      const h = el.outerHTML;
      return h.length > n ? `${h.slice(0, n - 1)}…` : h;
    };
    const meta = (sel: string) => document.querySelector(sel)?.getAttribute('content')?.trim() ?? '';
    const links = [...document.querySelectorAll('a[href]')].slice(0, 400).map((a) => ({ href: (a as HTMLAnchorElement).href, raw: a.getAttribute('href') ?? '', html: clipHtml(a, 200) }));
    const images = [...document.querySelectorAll('img')].slice(0, 300).map((img) => ({ src: img.currentSrc || img.src, complete: img.complete, natural: img.naturalWidth, html: clipHtml(img, 240) }));
    // Placeholder text
    const re = /\b(lorem ipsum|dolor sit amet)\b|\bTODO\b|\bTBD\b|\bplaceholder text\b|\byour (?:text|content) (?:goes )?here\b/i;
    let placeholder: { text: string; html: string } | null = null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n = 0;
    while (walker.nextNode() && n++ < 5000) {
      const t = walker.currentNode.textContent ?? '';
      const m = re.exec(t);
      if (m && walker.currentNode.parentElement && !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(walker.currentNode.parentElement.tagName)) {
        const i = Math.max(0, (m.index ?? 0) - 20);
        placeholder = { text: t.slice(i, i + 90).trim(), html: clipHtml(walker.currentNode.parentElement) };
        break;
      }
    }
    return {
      title: document.title.trim(),
      description: meta('meta[name="description" i]'),
      viewport: meta('meta[name="viewport" i]'),
      ogTitle: meta('meta[property="og:title"]'),
      ogImage: meta('meta[property="og:image"]'),
      links,
      images,
      placeholder,
      inlineScripts: [...document.querySelectorAll('script:not([src])')].map((s) => s.textContent ?? '').join('\n').slice(0, 500_000),
    };
  });

  result.pages.push({ url: finalUrl, title: dom.title, httpStatus: status, loadMs });
  if (dom.inlineScripts) scriptBodies.push({ url: `${finalUrl} (inline script)`, text: Promise.resolve(dom.inlineScripts) });

  const F = (f: RawFinding) => result.findings.push(f);
  if (!dom.title) F({ ruleId: 'SL-010', pageUrl: finalUrl, subject: 'title', evidence: ['The page has no <title>.'] });
  if (!dom.description) F({ ruleId: 'SL-010', pageUrl: finalUrl, subject: 'description', evidence: ['The page has no <meta name="description">.'] });
  if (isHome && (!dom.ogTitle || !dom.ogImage)) F({ ruleId: 'SL-011', pageUrl: finalUrl, evidence: [`Missing ${[!dom.ogTitle && 'og:title', !dom.ogImage && 'og:image'].filter(Boolean).join(' and ')}.`] });
  if (!dom.viewport) F({ ruleId: 'MU-001', pageUrl: finalUrl, evidence: ['No <meta name="viewport"> tag in the page head.'] });
  if (dom.placeholder) F({ ruleId: 'SL-009', pageUrl: finalUrl, evidence: [`Found "${dom.placeholder.text}"`], snippets: [dom.placeholder.html] });
  if (consoleErrors.length) F({ ruleId: 'SL-012', pageUrl: finalUrl, count: consoleErrors.length, evidence: [...new Set(consoleErrors)].slice(0, 5).map((e) => `Console error: ${e}`) });
  for (const f of failed.slice(0, 10)) F({ ruleId: 'SL-013', pageUrl: finalUrl, evidence: [`${f.type} ${f.url} ${typeof f.status === 'number' ? `returned HTTP ${f.status}` : `failed (${f.status})`}`] });
  for (const u of [...insecure].slice(0, 10)) F({ ruleId: 'SL-006', pageUrl: finalUrl, evidence: [`Loads ${u} over plain HTTP on an HTTPS page`] });

  // Broken images (SL-003): network failures plus <img> elements that never rendered
  for (const img of dom.images) {
    if (img.src && !img.src.startsWith('data:') && img.complete && img.natural === 0 && !brokenImages.has(img.src)) brokenImages.set(img.src, 'did not load (the browser could not display it)');
  }
  for (const [src, why] of brokenImages) {
    const html = dom.images.find((i) => i.src === src)?.html;
    F({ ruleId: 'SL-003', pageUrl: finalUrl, evidence: [`${src} ${why}`], ...(html ? { snippets: [html] } : {}) });
  }
  for (const [src, bytes] of bigImages) {
    const html = dom.images.find((i) => i.src === src)?.html;
    F({ ruleId: 'SP-004', pageUrl: finalUrl, evidence: [`${src} is ${(bytes / 1024 / 1024).toFixed(1)} MB (limit 500 KB)`], ...(html ? { snippets: [html] } : {}) });
  }

  // Links for the crawler and link checker
  const sameOrigin: string[] = [];
  for (const l of dom.links) {
    if (!/^https?:/i.test(l.href) || /^(mailto|tel|javascript|sms|data):/i.test(l.raw.trim())) continue;
    let u: URL;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    u.hash = '';
    const href = u.toString();
    result.links.push({ href, sourcePage: finalUrl, html: l.html });
    if (u.origin === result.origin && !SKIP_EXT.test(u.pathname)) sameOrigin.push(href);
  }

  // Accessibility (FR-9)
  let axeCount = 0;
  try {
    const axe = await new AxeBuilder({ page }).analyze();
    for (const v of axe.violations) {
      const sev = AXE_IMPACT[v.impact ?? 'moderate'] ?? 'medium';
      axeCount++;
      const first = v.nodes[0]?.failureSummary?.split('\n').map((s) => s.trim()).filter((s) => s && !/^Fix (any|all)/.test(s))[0];
      F({
        ruleId: `AX-${v.id}`,
        axeHelp: v.help,
        severity: sev,
        pageUrl: finalUrl,
        count: v.nodes.length,
        evidence: [`axe-core rule "${v.id}": ${v.help} (${v.nodes.length} element${v.nodes.length === 1 ? '' : 's'})`, ...(first ? [first] : []), ...v.nodes.slice(0, 3).map((nd) => `Element: ${nd.target.join(' ')}`)],
        snippets: v.nodes.slice(0, 3).map((nd) => nd.html),
      });
    }
  } catch (err) {
    result.notes.push(`Accessibility could not be checked on ${pathOf(finalUrl)} (${err instanceof Error ? err.message.slice(0, 80) : 'error'}).`);
  }

  // Responsive checks (FR-7): overflow at phone and tablet widths, small text and tap targets on phones
  for (const d of DEVICES) {
    await page.setViewportSize({ width: d.width, height: d.height });
    await page.waitForTimeout(250);
    const m = await page.evaluate((vw) => {
      const clipHtml = (el: Element, n = 260) => {
        const h = el.outerHTML;
        return h.length > n ? `${h.slice(0, n - 1)}…` : h;
      };
      const pageWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
      let culprit: { html: string; width: number } | null = null;
      if (pageWidth > vw + 1) {
        for (const el of document.body.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= vw + 1) continue;
          const parent = el.parentElement;
          const pr = parent?.getBoundingClientRect();
          if (parent && parent !== document.body && pr && pr.right > vw + 1) continue;
          if (getComputedStyle(el).position === 'fixed') continue;
          if (!culprit || r.width > culprit.width) culprit = { html: clipHtml(el), width: Math.round(r.width) };
        }
      }
      let small = 0;
      const smallSamples: string[] = [];
      let tiny = 0;
      const tinySamples: string[] = [];
      if (vw < 500) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const seen = new Set<Element>();
        let n = 0;
        while (walker.nextNode() && n++ < 4000) {
          const el = walker.currentNode.parentElement;
          if (!el || seen.has(el) || (walker.currentNode.textContent ?? '').trim().length < 2) continue;
          seen.add(el);
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden') continue;
          if (parseFloat(cs.fontSize) < 12) {
            small++;
            if (smallSamples.length < 3) smallSamples.push(`${clipHtml(el, 160)} (${parseFloat(cs.fontSize)}px)`);
          }
        }
        for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button]')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const cs = getComputedStyle(el);
          if (el.tagName === 'A' && cs.display === 'inline' && (el.parentElement?.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 20) continue;
          if (r.width < 44 || r.height < 44) {
            if (r.width < 24 || r.height < 24 || el.tagName !== 'A') {
              tiny++;
              if (tinySamples.length < 3) tinySamples.push(`${clipHtml(el, 160)} (${Math.round(r.width)}×${Math.round(r.height)}px)`);
            }
          }
        }
      }
      return { pageWidth, culprit, small, smallSamples, tiny, tinySamples };
    }, d.width);

    if (d.device !== 'desktop' && m.pageWidth > d.width + 1) {
      F({
        ruleId: d.device === 'mobile' ? 'MU-002' : 'MU-003',
        pageUrl: finalUrl,
        evidence: [`At ${d.width}px wide the page is ${m.pageWidth}px wide (${m.pageWidth - d.width}px too wide)`, ...(m.culprit ? [`Widest element is ${m.culprit.width}px wide`] : [])],
        ...(m.culprit ? { snippets: [m.culprit.html] } : {}),
      });
    }
    if (d.device === 'mobile' && m.small) F({ ruleId: 'MU-004', pageUrl: finalUrl, count: m.small, evidence: [`${m.small} text element${m.small === 1 ? ' is' : 's are'} smaller than 12px at 375px wide`], snippets: m.smallSamples });
    if (d.device === 'mobile' && m.tiny) F({ ruleId: 'MU-005', pageUrl: finalUrl, count: m.tiny, evidence: [`${m.tiny} tap target${m.tiny === 1 ? ' is' : 's are'} smaller than 44×44px at 375px wide`], snippets: m.tinySamples });

    if (isHome) {
      await mkdir(opts.shotsDir, { recursive: true });
      const file = `${d.device}.jpg`;
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
      await page.screenshot({ path: join(opts.shotsDir, file), type: 'jpeg', quality: 72 }).catch(() => undefined);
      result.screenshots.push({ device: d.device, width: d.width, height: d.height, pageWidth: m.pageWidth, file });
    }
  }

  const issues = result.findings.filter((f) => f.pageUrl === finalUrl).length;
  return { finalUrl, sameOrigin, summary: `${issues} finding${issues === 1 ? '' : 's'}${axeCount ? `, ${axeCount} accessibility rule${axeCount === 1 ? '' : 's'}` : ''} · ${(loadMs / 1000).toFixed(1)} s` };
}

function homeFailureMessage(url: string, err: unknown) {
  const host = new URL(url).host;
  const m = err instanceof Error ? err.message : String(err);
  if (/ERR_NAME_NOT_RESOLVED/.test(m)) return `We couldn't find ${host}. Check the spelling, or make sure the site is published.`;
  if (/Timeout/i.test(m)) return `${host} took more than 20 seconds to load, so we couldn't test it. Check the site opens in your browser, then scan again.`;
  if (/ERR_CERT|SSL/.test(m)) return `${host} has a security certificate problem, so browsers refuse to open it securely. Fix the HTTPS certificate at your host, then scan again.`;
  if (/blockedbyclient|BLOCKED_BY_CLIENT/i.test(m)) return `${host} redirected to a private network address, so we stopped. Use your site's public address.`;
  return `We couldn't reach ${host}. Check the link opens in your browser, then scan again.`;
}

export { clip };
export type { BrowserContext };
