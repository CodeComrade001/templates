import 'dotenv/config';
import { createApplication, registerShutdownHandlers } from './application/index.js';
import { loadConfig } from './core/config.js';
import { createLogger } from './core/logger.js';
import { createInfrastructure } from './infrastructure/factory.js';
import { defaultModules } from './modules/index.js';
import { projectWorkers } from './workers/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger({
    name: config.APP_NAME,
    level: config.LOG_LEVEL,
    pretty: config.LOG_PRETTY,
  });

  const app = await createApplication({
    config,
    logger,
    ...(await createInfrastructure(config, logger)), // database, cache, queue, broker, storage from env
    modules: defaultModules,
    workers: projectWorkers,
    transports: {
      server: config.TRANSPORTS.includes('server'),
      bot: config.TRANSPORTS.includes('bot'),
    },
  });

  registerShutdownHandlers(app, logger, config.SHUTDOWN_TIMEOUT_MS);
  await app.start();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
