import compress from '@fastify/compress';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { filterXSS } from 'xss';
import type { AppConfig } from '../../../core/config.js';
import { mapStrings } from '../../../core/utils.js';

/**
 * Strips dangerous HTML/JS from every string in the parsed JSON body (`xss` package, allow-list based).
 * Runs in the `preValidation` hook, i.e. after parsing and before your handler. Keys listed in `skipKeys`
 * (passwords by default) are never altered.
 */
export const xssSanitizer = fp<{ skipKeys?: string[] }>(
  async (app, { skipKeys = ['password'] }) => {
    app.addHook('preValidation', async (request) => {
      if (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body)) {
        request.body = mapStrings(request.body, (s, key) =>
          key && skipKeys.includes(key) ? s : filterXSS(s),
        );
      }
    });
  },
  { name: 'xss-sanitizer' },
);

/** Registers the Fastify-native security plugins in a deliberate order. */
export async function registerSecurity(app: FastifyInstance, config: AppConfig): Promise<void> {
  await app.register(helmet);
  const origins = config.CORS_ORIGINS.trim();
  await app.register(cors, {
    origin: origins === '*' ? '*' : origins.split(',').map((o) => o.trim()),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(compress);
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW_MS,
  });
  await app.register(multipart, {
    limits: { fileSize: Math.floor(config.MAX_UPLOAD_MB * 1024 * 1024), files: 1 },
  });
  await app.register(xssSanitizer);
}
