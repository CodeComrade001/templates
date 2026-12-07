import type { AppModule } from '../../core/module.js';
import { EVENTS, LOGGER, QUEUE } from '../../core/tokens.js';
import { resolveWorkers } from '../../infrastructure/workers/index.js';
import type { ProjectWorkers } from '../../workers/index.js';

/**
 * Event-driven example: when a user registers, enqueue a welcome email *if a queue exists*.
 * Without a queue the module is a no-op, so it never forces infrastructure on you.
 */
export const notificationsModule: AppModule = {
  name: 'notifications',
  async register() {},
  async onStart(r) {
    if (!r.has(QUEUE)) return;
    const [events, logger, workers] = await Promise.all([
      r.resolve(EVENTS),
      r.resolve(LOGGER),
      resolveWorkers<ProjectWorkers>(r),
    ]);
    events.on('user:registered', async ({ userId, email }) => {
      await workers.sendWelcome.enqueue({ userId, email });
      logger.debug({ userId }, 'welcome email queued');
    });
  },
};
