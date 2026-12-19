import { describe, expect, it } from 'vitest';
import { computeBadge, computeScores } from './scoring.js';
import { isPrivateAddress, normalizeUrl, pageKey } from './url.js';
import { registerSchema } from './auth.js';
import { topFixes, issueKey } from './scan.js';

describe('scoring (PRD 9)', () => {
  it('matches the worked example', () => {
    const f = [
      { ruleId: 'MU-002', category: 'mobile', severity: 'high' },
      { ruleId: 'MU-005', category: 'mobile', severity: 'low' },
      { ruleId: 'AX-image-alt', category: 'accessibility', severity: 'medium' },
      { ruleId: 'AX-label', category: 'accessibility', severity: 'medium' },
      { ruleId: 'SL-001', category: 'securityLinks', severity: 'high' },
      { ruleId: 'SL-003', category: 'securityLinks', severity: 'medium' },
      { ruleId: 'SL-009', category: 'securityLinks', severity: 'medium' },
      { ruleId: 'SL-010', category: 'securityLinks', severity: 'medium' },
    ] as const;
    const s = computeScores([...f], 62);
    expect(s).toEqual({ overall: 79, mobile: 88, speed: 62, accessibility: 90, securityLinks: 75 });
    expect(computeBadge(s.overall, [...f])).toBe('almost-ready'); // 79, highs but no critical
    expect(computeBadge(s.overall, [...f, { severity: 'critical' }])).toBe('needs-fixes');
  });
  it('caps the penalty per rule at 20', () => {
    const many = Array.from({ length: 50 }, () => ({ ruleId: 'SL-003', category: 'securityLinks' as const, severity: 'medium' as const }));
    expect(computeScores(many, 100).securityLinks).toBe(80);
  });
  it('ignores speed findings in penalty categories and averages without speed when unavailable', () => {
    const s = computeScores([{ ruleId: 'SP-004', category: 'speed', severity: 'medium' }], null);
    expect(s).toEqual({ overall: 100, mobile: 100, speed: null, accessibility: 100, securityLinks: 100 });
  });
  it('applies badge thresholds', () => {
    expect(computeBadge(95, [{ severity: 'medium' }])).toBe('ship-it');
    expect(computeBadge(95, [{ severity: 'high' }])).toBe('almost-ready');
    expect(computeBadge(85, [{ severity: 'critical' }])).toBe('needs-fixes');
    expect(computeBadge(69, [])).toBe('needs-fixes');
  });
});

describe('URL intake (FR-1, FR-2)', () => {
  it('normalizes', () => {
    expect(normalizeUrl('BrokenBites.com/menu#top')).toEqual({ ok: true, url: 'https://brokenbites.com/menu', host: 'brokenbites.com' });
  });
  it.each(['localhost', 'http://10.0.0.5', 'http://172.20.1.1', 'http://192.168.1.1', 'http://169.254.169.254/latest', 'http://127.0.0.1', 'ftp://example.com', 'https://example.com:8080', 'http://[::1]/'])('rejects %s', (u) => {
    expect(normalizeUrl(u).ok).toBe(false);
  });
  it('knows private ranges', () => {
    expect(isPrivateAddress('172.15.0.1')).toBe(false);
    expect(isPrivateAddress('172.31.0.1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('::ffff:10.0.0.1')).toBe(true);
  });
  it('de-duplicates page keys', () => {
    expect(pageKey('https://A.com/menu/')).toBe(pageKey('https://a.com/menu#x'));
    expect(pageKey('https://a.com/index.html')).toBe('https://a.com/');
  });
});

describe('accounts', () => {
  it('rejects weak passwords', () => {
    expect(registerSchema.safeParse({ name: 'Ali', email: 'a@b.co', password: 'password' }).success).toBe(false);
    expect(registerSchema.safeParse({ name: 'Ali', email: 'a@b.co', password: 'abcdefgh' }).success).toBe(false);
    expect(registerSchema.safeParse({ name: 'Ali', email: 'A@B.co', password: 'menu-day-7' }).success).toBe(true);
  });
});

describe('ranking and compare', () => {
  it('ranks by severity then count', () => {
    const r = topFixes([{ severity: 'low', count: 9 }, { severity: 'high', count: 1 }, { severity: 'high', count: 4 }], 2);
    expect(r).toEqual([{ severity: 'high', count: 4 }, { severity: 'high', count: 1 }]);
  });
  it('keys issues by rule and path', () => {
    expect(issueKey({ ruleId: 'SL-001', pageUrl: 'https://a.com/menu/' })).toBe('SL-001|/menu');
  });
});
