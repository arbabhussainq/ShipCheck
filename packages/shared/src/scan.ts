import { z } from 'zod';
import { LANGUAGES } from './auth.js';
import type { Category, Difficulty, Severity } from './catalog.js';
import type { Badge, Scores } from './scoring.js';

/** Scan contracts (PRD sections 13 and 14). */

export const createScanSchema = z.strictObject({
  url: z.string().trim().min(1, 'Paste the link to your website.').max(2048),
  ownershipConfirmed: z.literal(true, { message: 'Tick the box to confirm you own this site or have permission to test it.' }),
  language: z.enum(LANGUAGES).optional(),
});
export type CreateScanInput = z.input<typeof createScanSchema>;

export type ScanStatus = 'queued' | 'running' | 'complete' | 'failed';

export interface AiText {
  title: string;
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
}

export interface FindingDto {
  id: string;
  ruleId: string;
  tool: string;
  category: Category;
  severity: Severity;
  severityReason: string;
  pageUrl: string;
  count: number;
  /** Plain evidence lines: status codes, messages, measured values */
  evidence: string[];
  /** Up to 3 short HTML snippets */
  snippets: string[];
  text: { en: AiText; ur: AiText | null };
  textSource: 'ai' | 'template';
  fixPrompt: string;
  difficulty: Difficulty;
}

export interface PageDto {
  url: string;
  title: string;
  httpStatus: number | null;
}

export interface ScreenshotDto {
  device: 'mobile' | 'tablet' | 'desktop';
  width: number;
  height: number;
  /** Measured document width at this viewport */
  pageWidth: number;
  file: string;
}

export interface ScanEvent {
  type: 'scan.queued' | 'scan.started' | 'crawl.progress' | 'page.done' | 'check.done' | 'ai.started' | 'scan.complete' | 'scan.failed';
  at: string;
  message: string;
  detail?: string;
  /** 0 to 100 */
  progress: number;
}

export interface ScanDto {
  id: string;
  url: string;
  host: string;
  status: ScanStatus;
  language: (typeof LANGUAGES)[number];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  previousScanId: string | null;
  scores: Scores | null;
  badge: Badge | null;
  pages: PageDto[];
  screenshots: ScreenshotDto[];
  pageSpeed: { available: boolean; performance: number | null; lcpMs: number | null; cls: number | null; tbtMs: number | null; note: string | null };
  /** Honest notes about anything that could not be tested (partial reports, FR-23) */
  notes: string[];
  error: string | null;
  events: ScanEvent[];
  findings: FindingDto[];
  counts: { critical: number; high: number; medium: number; low: number };
}

export interface ScanListItem {
  id: string;
  url: string;
  host: string;
  status: ScanStatus;
  createdAt: string;
  scores: Scores | null;
  badge: Badge | null;
  previousScanId: string | null;
  issueCount: number;
}

export interface CompareDto {
  before: { id: string; createdAt: string; scores: Scores | null; badge: Badge | null };
  after: { id: string; createdAt: string; scores: Scores | null; badge: Badge | null };
  fixed: FindingDto[];
  remaining: FindingDto[];
  added: FindingDto[];
}

/** Ranking for "Fix these 5 first": severity, then count. */
export function topFixes<T extends Pick<FindingDto, 'severity' | 'count'>>(findings: T[], n = 5): T[] {
  const rank = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  return [...findings].sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count).slice(0, n);
}

/** Identity of an issue across scans (for re-test compare): same rule on the same page path. */
export function issueKey(f: Pick<FindingDto, 'ruleId' | 'pageUrl'>): string {
  try {
    const u = new URL(f.pageUrl);
    return `${f.ruleId}|${u.pathname.replace(/\/+$/, '') || '/'}`;
  } catch {
    return `${f.ruleId}|${f.pageUrl}`;
  }
}
