import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean));

/** Validated environment. Fails fast with a readable list of problems. Values are never logged. */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.url().default('http://localhost:5190'),
  API_PORT: z.coerce.number().int().positive().default(4100),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: csv,
  MONGODB_URI: z.string().default(''),
  MONGODB_DB: z.string().default('shipcheck'),

  JWT_ACCESS_SECRET: z.string().default(''),
  JWT_ACCESS_TTL: z
    .string()
    .default('15m')
    .transform((v, ctx) => {
      const m = /^(\d+)([smh])$/.exec(v.trim());
      if (!m) {
        ctx.addIssue({ code: 'custom', message: 'use a number with s, m or h, like 15m' });
        return z.NEVER;
      }
      return Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2] as 's' | 'm' | 'h'];
    }),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  OTP_HMAC_SECRET: z.string().default(''),
  OTP_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).max(600).default(60),

  MAIL_DRIVER: z.enum(['smtp', 'console', 'outbox']).default('outbox'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  MAIL_FROM: z.string().default('ShipCheck <no-reply@example.com>'),

  PAGESPEED_API_KEY: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  /** Tried in order; ids Google doesn't offer are skipped. */
  GEMINI_MODELS: csv.default(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash']),
  GEMINI_ATTEMPT_TIMEOUT_MS: z.coerce.number().int().min(2000).default(25000),
  GEMINI_TOTAL_BUDGET_MS: z.coerce.number().int().min(5000).default(40000),
  GEMINI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  GEMINI_MODEL_REFRESH_HOURS: z.coerce.number().min(1).default(6),
  GEMINI_UNAVAILABLE_TTL_HOURS: z.coerce.number().min(1).default(24),
  SCAN_MAX_PAGES: z.coerce.number().int().min(1).max(10).default(10),
  SCAN_TIME_LIMIT_SECONDS: z.coerce.number().int().min(30).max(600).default(150),
  SCANS_PER_HOUR: z.coerce.number().int().min(1).max(100).default(5),
  SCAN_GLOBAL_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  SCAN_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  DATA_DIR: z.string().default('../../.data'),
});

export type Env = z.infer<typeof envSchema> & { GENERATED_SECRETS?: string[] };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const env: Env = parsed.data;
  const problems: string[] = [];
  if (env.NODE_ENV === 'production') {
    if (env.CORS_ORIGINS.length === 0) problems.push('CORS_ORIGINS: required in production');
    for (const key of ['JWT_ACCESS_SECRET', 'OTP_HMAC_SECRET'] as const) if (env[key].length < 32) problems.push(`${key}: required in production, at least 32 characters`);
    if (env.MAIL_DRIVER === 'outbox') problems.push('MAIL_DRIVER: outbox is for development; use smtp');
  }
  if (problems.length) throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  // Development and tests: generate secrets for this process so the app runs before .env is filled in.
  const generated: string[] = [];
  for (const key of ['JWT_ACCESS_SECRET', 'OTP_HMAC_SECRET'] as const) {
    if (env[key].length < 32) {
      env[key] = randomBytes(32).toString('base64url');
      generated.push(key);
    }
  }
  env.GENERATED_SECRETS = generated;
  return env;
}
