/**
 * Opt-in tests against REAL services. Start them first (see README "Docker"):
 *   docker compose up -d postgres mongo redis rabbitmq
 *   TEST_POSTGRES_URL=postgres://app:app@localhost:5432/app TEST_MONGODB_URI=mongodb://localhost:27017/app \
 *   TEST_REDIS_URL=redis://localhost:6379 TEST_RABBITMQ_URL=amqp://app:app@localhost:5672 npm run test:integration
 * Each block is skipped unless its variable is set.
 */
import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Database } from '../src/infrastructure/database/database.js';

const { TEST_POSTGRES_URL, TEST_MONGODB_URI, TEST_REDIS_URL, TEST_RABBITMQ_URL } = process.env;

async function databaseContract(db: Database) {
  await db.connect();
  try {
    const col = db.collection<{ id: string; name: string; n: number }>(
      `it_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    );
    await col.insert({ id: 'a', name: 'alpha', n: 1 });
    await expect(col.insert({ id: 'a', name: 'dup', n: 2 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await col.findById('a')).toEqual({ id: 'a', name: 'alpha', n: 1 });
    expect(await col.find({ name: 'alpha' })).toHaveLength(1);
    expect(await col.update('a', { n: 9 })).toEqual({ id: 'a', name: 'alpha', n: 9 });
    expect(await col.delete('a')).toBe(true);
    expect(await col.findById('a')).toBeNull();
    expect((await db.health()).ok).toBe(true);
  } finally {
    await db.close();
  }
}

describe.skipIf(!TEST_POSTGRES_URL)('PostgresDatabase', () => {
  it('satisfies the Database contract', async () => {
    const { PostgresDatabase } =
      await import('../src/infrastructure/database/postgres-database.js');
    await databaseContract(new PostgresDatabase({ connectionString: TEST_POSTGRES_URL as string }));
  });
});

describe.skipIf(!TEST_MONGODB_URI)('MongoDatabase', () => {
  it('satisfies the Database contract', async () => {
    const { MongoDatabase } = await import('../src/infrastructure/database/mongo-database.js');
    await databaseContract(new MongoDatabase({ uri: TEST_MONGODB_URI as string }));
  });
});

describe.skipIf(!TEST_REDIS_URL)('RedisCache', () => {
  it('stores JSON with TTL', async () => {
    const { RedisCache } = await import('../src/infrastructure/cache/redis-cache.js');
    const cache = new RedisCache({ url: TEST_REDIS_URL as string, keyPrefix: 'it:' });
    await cache.connect();
    await cache.set('k', { a: 1 }, 30);
    expect(await cache.get('k')).toEqual({ a: 1 });
    await cache.delete('k');
    expect(await cache.get('k')).toBeUndefined();
    await cache.close();
  });
});

describe.skipIf(!TEST_RABBITMQ_URL)('RabbitMQ', () => {
  it('delivers queue jobs and broadcasts events', async () => {
    const { RabbitMqQueue } = await import('../src/infrastructure/queue/rabbitmq-queue.js');
    const { RabbitMqBroker } = await import('../src/infrastructure/broker/rabbitmq-broker.js');
    const queue = new RabbitMqQueue({ url: TEST_RABBITMQ_URL as string });
    const broker = new RabbitMqBroker({ url: TEST_RABBITMQ_URL as string });
    await queue.connect();
    await broker.connect();
    const name = `it-${randomUUID()}`;
    const jobs: unknown[] = [];
    const events: unknown[] = [];
    await queue.consume(name, async (m) => void jobs.push(m));
    await broker.subscribe('it.topic', (m) => void events.push(m));
    await queue.enqueue(name, { job: 1 });
    await broker.publish('it.topic', { ev: 1 });
    await new Promise((r) => setTimeout(r, 500));
    expect(jobs).toEqual([{ job: 1 }]);
    expect(events).toEqual([{ ev: 1 }]);
    await queue.close();
    await broker.close();
  });
});
