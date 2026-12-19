import type { Category, Severity } from './catalog.js';

/**
 * Scoring (PRD section 9). Weights, penalties and thresholds live here, in one place, and the report's
 * methodology section prints them so every score can be explained. Same findings → same score.
 */
export const SCORING = {
  penalty: { critical: 20, high: 10, medium: 5, low: 2 } as Record<Severity, number>,
  /** Penalty per rule ID is capped, so 50 broken images do not zero a category. */
  perRuleCap: 20,
  badge: { shipIt: 90, almostReady: 70 },
} as const;

export const BADGES = ['ship-it', 'almost-ready', 'needs-fixes'] as const;
export type Badge = (typeof BADGES)[number];
export const BADGE_LABEL: Record<Badge, string> = { 'ship-it': 'Ship it!', 'almost-ready': 'Almost ready', 'needs-fixes': 'Needs fixes' };

export interface ScoredFinding {
  ruleId: string;
  category: Category;
  severity: Severity;
}

export interface Scores {
  overall: number;
  mobile: number;
  /** null when PageSpeed was unavailable */
  speed: number | null;
  accessibility: number;
  securityLinks: number;
}

/** Sub-score for a penalty category: 100 minus capped penalties per rule ID, floor 0. */
export function categoryScore(findings: ScoredFinding[], category: Exclude<Category, 'speed'>): number {
  const byRule = new Map<string, number>();
  for (const f of findings) {
    if (f.category !== category) continue;
    byRule.set(f.ruleId, (byRule.get(f.ruleId) ?? 0) + SCORING.penalty[f.severity]);
  }
  let total = 0;
  for (const p of byRule.values()) total += Math.min(SCORING.perRuleCap, p);
  return Math.max(0, 100 - total);
}

export function computeScores(findings: ScoredFinding[], pageSpeedPerformance: number | null): Scores {
  const mobile = categoryScore(findings, 'mobile');
  const accessibility = categoryScore(findings, 'accessibility');
  const securityLinks = categoryScore(findings, 'securityLinks');
  const speed = pageSpeedPerformance === null ? null : Math.max(0, Math.min(100, Math.round(pageSpeedPerformance)));
  const parts = [mobile, accessibility, securityLinks, ...(speed === null ? [] : [speed])];
  const overall = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  return { overall, mobile, speed, accessibility, securityLinks };
}

export function computeBadge(overall: number, findings: Pick<ScoredFinding, 'severity'>[]): Badge {
  const critical = findings.some((f) => f.severity === 'critical');
  const high = findings.some((f) => f.severity === 'high');
  if (overall >= SCORING.badge.shipIt && !critical && !high) return 'ship-it';
  if (overall >= SCORING.badge.almostReady && !critical) return 'almost-ready';
  return 'needs-fixes';
}

/** Badge colour for any 0–100 score, used by rings and bars. */
export const scoreTone = (score: number): 'ship' | 'almost' | 'fixes' => (score >= 90 ? 'ship' : score >= 70 ? 'almost' : 'fixes');
