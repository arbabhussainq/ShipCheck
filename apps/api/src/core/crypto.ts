import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** URL-safe random token from a CSPRNG. */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** 6-digit one-time code from a CSPRNG, zero-padded. */
export const randomOtp = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Tokens are stored hashed; a lookup hashes the presented value. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex');

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

