import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { AppError } from '../core/errors.js';

/** Field errors as { path: message } so forms can show them next to each field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    out[key] ??= issue.message;
  }
  return out;
}

/** Strict parse (unknown fields rejected by the strictObject schemas), body replaced with the parsed value. */
export const validateBody =
  (schema: z.ZodType): RequestHandler =>
  (req, _res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return next(new AppError('VALIDATION_FAILED', 'Some details need another look.', { fields: fieldErrors(parsed.error) }));
    req.body = parsed.data;
    next();
  };

/** Reject Mongo operator injection: keys starting with "$" or containing "." anywhere in the body or query. */
export const rejectOperatorKeys: RequestHandler = (req, _res, next) => {
  const bad = (v: unknown, depth = 0): boolean => {
    if (depth > 20 || v === null || typeof v !== 'object') return false;
    if (Array.isArray(v)) return v.some((x) => bad(x, depth + 1));
    return Object.entries(v).some(([k, x]) => k.startsWith('$') || k.includes('.') || bad(x, depth + 1));
  };
  if (bad(req.body) || bad(req.query)) return next(new AppError('VALIDATION_FAILED', 'That request contains fields we do not accept.'));
  next();
};
