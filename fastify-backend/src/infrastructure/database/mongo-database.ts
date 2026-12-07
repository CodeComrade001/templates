import mongoose from 'mongoose';
import { ConflictError, InfrastructureError } from '../../core/errors.js';
import type { HealthStatus } from '../../core/types.js';
import { assertIdentifier, type Collection, type Database, type Document } from './database.js';

type Raw = Record<string, unknown>;
type NativeCollection = ReturnType<NonNullable<mongoose.Connection['db']>['collection']>;

const fromRaw = <T>(raw: Raw | null): T | null => {
  if (!raw) return null;
  const { _id, ...rest } = raw;
  return { id: String(_id), ...rest } as T;
};

class MongoCollection<T extends Document> implements Collection<T> {
  constructor(private readonly col: () => NativeCollection) {}

  async insert(doc: T): Promise<T> {
    const { id, ...rest } = doc;
    try {
      await this.col().insertOne({ _id: id, ...rest } as never);
    } catch (e) {
      if ((e as { code?: number }).code === 11000)
        throw new ConflictError(`Document ${id} already exists`);
      throw e;
    }
    return doc;
  }
  async findById(id: string): Promise<T | null> {
    return fromRaw<T>((await this.col().findOne({ _id: id } as never)) as Raw | null);
  }
  async find(filter: Partial<T> = {}): Promise<T[]> {
    const { id, ...rest } = filter as Raw;
    const query = id === undefined ? rest : { _id: id, ...rest };
    const rows = (await this.col()
      .find(query as never)
      .toArray()) as Raw[];
    return rows.map((r) => fromRaw<T>(r) as T);
  }
  async update(id: string, patch: Partial<Omit<T, 'id'>>): Promise<T | null> {
    const res = await this.col().findOneAndUpdate(
      { _id: id } as never,
      { $set: patch as Raw },
      {
        returnDocument: 'after',
      },
    );
    return fromRaw<T>(res as Raw | null);
  }
  async delete(id: string): Promise<boolean> {
    const res = await this.col().deleteOne({ _id: id } as never);
    return res.deletedCount > 0;
  }
}

export class MongoDatabase implements Database {
  readonly name = 'mongo';
  private conn?: mongoose.Connection;
  constructor(private readonly options: { uri: string }) {}

  async connect(): Promise<void> {
    const conn = mongoose.createConnection(this.options.uri, { serverSelectionTimeoutMS: 5_000 });
    try {
      await conn.asPromise();
    } catch (cause) {
      await conn.close().catch(() => undefined);
      throw new InfrastructureError('MongoDB connection failed', { cause });
    }
    this.conn = conn;
  }
  async close(): Promise<void> {
    const conn = this.conn;
    this.conn = undefined;
    await conn?.close();
  }
  async health(): Promise<HealthStatus> {
    try {
      await this.requireConnection().db?.admin().ping();
      return { ok: true };
    } catch (e) {
      return { ok: false, details: e instanceof Error ? e.message : String(e) };
    }
  }
  /** Escape hatch: define mongoose models on this connection when you need schemas. */
  requireConnection(): mongoose.Connection {
    if (!this.conn) throw new InfrastructureError('MongoDatabase is not connected');
    return this.conn;
  }
  collection<T extends Document>(name: string): Collection<T> {
    assertIdentifier(name);
    return new MongoCollection<T>(() => {
      const db = this.requireConnection().db;
      if (!db) throw new InfrastructureError('MongoDB database handle unavailable');
      return db.collection(name);
    });
  }
}
