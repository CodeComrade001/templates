import type { Connectable } from '../../core/types.js';

export interface Document {
  id: string;
}

/** Equality-filtered document collection: the smallest contract that Postgres, Mongo and memory can all honour. */
export interface Collection<T extends Document> {
  insert(doc: T): Promise<T>;
  findById(id: string): Promise<T | null>;
  find(filter?: Partial<T>): Promise<T[]>;
  update(id: string, patch: Partial<Omit<T, 'id'>>): Promise<T | null>;
  delete(id: string): Promise<boolean>;
}

export interface Database extends Connectable {
  collection<T extends Document>(name: string): Collection<T>;
}

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
export function assertIdentifier(name: string): void {
  if (!IDENT.test(name)) throw new Error(`Invalid collection name "${name}" (use [a-z0-9_])`);
}
