import pg from 'pg';
import { ConflictError, InfrastructureError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import { assertIdentifier, type Collection, type Database, type Document } from './database.js';

class PostgresCollection<T extends Document> implements Collection<T> {
  private ready?: Promise<unknown>;
  constructor(
    private readonly pool: () => pg.Pool,
    private readonly table: string,
  ) {}

  /** Lazily creates `table(id TEXT PRIMARY KEY, data JSONB)`. Replace with real migrations for production schemas. */
  private ensure(): Promise<unknown> {
    this.ready ??= this.pool().query(
      `CREATE TABLE IF NOT EXISTS "${this.table}" (id TEXT PRIMARY KEY, data JSONB NOT NULL)`,
    );
    return this.ready;
  }

  async insert(doc: T): Promise<T> {
    await this.ensure();
    const res = await this.pool().query(
      `INSERT INTO "${this.table}" (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`,
      [doc.id, JSON.stringify(doc)],
    );
    if (res.rowCount === 0) throw new ConflictError(`Document ${doc.id} already exists`);
    return doc;
  }
  async findById(id: string): Promise<T | null> {
    await this.ensure();
    const res = await this.pool().query(`SELECT data FROM "${this.table}" WHERE id = $1`, [id]);
    return (res.rows[0]?.data as T | undefined) ?? null;
  }
  async find(filter: Partial<T> = {}): Promise<T[]> {
    await this.ensure();
    const res = await this.pool().query(
      `SELECT data FROM "${this.table}" WHERE data @> $1::jsonb ORDER BY id`,
      [JSON.stringify(filter)],
    );
    return res.rows.map((r) => r.data as T);
  }
  async update(id: string, patch: Partial<Omit<T, 'id'>>): Promise<T | null> {
    await this.ensure();
    const res = await this.pool().query(
      `UPDATE "${this.table}" SET data = data || $2::jsonb WHERE id = $1 RETURNING data`,
      [id, JSON.stringify(patch)],
    );
    return (res.rows[0]?.data as T | undefined) ?? null;
  }
  async delete(id: string): Promise<boolean> {
    await this.ensure();
    const res = await this.pool().query(`DELETE FROM "${this.table}" WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }
}

export interface PostgresOptions {
  connectionString: string;
  max?: number;
}

export class PostgresDatabase implements Database {
  readonly name = 'postgres';
  private pool?: pg.Pool;
  constructor(private readonly options: PostgresOptions) {}

  async connect(): Promise<void> {
    const pool = new pg.Pool({
      connectionString: this.options.connectionString,
      max: this.options.max ?? 10,
      connectionTimeoutMillis: 5_000,
    });
    pool.on('error', () => undefined); // idle-client errors must not crash the process
    try {
      await pool.query('SELECT 1');
    } catch (cause) {
      await pool.end().catch(() => undefined);
      throw new InfrastructureError('PostgreSQL connection failed', { cause });
    }
    this.pool = pool;
  }
  async close(): Promise<void> {
    const pool = this.pool;
    this.pool = undefined;
    await pool?.end();
  }
  async health(): Promise<HealthStatus> {
    try {
      await this.requirePool().query('SELECT 1');
      return { ok: true };
    } catch (e) {
      return { ok: false, details: e instanceof Error ? e.message : String(e) };
    }
  }
  /** Escape hatch for raw SQL / migrations. */
  requirePool(): pg.Pool {
    if (!this.pool) throw new InfrastructureError('PostgresDatabase is not connected');
    return this.pool;
  }
  collection<T extends Document>(name: string): Collection<T> {
    assertIdentifier(name);
    return new PostgresCollection<T>(() => this.requirePool(), name);
  }
}
