import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus, Subscription } from '../../core/types.js';
import type { ConsumeOptions, JobQueue } from './queue.js';
import { closeRabbit, openRabbit, type RabbitHandle } from './rabbitmq-connection.js';

/**
 * Durable RabbitMQ work queue. Failed messages are re-published with an attempt counter header
 * until `maxAttempts`, then routed to `<queue>.dead` for inspection.
 */
export class RabbitMqQueue implements JobQueue {
  readonly name = 'rabbitmq-queue';
  private handle?: RabbitHandle;
  constructor(private readonly options: { url: string }) {}

  async connect(): Promise<void> {
    this.handle = await openRabbit(this.options.url);
  }
  async close(): Promise<void> {
    const h = this.handle;
    this.handle = undefined;
    await closeRabbit(h);
  }
  async health(): Promise<HealthStatus> {
    return { ok: !!this.handle, details: this.handle ? undefined : 'not connected' };
  }
  private ch() {
    if (!this.handle) throw new InfrastructureError('RabbitMqQueue is not connected');
    return this.handle.channel;
  }

  async enqueue<T>(queue: string, payload: T): Promise<void> {
    const ch = this.ch();
    await ch.assertQueue(queue, { durable: true });
    ch.sendToQueue(queue, Buffer.from(JSON.stringify(payload)), {
      persistent: true,
      contentType: 'application/json',
    });
  }

  async consume<T>(
    queue: string,
    handler: (payload: T) => Promise<void>,
    options: ConsumeOptions = {},
  ): Promise<Subscription> {
    const ch = this.ch();
    const maxAttempts = options.maxAttempts ?? 3;
    await ch.assertQueue(queue, { durable: true });
    await ch.assertQueue(`${queue}.dead`, { durable: true });
    await ch.prefetch(options.concurrency ?? 1);
    const { consumerTag } = await ch.consume(queue, (msg) => {
      if (!msg) return;
      const attempts = Number(msg.properties.headers?.['x-attempts'] ?? 0) + 1;
      void (async () => {
        try {
          await handler(JSON.parse(msg.content.toString()) as T);
        } catch {
          const target = attempts < maxAttempts ? queue : `${queue}.dead`;
          ch.sendToQueue(target, msg.content, {
            persistent: true,
            contentType: 'application/json',
            headers: { 'x-attempts': attempts },
          });
        } finally {
          ch.ack(msg);
        }
      })();
    });
    return { stop: async () => void (await ch.cancel(consumerTag).catch(() => undefined)) };
  }
}
