/**
 * SERVER + BOT sharing one container: a user created over HTTP is visible to the bot.
 * Run:  npm run example:server-and-bot   (interactive console bot + HTTP on :3000)
 */
import { createApplication, registerShutdownHandlers } from '../../src/application/index.js';
import { MemoryBroker } from '../../src/infrastructure/broker/memory-broker.js';
import { MemoryCache } from '../../src/infrastructure/cache/memory-cache.js';
import { InMemoryDatabase } from '../../src/infrastructure/database/memory-database.js';
import { MemoryQueue } from '../../src/infrastructure/queue/memory-queue.js';
import { MemoryStorage } from '../../src/infrastructure/storage/memory-storage.js';
import { defaultModules } from '../../src/modules/index.js';
import { ConsoleBotProvider, MockBotProvider } from '../../src/transports/bot/index.js';
import { projectWorkers } from '../../src/workers/index.js';
import { check, exampleSetup, isSmoke, post } from '../_shared.js';

const { config, logger } = exampleSetup();
const provider = isSmoke ? new MockBotProvider() : new ConsoleBotProvider();
const queue = new MemoryQueue();

const app = await createApplication({
  config,
  logger,
  database: new InMemoryDatabase(),
  cache: new MemoryCache(),
  queue,
  broker: new MemoryBroker(),
  storage: new MemoryStorage(),
  modules: defaultModules,
  workers: projectWorkers,
  transports: { server: true, bot: { provider } },
});

await app.start();
const { host, port } = app.transports.server!.address();
console.log(`HTTP on http://${host}:${port}`);

if (provider instanceof MockBotProvider) {
  const url = `http://${host}:${port}`;
  const res = await post(`${url}/users`, {
    email: 'grace@example.com',
    name: 'Grace',
    password: 'password123',
  });
  const { data } = (await res.json()) as { data: { id: string } };
  check('user created over HTTP', res.status === 201);
  check(
    'bot sees it: /users',
    (await provider.simulateMessage('/users'))[0] === '1 registered user(s)',
  );
  check(
    'bot sees it: /user <id>',
    (await provider.simulateMessage(`/user ${data.id}`))[0] === 'Grace <grace@example.com>',
  );
  await queue.idle(); // the welcome-email queue worker ran because the user registered
  const stats = (await (await fetch(`${url}/workers/stats`)).json()) as {
    data: { stats: Record<string, { succeeded: number }> };
  };
  check('welcome email queue job ran', stats.data.stats.sendWelcome?.succeeded === 1);
  await app.stop();
} else {
  console.log('Type /help in this terminal, or use curl against the HTTP port. Ctrl+C to quit.');
  registerShutdownHandlers(app, logger, config.SHUTDOWN_TIMEOUT_MS);
}
