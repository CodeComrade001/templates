import { connect, type Channel, type ChannelModel } from 'amqplib';
import { InfrastructureError } from '../../core/errors.js';

export interface RabbitHandle {
  connection: ChannelModel;
  channel: Channel;
}

/** Shared by RabbitMqQueue and RabbitMqBroker. Fails fast with an InfrastructureError. */
export async function openRabbit(url: string): Promise<RabbitHandle> {
  let connection: ChannelModel | undefined;
  try {
    connection = await connect(url);
    connection.on('error', () => undefined); // 'close' is handled by health(); avoid unhandled 'error'
    const channel = await connection.createChannel();
    channel.on('error', () => undefined);
    return { connection, channel };
  } catch (cause) {
    await connection?.close().catch(() => undefined);
    throw new InfrastructureError('RabbitMQ connection failed', { cause });
  }
}

export async function closeRabbit(handle: RabbitHandle | undefined): Promise<void> {
  if (!handle) return;
  await handle.channel.close().catch(() => undefined);
  await handle.connection.close().catch(() => undefined);
}
