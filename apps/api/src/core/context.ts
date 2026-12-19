import type { Env } from '../config/env.js';
import type { Mailer } from '../integrations/mailer.js';
import type { Clock } from './clock.js';
import type { Logger } from './logger.js';

/** Everything a service needs from the outside world, injected so tests can swap each part. */
export interface Ctx {
  env: Env;
  clock: Clock;
  logger: Logger;
  mailer: Mailer;
}
