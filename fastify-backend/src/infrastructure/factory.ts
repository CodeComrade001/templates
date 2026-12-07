import type { AppConfig } from '../core/config.js';
import type { Logger } from '../core/logger.js';
import type { Database } from './database/database.js';
import type { Cache } from './cache/cache.js';
import type { JobQueue } from './queue/queue.js';
import type { MessageBroker } from './broker/broker.js';
import type { Storage } from './storage/storage.js';

export interface Infrastructure {
  database?: Database;
  cache?: Cache;
  queue?: JobQueue;
  broker?: MessageBroker;
  storage?: Storage;
}

/**
 * Picks implementations from env drivers. Real drivers are imported lazily, so a driver you don't
 * select never gets loaded (no pg/mongoose/redis/amqplib/aws-sdk import cost or failure).
 */
export async function createInfrastructure(
  config: AppConfig,
  logger: Logger,
): Promise<Infrastructure> {
  const infra: Infrastructure = {};

  switch (config.DATABASE_DRIVER) {
    case 'memory':
      infra.database = new (await import('./database/memory-database.js')).InMemoryDatabase();
      break;
    case 'postgres':
      infra.database = new (await import('./database/postgres-database.js')).PostgresDatabase({
        connectionString: config.DATABASE_URL as string,
      });
      break;
    case 'mongo':
      infra.database = new (await import('./database/mongo-database.js')).MongoDatabase({
        uri: config.MONGODB_URI as string,
      });
      break;
  }

  switch (config.CACHE_DRIVER) {
    case 'memory':
      infra.cache = new (await import('./cache/memory-cache.js')).MemoryCache();
      break;
    case 'redis':
      infra.cache = new (await import('./cache/redis-cache.js')).RedisCache({
        url: config.REDIS_URL as string,
        keyPrefix: `${config.APP_NAME}:`,
      });
      break;
  }

  switch (config.QUEUE_DRIVER) {
    case 'memory':
      infra.queue = new (await import('./queue/memory-queue.js')).MemoryQueue();
      break;
    case 'rabbitmq':
      infra.queue = new (await import('./queue/rabbitmq-queue.js')).RabbitMqQueue({
        url: config.RABBITMQ_URL as string,
      });
      break;
  }

  switch (config.BROKER_DRIVER) {
    case 'memory':
      infra.broker = new (await import('./broker/memory-broker.js')).MemoryBroker((err, topic) =>
        logger.error({ err, topic }, 'broker subscriber failed'),
      );
      break;
    case 'rabbitmq':
      infra.broker = new (await import('./broker/rabbitmq-broker.js')).RabbitMqBroker({
        url: config.RABBITMQ_URL as string,
      });
      break;
  }

  switch (config.STORAGE_DRIVER) {
    case 'memory':
      infra.storage = new (await import('./storage/memory-storage.js')).MemoryStorage();
      break;
    case 'local':
      infra.storage = new (await import('./storage/local-storage.js')).LocalStorage({
        directory: config.STORAGE_LOCAL_DIR,
      });
      break;
    case 's3':
      infra.storage = new (await import('./storage/s3-storage.js')).S3Storage({
        bucket: config.S3_BUCKET as string,
        region: config.S3_REGION,
        endpoint: config.S3_ENDPOINT,
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      });
      break;
  }

  return infra;
}
