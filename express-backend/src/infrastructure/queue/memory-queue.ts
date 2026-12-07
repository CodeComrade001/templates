import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus, Subscription } from '../../core/types.js';
import type { ConsumeOptions, JobQueue } from './queue.js';

interface Consumer {
  handler: (payload: never) => Promise<void>;
  concurrency: number;
  maxAttempts: number;
  running: number;
}
interface Item {
  payload: unknown;
  attempts: number;
}
interface QueueState {
  pending: Item[];
  consumer?: Consumer;
}

export interface DeadLetter {
  queue: string;
  payload: unknown;
  attempts: number;
}

/** In-process queue with concurrency, retries and a dead-letter list. Not durable. */
export class MemoryQueue implements JobQueue {
  readonly name = 'memory-queue';
  readonly deadLetters: DeadLetter[] = [];
  private readonly queues = new Map<string, QueueState>();
  private connected = false;
  private idleWaiters: Array<() => void> = [];

  async connect(): Promise<void> {
    this.connected = true;
  }
  async close(): Promise<void> {
    this.connected = false;
    for (const state of this.queues.values()) state.consumer = undefined;
    await this.idle().catch(() => undefined);
  }
  async health(): Promise<HealthStatus> {
    return { ok: this.connected };
  }

  private state(queue: string): QueueState {
    let s = this.queues.get(queue);
    if (!s) this.queues.set(queue, (s = { pending: [] }));
    return s;
  }

  async enqueue<T>(queue: string, payload: T): Promise<void> {
    if (!this.connected) throw new InfrastructureError('MemoryQueue is not connected');
    this.state(queue).pending.push({ payload: structuredClone(payload), attempts: 0 });
    this.pump(queue);
  }

  async consume<T>(
    queue: string,
    handler: (payload: T) => Promise<void>,
    options: ConsumeOptions = {},
  ): Promise<Subscription> {
    if (!this.connected) throw new InfrastructureError('MemoryQueue is not connected');
    const state = this.state(queue);
    const consumer: Consumer = {
      handler: handler as Consumer['handler'],
      concurrency: options.concurrency ?? 1,
      maxAttempts: options.maxAttempts ?? 3,
      running: 0,
    };
    state.consumer = consumer;
    this.pump(queue);
    return {
      stop: async () => {
        if (state.consumer === consumer) state.consumer = undefined;
        await this.idle();
      },
    };
  }

  private pump(queue: string): void {
    const state = this.state(queue);
    const c = state.consumer;
    if (!c) return;
    while (c.running < c.concurrency && state.pending.length > 0) {
      const item = state.pending.shift() as Item;
      item.attempts += 1;
      c.running += 1;
      void c
        .handler(item.payload as never)
        .catch(() => {
          if (item.attempts < c.maxAttempts) state.pending.push(item);
          else this.deadLetters.push({ queue, payload: item.payload, attempts: item.attempts });
        })
        .finally(() => {
          c.running -= 1;
          this.pump(queue);
          this.notifyIdle();
        });
    }
  }

  private isIdle(): boolean {
    for (const s of this.queues.values()) {
      if (s.consumer && (s.consumer.running > 0 || s.pending.length > 0)) return false;
    }
    return true;
  }
  private notifyIdle(): void {
    if (!this.isIdle()) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const w of waiters) w();
  }
  /** Resolves when every consumed queue is drained and no handler is running (handy in tests). */
  idle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }
}
