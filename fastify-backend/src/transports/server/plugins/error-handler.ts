import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { isAppError } from '../../../core/errors.js';

interface ErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}

/** Fastify-native error handling: setErrorHandler + setNotFoundHandler. Every error becomes the same JSON shape. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    void reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url.split('?')[0]} not found`,
        requestId: request.id,
      },
    } satisfies ErrorBody);
  });

  app.setErrorHandler((err: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let details: unknown;
    const clientStatus =
      typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 500;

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
    } else if (clientStatus) {
      // Fastify / plugin errors: body too large, malformed JSON, rate limit, file too large, ...
      status = err.statusCode as number;
      code = status === 429 ? 'RATE_LIMITED' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST';
      message = status === 429 ? 'Too many requests, please slow down' : err.message;
    }

    if (status >= 500) request.log.error({ err }, 'request failed');
    void reply.status(status).send({
      error: { code, message, details, requestId: request.id },
    } satisfies ErrorBody);
  });
}
