import { Router } from 'express';
import { z } from 'zod';
import type { Resolver } from '../../../core/container.js';
import { WORKER_RUNTIME } from '../../../core/tokens.js';
import { resolveWorkers } from '../../../infrastructure/workers/index.js';
import type { ProjectWorkers } from '../../../workers/index.js';

const reportBody = z.object({
  title: z.string().min(1).max(100),
  values: z.array(z.number()).min(1).max(10_000),
});

export function workersRoutes(services: Resolver): Router {
  const router = Router();

  /** Runs in a separate OS process: `pid` differs from the API's pid. */
  router.post('/reports', async (req, res) => {
    const workers = await resolveWorkers<ProjectWorkers>(services);
    res.json({ data: await workers.buildReport.execute(reportBody.parse(req.body)) });
  });

  router.get('/workers/stats', async (_req, res) => {
    const runtime = await services.resolve(WORKER_RUNTIME);
    res.json({ data: { stats: runtime.tracker.stats(), recent: runtime.tracker.recent(10) } });
  });
  return router;
}
