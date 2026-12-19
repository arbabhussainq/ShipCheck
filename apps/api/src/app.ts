import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { API_BASE_PATH } from '@shipcheck/shared';
import type { Ctx } from './core/context.js';
import { AppError } from './core/errors.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { rejectOperatorKeys } from './middleware/validate.js';
import { OUTBOX_DIR, OutboxMailer } from './integrations/mailer.js';
import { authRouter } from './modules/auth/routes.js';
import { configureTokens } from './modules/auth/tokens.js';
import { meRouter } from './modules/users/routes.js';
import { scansRouter } from './modules/scans/routes.js';
import { ScanQueue } from './modules/scans/runner.js';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function createApp(ctx: Ctx, queue = new ScanQueue(ctx)) {
  const { env, logger } = ctx;
  configureTokens(env.JWT_ACCESS_SECRET, env.JWT_ACCESS_TTL);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const inbound = req.headers['x-request-id'];
        const id = typeof inbound === 'string' && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' || /\/screenshots\//.test(req.url ?? '') },
    }),
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  const allowed = new Set(env.NODE_ENV === 'production' ? env.CORS_ORIGINS : [...env.CORS_ORIGINS, env.APP_URL]);
  app.use(
    cors({
      credentials: true,
      origin(origin, cb) {
        if (!origin || allowed.has(origin)) return cb(null, true);
        cb(new AppError('AUTH_FORBIDDEN', 'This origin is not allowed.'));
      },
    }),
  );
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());
  app.use(rejectOperatorKeys);
  app.use((req, _res, next) => {
    req.clock = ctx.clock;
    next();
  });

  const health = (_req: express.Request, res: express.Response) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', database: db ? 'up' : 'down', queue: queue.size, time: new Date().toISOString() });
  };
  app.get('/api/health', health);

  const api = express.Router();
  api.get('/health', health);
  api.use('/auth', authRouter(ctx));
  api.use('/me', meRouter(ctx));
  api.use('/scans', scansRouter(ctx, queue));
  if (env.NODE_ENV !== 'production' && env.MAIL_DRIVER === 'outbox') {
    // Local mail catcher (development only): the web app's /dev/mail page reads this.
    const outbox = new OutboxMailer(OUTBOX_DIR);
    api.get('/dev/mail', async (req, res) => {
      const to = typeof req.query.to === 'string' ? req.query.to.toLowerCase() : null;
      const all = await outbox.list(to ? 20 : 50, to ?? undefined);
      res.json({ messages: to ? all.filter((m) => m.to.toLowerCase() === to) : all });
    });
  }
  app.use(API_BASE_PATH, api);
  app.use(notFound);
  app.use(errorHandler);
  return { app, queue };
}
