import { createToken } from '../../core/container.js';
import type { AppModule } from '../../core/module.js';
import { BROKER, CACHE, CONFIG, DATABASE, EVENTS, LOGGER } from '../../core/tokens.js';
import { BcryptPasswordHasher, type PasswordHasher } from './password-hasher.js';
import { CollectionUserRepository, type UserRepository } from './user.repository.js';
import { UserService } from './user.service.js';
import type { User } from './user.types.js';

export const USER_REPOSITORY = createToken<UserRepository>('user-repository');
export const PASSWORD_HASHER = createToken<PasswordHasher>('password-hasher');
export const USER_SERVICE = createToken<UserService>('user-service');

/** Requires: config, logger, events, database. Uses cache and broker only if they were provided. */
export const usersModule: AppModule = {
  name: 'users',
  register(container) {
    container.registerFactory(USER_REPOSITORY, async (r) => {
      const db = await r.resolve(DATABASE);
      return new CollectionUserRepository(db.collection<User>('users'));
    });
    container.registerFactory(
      PASSWORD_HASHER,
      async (r) => new BcryptPasswordHasher((await r.resolve(CONFIG)).BCRYPT_ROUNDS),
    );
    container.registerFactory(
      USER_SERVICE,
      async (r) =>
        new UserService({
          repository: await r.resolve(USER_REPOSITORY),
          hasher: await r.resolve(PASSWORD_HASHER),
          events: await r.resolve(EVENTS),
          logger: (await r.resolve(LOGGER)).child({ module: 'users' }),
          cache: await r.tryResolve(CACHE),
          broker: await r.tryResolve(BROKER),
        }),
    );
  },
};
