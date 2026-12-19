import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import nodemailer from 'nodemailer';
import type { Env } from '../config/env.js';
import type { Logger } from '../core/logger.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Stable kind for tests and the dev outbox, e.g. "reset-otp" */
  kind: string;
}

export interface StoredMail extends Mail {
  id: string;
  sentAt: string;
}

/** Mailer behind an interface with a fake . Failures never fail the main request. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Test double: keeps messages in memory. */
export class FakeMailer implements Mailer {
  readonly sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
  }
  last(kind?: string) {
    return [...this.sent].reverse().find((m) => !kind || m.kind === kind);
  }
}

/**
 * Local mail catcher (development): writes each message to .data/mail as JSON; /dev/mail lists them.
 * Nothing leaves the machine.
 */
const recipientTag = (to: string) => createHash('sha256').update(to.trim().toLowerCase()).digest('hex').slice(0, 10);

export class OutboxMailer implements Mailer {
  constructor(private readonly dir: string) {}
  async send(mail: Mail) {
    await mkdir(this.dir, { recursive: true });
    const sentAt = new Date().toISOString();
    // A random part keeps two emails of the same kind in the same millisecond (patient and doctor) from colliding.
    // The recipient's tag in the name lets a lookup for one address skip reading everyone else's mail.
    const id = `${sentAt.replace(/[:.]/g, '-')}-${mail.kind}-${recipientTag(mail.to)}-${randomBytes(3).toString('hex')}`;
    await writeFile(join(this.dir, `${id}.json`), JSON.stringify({ id, sentAt, ...mail }, null, 2), { flag: 'wx' });
  }
  async list(limit = 50, to?: string): Promise<StoredMail[]> {
    const tag = to ? `-${recipientTag(to)}-` : null;
    const files = (await readdir(this.dir).catch(() => []))
      .filter((f) => f.endsWith('.json') && (!tag || f.includes(tag)))
      .sort()
      .reverse()
      .slice(0, limit);
    const read = await Promise.all(
      files.map(async (f) => {
        try {
          return JSON.parse(await readFile(join(this.dir, f), 'utf8')) as StoredMail;
        } catch {
          return null; // a half-written or damaged file never breaks the whole list
        }
      }),
    );
    return read.filter((m): m is StoredMail => m !== null);
  }
}

class SmtpMailer implements Mailer {
  private readonly transport;
  constructor(
    env: Env,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });
  }
  async send(mail: Mail) {
    await this.transport.sendMail({ from: this.from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
  }
}

class ConsoleMailer implements Mailer {
  constructor(private readonly logger: Logger) {}
  async send(mail: Mail) {
    // Subject and kind only: bodies can carry one-time codes.
    this.logger.info({ to: mail.to, subject: mail.subject, kind: mail.kind }, 'mail (console driver)');
  }
}

/** Wraps a mailer so a failure is logged, never thrown into the caller . */
export function safeMailer(inner: Mailer, logger: Logger): Mailer {
  return {
    async send(mail) {
      try {
        await inner.send(mail);
        logger.info({ kind: mail.kind }, 'mail sent');
      } catch (err) {
        logger.error({ err: err instanceof Error ? err.message : err, kind: mail.kind }, 'mail send failed');
      }
    },
  };
}

export const OUTBOX_DIR = resolve(process.cwd(), '..', '..', '.data', 'mail');

export function createMailer(env: Env, logger: Logger): Mailer {
  if (env.MAIL_DRIVER === 'smtp') return safeMailer(new SmtpMailer(env, env.MAIL_FROM), logger);
  if (env.MAIL_DRIVER === 'console') return new ConsoleMailer(logger);
  return safeMailer(new OutboxMailer(OUTBOX_DIR), logger);
}
