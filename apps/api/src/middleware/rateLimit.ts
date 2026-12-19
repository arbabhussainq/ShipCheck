import { model, Schema } from 'mongoose';
import { AppError } from '../core/errors.js';
import { sha256 } from '../core/crypto.js';

/**
 * Fixed-window counters stored in MongoDB so limits hold across several API instances .
 * Keys are hashed (no raw emails or IPs at rest); a TTL index clears old windows.
 */
const rateSchema = new Schema(
  {
    _id: { type: String },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
rateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RateCounter = model('RateCounter', rateSchema);

export interface Limit {
  /** e.g. "login:ip" */
  name: string;
  /** e.g. the IP or email; hashed before storage */
  subject: string;
  max: number;
  windowSeconds: number;
}

/** Counts one hit; throws RATE_LIMITED (with retryAfterSeconds) once the window is full. */
export async function hit(limit: Limit, now: Date): Promise<void> {
  const windowStart = Math.floor(now.getTime() / 1000 / limit.windowSeconds) * limit.windowSeconds;
  const id = `${limit.name}:${sha256(limit.subject).slice(0, 32)}:${windowStart}`;
  const expiresAt = new Date((windowStart + limit.windowSeconds) * 1000);
  const doc = await RateCounter.findOneAndUpdate({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: 'after' }).lean();
  if (doc && doc.count > limit.max) {
    const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
    throw new AppError('RATE_LIMITED', tooMany(retryAfterSeconds), { retryAfterSeconds });
  }
}

/** Resets a counter (e.g. after a successful login). */
export async function clearHits(name: string, subject: string): Promise<void> {
  await RateCounter.deleteMany({ _id: { $regex: `^${name}:${sha256(subject).slice(0, 32)}:` } });
}

function tooMany(seconds: number) {
  if (seconds < 90) return `Too many tries. Please wait ${seconds} seconds and try again.`;
  return `Too many tries. Please wait about ${Math.ceil(seconds / 60)} minutes and try again.`;
}
