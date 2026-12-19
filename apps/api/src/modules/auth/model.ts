import { model, Schema } from 'mongoose';

/**
 * Refresh tokens, email-verification links, reset codes and reset tokens. Only hashes are stored.
 * A TTL index removes expired rows.
 */
const authTokenSchema = new Schema(
  {
    kind: { type: String, enum: ['refresh', 'verify_email', 'reset_otp', 'reset_token'], required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    hash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    // One family per sign-in; presenting a rotated token again revokes the family (theft signal).
    familyId: { type: String, default: null },
    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
    lastUsedAt: { type: Date, default: null },
    codeHmac: { type: String, default: null, select: false },
    attempts: { type: Number, default: 0 },
    createdAt: { type: Date, required: true },
  },
  { strict: 'throw' },
);
authTokenSchema.index({ hash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, kind: 1, createdAt: -1 });
authTokenSchema.index({ familyId: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthToken = model('AuthToken', authTokenSchema);
