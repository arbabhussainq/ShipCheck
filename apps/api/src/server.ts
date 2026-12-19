import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { systemClock } from './core/clock.js';
import { createLogger } from './core/logger.js';
import { createMailer } from './integrations/mailer.js';
import { closeBrowser } from './modules/scans/engine/browser.js';
import { Scan, screenshotRoot } from './modules/scans/store.js';

const env = loadEnv();
const logger = createLogger(env);
if (env.GENERATED_SECRETS?.length) logger.warn({ keys: env.GENERATED_SECRETS }, 'secrets not set in .env; generated for this run (sessions end on restart)');
if (!env.PAGESPEED_API_KEY) logger.warn('PAGESPEED_API_KEY is not set; PageSpeed Insights works without one but with a low shared limit');

const ctx = { env, logger, clock: systemClock, mailer: createMailer(env, logger) };
const { app, queue } = createApp(ctx);
const server = createServer(app);

let shuttingDown = false;
let attempts = 0;
async function connectMongo() {
  if (!env.MONGODB_URI) {
    logger.warn('MONGODB_URI is not set; the API cannot store accounts or scans');
    return;
  }
  try {
    await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB, serverSelectionTimeoutMS: 5000 });
    logger.info({ db: env.MONGODB_DB }, 'connected to MongoDB');
    await mongoose.connection.syncIndexes().catch((err) => logger.error({ err: String(err) }, 'index sync failed'));
    await queue.recover();
  } catch (err) {
    const wait = Math.min(30_000, 2000 * 2 ** Math.min(attempts++, 4));
    logger.error({ err: err instanceof Error ? err.message : err, retryInMs: wait }, 'MongoDB connection failed; retrying');
    if (!shuttingDown) setTimeout(() => void connectMongo(), wait).unref();
  }
}

/** Screenshots follow their scans: folders whose scan has expired or been deleted are removed every hour. */
async function sweepScreenshots() {
  if (mongoose.connection.readyState !== 1) return;
  const root = screenshotRoot(ctx);
  const dirs = await readdir(root).catch(() => [] as string[]);
  for (const d of dirs) {
    const alive = /^[a-f0-9]{24}$/.test(d) && (await Scan.exists({ _id: d }));
    const old = (await stat(join(root, d)).catch(() => null))?.mtimeMs ?? 0;
    if (!alive && Date.now() - old > 10 * 60_000) await rm(join(root, d), { recursive: true, force: true });
  }
}
setInterval(() => void sweepScreenshots().catch(() => undefined), 3600_000).unref();

server.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT }, 'api listening');
  void connectMongo();
});

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await closeBrowser();
    await mongoose.disconnect().catch(() => undefined);
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
