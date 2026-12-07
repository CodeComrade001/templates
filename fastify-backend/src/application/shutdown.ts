import type { Logger } from '../core/logger.js';

/** Installs SIGINT/SIGTERM handlers that stop the app gracefully, with a hard deadline. */
export function registerShutdownHandlers(
  app: { stop(): Promise<void> },
  logger: Logger,
  timeoutMs = 10_000,
  signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'],
): () => void {
  let shuttingDown = false;
  const handler = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutdown signal received');
    const force = setTimeout(() => {
      logger.error('graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, timeoutMs);
    force.unref();
    app.stop().then(
      () => process.exit(0),
      (err) => {
        logger.error({ err }, 'error during shutdown');
        process.exit(1);
      },
    );
  };
  for (const s of signals) process.on(s, handler);
  return () => signals.forEach((s) => process.off(s, handler));
}
