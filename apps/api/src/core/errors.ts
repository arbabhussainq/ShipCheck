import type { ErrorCode } from '@shipcheck/shared';

const STATUS_BY_CODE: Partial<Record<ErrorCode, number>> = {
  AUTH_INVALID: 401,
  AUTH_REQUIRED: 401,
  AUTH_FORBIDDEN: 403,
  EMAIL_UNVERIFIED: 403,
  VALIDATION_FAILED: 422,
  URL_BLOCKED: 422,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SCAN_BUSY: 409,
  OTP_EXPIRED: 410,
  OTP_INVALID: 400,
  OTP_LOCKED: 423,
  RATE_LIMITED: 429,
  PROVIDER_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** Typed application error with a stable machine code. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
    status?: number,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status ?? STATUS_BY_CODE[code] ?? 400;
  }
}
