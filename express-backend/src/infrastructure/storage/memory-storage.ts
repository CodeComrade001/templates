import type { HealthStatus } from '../../core/types.js';
import type { Storage } from './storage.js';

export class MemoryStorage implements Storage {
  readonly name = 'memory-storage';
  private readonly files = new Map<string, Buffer>();
  async connect(): Promise<void> {}
  async close(): Promise<void> {
    this.files.clear();
  }
  async health(): Promise<HealthStatus> {
    return { ok: true };
  }
  async put(key: string, data: Uint8Array): Promise<void> {
    this.files.set(key, Buffer.from(data));
  }
  async get(key: string): Promise<Buffer | null> {
    const f = this.files.get(key);
    return f ? Buffer.from(f) : null;
  }
  async delete(key: string): Promise<boolean> {
    return this.files.delete(key);
  }
  async exists(key: string): Promise<boolean> {
    return this.files.has(key);
  }
}
