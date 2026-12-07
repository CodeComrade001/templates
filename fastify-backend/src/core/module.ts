import type { Container, Resolver } from './container.js';
import type { Awaitable } from './types.js';

/**
 * A module groups business logic (services, repositories, use cases) and registers it in the container.
 * Modules depend on infrastructure *abstractions* via tokens, never on Express/Fastify/bot SDKs.
 */
export interface AppModule {
  readonly name: string;
  /** Register factories only. Do not connect to anything here: factories run lazily on first resolve. */
  register(container: Container): Awaitable<void>;
  /** Runs after infrastructure is connected and before transports start. */
  onStart?(resolver: Resolver): Awaitable<void>;
  /** Runs after transports stop and before infrastructure closes. */
  onStop?(resolver: Resolver): Awaitable<void>;
}
