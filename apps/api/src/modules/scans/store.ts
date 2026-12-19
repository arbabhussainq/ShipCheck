import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { model, Schema, type InferSchemaType, type Types } from 'mongoose';
import type { Ctx } from '../../core/context.js';

/** Scans and findings (PRD section 13), owned by a user. Pages are embedded in the scan. Both expire after the retention period. */

const eventSchema = new Schema({ type: String, at: Date, message: String, detail: String, progress: Number }, { _id: false });

const scanSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    url: { type: String, required: true },
    host: { type: String, required: true },
    status: { type: String, enum: ['queued', 'running', 'complete', 'failed'], default: 'queued' },
    language: { type: String, enum: ['en', 'ur'], default: 'en' },
    previousScanId: { type: Schema.Types.ObjectId, ref: 'Scan', default: null },
    ip: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    scores: {
      type: new Schema({ overall: Number, mobile: Number, speed: { type: Number, default: null }, accessibility: Number, securityLinks: Number }, { _id: false }),
      default: null,
    },
    badge: { type: String, enum: ['ship-it', 'almost-ready', 'needs-fixes', null], default: null },
    pages: { type: [new Schema({ url: String, title: String, httpStatus: { type: Number, default: null }, loadMs: { type: Number, default: null } }, { _id: false })], default: [] },
    screenshots: { type: [new Schema({ device: String, width: Number, height: Number, pageWidth: Number, file: String }, { _id: false })], default: [] },
    pageSpeed: {
      available: { type: Boolean, default: false },
      performance: { type: Number, default: null },
      lcpMs: { type: Number, default: null },
      cls: { type: Number, default: null },
      tbtMs: { type: Number, default: null },
      note: { type: String, default: null },
    },
    notes: { type: [String], default: [] },
    error: { type: String, default: null },
    events: { type: [eventSchema], default: [] },
    /** Timings per step, for logs and the methodology section */
    timings: { type: Schema.Types.Mixed, default: {} },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
scanSchema.index({ userId: 1, createdAt: -1 });
scanSchema.index({ status: 1 });
scanSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const textSchema = new Schema({ title: String, whatIsWrong: String, whyItMatters: String, howToFix: String }, { _id: false });

const findingSchema = new Schema({
  scanId: { type: Schema.Types.ObjectId, ref: 'Scan', required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  ruleId: { type: String, required: true },
  tool: { type: String, required: true },
  category: { type: String, enum: ['mobile', 'speed', 'accessibility', 'securityLinks'], required: true },
  severity: { type: String, enum: ['critical', 'high', 'medium', 'low'], required: true },
  severityReason: { type: String, required: true },
  pageUrl: { type: String, required: true },
  subject: { type: String, default: '' },
  count: { type: Number, required: true, min: 1 },
  evidence: { type: [String], required: true, validate: (v: string[]) => v.length > 0 },
  snippets: { type: [String], default: [] },
  text: { en: { type: textSchema, required: true }, ur: { type: textSchema, default: null } },
  textSource: { type: String, enum: ['ai', 'template'], default: 'template' },
  fixHint: { type: String, default: '' },
  fixPrompt: { type: String, required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  expiresAt: { type: Date, required: true },
});
findingSchema.index({ scanId: 1 });
findingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type ScanDoc = InferSchemaType<typeof scanSchema> & { _id: Types.ObjectId; createdAt: Date };
export type FindingDoc = InferSchemaType<typeof findingSchema> & { _id: Types.ObjectId };
export const Scan = model('Scan', scanSchema);
export const Finding = model('Finding', findingSchema);

export const screenshotRoot = (ctx: Ctx) => resolve(process.cwd(), ctx.env.DATA_DIR, 'screenshots');
export const screenshotDir = (ctx: Ctx, scanId: string) => join(screenshotRoot(ctx), scanId);

export async function deleteScan(ctx: Ctx, scanId: string) {
  await Finding.deleteMany({ scanId });
  await Scan.deleteOne({ _id: scanId });
  await rm(screenshotDir(ctx, scanId), { recursive: true, force: true });
}

export async function deleteScansForUser(ctx: Ctx, userId: string) {
  const scans = await Scan.find({ userId }).select('_id').lean();
  for (const s of scans) await deleteScan(ctx, String(s._id));
}
