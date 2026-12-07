import type { Connectable, Subscription } from '../../core/types.js';

/** Publish/subscribe: every subscriber of a topic receives every message (fan-out). */
export interface MessageBroker extends Connectable {
  publish<T>(topic: string, message: T): Promise<void>;
  /** Topics are dot-separated (e.g. "user.registered"). */
  subscribe<T>(topic: string, handler: (message: T) => Promise<void> | void): Promise<Subscription>;
}
