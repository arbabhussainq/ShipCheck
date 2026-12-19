import { metricSeverity } from '@shipcheck/shared';
import type { RawFinding } from './normalize.js';

/**
 * Speed (FR-8): PageSpeed Insights, mobile, homepage only. The Speed sub-score is the performance score;
 * metric and opportunity findings are shown for explanation but never double-counted. If the API is
 * unavailable, Speed is reported as unavailable rather than failing the scan.
 */

export interface PageSpeedResult {
  available: boolean;
  performance: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  note: string | null;
  findings: RawFinding[];
}

const unavailable = (note: string): PageSpeedResult => ({ available: false, performance: null, lcpMs: null, cls: null, tbtMs: null, note, findings: [] });

type Audit = { id: string; title: string; score: number | null; numericValue?: number; displayValue?: string; details?: { type?: string; overallSavingsMs?: number } };

export async function runPageSpeed(url: string, apiKey: string, signal: AbortSignal, timeoutMs = 75_000): Promise<PageSpeedResult> {
  const q = new URLSearchParams({ url, strategy: 'mobile', category: 'performance' });
  if (apiKey) q.set('key', apiKey);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal.addEventListener('abort', onAbort);
  try {
    const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: ctrl.signal });
    if (res.status === 429) return unavailable('PageSpeed Insights is over its daily limit right now, so Speed could not be measured. Add a PAGESPEED_API_KEY for a higher limit.');
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return unavailable(`PageSpeed Insights could not test this page${body?.error?.message ? ` (${body.error.message.slice(0, 160)})` : ''}, so Speed is shown as unavailable.`);
    }
    const data = (await res.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } }; audits?: Record<string, Audit> } };
    const lh = data.lighthouseResult;
    const perf = lh?.categories?.performance?.score;
    if (typeof perf !== 'number') return unavailable('PageSpeed Insights returned no performance score, so Speed is shown as unavailable.');
    const audits = lh?.audits ?? {};
    const lcp = audits['largest-contentful-paint']?.numericValue ?? null;
    const cls = audits['cumulative-layout-shift']?.numericValue ?? null;
    const tbt = audits['total-blocking-time']?.numericValue ?? null;
    const findings: RawFinding[] = [];
    const metric = (ruleId: 'SP-001' | 'SP-002' | 'SP-003', value: number | null, label: string, shown: string) => {
      if (value === null) return;
      const sev = metricSeverity(ruleId, value);
      if (sev) findings.push({ ruleId, pageUrl: url, severity: sev, evidence: [`PageSpeed Insights (mobile) measured ${label}: ${shown}`] });
    };
    metric('SP-001', lcp, 'Largest Contentful Paint', lcp === null ? '' : `${(lcp / 1000).toFixed(1)} s (good is under 2.5 s)`);
    metric('SP-002', cls, 'Cumulative Layout Shift', cls === null ? '' : `${cls.toFixed(2)} (good is under 0.1)`);
    metric('SP-003', tbt, 'Total Blocking Time', tbt === null ? '' : `${Math.round(tbt)} ms (good is under 200 ms)`);
    const opportunities = Object.values(audits)
      .filter((a) => a.details?.type === 'opportunity' && typeof a.score === 'number' && a.score < 0.9 && (a.details.overallSavingsMs ?? 0) >= 100)
      .sort((a, b) => (b.details?.overallSavingsMs ?? 0) - (a.details?.overallSavingsMs ?? 0))
      .slice(0, 5);
    for (const o of opportunities) {
      findings.push({ ruleId: 'SP-005', pageUrl: url, subject: o.id, evidence: [`PageSpeed Insights: ${o.title}${o.displayValue ? ` (${o.displayValue})` : ''}`, `Estimated saving: ${Math.round(o.details?.overallSavingsMs ?? 0)} ms`] });
    }
    return { available: true, performance: Math.round(perf * 100), lcpMs: lcp, cls, tbtMs: tbt, note: null, findings };
  } catch (err) {
    if (signal.aborted) return unavailable('The scan reached its time limit before PageSpeed Insights finished, so Speed is shown as unavailable.');
    return unavailable(`PageSpeed Insights did not answer in time${err instanceof Error && err.name !== 'AbortError' ? ` (${err.message})` : ''}, so Speed is shown as unavailable.`);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
