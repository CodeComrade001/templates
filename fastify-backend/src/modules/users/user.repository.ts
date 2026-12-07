import type { Collection } from '../../infrastructure/database/database.js';
import type { User } from './user.types.js';

/** Port: the service depends on this, never on a concrete database. */
export interface UserRepository {
  insert(user: User): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  list(): Promise<User[]>;
  delete(id: string): Promise<boolean>;
}

/** Adapter over any `Database` implementation (memory, Postgres, Mongo). */
export class CollectionUserRepository implements UserRepository {
  constructor(private readonly users: Collection<User>) {}
  insert(user: User) {
    return this.users.insert(user);
  }
  findById(id: string) {
    return this.users.findById(id);
  }
  async findByEmail(email: string) {
    return (await this.users.find({ email }))[0] ?? null;
  }
  list() {
    return this.users.find();
  }
  delete(id: string) {
    return this.users.delete(id);
  }
}
