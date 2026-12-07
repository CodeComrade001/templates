import {
  inlineWorker,
  processWorker,
  queueWorker,
  scriptPath,
  threadWorker,
  type Workers,
} from '../infrastructure/workers/index.js';
import type { BuildReportInput, BuildReportResult } from './build-report.script.js';
import type { ProcessFileInput, ProcessFileResult } from './process-file.script.js';

export interface WelcomeEmailJob {
  userId: string;
  email: string;
}

/**
 * Project-specific workers. Add yours here; they become `workers.<name>` everywhere
 * (`await workers.processFile.execute(payload)`), fully typed.
 */
export const projectWorkers = {
  /** Execution model 1 - plain async function on the main event loop (cheap, not parallel). */
  slugify: inlineWorker<string, string>({
    timeoutMs: 1_000,
    handler: (text) =>
      text
        .normalize('NFKD')
        .replace(/[^\w\s-]/g, '')
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '-'),
  }),

  /** Execution model 3 - worker thread (CPU-bound, shares the process). */
  processFile: threadWorker<ProcessFileInput, ProcessFileResult>({
    script: scriptPath(import.meta.url, './process-file.script'),
    timeoutMs: 15_000,
    concurrency: 4,
  }),

  /** Execution model 4 - separate process (isolation, killable). */
  buildReport: processWorker<BuildReportInput, BuildReportResult>({
    script: scriptPath(import.meta.url, './build-report.script'),
    timeoutMs: 15_000,
    concurrency: 2,
  }),

  /** Execution model 2 - queue-based background job: `await workers.sendWelcome.enqueue({...})`. */
  sendWelcome: queueWorker<WelcomeEmailJob>({
    queue: 'welcome-email',
    concurrency: 2,
    maxAttempts: 3,
    handler: async (job, ctx) => {
      // Replace with a real mail provider call. The handler must throw to trigger a retry.
      ctx.logger.info({ userId: job.userId, to: job.email }, 'sending welcome email');
    },
  }),
};

export type ProjectWorkers = Workers<typeof projectWorkers>;
