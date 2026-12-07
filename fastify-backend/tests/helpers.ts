import { createApplication, type ApplicationOptions } from '../src/application/index.js';
import { loadConfig, type AppConfig } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';
import { MemoryBroker } from '../src/infrastructure/broker/memory-broker.js';
import { MemoryCache } from '../src/infrastructure/cache/memory-cache.js';
import { InMemoryDatabase } from '../src/infrastructure/database/memory-database.js';
import { MemoryQueue } from '../src/infrastructure/queue/memory-queue.js';
import { MemoryStorage } from '../src/infrastructure/storage/memory-storage.js';
import type { WorkerDefinitions } from '../src/infrastructure/workers/index.js';
import { defaultModules } from '../src/modules/index.js';
import { projectWorkers } from '../src/workers/index.js';

export const testConfig = (overrides: Record<string, string> = {}): Readonly<AppConfig> =>
  loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PORT: '0',
    HOST: '127.0.0.1',
    BCRYPT_ROUNDS: '4',
    RATE_LIMIT_MAX: '1000',
    ...overrides,
  });

export const silentLogger = () => createLogger({ name: 'test', level: 'silent' });

export function memoryInfra() {
  return {
    database: new InMemoryDatabase(),
    cache: new MemoryCache(),
    queue: new MemoryQueue(),
    broker: new MemoryBroker(),
    storage: new MemoryStorage(),
  };
}

/** A fully wired app with in-memory infrastructure; pass overrides to change anything. */
export async function buildTestApp<W extends WorkerDefinitions = typeof projectWorkers>(
  overrides: Partial<ApplicationOptions<W>> & { env?: Record<string, string> } = {},
) {
  const { env, ...rest } = overrides;
  const infra = memoryInfra();
  const app = await createApplication({
    config: testConfig(env),
    logger: silentLogger(),
    ...infra,
    modules: defaultModules,
    workers: projectWorkers as unknown as W,
    ...rest,
  } as ApplicationOptions<W>);
  return { app, infra };
}

export function baseUrl(app: {
  transports: { server?: { address(): { host: string; port: number } } };
}): string {
  const a = app.transports.server?.address();
  if (!a) throw new Error('server transport is not running');
  return `http://${a.host}:${a.port}`;
}
