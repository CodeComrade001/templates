import { DependencyError } from './errors.js';
import type { Awaitable } from './types.js';

export class Token<T> {
  /** Phantom field so `Token<A>` and `Token<B>` are distinct types. */
  declare readonly _type: T;
  constructor(readonly description: string) {}
  toString(): string {
    return `Token(${this.description})`;
  }
}
export const createToken = <T>(description: string): Token<T> => new Token<T>(description);

/** What factories receive: resolution only, no registration. */
export interface Resolver {
  resolve<T>(token: Token<T>): Promise<T>;
  tryResolve<T>(token: Token<T>): Promise<T | undefined>;
  has(token: Token<unknown>): boolean;
}

export interface RegisterOptions<T> {
  /** Called on container.dispose() (reverse order of creation). Omit if you don't own the value. */
  dispose?: (value: T) => Awaitable<void>;
  /** Replace an existing registration instead of throwing. */
  override?: boolean;
}

interface Registration {
  factory: (r: Resolver) => Awaitable<unknown>;
  dispose?: (value: never) => Awaitable<void>;
  pending?: Promise<unknown>;
  created: boolean;
  value?: unknown;
}

/**
 * Small async singleton container. It resolves and disposes dependencies — nothing else.
 * Application start/stop ordering lives in `application/`, not here.
 */
export class Container implements Resolver {
  private readonly registrations = new Map<Token<unknown>, Registration>();
  private readonly creationOrder: Registration[] = [];

  registerValue<T>(token: Token<T>, value: T, options: RegisterOptions<T> = {}): this {
    return this.add(token, () => value, options);
  }

  registerFactory<T>(
    token: Token<T>,
    factory: (r: Resolver) => Awaitable<T>,
    options: RegisterOptions<T> = {},
  ): this {
    return this.add(token, factory, options);
  }

  private add<T>(
    token: Token<T>,
    factory: (r: Resolver) => Awaitable<T>,
    options: RegisterOptions<T>,
  ): this {
    if (this.registrations.has(token) && !options.override) {
      throw new DependencyError(
        `${token} is already registered (pass { override: true } to replace it)`,
      );
    }
    this.registrations.set(token, {
      factory,
      dispose: options.dispose as Registration['dispose'],
      created: false,
    });
    return this;
  }

  has(token: Token<unknown>): boolean {
    return this.registrations.has(token);
  }

  resolve<T>(token: Token<T>): Promise<T> {
    return this.resolveChain(token, []);
  }

  async tryResolve<T>(token: Token<T>): Promise<T | undefined> {
    return this.has(token) ? this.resolve(token) : undefined;
  }

  private async resolveChain<T>(token: Token<T>, chain: Token<unknown>[]): Promise<T> {
    if (chain.includes(token)) {
      const path = [...chain, token].map(String).join(' -> ');
      throw new DependencyError(`Circular dependency detected: ${path}`);
    }
    const reg = this.registrations.get(token);
    if (!reg) {
      throw new DependencyError(
        `${token} is not registered. Pass it to createApplication() or register it in a module.`,
      );
    }
    if (reg.created) return reg.value as T;
    if (!reg.pending) {
      const nextChain = [...chain, token];
      const resolver: Resolver = {
        resolve: (t) => this.resolveChain(t, nextChain),
        tryResolve: async (t) => (this.has(t) ? this.resolveChain(t, nextChain) : undefined),
        has: (t) => this.has(t),
      };
      reg.pending = Promise.resolve(reg.factory(resolver)).then(
        (value) => {
          reg.value = value;
          reg.created = true;
          reg.pending = undefined;
          this.creationOrder.push(reg);
          return value;
        },
        (err: unknown) => {
          reg.pending = undefined; // allow retry after a failed init
          throw err;
        },
      );
    }
    return (await reg.pending) as T;
  }

  /** Dispose created singletons in reverse creation order. Never throws; returns the errors. */
  async dispose(): Promise<Error[]> {
    const errors: Error[] = [];
    for (const reg of [...this.creationOrder].reverse()) {
      if (!reg.dispose) continue;
      try {
        await (reg.dispose as (v: unknown) => Awaitable<void>)(reg.value);
      } catch (e) {
        errors.push(e instanceof Error ? e : new Error(String(e)));
      }
    }
    this.creationOrder.length = 0;
    this.registrations.clear();
    return errors;
  }
}
