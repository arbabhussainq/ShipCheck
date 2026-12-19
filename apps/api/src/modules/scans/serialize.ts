import type { FindingDto, ScanDto, ScanListItem } from '@shipcheck/shared';
import { SEVERITY_RANK } from '@shipcheck/shared';
import { hmac } from '../../core/crypto.js';
import type { FindingDoc, ScanDoc } from './store.js';

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export function toFindingDto(f: FindingDoc): FindingDto {
  return {
    id: String(f._id),
    ruleId: f.ruleId,
    tool: f.tool,
    category: f.category as FindingDto['category'],
    severity: f.severity as FindingDto['severity'],
    severityReason: f.severityReason,
    pageUrl: f.pageUrl,
    count: f.count,
    evidence: f.evidence,
    snippets: f.snippets ?? [],
    text: { en: f.text!.en as FindingDto['text']['en'], ur: (f.text?.ur as FindingDto['text']['ur']) ?? null },
    textSource: (f.textSource as FindingDto['textSource']) ?? 'template',
    fixPrompt: f.fixPrompt,
    difficulty: (f.difficulty as FindingDto['difficulty']) ?? 'medium',
  };
}

export const sortFindings = (a: FindingDto, b: FindingDto) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.count - a.count || a.ruleId.localeCompare(b.ruleId);

/** Screenshot links are signed and short-lived, so an <img> can load them without the access token. */
export function signShot(secret: string, scanId: string, file: string, now: Date) {
  const exp = Math.floor(now.getTime() / 1000) + 3600;
  return `/api/v1/scans/${scanId}/screenshots/${file}?exp=${exp}&sig=${hmac(secret, `shot:${scanId}/${file}:${exp}`).slice(0, 32)}`;
}
export function checkShot(secret: string, scanId: string, file: string, exp: string, sig: string, now: Date) {
  return Number(exp) > now.getTime() / 1000 && hmac(secret, `shot:${scanId}/${file}:${exp}`).slice(0, 32) === sig;
}

export function toScanDto(s: ScanDoc, findings: FindingDoc[], shot: (file: string) => string): ScanDto {
  const dtos = findings.map(toFindingDto).sort(sortFindings);
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of dtos) counts[f.severity]++;
  return {
    id: String(s._id),
    url: s.url,
    host: s.host,
    status: s.status as ScanDto['status'],
    language: (s.language as ScanDto['language']) ?? 'en',
    createdAt: iso(s.createdAt)!,
    startedAt: iso(s.startedAt),
    finishedAt: iso(s.finishedAt),
    previousScanId: s.previousScanId ? String(s.previousScanId) : null,
    scores: s.scores ? { overall: s.scores.overall!, mobile: s.scores.mobile!, speed: s.scores.speed ?? null, accessibility: s.scores.accessibility!, securityLinks: s.scores.securityLinks! } : null,
    badge: (s.badge as ScanDto['badge']) ?? null,
    pages: (s.pages ?? []).map((p) => ({ url: p.url!, title: p.title ?? '', httpStatus: p.httpStatus ?? null })),
    screenshots: (s.screenshots ?? []).map((x) => ({ device: x.device as 'mobile', width: x.width!, height: x.height!, pageWidth: x.pageWidth!, file: shot(x.file!) })),
    pageSpeed: {
      available: !!s.pageSpeed?.available,
      performance: s.pageSpeed?.performance ?? null,
      lcpMs: s.pageSpeed?.lcpMs ?? null,
      cls: s.pageSpeed?.cls ?? null,
      tbtMs: s.pageSpeed?.tbtMs ?? null,
      note: s.pageSpeed?.note ?? null,
    },
    notes: s.notes ?? [],
    error: s.error ?? null,
    events: (s.events ?? []).map((e) => ({ type: e.type as ScanDto['events'][number]['type'], at: iso(e.at)!, message: e.message ?? '', ...(e.detail ? { detail: e.detail } : {}), progress: e.progress ?? 0 })),
    findings: dtos,
    counts,
  };
}

export function toListItem(s: ScanDoc, issueCount: number): ScanListItem {
  return {
    id: String(s._id),
    url: s.url,
    host: s.host,
    status: s.status as ScanListItem['status'],
    createdAt: iso(s.createdAt)!,
    scores: s.scores ? { overall: s.scores.overall!, mobile: s.scores.mobile!, speed: s.scores.speed ?? null, accessibility: s.scores.accessibility!, securityLinks: s.scores.securityLinks! } : null,
    badge: (s.badge as ScanListItem['badge']) ?? null,
    previousScanId: s.previousScanId ? String(s.previousScanId) : null,
    issueCount,
  };
}
