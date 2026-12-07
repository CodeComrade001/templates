/**
 * BOT ONLY. Files needed: src/{core,application,infrastructure,modules,workers} + src/transports/bot.
 * Express is never imported and no port is opened. Run:  npm run example:bot-only
 * Then type in the terminal:  /help   /slug Hello World   /report 1 2 3   hello
 */
import { createApplication, registerShutdownHandlers } from '../../src/application/index.js';
import { InMemoryDatabase } from '../../src/infrastructure/database/memory-database.js';
import { usersModule } from '../../src/modules/index.js';
import { ConsoleBotProvider, MockBotProvider } from '../../src/transports/bot/index.js';
import { projectWorkers } from '../../src/workers/index.js';
import { check, exampleSetup, isSmoke } from '../_shared.js';

const { config, logger } = exampleSetup();

// Smoke mode drives a mock provider from code; interactive mode chats in your terminal.
const provider = isSmoke ? new MockBotProvider() : new ConsoleBotProvider();

const app = await createApplication({
  config,
  logger,
  database: new InMemoryDatabase(),
  modules: [usersModule],
  workers: projectWorkers,
  transports: { server: false, bot: { provider } },
});

await app.start();

if (provider instanceof MockBotProvider) {
  check('/ping -> pong', (await provider.simulateMessage('/ping'))[0] === 'pong');
  check(
    '/slug works (inline worker)',
    (await provider.simulateMessage('/slug Hello World'))[0] === 'hello-world',
  );
  check(
    '/report works (child process)',
    /count=3 sum=6/.test((await provider.simulateMessage('/report 1 2 3'))[0] ?? ''),
  );
  check('server transport is absent', app.transports.server === undefined);
  await app.stop();
} else {
  console.log('bot-only example running. Type /help (Ctrl+C to quit).');
  registerShutdownHandlers(app, logger, config.SHUTDOWN_TIMEOUT_MS);
}
