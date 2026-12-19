import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { loadEnv, type Env } from '../config/env.js';
import { fixedClock } from '../core/clock.js';
import { createLogger } from '../core/logger.js';
import { FakeMailer } from '../integrations/mailer.js';
import { ScanQueue } from '../modules/scans/runner.js';

/** The app with a fake mailer, a controllable clock and a queue that never runs scans. */
export function makeApp(opts: { env?: Record<string, string>; now?: string } = {}) {
  const env: Env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent', CORS_ORIGINS: 'http://localhost:5190', MAIL_DRIVER: 'console', ...opts.env } as NodeJS.ProcessEnv);
  const logger = createLogger(env);
  const clock = fixedClock(opts.now ?? '2026-12-01T08:00:00Z');
  const mailer = new FakeMailer();
  const ctx = { env, logger, clock, mailer };
  const queue = new ScanQueue(ctx);
  const enqueued: string[] = [];
  queue.enqueue = async (id: string) => void enqueued.push(id);
  const { app } = createApp(ctx, queue);
  return { app, env, clock, mailer, ctx, enqueued };
}

/** Use the installed mongod instead of downloading one. */
function useSystemMongod() {
  if (process.env.MONGOMS_SYSTEM_BINARY) return;
  const candidates = ['C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe'];
  const found = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['mongod'], { encoding: 'utf8' });
  if (found.status === 0) candidates.unshift(found.stdout.split(/\r?\n/)[0]!.trim());
  const path = candidates.find((p) => p && existsSync(p));
  if (!path) return;
  process.env.MONGOMS_SYSTEM_BINARY = path;
  const v = spawnSync(path, ['--version'], { encoding: 'utf8' }).stdout.match(/db version v([\d.]+)/)?.[1];
  if (v) process.env.MONGOMS_VERSION = v;
}

export async function startDb() {
  useSystemMongod();
  const rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ launchTimeout: 60_000 }] });
  await mongoose.connect(rs.getUri(), { dbName: 'shipcheck-test' });
  await mongoose.connection.syncIndexes();
  return {
    async reset() {
      for (const c of await mongoose.connection.db!.collections()) await c.deleteMany({});
    },
    async stop() {
      await mongoose.disconnect();
      await rs.stop();
    },
  };
}

export const GOOD_PASSWORD = 'ship-it-2026!';
export const CLIENT = { 'X-ShipCheck-Client': 'web' };
