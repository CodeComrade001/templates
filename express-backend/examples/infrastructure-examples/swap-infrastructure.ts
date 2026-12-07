/**
 * Mock -> real in ONE environment change. Uses createInfrastructure(), i.e. the same drivers as `npm start`.
 *
 *   npm run example:infra                                   # everything in-memory (no Docker)
 *   docker compose up -d redis rabbitmq postgres
 *   CACHE_DRIVER=redis REDIS_URL=redis://localhost:6379 \
 *   QUEUE_DRIVER=rabbitmq BROKER_DRIVER=rabbitmq RABBITMQ_URL=amqp://app:app@localhost:5672 \
 *   DATABASE_DRIVER=postgres DATABASE_URL=postgres://app:app@localhost:5432/app \
 *   npm run example:infra
 *
 * The code below never changes: it talks to the Database/Cache/JobQueue/MessageBroker/Storage abstractions.
 */
import { randomUUID } from 'node:crypto';
import { createInfrastructure } from '../../src/infrastructure/factory.js';
import { sleep } from '../../src/core/utils.js';
import { check, exampleSetup } from '../_shared.js';

const { config, logger } = exampleSetup({ LOG_LEVEL: 'warn' });
const infra = await createInfrastructure(config, logger);
const parts = Object.entries(infra) as Array<
  [string, { name: string; connect(): Promise<void>; close(): Promise<void> }]
>;
for (const [, p] of parts) await p.connect();
console.log('using:', Object.fromEntries(parts.map(([k, v]) => [k, v.name])));

try {
  // Database + repository-style access
  const notes = infra.database!.collection<{ id: string; text: string }>('notes');
  const id = randomUUID();
  await notes.insert({ id, text: 'hello' });
  check('database round trip', (await notes.findById(id))?.text === 'hello');
  await notes.delete(id);

  // Cache with TTL
  await infra.cache!.set('greeting', { hi: true }, 30);
  check('cache round trip', (await infra.cache!.get<{ hi: boolean }>('greeting'))?.hi === true);

  // Queue: point-to-point background jobs
  const queueName = `demo-${randomUUID()}`;
  const jobs: unknown[] = [];
  await infra.queue!.consume(queueName, async (m) => void jobs.push(m));
  await infra.queue!.enqueue(queueName, { n: 1 });

  // Broker: pub/sub event-driven communication (every subscriber gets every event)
  const topic = 'demo.created';
  const seenByA: unknown[] = [];
  const seenByB: unknown[] = [];
  await infra.broker!.subscribe(topic, (m) => void seenByA.push(m));
  await infra.broker!.subscribe(topic, (m) => void seenByB.push(m));
  await infra.broker!.publish(topic, { id });

  // Storage
  const key = `demo-${id}.txt`;
  await infra.storage!.put(key, Buffer.from('stored'));
  check('storage round trip', (await infra.storage!.get(key))?.toString() === 'stored');
  await infra.storage!.delete(key);

  await sleep(300); // real brokers deliver asynchronously
  check('queue delivered the job once', jobs.length === 1);
  check('broker fanned out to both subscribers', seenByA.length === 1 && seenByB.length === 1);
} finally {
  for (const [, p] of [...parts].reverse()) await p.close();
}
