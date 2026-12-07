import type { FastifyPluginAsync } from 'fastify';
import { collectHealth } from '../../../application/health.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  /** Liveness: the process is up. Logged at warn level so probes do not flood the logs. */
  app.get('/', { logLevel: 'warn' }, async () => ({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
  }));

  /** Readiness: every registered infrastructure component answers its health check. */
  app.get('/ready', { logLevel: 'warn' }, async (_request, reply) => {
    const { ok, checks } = await collectHealth(app.services);
    return reply.status(ok ? 200 : 503).send({ status: ok ? 'ready' : 'degraded', checks });
  });
};
