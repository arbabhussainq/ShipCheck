import { model, Schema, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    emailVerified: { type: Boolean, default: false },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    persona: { type: String, default: null },
    language: { type: String, enum: ['en', 'ur'], default: 'en' },
    /** Email me when a scan finishes */
    emailScanDone: { type: Boolean, default: false },
    onboarding: {
      personaSetAt: { type: Date, default: null },
      languageSetAt: { type: Date, default: null },
      completedAt: { type: Date, default: null },
      firstSiteUrl: { type: String, default: null },
    },
    failedLogins: { type: Number, default: 0, select: false },
    lockedUntil: { type: Date, default: null, select: false },
  },
  { timestamps: true },
);
userSchema.index({ email: 1 }, { unique: true });

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: import('mongoose').Types.ObjectId };
export const User = model('User', userSchema);
