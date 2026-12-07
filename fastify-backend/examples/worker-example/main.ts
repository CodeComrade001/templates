/**
 * WORKERS: the four execution models side by side. Run:  npm run example:workers
 *   1 inline   - async function on the main event loop (NOT another thread)
 *   2 queue    - fire-and-forget job consumed in the background
 *   3 thread   - worker_threads, real parallelism for CPU-bound work
 *   4 process  - child process, isolation + killable
 */
import { createApplication } from '../../src/application/index.js';
import { WorkerError } from '../../src/core/errors.js';
import { WORKER_RUNTIME } from '../../src/core/tokens.js';
import { MemoryQueue } from '../../src/infrastructure/queue/memory-queue.js';
import { inlineWorker } from '../../src/infrastructure/workers/index.js';
import { projectWorkers } from '../../src/workers/index.js';
import { check, exampleSetup } from '../_shared.js';

const { config, logger } = exampleSetup({ LOG_LEVEL: 'warn' });
const queue = new MemoryQueue();

const app = await createApplication({
  config,
  logger,
  queue,
  // Project workers plus one defined inline right here: any object of worker definitions works.
  workers: {
    ...projectWorkers,
    neverFinishes: inlineWorker<void, void>({
      timeoutMs: 200,
      handler: (_i, ctx) =>
        new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve())),
    }),
  },
});
await app.start();
const { workers } = app;

// 1. inline
console.log('inline  :', await workers.slugify.execute('Hello, Wörld!'));

// 3. thread
const file = await workers.processFile.execute({
  name: 'demo.txt',
  data: new TextEncoder().encode('a\nb\nc\n'),
});
console.log('thread  :', file);

// 4. process (note the different pid)
const report = await workers.buildReport.execute({ title: 'demo', values: [3, 1, 2] });
console.log('process :', report, 'main pid =', process.pid);
check('process worker ran in another pid', report.pid !== process.pid);

// 2. queue: enqueue returns immediately; the consumer logs in the background
await workers.sendWelcome.enqueue({ userId: 'u1', email: 'demo@example.com' });
await queue.idle();

// Centralized error handling + timeout
const err = await workers.neverFinishes.execute().catch((e: unknown) => e);
check(
  'timeout surfaces as WorkerError',
  err instanceof WorkerError && /timed out/.test(err.message),
  (err as Error).message,
);

console.log('stats   :', (await app.container.resolve(WORKER_RUNTIME)).tracker.stats());
await app.stop();
