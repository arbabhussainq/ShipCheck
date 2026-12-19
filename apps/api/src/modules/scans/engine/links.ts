import { safeFetch, type HostGuard } from './ssrf.js';
import type { RawFinding } from './normalize.js';

/**
 * Link checker (FR-4): up to 50 internal and 20 external links, HEAD falling back to GET, 5 at a time.
 * Records the status and redirect chain; every 4xx/5xx appears with its source page.
 */

export interface FoundLink {
  href: string;
  sourcePage: string;
  html: string;
}

export interface LinkResult {
  findings: RawFinding[];
  checked: number;
  internal: number;
  external: number;
}

async function check(url: string, guard: HostGuard, signal: AbortSignal) {
  try {
    let res = await safeFetch(url, guard, { method: 'HEAD', timeoutMs: 8000, signal });
    if ([403, 405, 501].includes(res.status) || res.status >= 500) res = await safeFetch(url, guard, { method: 'GET', timeoutMs: 10_000, signal });
    return { status: res.status, redirects: res.redirects, error: null as string | null };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === 'AbortError' ? 'timed out' : err.message) : 'failed';
    return { status: null, redirects: [] as string[], error: msg };
  }
}

export async function checkLinks(links: FoundLink[], origin: string, knownStatus: Map<string, number>, guard: HostGuard, signal: AbortSignal): Promise<LinkResult> {
  const unique = new Map<string, FoundLink>();
  for (const l of links) if (!unique.has(l.href)) unique.set(l.href, l);
  const all = [...unique.values()];
  const internal = all.filter((l) => new URL(l.href).origin === origin).slice(0, 50);
  const external = all.filter((l) => new URL(l.href).origin !== origin).slice(0, 20);
  const queue = [...internal.map((l) => ({ l, internal: true })), ...external.map((l) => ({ l, internal: false }))];
  const findings: RawFinding[] = [];

  async function worker() {
    for (;;) {
      if (signal.aborted) return;
      const next = queue.shift();
      if (!next) return;
      const { l } = next;
      const known = knownStatus.get(l.href);
      const r = known !== undefined ? { status: known, redirects: [] as string[], error: null } : await check(l.href, guard, signal);
      if (r.status !== null && r.status >= 400) {
        findings.push({
          ruleId: next.internal ? 'SL-001' : 'SL-002',
          pageUrl: l.sourcePage,
          evidence: [`${l.href} returned HTTP ${r.status}`],
          snippets: [l.html],
        });
      } else if (r.status === null && !next.internal && r.error && !/Blocked/.test(r.error)) {
        // Unreachable external sites are reported; unreachable internal pages surface through the crawl.
        findings.push({ ruleId: 'SL-002', pageUrl: l.sourcePage, evidence: [`${l.href} could not be reached (${r.error})`], snippets: [l.html] });
      }
      if (r.redirects.length > 2) {
        findings.push({ ruleId: 'SL-004', pageUrl: l.sourcePage, evidence: [`${l.href} redirects ${r.redirects.length} times: ${[l.href, ...r.redirects].join(' → ')}`], snippets: [l.html] });
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  return { findings, checked: internal.length + external.length, internal: internal.length, external: external.length };
}
