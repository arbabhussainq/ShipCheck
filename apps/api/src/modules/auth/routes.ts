import type { CookieOptions, Request, Response } from 'express';
import { Router } from 'express';
import { changePasswordSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, verifyEmailSchema, verifyResetOtpSchema } from '@shipcheck/shared';
import type { Ctx } from '../../core/context.js';
import { AppError } from '../../core/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { loadMe } from '../users/serialize.js';
import * as auth from './service.js';

export const REFRESH_COOKIE = 'sc_rt';
/** Readable marker (no secret) so the web app only tries a silent refresh when a session may exist. */
export const SESSION_HINT_COOKIE = 'sc_s';
const COOKIE_PATH = '/api/v1/auth';

export const client = (req: Request) => ({ ip: req.ip ?? '', userAgent: String(req.headers['user-agent'] ?? '') });

/**
 * Cookie-authenticated endpoints also need this header. Browsers can't add it cross-site without a CORS
 * preflight, which the allow-list refuses, so it closes the CSRF gap SameSite alone leaves.
 */
function assertClientHeader(req: Request) {
  if (req.headers['x-shipcheck-client'] !== 'web') throw new AppError('AUTH_FORBIDDEN', 'Missing client header.');
}

export function clearSessionCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
  res.clearCookie(SESSION_HINT_COOKIE, { path: '/' });
}

export function authRouter(ctx: Ctx) {
  const r = Router();
  const cookie = (expires: Date): CookieOptions => ({ httpOnly: true, secure: ctx.env.NODE_ENV === 'production', sameSite: 'strict', path: COOKIE_PATH, expires });

  async function respondWithSession(res: Response, s: auth.IssuedSession, status = 200) {
    res.cookie(REFRESH_COOKIE, s.refreshToken, cookie(s.refreshExpiresAt));
    res.cookie(SESSION_HINT_COOKIE, '1', { ...cookie(s.refreshExpiresAt), httpOnly: false, path: '/' });
    res.status(status).json({ accessToken: s.accessToken, expiresIn: s.expiresIn, user: await loadMe(s.userId) });
  }

  r.post('/register', validateBody(registerSchema), async (req, res) => {
    await respondWithSession(res, await auth.registerUser(ctx, req.body, client(req)), 201);
  });

  r.post('/login', validateBody(loginSchema), async (req, res) => {
    await respondWithSession(res, await auth.login(ctx, req.body.email, req.body.password, client(req)));
  });

  r.post('/refresh', async (req, res) => {
    assertClientHeader(req);
    try {
      await respondWithSession(res, await auth.refresh(ctx, req.cookies?.[REFRESH_COOKIE], client(req)));
    } catch (err) {
      clearSessionCookies(res);
      throw err;
    }
  });

  r.post('/logout', async (req, res) => {
    assertClientHeader(req);
    await auth.logoutByRefresh(ctx, req.cookies?.[REFRESH_COOKIE]);
    clearSessionCookies(res);
    res.status(204).end();
  });

  r.post('/logout-all', requireAuth, async (req, res) => {
    await auth.revokeAllSessions(ctx, req.auth!.userId);
    clearSessionCookies(res);
    res.status(204).end();
  });

  r.post('/verify-email', validateBody(verifyEmailSchema), async (req, res) => {
    await auth.verifyEmail(ctx, req.body.token);
    res.json({ ok: true });
  });

  r.post('/resend-verification', requireAuth, async (req, res) => {
    await auth.resendVerification(ctx, req.auth!.userId);
    res.json({ ok: true });
  });

  r.post('/forgot-password', validateBody(forgotPasswordSchema), async (req, res) => {
    await auth.forgotPassword(ctx, req.body.email, client(req));
    res.json(auth.FORGOT_RESPONSE);
  });

  r.post('/verify-reset-otp', validateBody(verifyResetOtpSchema), async (req, res) => {
    res.json(await auth.verifyResetOtp(ctx, req.body.email, req.body.otp, client(req)));
  });

  r.post('/reset-password', validateBody(resetPasswordSchema), async (req, res) => {
    await auth.resetPassword(ctx, req.body.resetToken, req.body.newPassword);
    clearSessionCookies(res);
    res.json({ ok: true });
  });

  r.post('/change-password', requireAuth, validateBody(changePasswordSchema), async (req, res) => {
    await auth.changePassword(ctx, req.auth!.userId, req.body.currentPassword, req.body.newPassword, req.auth!.sessionId);
    res.json({ ok: true });
  });

  return r;
}
