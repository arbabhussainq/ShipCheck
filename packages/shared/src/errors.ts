import { z } from 'zod';

/** Stable machine-readable error codes shared by API and web. */
export const ERROR_CODES = [
  'AUTH_INVALID',
  'AUTH_FORBIDDEN',
  'AUTH_REQUIRED',
  'EMAIL_UNVERIFIED',
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'CONFLICT',
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_LOCKED',
  'URL_BLOCKED',
  'SCAN_BUSY',
  'RATE_LIMITED',
  'PROVIDER_UNAVAILABLE',
  'INTERNAL',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorBodySchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string(),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;
