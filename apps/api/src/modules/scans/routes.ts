import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Router, type Request } from 'express';
import { isValidObjectId } from 'mongoose';
import { createScanSchema, issueKey, type CompareDto, type ScanEvent } from '@shipcheck/shared';
import type { Ctx } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { requireAuth, requireVerifiedEmail } from '../../middleware/auth.js';
import { hit } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import { User } from '../users/model.js';
import { validateScanUrl } from './engine/ssrf.js';
import { buildPdf } from './report/pdf.js';
import { bus, type ScanQueue } from './runner.js';
import { checkShot, signShot, sortFindings, toFindingDto, toListItem, toScanDto } from './serialize.js';
import { deleteScan, Finding, Scan, screenshotDir, type FindingDoc, type ScanDoc } from './store.js';

export function scansRouter(ctx: Ctx, queue: ScanQueue) {
  const r = Router();

  /** Screenshots load in <img> tags with a signed, short-lived link instead of the access token. */
  r.get('/:id/screenshots/:file', async (req, res) => {
    const { id, file } = req.params;
    if (!isValidObjectId(id) || !/^(mobile|tablet|desktop)\.jpg$/.test(file)) throw new AppError('NOT_FOUND', 'Screenshot not found.');
    if (!checkShot(ctx.env.OTP_HMAC_SECRET, id, file, String(req.query.exp ?? ''), String(req.query.sig ?? ''), ctx.clock.now())) throw new AppError('AUTH_FORBIDDEN', 'This screenshot link has expired. Reload the page.');
    const path = join(screenshotDir(ctx, id), file);
    if (!existsSync(path)) throw new AppError('NOT_FOUND', 'Screenshot not found.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    createReadStream(path).pipe(res);
  });

  r.use(requireAuth);

  const own = async (req: Request, id = String(req.params.id)) => {
    if (!isValidObjectId(id)) throw new AppError('NOT_FOUND', "We couldn't find that scan. Scans are deleted after 7 days.");
    const scan = await Scan.findOne({ _id: id, userId: req.auth!.userId }).lean<ScanDoc>();
    if (!scan) throw new AppError('NOT_FOUND', "We couldn't find that scan. Scans are deleted after 7 days.");
    return scan;
  };
  const shot = (scanId: string) => (file: string) => signShot(ctx.env.OTP_HMAC_SECRET, scanId, file, ctx.clock.now());

  /** Limits (FR-24): 5 scans an hour per account and per IP, 1 active scan per account, a short global queue. */
  async function startScan(req: Request, url: string, language: 'en' | 'ur', previousScanId: string | null) {
    const userId = req.auth!.userId;
    const active = await Scan.findOne({ userId, status: { $in: ['queued', 'running'] } }).select('_id host').lean();
    if (active) throw new AppError('SCAN_BUSY', `Your scan of ${active.host} is still running. Wait for it to finish, then start the next one.`, { scanId: String(active._id) });
    if (queue.size >= 12) throw new AppError('SCAN_BUSY', 'ShipCheck is very busy right now. Please try again in a couple of minutes.');
    const now = ctx.clock.now();
    const limit = ctx.env.SCANS_PER_HOUR;
    const perUser = { name: 'scan:user', subject: userId, max: limit, windowSeconds: 3600 };
    const perIp = { name: 'scan:ip', subject: req.ip ?? '', max: limit * (ctx.env.NODE_ENV === 'development' ? 4 : 2), windowSeconds: 3600 };
    try {
      await hit(perUser, now);
      await hit(perIp, now);
    } catch (err) {
      if (err instanceof AppError && err.code === 'RATE_LIMITED') {
        const wait = (err.details as { retryAfterSeconds?: number })?.retryAfterSeconds ?? 3600;
        const at = new Date(now.getTime() + wait * 1000);
        throw new AppError('RATE_LIMITED', `You've run ${limit} scans this hour. You can scan again at ${at.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' })} (Pakistan time).`, { retryAfterSeconds: wait, retryAt: at.toISOString() });
      }
      throw err;
    }
    const n = await validateScanUrl(url);
    const scan = await Scan.create({
      userId,
      url: n.url,
      host: n.host,
      language,
      previousScanId,
      ip: req.ip ?? '',
      expiresAt: new Date(now.getTime() + ctx.env.SCAN_RETENTION_DAYS * 86_400_000),
    });
    await queue.enqueue(String(scan._id));
    return String(scan._id);
  }

  r.post('/', requireVerifiedEmail, validateBody(createScanSchema), async (req, res) => {
    const me = await User.findById(req.auth!.userId).select('language').lean();
    const id = await startScan(req, req.body.url, req.body.language ?? (me?.language as 'en' | 'ur') ?? 'en', null);
    res.status(202).json({ scanId: id });
  });

  r.get('/', async (req, res) => {
    const scans = await Scan.find({ userId: req.auth!.userId }).sort({ createdAt: -1 }).limit(100).lean<ScanDoc[]>();
    const counts = await Finding.aggregate<{ _id: unknown; n: number }>([{ $match: { scanId: { $in: scans.map((s) => s._id) } } }, { $group: { _id: '$scanId', n: { $sum: 1 } } }]);
    const byId = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json({ scans: scans.map((s) => toListItem(s, byId.get(String(s._id)) ?? 0)) });
  });

  r.get('/:id', async (req, res) => {
    const scan = await own(req);
    const findings = await Finding.find({ scanId: scan._id }).lean<FindingDoc[]>();
    res.json(toScanDto(scan, findings, shot(String(scan._id))));
  });

  /** Live progress (FR-14) as Server-Sent Events: stored events first, then new ones as they happen. */
  r.get('/:id/events', async (req, res) => {
    const scan = await own(req);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const send = (e: ScanEvent) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    for (const e of scan.events ?? []) send({ type: e.type as ScanEvent['type'], at: new Date(e.at!).toISOString(), message: e.message ?? '', ...(e.detail ? { detail: e.detail } : {}), progress: e.progress ?? 0 });
    if (scan.status === 'complete' || scan.status === 'failed') return res.end();
    const channel = `scan:${String(scan._id)}`;
    const onEvent = (e: ScanEvent) => {
      send(e);
      if (e.type === 'scan.complete' || e.type === 'scan.failed') cleanup();
    };
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    const cleanup = () => {
      clearInterval(ping);
      bus.off(channel, onEvent);
      res.end();
    };
    bus.on(channel, onEvent);
    req.on('close', cleanup);
  });

  /** Re-test (FR-19): a new scan of the same URL, linked to this one. */
  r.post('/:id/retest', requireVerifiedEmail, async (req, res) => {
    const scan = await own(req);
    const id = await startScan(req, scan.url, (scan.language as 'en' | 'ur') ?? 'en', String(scan._id));
    res.status(202).json({ scanId: id });
  });

  r.get('/:id/compare/:otherId', async (req, res) => {
    const [a, b] = await Promise.all([own(req), own(req, String(req.params.otherId))]);
    const [before, after] = a.createdAt <= b.createdAt ? [a, b] : [b, a];
    const [fb, fa] = await Promise.all([Finding.find({ scanId: before._id }).lean<FindingDoc[]>(), Finding.find({ scanId: after._id }).lean<FindingDoc[]>()]);
    const db = fb.map(toFindingDto);
    const da = fa.map(toFindingDto);
    const beforeKeys = new Set(db.map(issueKey));
    const afterKeys = new Set(da.map(issueKey));
    const head = (s: ScanDoc) => ({ id: String(s._id), createdAt: s.createdAt.toISOString(), scores: (s.scores as CompareDto['before']['scores']) ?? null, badge: (s.badge as CompareDto['before']['badge']) ?? null });
    const body: CompareDto = {
      before: head(before),
      after: head(after),
      fixed: db.filter((f) => !afterKeys.has(issueKey(f))).sort(sortFindings),
      remaining: da.filter((f) => beforeKeys.has(issueKey(f))).sort(sortFindings),
      added: da.filter((f) => !beforeKeys.has(issueKey(f))).sort(sortFindings),
    };
    res.json(body);
  });

  const reportLang = (req: Request) => (req.query.lang === 'ur' ? 'ur' : 'en') as 'en' | 'ur';
  const fileName = (s: ScanDoc, ext: string) => `shipcheck-${s.host.replace(/[^a-z0-9.-]/gi, '')}-${s.createdAt.toISOString().slice(0, 10)}.${ext}`;

  r.get('/:id/report.pdf', async (req, res) => {
    const scan = await own(req);
    if (scan.status !== 'complete') throw new AppError('CONFLICT', 'The report is ready once the scan finishes.');
    const findings = await Finding.find({ scanId: scan._id }).lean<FindingDoc[]>();
    const pdf = await buildPdf(ctx, toScanDto(scan, findings, (f) => f), reportLang(req), screenshotDir(ctx, String(scan._id)));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(scan, 'pdf')}"`);
    res.end(pdf);
  });


  r.delete('/:id', async (req, res) => {
    const scan = await own(req);
    if (scan.status === 'queued' || scan.status === 'running') throw new AppError('CONFLICT', 'Wait for the scan to finish before deleting it.');
    await deleteScan(ctx, String(scan._id));
    res.status(204).end();
  });

  return r;
}
