import { Redis } from 'ioredis';
import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import type { Cache } from './cache.js';

export class RedisCache implements Cache {
  readonly name = 'redis';
  private client?: Redis;
  constructor(private readonly options: { url: string; keyPrefix?: string }) {}

  async connect(): Promise<void> {
    const client = new Redis(this.options.url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null, // fail fast on startup instead of retrying forever
      keyPrefix: this.options.keyPrefix,
    });
    client.on('error', () => undefined); // surfaced through connect()/health(), not as unhandled events
    try {
      await client.connect();
      await client.ping();
    } catch (cause) {
      client.disconnect();
      throw new InfrastructureError('Redis connection failed', { cause });
    }
    this.client = client;
  }
  async close(): Promise<void> {
    const client = this.client;
    this.client = undefined;
    await client?.quit().catch(() => client.disconnect());
  }
  async health(): Promise<HealthStatus> {
    try {
      await this.redis().ping();
      return { ok: true };
    } catch (e) {
      return { ok: false, details: e instanceof Error ? e.message : String(e) };
    }
  }
  private redis(): Redis {
    if (!this.client) throw new InfrastructureError('RedisCache is not connected');
    return this.client;
  }
  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.redis().get(key);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  }
  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const raw = JSON.stringify(value);
    if (ttlSeconds) await this.redis().set(key, raw, 'EX', ttlSeconds);
    else await this.redis().set(key, raw);
  }
  async delete(key: string): Promise<void> {
    await this.redis().del(key);
  }
}
