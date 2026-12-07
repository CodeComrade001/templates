import type { HealthStatus } from '../../core/types.js';
import type { Cache } from './cache.js';

export class MemoryCache implements Cache {
  readonly name = 'memory-cache';
  private readonly store = new Map<string, { value: unknown; expiresAt?: number }>();
  /** Clock is injectable so TTL behaviour is testable without sleeping. */
  constructor(private readonly now: () => number = Date.now) {}

  async connect(): Promise<void> {}
  async close(): Promise<void> {
    this.store.clear();
  }
  async health(): Promise<HealthStatus> {
    return { ok: true };
  }
  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return structuredClone(entry.value) as T;
  }
  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.store.set(key, {
      value: structuredClone(value),
      expiresAt: ttlSeconds ? this.now() + ttlSeconds * 1000 : undefined,
    });
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}
