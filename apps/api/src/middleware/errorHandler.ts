import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ErrorBody } from '@shipcheck/shared';
import { AppError } from '../core/errors.js';

export const notFound: RequestHandler = (req, _res, next) => {
  next(new AppError('NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

/** One error handler, one response shape: { code, message, details?, requestId }. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = String(req.id ?? 'unknown');
  let body: ErrorBody;
  let status: number;

  if (err instanceof AppError) {
    status = err.status;
    body = { code: err.code, message: err.message, requestId };
    if (err.details !== undefined) body.details = err.details;
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { code: 'VALIDATION_FAILED', message: 'That request is too large.', requestId };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { code: 'VALIDATION_FAILED', message: 'The request body is not valid JSON.', requestId };
  } else {
    status = 500;
    body = { code: 'INTERNAL', message: 'Something on our side failed. Please try again.', requestId };
    req.log?.error({ err }, 'unhandled error');
    if (process.env.DEBUG_TEST_ERRORS) console.error(err);
  }

  res.status(status).json(body);
};
