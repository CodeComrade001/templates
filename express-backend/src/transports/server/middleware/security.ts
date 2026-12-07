import compression from 'compression';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { filterXSS } from 'xss';
import type { AppConfig } from '../../../core/config.js';
import { mapStrings } from '../../../core/utils.js';

export const securityHeaders = (): RequestHandler => helmet();
export const compress = (): RequestHandler => compression();

export function corsMiddleware(config: AppConfig): RequestHandler {
  const origins = config.CORS_ORIGINS.trim();
  return cors({
    origin: origins === '*' ? '*' : origins.split(',').map((o) => o.trim()),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
}

export function rateLimiter(config: AppConfig): RequestHandler {
  return rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down' } },
  });
}

/**
 * Strips dangerous HTML/JS from every string in req.body (the `xss` package, allow-list based).
 * Passwords are skipped so they are never altered. Query strings are read-only in Express 5; validate
 * them with zod at the route instead.
 */
export function xssSanitizer(skipKeys: string[] = ['password']): RequestHandler {
  return (req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = mapStrings(req.body, (s, key) =>
        key && skipKeys.includes(key) ? s : filterXSS(s),
      );
    }
    next();
  };
}
