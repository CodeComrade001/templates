import type { Connectable, Subscription } from '../../core/types.js';

export interface ConsumeOptions {
  /** Max messages processed at the same time by this consumer. */
  concurrency?: number;
  /** Delivery attempts before a message is dead-lettered. Default 3. */
  maxAttempts?: number;
}

/** Point-to-point work queue: every message is handled by exactly one consumer. */
export interface JobQueue extends Connectable {
  enqueue<T>(queue: string, payload: T): Promise<void>;
  /** The handler must throw to signal failure (the message is retried, then dead-lettered). */
  consume<T>(
    queue: string,
    handler: (payload: T) => Promise<void>,
    options?: ConsumeOptions,
  ): Promise<Subscription>;
}
