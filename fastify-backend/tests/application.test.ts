import { describe, expect, it, vi } from 'vitest';
import { createApplication } from '../src/application/index.js';
import { Container, createToken } from '../src/core/container.js';
import { DependencyError, InfrastructureError } from '../src/core/errors.js';
import type { AppModule } from '../src/core/module.js';
import { DATABASE, EVENTS } from '../src/core/tokens.js';
import { MemoryCache } from '../src/infrastructure/cache/memory-cache.js';
import { InMemoryDatabase } from '../src/infrastructure/database/memory-database.js';
import type { Database } from '../src/infrastructure/database/database.js';
import { MockBotProvider } from '../src/transports/bot/index.js';
import { USER_SERVICE, usersModule } from '../src/modules/users/users.module.js';
import { baseUrl, buildTestApp, memoryInfra, silentLogger, testConfig } from './helpers.js';

describe('transport selection', () => {
  it('server-only: HTTP is up, no bot is created', async () => {
    const { app } = await buildTestApp({ transports: { server: true } });
    await app.start();
    try {
      expect(app.transports.bot).toBeUndefined();
      const res = await fetch(`${baseUrl(app)}/health`);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: 'ok' });
    } finally {
      await app.stop();
    }
  });

  it('bot-only: the bot answers and no HTTP server exists', async () => {
    const provider = new MockBotProvider();
    const { app } = await buildTestApp({ transports: { bot: { provider } } });
    await app.start();
    try {
      expect(app.transports.server).toBeUndefined();
      expect(await provider.simulateMessage('/ping')).toEqual(['pong']);
    } finally {
      await app.stop();
    }
  });

  it('server + bot share the same services and data', async () => {
    const provider = new MockBotProvider();
    const { app } = await buildTestApp({ transports: { server: true, bot: { provider } } });
    await app.start();
    try {
      const created = await fetch(`${baseUrl(app)}/users`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'shared@example.com',
          name: 'Shared',
          password: 'password123',
        }),
      });
      const { data } = (await created.json()) as { data: { id: string } };
      expect(await provider.simulateMessage('/users')).toEqual(['1 registered user(s)']);
      expect(await provider.simulateMessage(`/user ${data.id}`)).toEqual([
        'Shared <shared@example.com>',
      ]);
    } finally {
      await app.stop();
    }
  });

  it('runs with no transports at all (workers/jobs only)', async () => {
    const { app } = await buildTestApp({ transports: {} });
    await app.start();
    expect(await app.workers.slugify.execute('Hello, World!')).toBe('hello-world');
    await app.stop();
  });
});

describe('custom transports', () => {
  it('starts and stops extra transports in order', async () => {
    const calls: string[] = [];
    const make = (name: string) => ({
      name,
      start: async () => void calls.push(`start:${name}`),
      stop: async () => void calls.push(`stop:${name}`),
    });
    const { app } = await buildTestApp({
      transports: {},
      extraTransports: [make('cron'), make('grpc')],
    });
    await app.start();
    await app.stop();
    expect(calls).toEqual(['start:cron', 'start:grpc', 'stop:grpc', 'stop:cron']);
  });

  it('passes the container to transport factories so they can use shared services', async () => {
    let seen = false;
    const { app } = await buildTestApp({
      transports: {},
      extraTransports: [
        (services) => ({
          name: 'uses-services',
          start: async () => void (seen = (await services.resolve(USER_SERVICE)) !== undefined),
          stop: async () => undefined,
        }),
      ],
    });
    await app.start();
    expect(seen).toBe(true);
    await app.stop();
  });
});

describe('infrastructure is optional', () => {
  it('starts without cache, queue, broker and storage when modules do not need them', async () => {
    const app = await createApplication({
      config: testConfig(),
      logger: silentLogger(),
      database: new InMemoryDatabase(),
      modules: [usersModule],
      transports: { server: true },
    });
    await app.start();
    const res = await fetch(`${baseUrl(app)}/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', name: 'A', password: 'password123' }),
    });
    expect(res.status).toBe(201);
    const ready = await (await fetch(`${baseUrl(app)}/health/ready`)).json();
    expect(Object.keys((ready as { checks: object }).checks)).toEqual(['database']);
    await app.stop();
  });

  it('reports a clear error when a module needs infrastructure that was not provided', async () => {
    const app = await createApplication({
      config: testConfig(),
      logger: silentLogger(),
      modules: [usersModule],
    });
    await app.start();
    await expect(app.container.resolve(USER_SERVICE)).rejects.toThrow(
      /Token\(database\) is not registered/,
    );
    await app.stop();
  });

  it('enqueues the welcome email only when a queue exists (module stays a no-op otherwise)', async () => {
    const { app, infra } = await buildTestApp({ transports: {} });
    await app.start();
    const users = await app.container.resolve(USER_SERVICE);
    await users.register({ email: 'q@example.com', name: 'Q', password: 'password123' });
    await infra.queue.idle();
    expect(app.workers.sendWelcome.name).toBe('sendWelcome');
    const stats = (await import('../src/core/tokens.js')).WORKER_RUNTIME;
    expect((await app.container.resolve(stats)).tracker.stats().sendWelcome).toMatchObject({
      succeeded: 1,
    });
    await app.stop();
  });
});

describe('lifecycle', () => {
  it('connects infrastructure on start and closes it in reverse order on stop', async () => {
    const order: string[] = [];
    const track = <T extends { connect(): Promise<void>; close(): Promise<void> }>(
      label: string,
      item: T,
    ): T => {
      const connect = item.connect.bind(item);
      const close = item.close.bind(item);
      item.connect = async () => (order.push(`+${label}`), connect());
      item.close = async () => (order.push(`-${label}`), close());
      return item;
    };
    const infra = memoryInfra();
    const app = await createApplication({
      config: testConfig(),
      logger: silentLogger(),
      database: track('database', infra.database),
      cache: track('cache', infra.cache),
      storage: track('storage', infra.storage),
    });
    await app.start();
    expect(app.state).toBe('running');
    await app.stop();
    expect(app.state).toBe('stopped');
    expect(order).toEqual(['+database', '+cache', '+storage', '-storage', '-cache', '-database']);
  });

  it('graceful shutdown: server stops accepting requests, bot stops, stop() is idempotent', async () => {
    const provider = new MockBotProvider();
    const { app } = await buildTestApp({ transports: { server: true, bot: { provider } } });
    await app.start();
    const url = baseUrl(app);
    await Promise.all([app.stop(), app.stop()]);
    await app.stop();
    expect(app.state).toBe('stopped');
    await expect(fetch(`${url}/health`)).rejects.toThrow();
    await expect(provider.simulateMessage('/ping')).rejects.toBeInstanceOf(InfrastructureError);
  });

  it('shutdown lets an in-flight request finish', async () => {
    const slowModule: AppModule = {
      name: 'slow',
      register() {},
    };
    const { app } = await buildTestApp({
      modules: [slowModule],
      transports: {
        server: {
          routes: [
            (fastify) => {
              fastify.get('/slow', async () => {
                await new Promise((r) => setTimeout(r, 150));
                return { ok: true };
              });
            },
          ],
        },
      },
    });
    await app.start();
    const inflight = fetch(`${baseUrl(app)}/slow`).then((r) => r.json());
    await new Promise((r) => setTimeout(r, 30));
    await app.stop();
    expect(await inflight).toEqual({ ok: true });
  });

  it('rolls back already-connected infrastructure when one component fails to initialize', async () => {
    const infra = memoryInfra();
    const closed: string[] = [];
    const closeCache = infra.cache.close.bind(infra.cache);
    infra.cache.close = async () => (closed.push('cache'), closeCache());
    const failing: Database = {
      name: 'broken-db',
      connect: async () => {
        throw new Error('ECONNREFUSED');
      },
      close: async () => undefined,
      health: async () => ({ ok: false }),
      collection: () => {
        throw new Error('unused');
      },
    };
    const app = await createApplication({
      config: testConfig(),
      logger: silentLogger(),
      cache: infra.cache,
      database: failing, // connects first in the fixed order, so use storage failure below
    });
    // database connects first, so nothing is connected yet; make the cache connect first by failing storage instead
    await expect(app.start()).rejects.toThrow(
      /database \(broken-db\) failed to initialize: ECONNREFUSED/,
    );
    expect(app.state).toBe('stopped');

    const app2 = await createApplication({
      config: testConfig(),
      logger: silentLogger(),
      database: new InMemoryDatabase(),
      cache: infra.cache,
      storage: {
        name: 'broken-storage',
        connect: async () => {
          throw new InfrastructureError('disk full');
        },
        close: async () => undefined,
        health: async () => ({ ok: false }),
        put: async () => undefined,
        get: async () => null,
        delete: async () => false,
        exists: async () => false,
      },
    });
    await expect(app2.start()).rejects.toThrow('disk full');
    expect(closed).toEqual(['cache']); // cache was connected, then rolled back
    expect(app2.state).toBe('stopped');
  });

  it('rolls back when a transport cannot start (port already in use)', async () => {
    const first = await buildTestApp({ transports: { server: true } });
    await first.app.start();
    const port = first.app.transports.server!.address().port;
    const second = await buildTestApp({
      env: { PORT: String(port) },
      transports: { server: true },
    });
    await expect(second.app.start()).rejects.toBeInstanceOf(InfrastructureError);
    expect(second.app.state).toBe('stopped');
    await first.app.stop();
  });

  it('cannot be started twice', async () => {
    const { app } = await buildTestApp();
    await app.start();
    await expect(app.start()).rejects.toThrow(/state "running"/);
    await app.stop();
  });

  it('emits lifecycle events and lets modules hook start/stop', async () => {
    const seen: string[] = [];
    const mod: AppModule = {
      name: 'hooks',
      register: () => void seen.push('register'),
      onStart: () => void seen.push('onStart'),
      onStop: () => void seen.push('onStop'),
    };
    const { app } = await buildTestApp({ modules: [mod] });
    const events = await app.container.resolve(EVENTS);
    events.on('app:started', () => void seen.push('started'));
    events.on('app:stopping', () => void seen.push('stopping'));
    await app.start();
    await app.stop();
    expect(seen).toEqual(['register', 'onStart', 'started', 'stopping', 'onStop']);
  });
});

describe('composition without the application', () => {
  it('modules can be used with a bare container (business logic has no framework dependency)', async () => {
    const container = new Container();
    const db = new InMemoryDatabase();
    await db.connect();
    const cache = new MemoryCache();
    const { LOGGER, CONFIG, CACHE } = await import('../src/core/tokens.js');
    const { EventBus } = await import('../src/core/events.js');
    container
      .registerValue(CONFIG, testConfig())
      .registerValue(LOGGER, silentLogger())
      .registerValue(EVENTS, new EventBus())
      .registerValue(DATABASE, db)
      .registerValue(CACHE, cache);
    await usersModule.register(container);
    const users = await container.resolve(USER_SERVICE);
    const u = await users.register({
      email: 'Bare@Example.com',
      name: ' Bare ',
      password: 'password123',
    });
    expect(u).toMatchObject({ email: 'bare@example.com', name: 'Bare' });
    expect(u).not.toHaveProperty('passwordHash');
    await expect(users.verifyCredentials('bare@example.com', 'wrong-password')).rejects.toThrow(
      'Invalid credentials',
    );
    expect(await users.verifyCredentials('bare@example.com', 'password123')).toMatchObject({
      id: u.id,
    });
    const missing = createToken<string>('missing');
    await expect(container.resolve(missing)).rejects.toBeInstanceOf(DependencyError);
    vi.restoreAllMocks();
  });
});
