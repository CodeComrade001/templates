import type { AppConfig } from '../core/config.js';
import { Container, type Resolver } from '../core/container.js';
import { InfrastructureError, errorMessage } from '../core/errors.js';
import { EventBus } from '../core/events.js';
import type { Logger } from '../core/logger.js';
import type { AppModule } from '../core/module.js';
import {
  BROKER,
  CACHE,
  CONFIG,
  DATABASE,
  EVENTS,
  LOGGER,
  QUEUE,
  STORAGE,
  WORKER_RUNTIME,
  WORKERS,
} from '../core/tokens.js';
import type { Connectable, Transport } from '../core/types.js';
import type { Database } from '../infrastructure/database/database.js';
import type { Cache } from '../infrastructure/cache/cache.js';
import type { JobQueue } from '../infrastructure/queue/queue.js';
import type { MessageBroker } from '../infrastructure/broker/broker.js';
import type { Storage } from '../infrastructure/storage/storage.js';
import {
  WorkerRuntime,
  type WorkerDefinitions,
  type Workers,
} from '../infrastructure/workers/index.js';
import type { BotTransport } from '../transports/bot/bot-transport.js';
import type { BotTransportOptions } from '../transports/bot/types.js';
import type { ServerTransport, ServerTransportOptions } from '../transports/server/index.js';

export interface ApplicationOptions<W extends WorkerDefinitions = Record<never, never>> {
  config: Readonly<AppConfig>;
  logger: Logger;

  // Infrastructure: every piece is optional. The application connects and closes what you pass.
  database?: Database;
  cache?: Cache;
  queue?: JobQueue;
  broker?: MessageBroker;
  storage?: Storage;

  modules?: AppModule[];
  workers?: W;
  transports?: {
    server?: boolean | ServerTransportOptions;
    bot?: boolean | BotTransportOptions;
  };
  /**
   * Your own transports (cron scheduler, gRPC, WebSocket, ...): a `Transport`, or a factory that receives
   * the container so the transport can use shared services.
   * Started after the built-in ones and stopped first, in reverse order.
   */
  extraTransports?: Array<Transport | ((services: Resolver) => Transport)>;
}

export type ApplicationState = 'created' | 'starting' | 'running' | 'stopping' | 'stopped';

export interface Application<W extends WorkerDefinitions = Record<never, never>> {
  readonly container: Container;
  readonly workers: Workers<W>;
  readonly events: EventBus;
  readonly logger: Logger;
  readonly transports: { server?: ServerTransport; bot?: BotTransport };
  readonly state: ApplicationState;
  start(): Promise<void>;
  /** Idempotent; safe to call from signal handlers and after a failed start. */
  stop(): Promise<void>;
}

/**
 * Composition root. It wires what you give it and loads a transport's code only when it is enabled,
 * so a bot-only app never imports the HTTP framework (and vice versa).
 */
export async function createApplication<W extends WorkerDefinitions = Record<never, never>>(
  options: ApplicationOptions<W>,
): Promise<Application<W>> {
  const { config, logger } = options;
  const container = new Container();
  const events = new EventBus(logger);
  const modules = options.modules ?? [];

  container.registerValue(CONFIG, config);
  container.registerValue(LOGGER, logger);
  container.registerValue(EVENTS, events);

  // Infrastructure the caller supplied, in connection order. Registered by value: the Application
  // (not the container) connects and closes them, so ownership stays in one place.
  const infra: Array<{ item: Connectable; label: string }> = [];
  const add = <T extends Connectable>(
    label: string,
    item: T | undefined,
    register: (c: Container, v: T) => void,
  ) => {
    if (!item) return;
    register(container, item);
    infra.push({ item, label });
  };
  add('database', options.database, (c, v) => c.registerValue(DATABASE, v as Database));
  add('cache', options.cache, (c, v) => c.registerValue(CACHE, v as Cache));
  add('storage', options.storage, (c, v) => c.registerValue(STORAGE, v as Storage));
  add('broker', options.broker, (c, v) => c.registerValue(BROKER, v as MessageBroker));
  add('queue', options.queue, (c, v) => c.registerValue(QUEUE, v as JobQueue));

  const runtime = new WorkerRuntime({
    logger: logger.child({ component: 'workers' }),
    defaultTimeoutMs: config.WORKER_DEFAULT_TIMEOUT_MS,
    queue: options.queue,
  });
  const workers = runtime.build(options.workers ?? ({} as W));
  container.registerValue(WORKERS, workers);
  container.registerValue(WORKER_RUNTIME, runtime);

  for (const m of modules) await m.register(container);

  const transports: { server?: ServerTransport; bot?: BotTransport } = {};
  const { server, bot } = options.transports ?? {};
  if (server) {
    const { createServerTransport } = await import('../transports/server/index.js');
    transports.server = await createServerTransport({
      services: container,
      config,
      logger,
      options: server === true ? {} : server,
    });
  }
  if (bot) {
    const { createBotTransport } = await import('../transports/bot/index.js');
    transports.bot = await createBotTransport({
      services: container,
      config,
      logger,
      options: bot === true ? {} : bot,
    });
  }
  const transportList: Transport[] = [
    transports.server,
    transports.bot,
    ...(options.extraTransports ?? []).map((t) => (typeof t === 'function' ? t(container) : t)),
  ].filter((t) => !!t);

  let state: ApplicationState = 'created';
  const connected: Array<{ item: Connectable; label: string }> = [];
  const startedModules: AppModule[] = [];
  const startedTransports: Transport[] = [];
  let runtimeStarted = false;
  let stopping: Promise<void> | undefined;

  async function teardown(): Promise<void> {
    const errors: unknown[] = [];
    const attempt = async (what: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (err) {
        errors.push(err);
        logger.error({ err, step: what }, 'error during shutdown step');
      }
    };
    for (const t of startedTransports.splice(0).reverse())
      await attempt(`transport:${t.name}`, () => t.stop());
    if (runtimeStarted) await attempt('workers', () => runtime.stop());
    runtimeStarted = false;
    for (const m of startedModules.splice(0).reverse())
      await attempt(`module:${m.name}`, async () => m.onStop?.(container));
    for (const c of connected.splice(0).reverse())
      await attempt(`infra:${c.label}`, () => c.item.close());
    for (const err of await container.dispose()) {
      errors.push(err);
      logger.error({ err }, 'error disposing dependency');
    }
    if (errors.length > 0) throw errors[0];
  }

  const app: Application<W> = {
    container,
    workers,
    events,
    logger,
    transports,
    get state() {
      return state;
    },

    async start() {
      if (state !== 'created') throw new Error(`Cannot start an application in state "${state}"`);
      state = 'starting';
      await events.emit('app:starting', {});
      try {
        for (const entry of infra) {
          try {
            await entry.item.connect();
          } catch (cause) {
            throw cause instanceof InfrastructureError
              ? cause
              : new InfrastructureError(
                  `${entry.label} (${entry.item.name}) failed to initialize: ${errorMessage(cause)}`,
                  { cause },
                );
          }
          connected.push(entry);
          logger.info(
            { component: entry.label, impl: entry.item.name },
            'infrastructure connected',
          );
        }
        for (const m of modules) {
          await m.onStart?.(container);
          startedModules.push(m);
        }
        await runtime.start();
        runtimeStarted = true;
        for (const t of transportList) {
          await t.start();
          startedTransports.push(t);
        }
      } catch (err) {
        logger.error({ err }, 'application failed to start; rolling back');
        await teardown().catch(() => undefined);
        state = 'stopped';
        throw err;
      }
      state = 'running';
      await events.emit('app:started', {});
      logger.info({ transports: transportList.map((t) => t.name) }, 'application started');
    },

    stop() {
      if (stopping) return stopping;
      if (state === 'stopped') return Promise.resolve();
      stopping = (async () => {
        state = 'stopping';
        await events.emit('app:stopping', {});
        try {
          await teardown();
        } finally {
          state = 'stopped';
          await events.emit('app:stopped', {});
          events.clear();
          logger.info('application stopped');
        }
      })();
      return stopping;
    },
  };
  return app;
}
