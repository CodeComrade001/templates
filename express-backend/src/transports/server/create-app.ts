import express, { type Express } from 'express';
import type { AppConfig } from '../../core/config.js';
import type { Resolver } from '../../core/container.js';
import type { Logger } from '../../core/logger.js';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requestLogging } from './middleware/request-context.js';
import {
  compress,
  corsMiddleware,
  rateLimiter,
  securityHeaders,
  xssSanitizer,
} from './middleware/security.js';
import { filesRoutes } from './routes/files.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { usersRoutes } from './routes/users.routes.js';
import { workersRoutes } from './routes/workers.routes.js';
import type { ServerTransportOptions } from './types.js';

export interface CreateAppDeps {
  services: Resolver;
  config: AppConfig;
  logger: Logger;
  options?: ServerTransportOptions;
}

/** Builds the Express app. Order matters: logging -> security -> parsing -> routes -> 404 -> errors. */
export async function createExpressApp({
  services,
  config,
  logger,
  options = {},
}: CreateAppDeps): Promise<Express> {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) app.set('trust proxy', 1); // one proxy hop: correct req.ip for rate limiting

  app.use(requestLogging(logger));
  app.use(securityHeaders());
  app.use(corsMiddleware(config));
  app.use(compress());
  app.use(rateLimiter(config));
  app.use(express.json({ limit: `${config.BODY_LIMIT_KB}kb` }));
  app.use(xssSanitizer());

  app.use('/health', healthRoutes(services));
  if (options.includeDefaultRoutes ?? true) {
    app.use('/users', usersRoutes(services));
    app.use('/files', filesRoutes(services, config));
    app.use('/', workersRoutes(services));
  }
  for (const register of options.routes ?? []) await register(app, services);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
