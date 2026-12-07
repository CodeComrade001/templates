import { createToken } from './container.js';
import type { AppConfig } from './config.js';
import type { EventBus } from './events.js';
import type { Logger } from './logger.js';
import type { Database } from '../infrastructure/database/database.js';
import type { Cache } from '../infrastructure/cache/cache.js';
import type { JobQueue } from '../infrastructure/queue/queue.js';
import type { MessageBroker } from '../infrastructure/broker/broker.js';
import type { Storage } from '../infrastructure/storage/storage.js';
import type { WorkerRuntime } from '../infrastructure/workers/runtime.js';

export const CONFIG = createToken<Readonly<AppConfig>>('config');
export const LOGGER = createToken<Logger>('logger');
export const EVENTS = createToken<EventBus>('events');
export const DATABASE = createToken<Database>('database');
export const CACHE = createToken<Cache>('cache');
export const QUEUE = createToken<JobQueue>('queue');
export const BROKER = createToken<MessageBroker>('broker');
export const STORAGE = createToken<Storage>('storage');
/** The typed worker handles. Use resolveWorkers<typeof projectWorkers>() to get them typed. */
export const WORKERS = createToken<object>('workers');
export const WORKER_RUNTIME = createToken<WorkerRuntime>('worker-runtime');
