import { Router } from 'express';
import type { Resolver } from '../../../core/container.js';
import { collectHealth } from '../../../application/health.js';

export function healthRoutes(services: Resolver): Router {
  const router = Router();
  /** Liveness: the process is up. */
  router.get('/', (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
  });
  /** Readiness: every registered infrastructure component answers its health check. */
  router.get('/ready', async (_req, res) => {
    const { ok, checks } = await collectHealth(services);
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', checks });
  });
  return router;
}
