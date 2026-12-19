import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BADGE_LABEL, CATEGORIES, CATEGORY_LABEL, scoreTone, topFixes, type FindingDto, type ScanDto } from '@shipcheck/shared';
import type { Ctx } from '../../../core/context.js';
import { escapeHtml as e } from '../../../integrations/email-layout.js';
import { getBrowser } from '../engine/browser.js';
import { dateLabel, DIFFICULTY_LABEL, executiveSummary, LIMITATIONS, methodology, SEVERITY_LABEL, textFor, TOOL_VERSIONS } from './content.js';

/** PDF report: an HTML template in the Sunny pop style, rendered to PDF with Playwright (PRD section 11). */

const TONE = { ship: '#109C62', almost: '#F2B300', fixes: '#F2554A' };
const STICKER = { 'ship-it': '#3DDC97', 'almost-ready': '#FFD23F', 'needs-fixes': '#FF6B5E' } as const;
const SEV = { critical: '#C92D2D', high: '#B4470C', medium: '#8A5A00', low: '#4A5272' };

function ring(score: number | null, size: number) {
  const r = 50;
  const c = 2 * Math.PI * r;
  const dash = score === null ? 0 : (c * score) / 100;
  const color = score === null ? '#C7CCE0' : TONE[scoreTone(score)];
  return `<svg width="${size}" height="${size}" viewBox="0 0 120 120"><circle cx="60" cy="60" r="${r}" fill="none" stroke="#EEF1FA" stroke-width="15"/><circle cx="60" cy="60" r="${r}" fill="none" stroke="${color}" stroke-width="15" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} 400" transform="rotate(-90 60 60)"/><text x="60" y="60" text-anchor="middle" dominant-baseline="central" font-family="Gabarito" font-weight="800" font-size="${score === null ? 22 : 40}" fill="#141A2E">${score ?? 'n/a'}</text></svg>`;
}

function issue(f: FindingDto, lang: 'en' | 'ur') {
  const { t, rtl } = textFor(f, lang);
  const dir = rtl ? ' dir="rtl" lang="ur" class="ur"' : '';
  return `<article class="issue">
  <div class="head"><span class="sev" style="color:${SEV[f.severity]}">● ${SEVERITY_LABEL[f.severity]}</span><span class="rule">${e(f.ruleId)}</span><span class="tool">${e(f.tool)}</span>${f.count > 1 ? `<span class="tool">${f.count}×</span>` : ''}</div>
  <h3${dir}>${e(t.title)}</h3>
  <p class="page">${e(f.pageUrl)}</p>
  <p class="just">${e(f.severityReason)}</p>
  <dl>
    <dt>What's wrong</dt><dd${dir}>${e(t.whatIsWrong)}</dd>
    <dt>Why it matters</dt><dd${dir}>${e(t.whyItMatters)}</dd>
    <dt>Evidence</dt><dd><ul>${f.evidence.map((x) => `<li>${e(x)}</li>`).join('')}</ul>${f.snippets.map((s) => `<pre>${e(s)}</pre>`).join('')}</dd>
    <dt>How to fix</dt><dd${dir}>${e(t.howToFix)}</dd>
    <dt>Difficulty</dt><dd>${DIFFICULTY_LABEL[f.difficulty]}</dd>
    <dt>Fix prompt</dt><dd><pre class="prompt">${e(f.fixPrompt)}</pre></dd>
  </dl>
</article>`;
}

export async function reportHtml(s: ScanDto, lang: 'en' | 'ur', shotsDir: string) {
  const sc = s.scores!;
  const shots = await Promise.all(
    s.screenshots.map(async (x) => {
      const data = await readFile(join(shotsDir, `${x.device}.jpg`)).catch(() => null);
      return data ? { ...x, src: `data:image/jpeg;base64,${data.toString('base64')}` } : null;
    }),
  );
  const byCat = CATEGORIES.map((c) => ({ c, items: s.findings.filter((f) => f.category === c) })).filter((g) => g.items.length);
  const tops = topFixes(s.findings, 5);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ShipCheck report: ${e(s.host)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gabarito:wght@800&family=Figtree:wght@400;600;700&family=DM+Mono:wght@400&family=Noto+Nastaliq+Urdu:wght@400&display=block">
<style>
@page { size: A4; margin: 16mm 14mm 18mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Figtree, 'Segoe UI', sans-serif; font-size: 10.5pt; line-height: 1.5; color: #141A2E; }
h1, h2, h3, .display { font-family: Gabarito, Figtree, sans-serif; font-weight: 800; letter-spacing: -0.01em; }
h2 { font-size: 20pt; margin: 0 0 10pt; page-break-after: avoid; }
h3 { font-size: 13pt; margin: 4pt 0 2pt; }
section { margin-bottom: 18pt; }
.break { page-break-before: always; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: space-between; }
.brand { display: flex; align-items: center; gap: 8pt; font-family: Gabarito; font-weight: 800; font-size: 16pt; }
.tile { width: 22pt; height: 22pt; border-radius: 7pt; background: #2F5BFF; color: #fff; display: grid; place-items: center; font-size: 13pt; }
.cover h1 { font-size: 44pt; line-height: 1; margin: 0 0 8pt; word-break: break-word; }
.cover .meta { color: #4A5272; font-size: 12pt; }
.hero { display: flex; align-items: center; gap: 24pt; }
.sticker { display: inline-block; font-family: Gabarito; font-weight: 800; font-size: 13pt; padding: 6pt 14pt; border-radius: 999px; color: #141A2E; }
.blob { position: relative; height: 120pt; }
.blob span { position: absolute; border-radius: 999px; }
.subs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8pt; }
.sub { border: 1px solid #E2E6F3; border-radius: 12pt; padding: 10pt; }
.sub .n { font-family: Gabarito; font-weight: 800; font-size: 22pt; }
.sub .l { color: #4A5272; font-size: 9.5pt; }
.bar { height: 6pt; border-radius: 6pt; background: #EEF1FA; overflow: hidden; margin-top: 6pt; }
.bar i { display: block; height: 100%; }
.issue { border: 1px solid #E2E6F3; border-radius: 12pt; padding: 12pt 14pt; margin-bottom: 10pt; page-break-inside: avoid; }
.issue .head { display: flex; gap: 8pt; align-items: center; font-size: 9pt; }
.sev { font-weight: 700; }
.rule, .tool { font-family: 'DM Mono', monospace; color: #4A5272; }
.page { font-family: 'DM Mono', monospace; font-size: 8.5pt; color: #4A5272; margin: 0 0 4pt; word-break: break-all; }
.just { font-size: 9.5pt; color: #4A5272; margin: 0 0 6pt; font-style: italic; }
dl { margin: 0; display: grid; grid-template-columns: 78pt 1fr; gap: 4pt 10pt; }
dt { font-weight: 700; font-size: 9pt; color: #4A5272; }
dd { margin: 0; }
dd ul { margin: 0; padding-left: 12pt; }
pre { font-family: 'DM Mono', monospace; font-size: 8pt; background: #EEF1FA; border-radius: 6pt; padding: 6pt 8pt; white-space: pre-wrap; word-break: break-word; margin: 4pt 0 0; direction: ltr; text-align: left; }
pre.prompt { background: #F5F7FC; border: 1px dashed #C7CCE0; }
.ur { font-family: Figtree, 'Noto Nastaliq Urdu', serif; font-size: 1.1em; line-height: 2.3; word-spacing: 0.06em; text-align: right; }
ol.top li { margin-bottom: 6pt; }
.muted { color: #4A5272; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; }
td, th { text-align: left; padding: 4pt 6pt; border-bottom: 1px solid #E2E6F3; vertical-align: top; }
.shots { display: flex; gap: 10pt; align-items: flex-start; }
.shots figure { margin: 0; flex: 1; }
.shots img { width: 100%; border-radius: 8pt; border: 1px solid #E2E6F3; }
figcaption { font-size: 8.5pt; color: #4A5272; margin-top: 3pt; }
.celebrate { background: #EFFBF5; border-radius: 12pt; padding: 14pt; }
</style></head><body>

<section class="cover">
  <div class="brand"><span class="tile">✓</span>ShipCheck</div>
  <div>
    <p class="meta">Website health report</p>
    <h1>${e(s.host)}</h1>
    <p class="meta">${e(s.url)}<br>Scanned ${e(dateLabel(s.createdAt))}</p>
  </div>
  <div class="hero">${ring(sc.overall, 170)}<div><span class="sticker" style="background:${STICKER[s.badge!]}">${BADGE_LABEL[s.badge!]}</span><p class="meta" style="margin-top:10pt">${s.findings.length} issue${s.findings.length === 1 ? '' : 's'} · ${s.counts.critical} critical · ${s.counts.high} high · ${s.counts.medium} medium · ${s.counts.low} low</p></div></div>
  <div class="blob"><span style="left:0;top:40pt;width:160pt;height:40pt;background:#FFD23F"></span><span style="left:150pt;top:10pt;width:60pt;height:60pt;background:#2F5BFF"></span><span style="left:220pt;top:60pt;width:140pt;height:36pt;background:#FF7A90;transform:rotate(-6deg)"></span><span style="left:380pt;top:30pt;width:20pt;height:20pt;background:#3DDC97"></span></div>
</section>

<section class="break">
  <h2>Summary</h2>
  ${executiveSummary(s).map((x) => `<p>${e(x)}</p>`).join('')}
</section>

<section>
  <h2>Score breakdown</h2>
  <div class="subs">${CATEGORIES.map((c) => {
    const v = sc[c];
    return `<div class="sub"><div class="l">${CATEGORY_LABEL[c]}</div><div class="n">${v ?? 'n/a'}</div><div class="bar"><i style="width:${v ?? 0}%;background:${v === null ? '#C7CCE0' : TONE[scoreTone(v)]}"></i></div></div>`;
  }).join('')}</div>
  <h3 style="margin-top:12pt">How the score is calculated</h3>
  ${methodology(s).map((x) => `<p class="muted">${e(x)}</p>`).join('')}
</section>

<section>
  <h2>Fix these ${Math.min(5, tops.length) || ''} first</h2>
  ${tops.length ? `<ol class="top">${tops.map((f) => `<li><strong>${e(f.text.en.title)}</strong> <span class="muted">· ${SEVERITY_LABEL[f.severity]} · ${e(new URL(f.pageUrl).pathname)}</span></li>`).join('')}</ol>` : `<div class="celebrate"><strong>No issues found on the pages tested. Ship it!</strong></div>`}
</section>

${byCat.map((g, i) => `<section${i === 0 ? ' class="break"' : ''}><h2>${CATEGORY_LABEL[g.c]} <span class="muted" style="font-size:12pt">(${g.items.length})</span></h2>${g.items.map((f) => issue(f, lang)).join('')}</section>`).join('')}

<section class="break">
  <h2>Methodology and limitations</h2>
  <h3>Tools</h3>
  <table>${TOOL_VERSIONS().map((t) => `<tr><td>${e(t.name)}</td><td>${e(t.version)}</td></tr>`).join('')}</table>
  <h3 style="margin-top:10pt">What was not tested</h3>
  <ul>${[...LIMITATIONS, ...s.notes].map((x) => `<li>${e(x)}</li>`).join('')}</ul>
  ${s.pageSpeed.available ? `<p class="muted">PageSpeed Insights (mobile): performance ${s.pageSpeed.performance}, LCP ${((s.pageSpeed.lcpMs ?? 0) / 1000).toFixed(1)} s, CLS ${(s.pageSpeed.cls ?? 0).toFixed(2)}, TBT ${Math.round(s.pageSpeed.tbtMs ?? 0)} ms.</p>` : ''}
</section>

<section>
  <h2>Appendix: pages scanned</h2>
  <table><tr><th>Page</th><th>Title</th><th>Status</th></tr>${s.pages.map((p) => `<tr><td style="word-break:break-all">${e(p.url)}</td><td>${e(p.title || '(no title)')}</td><td>${p.httpStatus ?? 'n/a'}</td></tr>`).join('')}</table>
  ${shots.some(Boolean) ? `<h3 style="margin-top:12pt">Homepage screenshots</h3><div class="shots">${shots.filter((x): x is NonNullable<typeof x> => !!x).map((x) => `<figure><img src="${x.src}"><figcaption>${x.device[0]!.toUpperCase() + x.device.slice(1)} ${x.width}px · page measured ${x.pageWidth}px wide${x.pageWidth > x.width + 1 ? ' (too wide)' : ''}</figcaption></figure>`).join('')}</div>` : ''}
</section>
</body></html>`;
}

export async function buildPdf(ctx: Ctx, s: ScanDto, lang: 'en' | 'ur', shotsDir: string): Promise<Buffer> {
  const browser = await getBrowser();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // The report only loads fonts from Google; anything else is refused.
    await page.route('**/*', (route) => (/^(data:|https:\/\/fonts\.(googleapis|gstatic)\.com\/)/.test(route.request().url()) || route.request().url() === 'about:blank' ? route.continue() : route.abort()));
    await page.setContent(await reportHtml(s, lang, shotsDir), { waitUntil: 'networkidle', timeout: 20_000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts.ready).catch(() => undefined);
    const footer = `<div style="font-family:Figtree,'Segoe UI',sans-serif;font-size:8px;color:#4A5272;width:100%;padding:0 14mm;display:flex;justify-content:space-between"><span>ShipCheck · ${e(s.host)} · ${e(s.createdAt.slice(0, 10))}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    return await page.pdf({ format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer, margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' } });
  } catch (err) {
    ctx.logger.error({ err: err instanceof Error ? err.message : String(err) }, 'PDF generation failed');
    throw err;
  } finally {
    await context.close().catch(() => undefined);
  }
}
