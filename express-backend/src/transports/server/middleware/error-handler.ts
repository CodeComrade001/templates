import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { isAppError } from '../../../core/errors.js';
import type { Logger } from '../../../core/logger.js';

interface ErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.path} not found`,
      requestId: String(req.id),
    },
  } satisfies ErrorBody);
};

/** Single place where every error (sync or async, thanks to Express 5) becomes a JSON response. */
export const createErrorHandler =
  (logger: Logger): ErrorRequestHandler =>
  (err, req, res, next) => {
    if (res.headersSent) return next(err);
    const requestId = String(req.id);
    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let details: unknown;

    if (err instanceof ZodError) {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = 'Invalid request';
      details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    } else if (isAppError(err)) {
      status = err.statusCode;
      code = err.code;
      message = status >= 500 ? 'Internal server error' : err.message;
      details = status >= 500 ? undefined : err.details;
    } else if (err instanceof multer.MulterError) {
      status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      code = err.code;
      message = err.message;
    } else if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
      // body-parser errors: malformed JSON, payload too large, ...
      status = err.status;
      code = err.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      message = err.type === 'entity.too.large' ? 'Request body too large' : 'Malformed request';
    }

    if (status >= 500) logger.error({ err, requestId }, 'request failed');
    res.status(status).json({ error: { code, message, details, requestId } } satisfies ErrorBody);
  };
