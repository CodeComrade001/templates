import { z } from 'zod';
import { ConfigError } from './errors.js';
import { stripEmpty } from './utils.js';

const driver = <T extends [string, ...string[]]>(values: T, def: T[number]) =>
  z.enum(values).default(def);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_NAME: z.string().min(1).default('backend-template'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    LOG_PRETTY: z.stringbool().default(false),

    TRANSPORTS: z
      .string()
      .default('server')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(['server', 'bot']))),

    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    TRUST_PROXY: z.stringbool().default(false),
    CORS_ORIGINS: z.string().default('*'),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    BODY_LIMIT_KB: z.coerce.number().int().positive().default(100),
    MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

    DATABASE_DRIVER: driver(['memory', 'postgres', 'mongo'], 'memory'),
    DATABASE_URL: z.string().optional(),
    MONGODB_URI: z.string().optional(),

    CACHE_DRIVER: driver(['none', 'memory', 'redis'], 'memory'),
    REDIS_URL: z.string().optional(),

    QUEUE_DRIVER: driver(['none', 'memory', 'rabbitmq'], 'memory'),
    BROKER_DRIVER: driver(['none', 'memory', 'rabbitmq'], 'memory'),
    RABBITMQ_URL: z.string().optional(),

    STORAGE_DRIVER: driver(['none', 'memory', 'local', 's3'], 'memory'),
    STORAGE_LOCAL_DIR: z.string().default('./data/uploads'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_ENDPOINT: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),

    WORKER_DEFAULT_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

    BOT_PROVIDER: driver(['mock', 'console', 'telegram'], 'mock'),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const need = (ok: boolean, path: string, why: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [path], message: `required when ${why}` });
    };
    need(
      c.DATABASE_DRIVER !== 'postgres' || !!c.DATABASE_URL,
      'DATABASE_URL',
      'DATABASE_DRIVER=postgres',
    );
    need(c.DATABASE_DRIVER !== 'mongo' || !!c.MONGODB_URI, 'MONGODB_URI', 'DATABASE_DRIVER=mongo');
    need(c.CACHE_DRIVER !== 'redis' || !!c.REDIS_URL, 'REDIS_URL', 'CACHE_DRIVER=redis');
    const rabbit = c.QUEUE_DRIVER === 'rabbitmq' || c.BROKER_DRIVER === 'rabbitmq';
    need(!rabbit || !!c.RABBITMQ_URL, 'RABBITMQ_URL', 'QUEUE_DRIVER or BROKER_DRIVER is rabbitmq');
    need(c.STORAGE_DRIVER !== 's3' || !!c.S3_BUCKET, 'S3_BUCKET', 'STORAGE_DRIVER=s3');
    const tg = c.TRANSPORTS.includes('bot') && c.BOT_PROVIDER === 'telegram';
    need(!tg || !!c.TELEGRAM_BOT_TOKEN, 'TELEGRAM_BOT_TOKEN', 'BOT_PROVIDER=telegram');
  });

export type AppConfig = z.infer<typeof schema>;

/** Fail-fast: throws ConfigError listing every invalid variable. */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Readonly<AppConfig> {
  const parsed = schema.safeParse(stripEmpty(env));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new ConfigError(
      `Invalid environment configuration:\n  - ${issues.join('\n  - ')}`,
      issues,
    );
  }
  return Object.freeze(parsed.data);
}
