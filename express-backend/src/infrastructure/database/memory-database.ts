import { ConflictError, InfrastructureError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import { assertIdentifier, type Collection, type Database, type Document } from './database.js';

type Row = Record<string, unknown> & Document;

class MemoryCollection<T extends Document> implements Collection<T> {
  constructor(
    private readonly rows: Map<string, Row>,
    private readonly assertConnected: () => void,
  ) {}

  async insert(doc: T): Promise<T> {
    this.assertConnected();
    if (this.rows.has(doc.id)) throw new ConflictError(`Document ${doc.id} already exists`);
    this.rows.set(doc.id, structuredClone(doc) as Row);
    return structuredClone(doc);
  }
  async findById(id: string): Promise<T | null> {
    this.assertConnected();
    const row = this.rows.get(id);
    return row ? (structuredClone(row) as unknown as T) : null;
  }
  async find(filter: Partial<T> = {}): Promise<T[]> {
    this.assertConnected();
    const entries = Object.entries(filter);
    return [...this.rows.values()]
      .filter((r) => entries.every(([k, v]) => r[k] === v))
      .map((r) => structuredClone(r) as unknown as T);
  }
  async update(id: string, patch: Partial<Omit<T, 'id'>>): Promise<T | null> {
    this.assertConnected();
    const row = this.rows.get(id);
    if (!row) return null;
    Object.assign(row, structuredClone(patch));
    return structuredClone(row) as unknown as T;
  }
  async delete(id: string): Promise<boolean> {
    this.assertConnected();
    return this.rows.delete(id);
  }
}

/** Volatile, dependency-free database for tests, demos and first-run development. */
export class InMemoryDatabase implements Database {
  readonly name = 'memory-database';
  private readonly collections = new Map<string, Map<string, Row>>();
  private connected = false;

  async connect(): Promise<void> {
    this.connected = true;
  }
  async close(): Promise<void> {
    this.connected = false;
  }
  async health(): Promise<HealthStatus> {
    return { ok: this.connected, details: this.connected ? undefined : 'not connected' };
  }
  collection<T extends Document>(name: string): Collection<T> {
    assertIdentifier(name);
    let rows = this.collections.get(name);
    if (!rows) this.collections.set(name, (rows = new Map()));
    return new MemoryCollection<T>(rows, () => {
      if (!this.connected) throw new InfrastructureError('InMemoryDatabase is not connected');
    });
  }
}
