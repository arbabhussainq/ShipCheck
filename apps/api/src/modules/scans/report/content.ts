import { createRequire } from 'node:module';
import { BADGE_LABEL, CATEGORIES, CATEGORY_LABEL, SCORING, topFixes, type AiText, type FindingDto, type ScanDto } from '@shipcheck/shared';

/** Report content shared by the PDF and Word versions, so both always say the same thing (PRD section 11). */

const require = createRequire(import.meta.url);
const version = (pkg: string) => {
  try {
    return (require(`${pkg}/package.json`) as { version: string }).version;
  } catch {
    return 'unknown';
  }
};
export const TOOL_VERSIONS = () => [
  { name: 'Playwright with Chromium', version: version('playwright') },
  { name: 'axe-core', version: version('axe-core') },
  { name: 'Google PageSpeed Insights (Lighthouse, mobile)', version: 'API v5' },
];

export const textFor = (f: FindingDto, lang: 'en' | 'ur'): { t: AiText; rtl: boolean } => (lang === 'ur' && f.text.ur ? { t: f.text.ur, rtl: true } : { t: f.text.en, rtl: false });

export const dateLabel = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }) + ' (PKT)';

/** A deterministic 3 to 5 sentence summary built from the stored results (no AI, so it can't drift). */
export function executiveSummary(s: ScanDto): string[] {
  const sc = s.scores!;
  const out: string[] = [];
  out.push(`ShipCheck tested ${s.host} on ${s.pages.length} page${s.pages.length === 1 ? '' : 's'} and scored it ${sc.overall} out of 100, which means ${BADGE_LABEL[s.badge!]}.`);
  const total = s.findings.length;
  const serious = s.counts.critical + s.counts.high;
  out.push(total === 0 ? 'No issues were found on the pages tested.' : `We found ${total} issue${total === 1 ? '' : 's'}${serious ? `, ${serious} of them critical or high severity` : ', none of them critical or high severity'}.`);
  const subs = CATEGORIES.map((c) => ({ c, v: sc[c] })).filter((x): x is { c: (typeof CATEGORIES)[number]; v: number } => x.v !== null);
  const best = [...subs].sort((a, b) => b.v - a.v)[0];
  const worst = [...subs].sort((a, b) => a.v - b.v)[0];
  if (best && worst && best.c !== worst.c) out.push(`The strongest area is ${CATEGORY_LABEL[best.c]} (${best.v}) and the weakest is ${CATEGORY_LABEL[worst.c]} (${worst.v}).`);
  const top = topFixes(s.findings, 1)[0];
  if (top) out.push(`The most important fix is: ${top.text.en.title.replace(/\.$/, '')}.`);
  if (!s.pageSpeed.available) out.push('Speed could not be measured this time, so the overall score is the average of the other three areas.');
  else if (s.notes.length) out.push('Some parts could not be fully tested; see the limitations section.');
  return out.slice(0, 5);
}

export function methodology(s: ScanDto): string[] {
  const p = SCORING.penalty;
  return [
    `Mobile UX, Accessibility, and Security and links each start at 100. Every issue subtracts points by severity: critical ${p.critical}, high ${p.high}, medium ${p.medium}, low ${p.low}. The total taken off for any one rule is capped at ${SCORING.perRuleCap}, and no score goes below 0.`,
    'Speed is the PageSpeed Insights mobile performance score for the homepage. Speed issues are listed for explanation but do not take points off a second time.',
    `The overall score is the rounded average of the ${s.pageSpeed.available ? 'four' : 'three available'} area scores.`,
    `Ship it! needs ${SCORING.badge.shipIt} or more and no critical or high issues. Almost ready needs ${SCORING.badge.almostReady} or more and no critical issues. Anything else is Needs fixes.`,
    'Severity always comes from the ShipCheck issue catalog or the testing tool, never from the AI. The AI only writes the plain-language explanations.',
  ];
}

export const LIMITATIONS = [
  'Checks are passive: no forms were submitted, nothing behind a login was tested, and no attacks were attempted.',
  'At most 10 pages were crawled, starting from the homepage and following links up to two clicks deep.',
  'Only Chromium was used; Firefox and Safari were not tested.',
  'Results are indicative. They are not a certification of accessibility (WCAG), security or legal compliance.',
  'The key check looks for a few well-known key formats only; a clean result does not prove no secrets are exposed.',
];

export const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
export const SEVERITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' } as const;
