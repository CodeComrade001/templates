export type Awaitable<T> = T | Promise<T>;

/** A running entry point into the app (HTTP server, bot, ...). Owned by the Application. */
export interface Transport {
  readonly name: string;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface HealthStatus {
  ok: boolean;
  details?: string;
}

/** Anything with an explicit connection lifecycle (databases, caches, queues, ...). */
export interface Connectable {
  readonly name: string;
  connect(): Promise<void>;
  close(): Promise<void>;
  health(): Promise<HealthStatus>;
}

export interface Subscription {
  stop(): Promise<void>;
}
