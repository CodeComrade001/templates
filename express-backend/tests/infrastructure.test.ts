import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError, InfrastructureError, ValidationError } from '../src/core/errors.js';
import { MemoryBroker } from '../src/infrastructure/broker/memory-broker.js';
import { MemoryCache } from '../src/infrastructure/cache/memory-cache.js';
import { InMemoryDatabase } from '../src/infrastructure/database/memory-database.js';
import { MemoryQueue } from '../src/infrastructure/queue/memory-queue.js';
import { LocalStorage } from '../src/infrastructure/storage/local-storage.js';
import { MemoryStorage } from '../src/infrastructure/storage/memory-storage.js';
import { sleep } from '../src/core/utils.js';

describe('InMemoryDatabase', () => {
  interface Item {
    id: string;
    color: string;
    qty: number;
  }
  it('supports CRUD, filtering and conflicts', async () => {
    const db = new InMemoryDatabase();
    await db.connect();
    const items = db.collection<Item>('items');
    await items.insert({ id: '1', color: 'red', qty: 1 });
    await items.insert({ id: '2', color: 'blue', qty: 2 });
    await expect(items.insert({ id: '1', color: 'x', qty: 0 })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(await items.find({ color: 'blue' })).toEqual([{ id: '2', color: 'blue', qty: 2 }]);
    expect(await items.update('1', { qty: 5 })).toEqual({ id: '1', color: 'red', qty: 5 });
    expect(await items.update('nope', { qty: 5 })).toBeNull();
    expect(await items.delete('2')).toBe(true);
    expect(await items.findById('2')).toBeNull();
  });

  it('returns copies, never internal references', async () => {
    const db = new InMemoryDatabase();
    await db.connect();
    const c = db.collection<{ id: string; tags: string[] }>('c');
    await c.insert({ id: '1', tags: ['a'] });
    (await c.findById('1'))!.tags.push('mutated');
    expect((await c.findById('1'))!.tags).toEqual(['a']);
  });

  it('enforces the connection lifecycle and validates collection names', async () => {
    const db = new InMemoryDatabase();
    const c = db.collection<{ id: string }>('c');
    await expect(c.find()).rejects.toBeInstanceOf(InfrastructureError);
    expect(await db.health()).toMatchObject({ ok: false });
    expect(() => db.collection('bad name; drop table')).toThrow();
  });
});

describe('MemoryCache', () => {
  it('expires entries using the injected clock', async () => {
    let now = 1_000;
    const cache = new MemoryCache(() => now);
    await cache.set('k', { a: 1 }, 10);
    expect(await cache.get('k')).toEqual({ a: 1 });
    now += 10_001;
    expect(await cache.get('k')).toBeUndefined();
    await cache.set('forever', 1);
    now += 1e9;
    expect(await cache.get('forever')).toBe(1);
  });
});

describe('MemoryQueue', () => {
  it('delivers messages to a consumer with bounded concurrency', async () => {
    const q = new MemoryQueue();
    await q.connect();
    let active = 0;
    let peak = 0;
    const seen: number[] = [];
    await q.consume<number>(
      'jobs',
      async (n) => {
        active++;
        peak = Math.max(peak, active);
        await sleep(10);
        seen.push(n);
        active--;
      },
      { concurrency: 2 },
    );
    for (let i = 0; i < 6; i++) await q.enqueue('jobs', i);
    await q.idle();
    expect(seen.sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
  });

  it('holds messages until a consumer attaches', async () => {
    const q = new MemoryQueue();
    await q.connect();
    await q.enqueue('later', 'x');
    const got: string[] = [];
    await q.consume<string>('later', async (m) => void got.push(m));
    await q.idle();
    expect(got).toEqual(['x']);
  });

  it('retries failures then dead-letters', async () => {
    const q = new MemoryQueue();
    await q.connect();
    let attempts = 0;
    await q.consume(
      'flaky',
      async () => {
        attempts++;
        throw new Error('nope');
      },
      { maxAttempts: 3 },
    );
    await q.enqueue('flaky', { id: 1 });
    await q.idle();
    expect(attempts).toBe(3);
    expect(q.deadLetters).toEqual([{ queue: 'flaky', payload: { id: 1 }, attempts: 3 }]);
  });
});

describe('MemoryBroker', () => {
  it('fans out to every subscriber and isolates failing ones', async () => {
    const errors: string[] = [];
    const broker = new MemoryBroker((_e, topic) => errors.push(topic));
    await broker.connect();
    const a: unknown[] = [];
    const b: unknown[] = [];
    await broker.subscribe('t', (m) => void a.push(m));
    await broker.subscribe('t', () => {
      throw new Error('subscriber bug');
    });
    const sub = await broker.subscribe('t', (m) => void b.push(m));
    await broker.publish('t', { n: 1 });
    expect(a).toEqual([{ n: 1 }]);
    expect(errors).toEqual(['t']);
    await sub.stop();
    await broker.publish('t', { n: 2 });
    expect(b).toEqual([{ n: 1 }]);
    expect(a).toHaveLength(2);
  });
});

describe('Storage', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('MemoryStorage round-trips bytes', async () => {
    const s = new MemoryStorage();
    await s.put('a.txt', Buffer.from('hi'));
    expect((await s.get('a.txt'))?.toString()).toBe('hi');
    expect(await s.exists('a.txt')).toBe(true);
    expect(await s.delete('a.txt')).toBe(true);
    expect(await s.get('a.txt')).toBeNull();
  });

  it('LocalStorage persists to disk and blocks path traversal', async () => {
    dir = await mkdtemp(join(tmpdir(), 'storage-'));
    const s = new LocalStorage({ directory: join(dir, 'nested') });
    await s.connect();
    await s.put('folder/a.bin', Buffer.from([1, 2, 3]));
    expect([...((await s.get('folder/a.bin')) ?? [])]).toEqual([1, 2, 3]);
    expect(await s.get('missing')).toBeNull();
    await expect(s.put('../escape.txt', Buffer.from('x'))).rejects.toBeInstanceOf(ValidationError);
    expect(await s.delete('folder/a.bin')).toBe(true);
    expect(await s.health()).toEqual({ ok: true });
  });
});
