import { axeRule, CATALOG, metricSeverity, severityReason, type CatalogRule, type Severity } from '@shipcheck/shared';

/** A raw finding from one tool, before grouping (FR-12). Evidence is mandatory. */
export interface RawFinding {
  ruleId: string;
  pageUrl: string;
  /** Distinguishes findings of one rule on one page that must not merge (e.g. each missing header). */
  subject?: string;
  evidence: string[];
  snippets?: string[];
  count?: number;
  /** Required for rules whose severity is decided per finding */
  severity?: Severity;
  /** axe only: the rule's help text */
  axeHelp?: string;
}

export interface GroupedFinding {
  rule: CatalogRule;
  ruleId: string;
  category: CatalogRule['category'];
  severity: Severity;
  severityReason: string;
  pageUrl: string;
  subject: string;
  count: number;
  evidence: string[];
  snippets: string[];
}

const MAX_EVIDENCE = 8;
const MAX_SNIPPETS = 3;
const MAX_SNIPPET_CHARS = 400;

export const clip = (s: string, n = MAX_SNIPPET_CHARS) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Groups raw findings by rule, page and subject. A finding without evidence is rejected, never guessed. */
export function groupFindings(raw: RawFinding[]): { grouped: GroupedFinding[]; rejected: number } {
  const map = new Map<string, GroupedFinding>();
  let rejected = 0;
  for (const f of raw) {
    const evidence = f.evidence.map((e) => e.trim()).filter(Boolean);
    if (!evidence.length) {
      rejected++;
      continue;
    }
    const rule = f.ruleId.startsWith('AX-') ? axeRule(f.ruleId.slice(3), f.axeHelp ?? f.ruleId.slice(3), f.severity ?? 'medium') : CATALOG[f.ruleId];
    if (!rule) {
      rejected++;
      continue;
    }
    const severity = rule.severity ?? f.severity;
    if (!severity) {
      rejected++;
      continue;
    }
    const key = `${f.ruleId}|${f.pageUrl}|${f.subject ?? ''}`;
    const g = map.get(key);
    if (g) {
      g.count += f.count ?? 1;
      for (const e of evidence) if (!g.evidence.includes(e) && g.evidence.length < MAX_EVIDENCE) g.evidence.push(e);
      for (const s of f.snippets ?? []) if (!g.snippets.includes(clip(s)) && g.snippets.length < MAX_SNIPPETS) g.snippets.push(clip(s));
      continue;
    }
    map.set(key, {
      rule,
      ruleId: f.ruleId,
      category: rule.category,
      severity,
      severityReason: severityReason(severity, rule.because),
      pageUrl: f.pageUrl,
      subject: f.subject ?? '',
      count: f.count ?? 1,
      evidence: evidence.slice(0, MAX_EVIDENCE),
      snippets: (f.snippets ?? []).slice(0, MAX_SNIPPETS).map((s) => clip(s)),
    });
  }
  return { grouped: [...map.values()], rejected };
}

export { metricSeverity };

/** The fix prompt comes from a fixed template so the snippet is always included (PRD section 10). */
export function fixPrompt(p: { siteUrl: string; pageUrl: string; title: string; evidence: string[]; snippets: string[]; fixHint: string }) {
  const snippet = p.snippets.length ? p.snippets.map((s) => `\n\n\`\`\`html\n${s}\n\`\`\``).join('') + '\n\n' : ' (no code snippet was captured for this issue) ';
  return `I have a website at ${p.siteUrl}. On the page ${p.pageUrl}, ShipCheck found this problem: ${p.title.replace(/[.!?]+$/, '')}. Evidence: ${p.evidence.map((e) => e.replace(/[.;\s]+$/, '')).join('; ')}. The affected code is:${snippet}${p.fixHint} Please fix it with minimal changes, show me exactly what you changed, and do not alter anything else. If you need to know my framework, ask me first.`;
}
