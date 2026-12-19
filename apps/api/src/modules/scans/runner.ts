import { EventEmitter } from 'node:events';
import { BADGE_LABEL, computeBadge, computeScores, type ScanEvent } from '@shipcheck/shared';
import type { Ctx } from '../../core/context.js';
import { scanDoneMail } from '../auth/emails.js';
import { User } from '../users/model.js';
import { runBrowserChecks, ScanFailure } from './engine/browser.js';
import { GeminiChain } from '../../integrations/gemini.js';
import { Explainer } from './engine/explainer.js';
import { checkLinks } from './engine/links.js';
import { fixPrompt, groupFindings, type RawFinding } from './engine/normalize.js';
import { runPageSpeed } from './engine/pagespeed.js';
import { HostGuard } from './engine/ssrf.js';
import { Finding, Scan, screenshotDir } from './store.js';

/**
 * Scan lifecycle (PRD section 12): queue → crawl and per-page checks → links → PageSpeed → normalize →
 * score → AI explanation → store. Each step emits an event, stored with the scan and streamed over SSE.
 * An in-process queue runs SCAN_GLOBAL_CONCURRENCY scans at a time; no Redis for the MVP.
 */

export const bus = new EventEmitter();
bus.setMaxListeners(200);

export class ScanQueue {
  private readonly waiting: string[] = [];
  private running = 0;
  private explainer: Explainer;

  constructor(private readonly ctx: Ctx) {
    const e = ctx.env;
    const chain = new GeminiChain(
      {
        apiKey: e.GEMINI_API_KEY,
        models: e.GEMINI_MODELS,
        attemptTimeoutMs: e.GEMINI_ATTEMPT_TIMEOUT_MS,
        totalBudgetMs: e.GEMINI_TOTAL_BUDGET_MS,
        maxAttempts: e.GEMINI_MAX_ATTEMPTS,
        refreshHours: e.GEMINI_MODEL_REFRESH_HOURS,
        unavailableTtlHours: e.GEMINI_UNAVAILABLE_TTL_HOURS,
        maxOutputTokens: 16384,
      },
      ctx.logger,
    );
    this.explainer = new Explainer(chain, ctx.logger);
    if (!this.explainer.enabled) ctx.logger.warn('GEMINI_API_KEY is not set; explanations will use the catalog text (English only)');
    else void chain.discover();
  }

  get size() {
    return this.waiting.length + this.running;
  }

  position(scanId: string) {
    return this.waiting.indexOf(scanId);
  }

  async enqueue(scanId: string) {
    this.waiting.push(scanId);
    const ahead = this.waiting.length - 1 + Math.max(0, this.running - (this.ctx.env.SCAN_GLOBAL_CONCURRENCY - 1));
    await emit(this.ctx, scanId, { type: 'scan.queued', message: ahead > 0 ? `Waiting for a free test browser (${ahead} scan${ahead === 1 ? '' : 's'} ahead)` : 'Getting a test browser ready', progress: 1 });
    this.pump();
  }

  /** After a restart, scans that never finished are marked failed with a clear message. */
  async recover() {
    await Scan.updateMany(
      { status: { $in: ['queued', 'running'] } },
      { $set: { status: 'failed', finishedAt: this.ctx.clock.now(), error: 'This scan was interrupted because ShipCheck restarted. Press Re-test to run it again.' } },
    );
  }

  private pump() {
    while (this.running < this.ctx.env.SCAN_GLOBAL_CONCURRENCY && this.waiting.length) {
      const id = this.waiting.shift()!;
      this.running++;
      void runScan(this.ctx, id, this.explainer)
        .catch((err) => this.ctx.logger.error({ scanId: id, err: err instanceof Error ? err.message : String(err) }, 'scan crashed'))
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }
}

export async function emit(ctx: Ctx, scanId: string, e: Omit<ScanEvent, 'at'>) {
  const event: ScanEvent = { ...e, at: ctx.clock.now().toISOString() };
  await Scan.updateOne({ _id: scanId }, { $push: { events: { ...event, at: new Date(event.at) } } }).catch(() => undefined);
  bus.emit(`scan:${scanId}`, event);
}

async function runScan(ctx: Ctx, scanId: string, explainer: Explainer) {
  const scan = await Scan.findById(scanId);
  if (!scan) return;
  const log = ctx.logger.child({ scanId });
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const lap = (k: string, from: number) => (timings[k] = Date.now() - from);
  const deadline = new AbortController();
  const limitMs = ctx.env.SCAN_TIME_LIMIT_SECONDS * 1000;
  // The crawl stops early enough to leave time for links, scoring and the AI.
  const crawlStop = new AbortController();
  const hardTimer = setTimeout(() => deadline.abort(), limitMs);
  const crawlTimer = setTimeout(() => crawlStop.abort(), limitMs - 45_000);
  deadline.signal.addEventListener('abort', () => crawlStop.abort(), { once: true });

  scan.status = 'running';
  scan.startedAt = ctx.clock.now();
  await scan.save();
  let progress = 3;
  // Events are written one after another so the stored log and the live stream keep their order.
  let chain: Promise<void> = Promise.resolve();
  let ended = false;
  const step = (type: ScanEvent['type'], message: string, detail?: string, to?: number) => {
    // Work still running in parallel (PageSpeed) must not add steps after the scan has finished or failed.
    if (ended) return;
    progress = Math.max(progress, Math.min(97, to ?? progress + 4));
    const event = { type, message, ...(detail ? { detail } : {}), progress };
    chain = chain.then(() => emit(ctx, scanId, event));
  };
  const finalEmit = async (e: Omit<ScanEvent, 'at'>) => {
    ended = true;
    await chain;
    await emit(ctx, scanId, e);
  };
  step('scan.started', `Starting the scan of ${scan.host}`, 'Chromium, axe-core and PageSpeed Insights', 4);

  const guard = new HostGuard();
  const notes: string[] = [];
  const raw: RawFinding[] = [];

  try {
    // PageSpeed runs alongside the crawl: it takes 20 to 60 seconds on Google's side.
    const psStart = Date.now();
    const pageSpeed = runPageSpeed(scan.url, ctx.env.PAGESPEED_API_KEY, deadline.signal).then((r) => {
      lap('pagespeed', psStart);
      step('check.done', r.available ? `Measured speed with PageSpeed Insights: ${r.performance} out of 100` : 'PageSpeed Insights could not measure speed', r.available ? `LCP ${((r.lcpMs ?? 0) / 1000).toFixed(1)} s · CLS ${(r.cls ?? 0).toFixed(2)} · TBT ${Math.round(r.tbtMs ?? 0)} ms` : (r.note ?? undefined));
      return r;
    });

    const crawlStart = Date.now();
    let pagesDone = 0;
    const browser = await runBrowserChecks({
      startUrl: scan.url,
      guard,
      maxPages: ctx.env.SCAN_MAX_PAGES,
      signal: crawlStop.signal,
      shotsDir: screenshotDir(ctx, scanId),
      logger: log,
      emit: (type, message, detail) => {
        if (type === 'page.done') pagesDone++;
        step(type, message, detail, type === 'page.done' ? 8 + pagesDone * 5 : undefined);
      },
    });
    lap('crawl', crawlStart);
    if (crawlStop.signal.aborted && !deadline.signal.aborted) notes.push(`The scan stopped crawling after ${browser.pages.length} pages to stay within the ${ctx.env.SCAN_TIME_LIMIT_SECONDS}-second limit.`);
    if (browser.blockedByBot) throw new ScanFailure(`${scan.host} showed a bot check to our test browser, so its pages couldn't be tested. If you run the site, allow the "ShipCheck" user agent in your firewall or bot protection, then scan again.`);
    if (!browser.pages.some((p) => p.httpStatus !== null && p.httpStatus < 400)) throw new ScanFailure(`We couldn't load any page on ${scan.host}, so there was nothing to test.`);
    notes.push(...browser.notes);
    raw.push(...browser.findings);
    step('check.done', `Took phone, tablet and desktop screenshots`, browser.screenshots.map((s) => `${s.device} ${s.width}px → page ${s.pageWidth}px`).join(' · '), 62);

    if (!browser.blockedByBot) {
      const linkStart = Date.now();
      const linkCount = Math.min(70, new Set(browser.links.map((l) => l.href)).size);
      step('crawl.progress', `Checking ${linkCount} link${linkCount === 1 ? '' : 's'}`, 'Up to 50 on your site and 20 to other sites', 66);
      const links = await checkLinks(browser.links, browser.origin, browser.statusByUrl, guard, deadline.signal);
      lap('links', linkStart);
      raw.push(...links.findings);
      const broken = links.findings.filter((f) => f.ruleId === 'SL-001' || f.ruleId === 'SL-002').length;
      step('check.done', `Checked ${links.checked} link${links.checked === 1 ? '' : 's'}`, broken ? `${broken} broken` : 'None broken', 74);
    }

    const ps = await pageSpeed;
    if (ps.note) notes.push(ps.note);
    raw.push(...ps.findings);

    // Normalize, score (deterministic), then explain
    const { grouped, rejected } = groupFindings(raw);
    if (rejected) log.warn({ rejected }, 'findings without evidence were rejected');
    const scores = computeScores(grouped, ps.available ? ps.performance : null);
    const badge = computeBadge(scores.overall, grouped);
    step('check.done', `Scored the site: ${scores.overall} out of 100`, `${grouped.length} issue${grouped.length === 1 ? '' : 's'} · ${BADGE_LABEL[badge]}`, 80);

    const aiStart = Date.now();
    step('ai.started', explainer.enabled ? 'Writing plain-language explanations' : 'Adding explanations', explainer.enabled ? `${grouped.length} issues, in English and Urdu` : 'AI explanations are off, so the catalog text is used', 84);
    const texts = await explainer.explain(grouped);
    lap('ai', aiStart);
    if (explainer.enabled && texts.some((t) => t.source === 'template')) notes.push('Some explanations use our standard text because the AI explainer did not answer in time.');

    const expiresAt = new Date(ctx.clock.now().getTime() + ctx.env.SCAN_RETENTION_DAYS * 86_400_000);
    await Finding.deleteMany({ scanId });
    await Finding.insertMany(
      grouped.map((g, i) => {
        const t = texts[i]!;
        return {
          scanId,
          userId: scan.userId,
          ruleId: g.ruleId,
          tool: g.rule.tool,
          category: g.category,
          severity: g.severity,
          severityReason: g.severityReason,
          pageUrl: g.pageUrl,
          subject: g.subject,
          count: g.count,
          evidence: g.evidence,
          snippets: g.snippets,
          text: { en: t.en, ur: t.ur },
          textSource: t.source,
          fixHint: t.fixHint,
          fixPrompt: fixPrompt({ siteUrl: scan.url, pageUrl: g.pageUrl, title: t.en.title, evidence: g.evidence, snippets: g.snippets, fixHint: t.fixHint }),
          difficulty: t.difficulty,
          expiresAt,
        };
      }),
    );

    timings.total = Date.now() - t0;
    await Scan.updateOne(
      { _id: scanId },
      {
        $set: {
          status: 'complete',
          finishedAt: ctx.clock.now(),
          scores,
          badge,
          pages: browser.pages,
          screenshots: browser.screenshots,
          pageSpeed: { available: ps.available, performance: ps.performance, lcpMs: ps.lcpMs, cls: ps.cls, tbtMs: ps.tbtMs, note: ps.note },
          notes: [...new Set(notes)],
          timings,
        },
      },
    );
    log.info({ timings, findings: grouped.length, overall: scores.overall }, 'scan complete');
    await finalEmit({ type: 'scan.complete', message: `Done: ${scores.overall} out of 100, ${BADGE_LABEL[badge]}`, detail: `${browser.pages.length} page${browser.pages.length === 1 ? '' : 's'} in ${Math.round(timings.total / 1000)} s`, progress: 100 });

    const user = await User.findById(scan.userId).select('email name emailScanDone').lean();
    if (user?.emailScanDone) await ctx.mailer.send(scanDoneMail(user.email, user.name, scan.host, scores.overall, BADGE_LABEL[badge], `${ctx.env.APP_URL}/app/scans/${scanId}`));
  } catch (err) {
    const message =
      err instanceof ScanFailure
        ? err.message
        : deadline.signal.aborted
          ? `The scan of ${scan.host} ran out of time. The site may be very slow; try again in a few minutes.`
          : 'Something went wrong while scanning. Please try again.';
    if (!(err instanceof ScanFailure)) log.error({ err: err instanceof Error ? err.stack : String(err) }, 'scan failed');
    await Scan.updateOne({ _id: scanId }, { $set: { status: 'failed', finishedAt: ctx.clock.now(), error: message, notes, timings: { ...timings, total: Date.now() - t0 } } });
    await finalEmit({ type: 'scan.failed', message, progress: 100 });
  } finally {
    clearTimeout(hardTimer);
    clearTimeout(crawlTimer);
  }
}
