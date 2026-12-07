import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus, Subscription } from '../../core/types.js';
import type { MessageBroker } from './broker.js';

type Handler = (message: never) => Promise<void> | void;

export class MemoryBroker implements MessageBroker {
  readonly name = 'memory-broker';
  private readonly topics = new Map<string, Set<Handler>>();
  private connected = false;
  constructor(private readonly onError: (err: unknown, topic: string) => void = () => undefined) {}

  async connect(): Promise<void> {
    this.connected = true;
  }
  async close(): Promise<void> {
    this.connected = false;
    this.topics.clear();
  }
  async health(): Promise<HealthStatus> {
    return { ok: this.connected };
  }

  async publish<T>(topic: string, message: T): Promise<void> {
    if (!this.connected) throw new InfrastructureError('MemoryBroker is not connected');
    const handlers = [...(this.topics.get(topic) ?? [])];
    const results = await Promise.allSettled(
      handlers.map((h) => Promise.resolve().then(() => h(structuredClone(message) as never))),
    );
    for (const r of results) if (r.status === 'rejected') this.onError(r.reason, topic);
  }

  async subscribe<T>(
    topic: string,
    handler: (message: T) => Promise<void> | void,
  ): Promise<Subscription> {
    const set = this.topics.get(topic) ?? new Set<Handler>();
    set.add(handler as Handler);
    this.topics.set(topic, set);
    return { stop: async () => void set.delete(handler as Handler) };
  }
}
