import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from '../../core/config.js';
import type { Resolver } from '../../core/container.js';
import type { Logger } from '../../core/logger.js';
import { registerErrorHandling } from './plugins/error-handler.js';
import { registerHooks } from './plugins/hooks.js';
import { registerSecurity } from './plugins/security.js';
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

/** Builds the Fastify instance: decorators -> hooks -> error handling -> security plugins -> routes. */
export async function createFastifyApp({
  services,
  config,
  logger,
  options = {},
}: CreateAppDeps): Promise<FastifyInstance> {
  // Fastify types a custom pino logger as its own generic; widen to the plain FastifyInstance used everywhere else.
  const app = Fastify({
    loggerInstance: logger, // the app's pino logger: one logging pipeline for everything
    bodyLimit: config.BODY_LIMIT_KB * 1024,
    requestIdHeader: 'x-request-id',
    requestIdLogLabel: 'requestId',
    forceCloseConnections: 'idle',
    trustProxy: config.TRUST_PROXY, // correct request.ip behind a proxy (rate limiting)
  }) as unknown as FastifyInstance;

  app.decorate('services', services);
  registerHooks(app);
  registerErrorHandling(app);
  await registerSecurity(app, config);

  await app.register(healthRoutes, { prefix: '/health' });
  if (options.includeDefaultRoutes ?? true) {
    await app.register(usersRoutes, { prefix: '/users' });
    await app.register(filesRoutes, { prefix: '/files' });
    await app.register(workersRoutes);
  }
  for (const register of options.routes ?? []) {
    await app.register(async (instance) => register(instance, services));
  }

  await app.ready();
  return app;
}
