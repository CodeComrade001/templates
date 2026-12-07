import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../core/errors.js';
import type { EventBus } from '../../core/events.js';
import type { Logger } from '../../core/logger.js';
import type { MessageBroker } from '../../infrastructure/broker/broker.js';
import type { Cache } from '../../infrastructure/cache/cache.js';
import type { PasswordHasher } from './password-hasher.js';
import type { UserRepository } from './user.repository.js';
import { registerUserSchema, toPublicUser, type PublicUser } from './user.types.js';

export interface UserServiceDeps {
  repository: UserRepository;
  hasher: PasswordHasher;
  events: EventBus;
  logger: Logger;
  /** Optional: when absent the service simply skips caching / broadcasting. */
  cache?: Cache;
  broker?: MessageBroker;
}

const CACHE_TTL_SECONDS = 60;
const cacheKey = (id: string) => `user:${id}`;

export class UserService {
  constructor(private readonly deps: UserServiceDeps) {}

  async register(input: unknown): Promise<PublicUser> {
    const data = registerUserSchema.parse(input); // ZodError -> 400 in transports
    if (await this.deps.repository.findByEmail(data.email)) {
      throw new ConflictError(`Email ${data.email} is already registered`);
    }
    const user = await this.deps.repository.insert({
      id: randomUUID(),
      email: data.email,
      name: data.name,
      passwordHash: await this.deps.hasher.hash(data.password),
      createdAt: new Date().toISOString(),
    });
    const publicUser = toPublicUser(user);
    this.deps.logger.info({ userId: user.id }, 'user registered');
    await this.deps.events.emit('user:registered', { userId: user.id, email: user.email });
    await this.deps.broker?.publish('user.registered', { userId: user.id, email: user.email });
    return publicUser;
  }

  async getById(id: string): Promise<PublicUser> {
    const cached = await this.deps.cache?.get<PublicUser>(cacheKey(id));
    if (cached) return cached;
    const user = await this.deps.repository.findById(id);
    if (!user) throw new NotFoundError(`User ${id} not found`);
    const publicUser = toPublicUser(user);
    await this.deps.cache?.set(cacheKey(id), publicUser, CACHE_TTL_SECONDS);
    return publicUser;
  }

  async list(): Promise<PublicUser[]> {
    return (await this.deps.repository.list()).map(toPublicUser);
  }

  async delete(id: string): Promise<void> {
    if (!(await this.deps.repository.delete(id))) throw new NotFoundError(`User ${id} not found`);
    await this.deps.cache?.delete(cacheKey(id));
    await this.deps.events.emit('user:deleted', { userId: id });
  }

  async verifyCredentials(email: string, password: string): Promise<PublicUser> {
    const user = await this.deps.repository.findByEmail(email.trim().toLowerCase());
    // Compare even when the user is missing is unnecessary here; the message is identical either way.
    if (!user || !(await this.deps.hasher.verify(password, user.passwordHash))) {
      throw new UnauthorizedError();
    }
    return toPublicUser(user);
  }
}
