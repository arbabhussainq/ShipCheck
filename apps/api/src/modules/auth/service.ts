import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import type { Types } from 'mongoose';
import type { RegisterInput } from '@shipcheck/shared';
import type { Ctx } from '../../core/context.js';
import { hmac, randomOtp, randomToken, safeEqualHex, sha256 } from '../../core/crypto.js';
import { AppError } from '../../core/errors.js';
import { clearHits, hit } from '../../middleware/rateLimit.js';
import { User } from '../users/model.js';
import { passwordChangedMail, resetOtpMail, verifyEmailMail, welcomeMail } from './emails.js';
import { AuthToken } from './model.js';
import { accessTtl, signAccess } from './tokens.js';

// Argon2id with OWASP-recommended parameters.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (pw: string) => argonHash(pw, ARGON);
let dummyHash: Promise<string> | null = null;
/** Used when the account doesn't exist so the response takes the same time (no enumeration by timing). */
const dummy = () => (dummyHash ??= hashPassword('not-a-real-password-0'));

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const REUSE_GRACE_MS = 30_000;
/** Local development runs every browser test from one IP, so per-IP limits get headroom there. */
const ipScale = (ctx: Ctx) => (ctx.env.NODE_ENV === 'development' ? 10 : 1);

export interface ClientInfo {
  ip: string;
  userAgent: string;
}

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  userId: string;
}

/* ───────── Sessions: refresh-token families with rotation and reuse detection ───────── */

async function issueRefresh(ctx: Ctx, userId: Types.ObjectId | string, familyId: string, client: ClientInfo) {
  const now = ctx.clock.now();
  const refreshToken = randomToken(48);
  const refreshExpiresAt = new Date(now.getTime() + ctx.env.REFRESH_TOKEN_TTL_DAYS * DAY);
  await AuthToken.create({
    createdAt: now,
    kind: 'refresh',
    userId,
    hash: sha256(refreshToken),
    familyId,
    expiresAt: refreshExpiresAt,
    userAgent: client.userAgent.slice(0, 300),
    ip: client.ip,
    lastUsedAt: now,
  });
  return { refreshToken, refreshExpiresAt };
}

async function startSession(ctx: Ctx, userId: Types.ObjectId, client: ClientInfo): Promise<IssuedSession> {
  const familyId = randomToken(16);
  const { refreshToken, refreshExpiresAt } = await issueRefresh(ctx, userId, familyId, client);
  const accessToken = await signAccess({ sub: String(userId), sid: familyId }, ctx.clock.now());
  return { accessToken, expiresIn: accessTtl(), refreshToken, refreshExpiresAt, userId: String(userId) };
}

/** Rotates a refresh token. Presenting an already-rotated token revokes the whole family. */
export async function refresh(ctx: Ctx, presented: string | undefined, client: ClientInfo): Promise<IssuedSession> {
  const invalid = new AppError('AUTH_INVALID', 'Your session has ended. Please sign in again.');
  if (!presented) throw invalid;
  const now = ctx.clock.now();
  const token = await AuthToken.findOne({ kind: 'refresh', hash: sha256(presented) });
  if (!token || token.revokedAt || token.expiresAt <= now) throw invalid;

  const reissue = async () => {
    const user = await User.findById(token.userId).select('status').lean();
    if (!user || user.status !== 'active') throw invalid;
    const { refreshToken, refreshExpiresAt } = await issueRefresh(ctx, user._id, token.familyId!, client);
    const accessToken = await signAccess({ sub: String(user._id), sid: token.familyId! }, now);
    return { accessToken, expiresIn: accessTtl(), refreshToken, refreshExpiresAt, userId: String(user._id) };
  };

  // Grace window: a tab that navigates away mid-refresh never receives the rotated cookie and presents the
  // previous token again a moment later. Within 30 s, while its successor is unused, rotate again instead of revoking.
  if (token.usedAt && now.getTime() - token.usedAt.getTime() <= REUSE_GRACE_MS) {
    const successor = await AuthToken.findOne({ _id: { $ne: token._id }, kind: 'refresh', familyId: token.familyId, revokedAt: null, usedAt: null, createdAt: { $gte: token.usedAt } }).sort({ createdAt: -1 });
    if (successor) {
      await AuthToken.updateOne({ _id: successor._id }, { $set: { revokedAt: now } });
      return reissue();
    }
  }
  if (token.usedAt) {
    await AuthToken.updateMany({ kind: 'refresh', familyId: token.familyId, revokedAt: null }, { $set: { revokedAt: now } });
    ctx.logger.warn({ userId: String(token.userId) }, 'refresh token reuse detected; session family revoked');
    throw invalid;
  }
  // Claim atomically so two parallel refreshes can't both succeed.
  const claimed = await AuthToken.findOneAndUpdate({ _id: token._id, usedAt: null }, { $set: { usedAt: now } });
  if (!claimed) throw invalid;
  return reissue();
}

export async function revokeFamily(ctx: Ctx, userId: string, familyId: string) {
  await AuthToken.updateMany({ kind: 'refresh', userId, familyId, revokedAt: null }, { $set: { revokedAt: ctx.clock.now() } });
}

export async function revokeAllSessions(ctx: Ctx, userId: string, keepFamily?: string) {
  await AuthToken.updateMany({ kind: 'refresh', userId, revokedAt: null, ...(keepFamily ? { familyId: { $ne: keepFamily } } : {}) }, { $set: { revokedAt: ctx.clock.now() } });
}

export async function logoutByRefresh(ctx: Ctx, presented: string | undefined) {
  if (!presented) return;
  const token = await AuthToken.findOne({ kind: 'refresh', hash: sha256(presented) }).lean();
  if (token?.familyId) await revokeFamily(ctx, String(token.userId), token.familyId);
}

/** Live sessions, one per sign-in (family), for the account page. */
export async function listSessions(ctx: Ctx, userId: string) {
  const now = ctx.clock.now();
  const rows = await AuthToken.find({ kind: 'refresh', userId, revokedAt: null, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).lean();
  const byFamily = new Map<string, (typeof rows)[number] & { firstAt: Date }>();
  for (const r of rows) {
    const f = r.familyId!;
    const seen = byFamily.get(f);
    if (!seen) byFamily.set(f, { ...r, firstAt: r.createdAt });
    else seen.firstAt = r.createdAt < seen.firstAt ? r.createdAt : seen.firstAt;
  }
  return [...byFamily.values()];
}

/* ───────── Registration ───────── */

async function sendVerification(ctx: Ctx, user: { _id: Types.ObjectId; email: string; name: string }) {
  const token = randomToken(32);
  await AuthToken.create({ createdAt: ctx.clock.now(), kind: 'verify_email', userId: user._id, hash: sha256(token), expiresAt: new Date(ctx.clock.now().getTime() + DAY) });
  await ctx.mailer.send(verifyEmailMail(user.email, user.name, `${ctx.env.APP_URL}/verify-email?token=${token}`));
}

export async function registerUser(ctx: Ctx, input: RegisterInput & { email: string }, client: ClientInfo) {
  await hit({ name: 'register:ip', subject: client.ip, max: 10 * ipScale(ctx), windowSeconds: 3600 }, ctx.clock.now());
  if (await User.exists({ email: input.email })) {
    throw new AppError('CONFLICT', 'An account with this email already exists. Try signing in, or reset your password.', { fields: { email: 'This email already has an account.' } });
  }
  const user = await User.create({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password) });
  await sendVerification(ctx, user);
  return startSession(ctx, user._id, client);
}

/* ───────── Login with lockout ───────── */

const lockSeconds = (failures: number) => Math.min(15 * 60, 30 * 2 ** Math.max(0, failures - 5));

export async function login(ctx: Ctx, email: string, password: string, client: ClientInfo): Promise<IssuedSession> {
  const now = ctx.clock.now();
  await hit({ name: 'login:ip', subject: client.ip, max: 20 * ipScale(ctx), windowSeconds: 15 * 60 }, now);
  await hit({ name: 'login:account', subject: email, max: 10, windowSeconds: 15 * 60 }, now);

  const generic = new AppError('AUTH_INVALID', "That email and password don't match. Check them and try again.");
  const user = await User.findOne({ email }).select('+passwordHash +failedLogins +lockedUntil status');
  if (!user) {
    await argonVerify(await dummy(), password).catch(() => false);
    throw generic;
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    const seconds = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000);
    throw new AppError('RATE_LIMITED', `Too many tries. Please wait ${seconds < 90 ? `${seconds} seconds` : `about ${Math.ceil(seconds / 60)} minutes`} and try again.`, { retryAfterSeconds: seconds });
  }
  const ok = await argonVerify(user.passwordHash, password).catch(() => false);
  if (!ok) {
    const failures = (user.failedLogins ?? 0) + 1;
    user.failedLogins = failures;
    if (failures >= 5) user.lockedUntil = new Date(now.getTime() + lockSeconds(failures) * 1000);
    await user.save();
    throw generic;
  }
  if (user.status !== 'active') throw new AppError('AUTH_FORBIDDEN', 'This account is suspended. Contact support if you think this is a mistake.');
  if (user.failedLogins || user.lockedUntil) {
    user.failedLogins = 0;
    user.lockedUntil = null;
    await user.save();
  }
  await clearHits('login:account', email);
  return startSession(ctx, user._id, client);
}

/* ───────── Email verification ───────── */

export async function verifyEmail(ctx: Ctx, token: string) {
  const now = ctx.clock.now();
  const row = await AuthToken.findOneAndUpdate({ kind: 'verify_email', hash: sha256(token), usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  if (!row) throw new AppError('OTP_EXPIRED', 'This link has expired or was already used. Sign in and we can send a new one.');
  const before = await User.findOneAndUpdate({ _id: row.userId }, { $set: { emailVerified: true } }).select('email name emailVerified').lean();
  if (before && !before.emailVerified) await ctx.mailer.send(welcomeMail(before.email, before.name, `${ctx.env.APP_URL}/app`));
}

export async function resendVerification(ctx: Ctx, userId: string) {
  const now = ctx.clock.now();
  const user = await User.findById(userId).select('email name emailVerified');
  if (!user) throw new AppError('NOT_FOUND', 'Account not found.');
  if (user.emailVerified) return;
  await hit({ name: 'verify:resend', subject: userId, max: 5, windowSeconds: 3600 }, now);
  const last = await AuthToken.findOne({ kind: 'verify_email', userId }).sort({ createdAt: -1 }).lean();
  const cooldown = ctx.env.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  if (last && now.getTime() - last.createdAt.getTime() < cooldown) {
    const wait = Math.ceil((cooldown - (now.getTime() - last.createdAt.getTime())) / 1000);
    throw new AppError('RATE_LIMITED', `We just sent one. You can ask again in ${wait} seconds.`, { retryAfterSeconds: wait });
  }
  await sendVerification(ctx, user);
}

/* ───────── Password reset with a 6-digit code ───────── */

export const FORGOT_RESPONSE = { ok: true, message: "If there's an account for that email, we've sent a 6-digit code. It works for 10 minutes." };

export async function forgotPassword(ctx: Ctx, email: string, client: ClientInfo) {
  const now = ctx.clock.now();
  await hit({ name: 'otp:ip', subject: client.ip, max: 5 * ipScale(ctx), windowSeconds: 3600 }, now);
  await hit({ name: 'otp:email', subject: email, max: 5, windowSeconds: 3600 }, now);
  const user = await User.findOne({ email, status: 'active' }).select('_id email').lean();
  if (!user) {
    hmac(ctx.env.OTP_HMAC_SECRET, `${email}:000000`); // same work, same answer: never reveal whether the email exists
    return;
  }
  const last = await AuthToken.findOne({ kind: 'reset_otp', userId: user._id }).sort({ createdAt: -1 }).lean();
  if (last && now.getTime() - last.createdAt.getTime() < ctx.env.OTP_RESEND_COOLDOWN_SECONDS * 1000) return; // silent cooldown
  await AuthToken.updateMany({ kind: 'reset_otp', userId: user._id, usedAt: null }, { $set: { usedAt: now } });
  const code = randomOtp();
  await AuthToken.create({
    createdAt: now,
    kind: 'reset_otp',
    userId: user._id,
    hash: sha256(randomToken(24)), // row key only
    codeHmac: hmac(ctx.env.OTP_HMAC_SECRET, `${String(user._id)}:${code}`),
    expiresAt: new Date(now.getTime() + ctx.env.OTP_TTL_MINUTES * MIN),
  });
  await ctx.mailer.send(resetOtpMail(user.email, code, ctx.env.OTP_TTL_MINUTES));
}

export async function verifyResetOtp(ctx: Ctx, email: string, otp: string, client: ClientInfo) {
  const now = ctx.clock.now();
  await hit({ name: 'otpverify:ip', subject: client.ip, max: 10 * ipScale(ctx), windowSeconds: 15 * 60 }, now);
  const wrong = (left?: number) =>
    new AppError('OTP_INVALID', left !== undefined ? `That code isn't right. You have ${left} ${left === 1 ? 'try' : 'tries'} left.` : "That code isn't right.", left !== undefined ? { attemptsLeft: left } : undefined);

  const user = await User.findOne({ email }).select('_id').lean();
  const row = user ? await AuthToken.findOne({ kind: 'reset_otp', userId: user._id, usedAt: null }).select('+codeHmac').sort({ createdAt: -1 }) : null;
  const expected = hmac(ctx.env.OTP_HMAC_SECRET, `${user ? String(user._id) : 'none'}:${otp}`);
  if (!user || !row) throw wrong();
  if (row.expiresAt <= now) throw new AppError('OTP_EXPIRED', 'This code has expired. Ask for a new one.');
  if (row.attempts >= ctx.env.OTP_MAX_ATTEMPTS) throw new AppError('OTP_LOCKED', 'Too many wrong codes. Ask for a new one.');
  if (!safeEqualHex(expected, row.codeHmac ?? '')) {
    const updated = await AuthToken.findOneAndUpdate({ _id: row._id }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
    const left = ctx.env.OTP_MAX_ATTEMPTS - (updated?.attempts ?? ctx.env.OTP_MAX_ATTEMPTS);
    if (left <= 0) {
      await AuthToken.updateOne({ _id: row._id }, { $set: { usedAt: now } });
      throw new AppError('OTP_LOCKED', 'Too many wrong codes. Ask for a new one.');
    }
    throw wrong(left);
  }
  const claimed = await AuthToken.findOneAndUpdate({ _id: row._id, usedAt: null }, { $set: { usedAt: now } });
  if (!claimed) throw wrong();
  const resetToken = randomToken(32);
  await AuthToken.create({ createdAt: now, kind: 'reset_token', userId: user._id, hash: sha256(resetToken), expiresAt: new Date(now.getTime() + 5 * MIN) });
  return { resetToken, expiresInSeconds: 300 };
}

export async function resetPassword(ctx: Ctx, resetToken: string, newPassword: string) {
  const now = ctx.clock.now();
  const row = await AuthToken.findOneAndUpdate({ kind: 'reset_token', hash: sha256(resetToken), usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  const expired = new AppError('OTP_EXPIRED', 'This reset has expired. Start again and we will send a new code.');
  if (!row) throw expired;
  const user = await User.findById(row.userId).select('email name');
  if (!user) throw expired;
  // A reset code proves the person reads this inbox, so it also confirms the email.
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(newPassword), failedLogins: 0, lockedUntil: null, emailVerified: true } });
  await revokeAllSessions(ctx, String(user._id));
  await ctx.mailer.send(passwordChangedMail(user.email, user.name));
}

export async function changePassword(ctx: Ctx, userId: string, current: string, next: string, keepSession: string) {
  const user = await User.findById(userId).select('+passwordHash email name');
  if (!user || !(await argonVerify(user.passwordHash, current).catch(() => false))) {
    throw new AppError('AUTH_INVALID', "Your current password isn't right.", { fields: { currentPassword: "This isn't your current password." } });
  }
  user.passwordHash = await hashPassword(next);
  await user.save();
  await revokeAllSessions(ctx, userId, keepSession); // sign out everywhere else; keep this device signed in
  await ctx.mailer.send(passwordChangedMail(user.email, user.name));
}

export async function verifyPassword(userId: string, password: string) {
  const user = await User.findById(userId).select('+passwordHash');
  return !!user && (await argonVerify(user.passwordHash, password).catch(() => false));
}
