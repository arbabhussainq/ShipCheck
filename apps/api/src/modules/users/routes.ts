import { Router } from 'express';
import { deleteAccountSchema, normalizeUrl, onboardingSchema, updateMeSchema, type Session } from '@shipcheck/shared';
import type { Ctx } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { clearSessionCookies } from '../auth/routes.js';
import { AuthToken } from '../auth/model.js';
import { listSessions, revokeFamily, verifyPassword } from '../auth/service.js';
import { deleteScansForUser } from '../scans/store.js';
import { User } from './model.js';
import { loadMe } from './serialize.js';

/** A short, readable device name from a user-agent string ("Chrome on Windows"). */
export function deviceName(ua: string) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'an unknown device';
  return `${browser} on ${os}`;
}

export function meRouter(ctx: Ctx) {
  const r = Router();
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    res.json(await loadMe(req.auth!.userId));
  });

  r.patch('/', validateBody(updateMeSchema), async (req, res) => {
    await User.updateOne({ _id: req.auth!.userId }, { $set: req.body });
    res.json(await loadMe(req.auth!.userId));
  });

  /** Onboarding, one step at a time so a refresh resumes where the person left off. */
  r.post('/onboarding', validateBody(onboardingSchema), async (req, res) => {
    const now = ctx.clock.now();
    const body = req.body as import('@shipcheck/shared').OnboardingInput;
    if (body.step === 'persona') await User.updateOne({ _id: req.auth!.userId }, { $set: { persona: body.persona, 'onboarding.personaSetAt': now } });
    if (body.step === 'language') await User.updateOne({ _id: req.auth!.userId }, { $set: { language: body.language, 'onboarding.languageSetAt': now } });
    if (body.step === 'finish') {
      let firstSiteUrl: string | null = null;
      if (body.firstSiteUrl) {
        const n = normalizeUrl(body.firstSiteUrl);
        if (!n.ok) throw new AppError('VALIDATION_FAILED', n.message, { fields: { firstSiteUrl: n.message } });
        firstSiteUrl = n.url;
      }
      await User.updateOne({ _id: req.auth!.userId }, { $set: { 'onboarding.completedAt': now, 'onboarding.firstSiteUrl': firstSiteUrl } });
    }
    res.json(await loadMe(req.auth!.userId));
  });

  r.get('/sessions', async (req, res) => {
    const rows = await listSessions(ctx, req.auth!.userId);
    const out: Session[] = rows.map((s) => ({
      id: s.familyId!,
      current: s.familyId === req.auth!.sessionId,
      device: deviceName(s.userAgent ?? ''),
      createdAt: s.firstAt.toISOString(),
      lastUsedAt: (s.lastUsedAt ?? s.createdAt).toISOString(),
    }));
    res.json({ sessions: out });
  });

  r.delete('/sessions/:id', async (req, res) => {
    await revokeFamily(ctx, req.auth!.userId, String(req.params.id));
    res.status(204).end();
  });

  /** Delete the account and everything in it. Asks for the password again. */
  r.post('/delete', validateBody(deleteAccountSchema), async (req, res) => {
    const userId = req.auth!.userId;
    if (!(await verifyPassword(userId, req.body.password))) {
      throw new AppError('AUTH_INVALID', "That password isn't right.", { fields: { password: "This isn't your password." } });
    }
    await deleteScansForUser(ctx, userId);
    await AuthToken.deleteMany({ userId });
    await User.deleteOne({ _id: userId });
    clearSessionCookies(res);
    res.status(204).end();
  });

  return r;
}
