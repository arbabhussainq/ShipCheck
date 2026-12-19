import type { RequestHandler } from 'express';
import { isValidObjectId } from 'mongoose';
import type { Clock } from '../core/clock.js';
import { AppError } from '../core/errors.js';
import { verifyAccess } from '../modules/auth/tokens.js';
import { AuthToken } from '../modules/auth/model.js';
import { User } from '../modules/users/model.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: { userId: string; sessionId: string; emailVerified: boolean };
    clock?: Clock;
  }
}

/**
 * Bearer access token → req.auth. The account and the session are re-read on every request,
 * so "sign out everywhere" takes effect immediately.
 */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new AppError('AUTH_REQUIRED', 'Please sign in to continue.'));
  const now = req.clock?.now() ?? new Date();
  const claims = await verifyAccess(token, now);
  if (!claims || !isValidObjectId(claims.sub)) return next(new AppError('AUTH_INVALID', 'Your session has ended. Please sign in again.'));
  const [user, live] = await Promise.all([
    User.findById(claims.sub).select('status emailVerified').lean(),
    AuthToken.exists({ kind: 'refresh', familyId: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { $gt: now } }),
  ]);
  if (!user || !live) return next(new AppError('AUTH_INVALID', 'Your session has ended. Please sign in again.'));
  if (user.status !== 'active') return next(new AppError('AUTH_FORBIDDEN', 'This account is suspended. Contact support if you think this is a mistake.'));
  req.auth = { userId: String(user._id), sessionId: claims.sid, emailVerified: !!user.emailVerified };
  next();
};

/** Scanning needs a confirmed email, so limits can't be dodged with throwaway sign-ups. */
export const requireVerifiedEmail: RequestHandler = (req, _res, next) => {
  if (!req.auth?.emailVerified) return next(new AppError('EMAIL_UNVERIFIED', 'Confirm your email address first. We sent you a link.'));
  next();
};
