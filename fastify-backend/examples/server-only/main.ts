/**
 * SERVER ONLY. Files needed: src/{core,application,infrastructure,modules,workers} + src/transports/server.
 * The bot transport is never imported. Run:  npm run example:server-only
 * Try:  curl -X POST localhost:3000/users -H 'content-type: application/json' \
 *            -d '{"email":"ada@example.com","name":"Ada","password":"password123"}'
 */
import { createApplication, registerShutdownHandlers } from '../../src/application/index.js';
import { MemoryCache } from '../../src/infrastructure/cache/memory-cache.js';
import { InMemoryDatabase } from '../../src/infrastructure/database/memory-database.js';
import { MemoryStorage } from '../../src/infrastructure/storage/memory-storage.js';
import { filesModule, usersModule } from '../../src/modules/index.js';
import { projectWorkers } from '../../src/workers/index.js';
import { check, exampleSetup, isSmoke, post } from '../_shared.js';

const { config, logger } = exampleSetup();

const app = await createApplication({
  config,
  logger,
  // Only what this app needs. No queue, broker or bot.
  database: new InMemoryDatabase(),
  cache: new MemoryCache(),
  storage: new MemoryStorage(),
  modules: [usersModule, filesModule],
  workers: projectWorkers,
  transports: { server: true, bot: false },
});

await app.start();
const { host, port } = app.transports.server!.address();
console.log(`server-only example listening on http://${host}:${port}`);

if (isSmoke) {
  const url = `http://${host}:${port}`;
  const created = await post(`${url}/users`, {
    email: 'ada@example.com',
    name: 'Ada',
    password: 'password123',
  });
  check('POST /users -> 201', created.status === 201);
  check('GET /health -> 200', (await fetch(`${url}/health`)).status === 200);
  check('bot transport is absent', app.transports.bot === undefined);
  await app.stop();
} else {
  registerShutdownHandlers(app, logger, config.SHUTDOWN_TIMEOUT_MS);
}
