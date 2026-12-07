import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { WORKER_RUNTIME } from '../../../core/tokens.js';
import { resolveWorkers } from '../../../infrastructure/workers/index.js';
import type { ProjectWorkers } from '../../../workers/index.js';

const reportBody = z.object({
  title: z.string().min(1).max(100),
  values: z.array(z.number()).min(1).max(10_000),
});

export const workersRoutes: FastifyPluginAsync = async (app) => {
  /** Runs in a separate OS process: `pid` differs from the API's pid. */
  app.post('/reports', async (request) => {
    const workers = await resolveWorkers<ProjectWorkers>(app.services);
    return { data: await workers.buildReport.execute(reportBody.parse(request.body)) };
  });

  app.get('/workers/stats', async () => {
    const runtime = await app.services.resolve(WORKER_RUNTIME);
    return { data: { stats: runtime.tracker.stats(), recent: runtime.tracker.recent(10) } };
  });
};
