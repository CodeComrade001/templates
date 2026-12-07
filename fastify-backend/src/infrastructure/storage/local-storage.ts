import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { InfrastructureError, ValidationError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import type { Storage } from './storage.js';

/** Stores files under a root directory. Keys may contain "/" but can never escape the root. */
export class LocalStorage implements Storage {
  readonly name = 'local-storage';
  private readonly root: string;
  constructor(options: { directory: string }) {
    this.root = resolve(options.directory);
  }

  async connect(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true });
    } catch (cause) {
      throw new InfrastructureError(`Cannot create storage directory ${this.root}`, { cause });
    }
  }
  async close(): Promise<void> {}
  async health(): Promise<HealthStatus> {
    try {
      await access(this.root);
      return { ok: true };
    } catch {
      return { ok: false, details: `${this.root} is not accessible` };
    }
  }

  private path(key: string): string {
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new ValidationError('Invalid storage key');
    return full;
  }
  async put(key: string, data: Uint8Array): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data);
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  async delete(key: string): Promise<boolean> {
    const existed = await this.exists(key);
    await rm(this.path(key), { force: true });
    return existed;
  }
  async exists(key: string): Promise<boolean> {
    try {
      await access(this.path(key));
      return true;
    } catch {
      return false;
    }
  }
}
