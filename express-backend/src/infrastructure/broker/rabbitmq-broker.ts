import { InfrastructureError } from '../../core/errors.js';
import type { HealthStatus, Subscription } from '../../core/types.js';
import { closeRabbit, openRabbit, type RabbitHandle } from '../queue/rabbitmq-connection.js';
import type { MessageBroker } from './broker.js';

/** Topic exchange fan-out: each subscribe() gets its own exclusive, auto-deleted queue. */
export class RabbitMqBroker implements MessageBroker {
  readonly name = 'rabbitmq-broker';
  private handle?: RabbitHandle;
  private readonly exchange: string;
  constructor(private readonly options: { url: string; exchange?: string }) {
    this.exchange = options.exchange ?? 'app.events';
  }

  async connect(): Promise<void> {
    const handle = await openRabbit(this.options.url);
    await handle.channel.assertExchange(this.exchange, 'topic', { durable: true });
    this.handle = handle;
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
    if (!this.handle) throw new InfrastructureError('RabbitMqBroker is not connected');
    return this.handle.channel;
  }

  async publish<T>(topic: string, message: T): Promise<void> {
    this.ch().publish(this.exchange, topic, Buffer.from(JSON.stringify(message)), {
      contentType: 'application/json',
    });
  }

  async subscribe<T>(
    topic: string,
    handler: (message: T) => Promise<void> | void,
  ): Promise<Subscription> {
    const ch = this.ch();
    const { queue } = await ch.assertQueue('', { exclusive: true, autoDelete: true });
    await ch.bindQueue(queue, this.exchange, topic);
    const { consumerTag } = await ch.consume(queue, (msg) => {
      if (!msg) return;
      void Promise.resolve()
        .then(() => handler(JSON.parse(msg.content.toString()) as T))
        .catch(() => undefined)
        .finally(() => ch.ack(msg));
    });
    return { stop: async () => void (await ch.cancel(consumerTag).catch(() => undefined)) };
  }
}
