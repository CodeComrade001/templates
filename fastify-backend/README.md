# Fastify Backend Template

A production-oriented **TypeScript + Fastify** backend foundation. It removes the repetitive setup (config validation, logging,
dependency injection, graceful shutdown, workers, infrastructure wiring, HTTP server, bot) so a new project starts at
_business logic_. It is **fully independent**: this folder can be downloaded and used on its own — it does not depend on, import or
share code with the Express template.

- [1. What the template provides](#1-what-the-template-provides)
- [2. Architecture overview](#2-architecture-overview)
- [3. Folder structure](#3-folder-structure)
- [4. Requirements](#4-requirements)
- [5. Install](#5-install)
- [6. Environment configuration](#6-environment-configuration)
- [7. Development, build, production, tests](#7-development-build-production-tests)
- [8. Choosing transports: server-only, bot-only, both](#8-choosing-transports)
- [9. Dependency injection](#9-dependency-injection)
- [10. Modules, services, repositories](#10-modules-services-repositories)
- [11. Workers](#11-workers)
- [12. Infrastructure: databases, Redis, RabbitMQ, storage](#12-infrastructure)
- [13. Docker](#13-docker)
- [14. Mocks and replacing them with real integrations](#14-mocks-and-real-integrations)
- [15. Adding infrastructure and transports](#15-extending-the-template)
- [16. The Fastify HTTP layer](#16-the-fastify-http-layer)
- [17. Bots](#17-bots)
- [18. Production deployment](#18-production-deployment)
- [19. Design principles and honest limits](#19-design-principles-and-honest-limits)

---

## 1. What the template provides

| Area           | What you get                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core           | Async DI container (typed tokens, singletons, cycle detection, ordered disposal), zod-validated config (fail-fast), pino structured logging, typed error hierarchy, typed in-process event bus                                                    |
| Infrastructure | Database (memory / PostgreSQL / MongoDB), cache (memory / Redis), queue (memory / RabbitMQ), message broker (memory / RabbitMQ), storage (memory / local disk / S3-compatible) — each behind a small interface, each with a working mock          |
| Workers        | Typed `workers.processFile.execute(payload)` over four _honestly separate_ execution models: inline async, queue background jobs, `worker_threads`, child processes. Timeouts, concurrency limits, execution tracking, centralized error handling |
| Transports     | Fastify HTTP server and a provider-independent bot (mock + console + Telegram long-polling provider). Each is loaded only when enabled                                                                                                            |
| Application    | `createApplication()` composition root, start/stop lifecycle with rollback, signal-based graceful shutdown                                                                                                                                        |
| Quality        | Strict TypeScript, ESLint, Prettier, Vitest (77 tests), smoke scripts for every example and for the compiled build                                                                                                                                |
| Local dev      | `docker-compose.yml` with PostgreSQL, MongoDB, Redis, RabbitMQ — each started individually                                                                                                                                                        |

Dependencies (Fastify flavour) and why they are here:

| Package                                                                   | Why                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fastify` 5                                                               | HTTP framework (uses the application's pino logger via `loggerInstance`)                                                                                                                                                                                                                                                                                                     |
| `@fastify/cors`                                                           | CORS                                                                                                                                                                                                                                                                                                                                                                         |
| `@fastify/rate-limit`                                                     | Rate limiting                                                                                                                                                                                                                                                                                                                                                                |
| `@fastify/multipart`                                                      | `multipart/form-data` uploads with size limits (`request.file()`)                                                                                                                                                                                                                                                                                                            |
| `@fastify/helmet`                                                         | Security headers                                                                                                                                                                                                                                                                                                                                                             |
| `@fastify/compress`                                                       | Response compression                                                                                                                                                                                                                                                                                                                                                         |
| `fastify-plugin`                                                          | Makes the XSS plugin share its hooks with the parent scope (encapsulation escape hatch)                                                                                                                                                                                                                                                                                      |
| `xss`                                                                     | HTML/JS sanitization behind the template's own `xssSanitizer` plugin. **No `fastify-xss*` package exists in the npm registry that was available when this template was built (all probed names returned 404), so a ~10-line first-party plugin wraps the `xss` library. If you use a published Fastify XSS plugin, replace `xssSanitizer` in `plugins/security.ts` with it** |
| `zod`                                                                     | Environment validation (fail-fast) and request/domain input validation                                                                                                                                                                                                                                                                                                       |
| `pino` + `pino-pretty`                                                    | Structured JSON logging; pretty output in development                                                                                                                                                                                                                                                                                                                        |
| `dotenv`                                                                  | Loads `.env` in `src/index.ts`                                                                                                                                                                                                                                                                                                                                               |
| `pg`                                                                      | PostgreSQL driver (`PostgresDatabase`)                                                                                                                                                                                                                                                                                                                                       |
| `mongoose`                                                                | MongoDB connection (`MongoDatabase`; use mongoose models through `requireConnection()` when you want schemas)                                                                                                                                                                                                                                                                |
| `bcrypt`                                                                  | Password hashing (`BcryptPasswordHasher`)                                                                                                                                                                                                                                                                                                                                    |
| `ioredis`                                                                 | Redis cache                                                                                                                                                                                                                                                                                                                                                                  |
| `amqplib`                                                                 | RabbitMQ queue + broker (ships its own types)                                                                                                                                                                                                                                                                                                                                |
| `@aws-sdk/client-s3`                                                      | S3-compatible storage (loaded only when `STORAGE_DRIVER=s3`)                                                                                                                                                                                                                                                                                                                 |
| `typescript`, `tsx`, `vitest`, `eslint` + `typescript-eslint`, `prettier` | Strict compile, dev runner/watch, tests, lint, format                                                                                                                                                                                                                                                                                                                        |

## 2. Architecture overview

```
            ┌──────────────────────── createApplication({...}) ────────────────────────┐
            │  config · logger · infrastructure you pass · modules · workers · transports │
            └────────────────────────────────────┬─────────────────────────────────────┘
                                                 │ owns lifecycle (start / stop / rollback)
   TRANSPORTS (entry points)                     │
   ┌───────────────┐  ┌───────────────┐          │          WORKERS  (typed handles)
   │ Fastify server │  │ bot           │          │          inline · queue · thread · process
   └───────┬───────┘  └───────┬───────┘          │                  ▲
           │ resolve services │                  ▼                  │
           └──────────►  DI CONTAINER  ◄──── MODULES (business logic: services, repositories, use cases)
                              │
                              ▼  depends on abstractions only
                INFRASTRUCTURE interfaces: Database · Cache · JobQueue · MessageBroker · Storage
                       ▲                ▲
              mock implementations   real implementations (pg, mongoose, ioredis, amqplib, S3)
```

Dependency rule (enforced by structure, verified by the tests): **modules never import Fastify, the bot SDK or a concrete driver.**
Transports call modules; modules call interfaces; the composition root chooses implementations.

Lifecycle (`createApplication` → `start()`): connect infrastructure in a fixed order (database → cache → storage → broker → queue),
run module `onStart` hooks, start queue consumers, start transports. If _anything_ fails, everything already started is stopped in
reverse order and the original error is thrown. `stop()` reverses it all, is idempotent, and finally disposes the container.

## 3. Folder structure

```
fastify-backend/
├── src/
│   ├── core/                 container.ts  config.ts  logger.ts  errors.ts  events.ts  tokens.ts  module.ts  types.ts  utils.ts
│   ├── infrastructure/
│   │   ├── database/         database.ts (interface) memory-database.ts postgres-database.ts mongo-database.ts
│   │   ├── cache/            cache.ts memory-cache.ts redis-cache.ts
│   │   ├── queue/            queue.ts memory-queue.ts rabbitmq-queue.ts rabbitmq-connection.ts
│   │   ├── broker/           broker.ts memory-broker.ts rabbitmq-broker.ts
│   │   ├── storage/          storage.ts memory-storage.ts local-storage.ts s3-storage.ts
│   │   ├── workers/          typed worker runtime (types, define, runtime, runners, scripts, execution-host)
│   │   └── factory.ts        createInfrastructure(config): picks implementations from env, lazily
│   ├── modules/              business logic: users/ files/ notifications/  (+ index.ts → defaultModules)
│   ├── transports/
│   │   ├── server/           server-transport.ts create-app.ts types.ts index.ts · plugins/{security,error-handler,hooks}.ts · routes/{health,users,files,workers}.routes.ts
│   │   └── bot/              bot-transport.ts types.ts providers/{mock,console,telegram} commands/default-commands.ts
│   ├── workers/              project-specific workers: index.ts + process-file.script.ts + build-report.script.ts
│   ├── application/          application.ts (createApplication) shutdown.ts health.ts
│   └── index.ts              production entry: env → infrastructure → application → start
├── examples/                 server-only/ bot-only/ server-and-bot/ worker-example/ infrastructure-examples/ custom-module/
├── tests/                    unit + application + HTTP + bot tests (+ opt-in *.integration.test.ts against real services)
├── scripts/                  smoke-examples.ts (every example) · smoke-dist.mjs (compiled build + SIGTERM)
├── docker-compose.yml        postgres · mongo · redis · rabbitmq (individually startable)
├── .env.example  package.json  tsconfig.json  tsconfig.build.json  eslint.config.js  .prettierrc.json  vitest*.ts
```

**Delete what you do not need.** Removing `src/transports/bot/` (and the `bot` branch in `application.ts`) leaves a working HTTP-only app,
and vice versa. Removing `mongo-database.ts` etc. only requires removing its `case` in `infrastructure/factory.ts`.

## 4. Requirements

- **Node.js ≥ 20.11** (developed and tested on Node 22). npm ≥ 10.
- Docker is optional; only needed for real PostgreSQL / MongoDB / Redis / RabbitMQ.
- `bcrypt` ships prebuilt binaries for common platforms; on exotic platforms it compiles natively (needs Python + a C++ toolchain).

## 5. Install

```bash
cd fastify-backend
npm install            # or: npm ci   (uses the lockfile)
cp .env.example .env   # optional: the app runs with zero config (everything in memory)
```

## 6. Environment configuration

All configuration is read once, validated with zod in `src/core/config.ts`, and injected as a frozen `config` object.
Invalid or missing values stop the process **before** anything starts, listing every problem:

```
Invalid environment configuration:
  - DATABASE_URL: required when DATABASE_DRIVER=postgres
  - REDIS_URL: required when CACHE_DRIVER=redis
```

| Variable                                  | Default            | Purpose                                                                                 |
| ----------------------------------------- | ------------------ | --------------------------------------------------------------------------------------- |
| `NODE_ENV`                                | `development`      | `development` / `test` / `production`                                                   |
| `APP_NAME`                                | `backend-template` | Logger name, Redis key prefix                                                           |
| `LOG_LEVEL` / `LOG_PRETTY`                | `info` / `false`   | pino level; `true` enables pino-pretty (dev only)                                       |
| `TRANSPORTS`                              | `server`           | `server`, `bot` or `server,bot`                                                         |
| `HOST` / `PORT`                           | `0.0.0.0` / `3000` | HTTP bind address (`PORT=0` picks a free port)                                          |
| `TRUST_PROXY`                             | `false`            | `true` behind a reverse proxy / load balancer so client IPs (rate limiting) are correct |
| `CORS_ORIGINS`                            | `*`                | `*` or comma-separated origins                                                          |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `100` / `60000`    | Requests per window per client                                                          |
| `BODY_LIMIT_KB` / `MAX_UPLOAD_MB`         | `100` / `5`        | JSON body and upload size limits                                                        |
| `SHUTDOWN_TIMEOUT_MS`                     | `10000`            | Hard deadline for graceful shutdown on SIGINT/SIGTERM                                   |
| `BCRYPT_ROUNDS`                           | `10`               | Password hashing cost (use `4` only in tests)                                           |
| `DATABASE_DRIVER`                         | `memory`           | `memory` / `postgres` / `mongo` — plus `DATABASE_URL` or `MONGODB_URI`                  |
| `CACHE_DRIVER`                            | `memory`           | `none` / `memory` / `redis` — plus `REDIS_URL`                                          |
| `QUEUE_DRIVER`, `BROKER_DRIVER`           | `memory`           | `none` / `memory` / `rabbitmq` — plus `RABBITMQ_URL`                                    |
| `STORAGE_DRIVER`                          | `memory`           | `none` / `memory` / `local` / `s3` — plus `STORAGE_LOCAL_DIR` or `S3_*`                 |
| `WORKER_DEFAULT_TIMEOUT_MS`               | `30000`            | Default per-execution worker timeout                                                    |
| `BOT_PROVIDER`                            | `mock`             | `mock` / `console` / `telegram` — plus `TELEGRAM_BOT_TOKEN`                             |

`.env.example` documents every variable. Add your own variables to the zod schema in `config.ts` so they are validated too.

## 7. Development, build, production, tests

```bash
npm run dev            # tsx watch src/index.ts — restarts on change (pretty logs if LOG_PRETTY=true)
npm run build          # tsc -p tsconfig.build.json → dist/
npm start              # node dist/index.js  (production: run `npm run build` first, JSON logs)
npm test               # vitest: unit, application, HTTP, bot (no external services needed)
npm run typecheck      # tsc --noEmit (src, tests, examples, scripts)
npm run lint           # eslint .
npm run format:check   # prettier --check .   (npm run format to fix)
npm run smoke          # runs every example with --smoke (scripted scenario, exit code 0/1)
npm run smoke:dist     # starts the compiled build, calls the API, SIGTERMs it, requires a clean exit
npm run verify         # check + build + smoke + smoke:dist  (what CI should run)
npm run test:integration   # opt-in, needs the Docker services — see §13
```

Quick manual check once `npm run dev` is up:

```bash
curl -s localhost:3000/health
curl -s -X POST localhost:3000/users -H 'content-type: application/json' \
     -d '{"email":"ada@example.com","name":"Ada","password":"password123"}'
curl -s -X POST localhost:3000/reports -H 'content-type: application/json' -d '{"title":"t","values":[1,2,3]}'   # runs in a child process
curl -s -F file=@README.md localhost:3000/files                                                          # processed in a worker thread
```

## 8. Choosing transports

A transport is an entry point owned by the application. Enable only what you need — a disabled transport is **never imported**, so
the framework (or bot code) does not even have to be installed.

**Server only** (`examples/server-only/main.ts`, `npm run example:server-only`):

```ts
const app = await createApplication({
  config,
  logger,
  database: new InMemoryDatabase(),
  cache: new MemoryCache(),
  storage: new MemoryStorage(),
  modules: [usersModule, filesModule],
  workers: projectWorkers,
  transports: { server: true, bot: false },
});
await app.start();
```

**Bot only** (`examples/bot-only/main.ts`, `npm run example:bot-only`) — no HTTP framework, no port:

```ts
const app = await createApplication({
  config,
  logger,
  database: new InMemoryDatabase(),
  modules: [usersModule],
  workers: projectWorkers,
  transports: { server: false, bot: { provider: new ConsoleBotProvider() } },
});
```

**Both** (`examples/server-and-bot/main.ts`, `npm run example:server-and-bot`) — one container, shared services:

```ts
transports: { server: true, bot: { provider } }   // an HTTP-created user is visible to /user <id> in the bot
```

With the env-driven entry point (`src/index.ts`): `TRANSPORTS=server`, `TRANSPORTS=bot`, or `TRANSPORTS=server,bot`.

## 9. Dependency injection

`src/core/container.ts` is a ~100-line async singleton container. It **resolves and disposes** — it does not start servers or order
the application lifecycle (that is `application/application.ts`'s job).

```ts
import { Container, createToken } from './core/container.js';

const MAILER = createToken<Mailer>('mailer'); // a typed key; no strings, no decorators, no reflection
const container = new Container();

container.registerValue(CONFIG, config); // existing instance (you keep ownership)
container.registerFactory(
  MAILER,
  async (r) => {
    // lazy, async, singleton
    const cfg = await r.resolve(CONFIG);
    return new SmtpMailer(cfg.SMTP_URL);
  },
  { dispose: (m) => m.close() },
); // the container closes what it created

const mailer = await container.resolve(MAILER); // typed as Mailer
const maybe = await container.tryResolve(CACHE); // undefined when not registered (optional dependency)
```

- **Circular dependencies** fail with the full path: `Circular dependency detected: Token(a) -> Token(b) -> Token(a)`.
- **Missing dependencies** explain the fix: `Token(database) is not registered. Pass it to createApplication() or register it in a module.`
- **Ownership:** infrastructure you pass to `createApplication` is connected/closed by the _application_; things a _factory_ creates are
  disposed by the _container_. Nothing is closed twice.
- No global state: tests create as many independent containers/applications as they like.

Built-in tokens (`src/core/tokens.ts`): `CONFIG`, `LOGGER`, `EVENTS`, `DATABASE`, `CACHE`, `QUEUE`, `BROKER`, `STORAGE`, `WORKERS`, `WORKER_RUNTIME`.
Module tokens live next to their module (`USER_SERVICE`, `FILE_SERVICE`).

The composition API:

```ts
const app = await createApplication({
  config,
  logger,
  database,
  cache,
  queue,
  broker,
  storage, // all optional — pass only what you use
  modules: [usersModule, myModule],
  workers: { ...projectWorkers, myWorker },
  transports: { server: true, bot: false },
  extraTransports: [new CronTransport()], // your own Transport implementations
});
await app.start();
// app.workers.processFile.execute(...), app.container.resolve(TOKEN), app.events, app.transports.server?.address()
await app.stop();
```

## 10. Modules, services, repositories

A module is a plain object: `{ name, register(container), onStart?(resolver), onStop?(resolver) }`. It registers _factories only_;
nothing connects until the application starts. Full runnable version: `examples/custom-module/main.ts` (`npm run example:custom-module`).

```ts
// 1. domain + port (what the service needs) — no database/framework imports
interface Note { id: string; text: string; done: boolean }
interface NoteRepository { add(n: Note): Promise<Note>; get(id: string): Promise<Note | null>; list(): Promise<Note[]> }

// 2. service = your use cases; receives abstractions through its constructor
class NoteService {
  constructor(private readonly repo: NoteRepository) {}
  add(input: unknown) { return this.repo.add({ id: randomUUID(), done: false, ...createNote.parse(input) }); }
}

// 3. adapter: any Database implementation (memory, Postgres, Mongo) becomes a repository
const collectionRepository = (c: Collection<Note>): NoteRepository => ({
  add: (n) => c.insert(n), get: (id) => c.findById(id), list: () => c.find(),
});

// 4. module + token
export const NOTE_SERVICE = createToken<NoteService>('note-service');
export const notesModule: AppModule = {
  name: 'notes',
  register(container) {
    container.registerFactory(NOTE_SERVICE, async (r) =>
      new NoteService(collectionRepository((await r.resolve(DATABASE)).collection<Note>('notes'))));
  },
};

// 5. use it
createApplication({ ..., modules: [notesModule] });
const notes = await app.container.resolve(NOTE_SERVICE);     // from a route, a bot command, a worker, a script…
```

The shipped `users` module is the reference: `user.types.ts` (zod schema), `user.repository.ts` (port + adapter),
`password-hasher.ts` (bcrypt behind an interface), `user.service.ts` (use cases; optional cache, broker, events), `users.module.ts` (wiring).

**Collections** (`Database.collection<T>(name)`): `insert`, `findById`, `find(equalityFilter)`, `update`, `delete`. They keep modules portable
across memory/PostgreSQL (JSONB table)/MongoDB. Need joins, transactions or a schema? Write a repository directly against `PostgresDatabase.requirePool()`
or `MongoDatabase.requireConnection()` (mongoose models) — the port stays the same, only the adapter changes.

**Events:** `EventBus` is typed via declaration merging:

```ts
declare module './core/events.js' {
  interface AppEvents {
    'order:paid': { orderId: string };
  }
}
await events.emit('order:paid', { orderId: '1' }); // handlers run; a failing handler is logged, never thrown at the emitter
```

## 11. Workers

Register once, call anywhere, fully typed. Each worker has generic input/output types, an execution timeout, optional concurrency limit, structured
logs and execution tracking; all failures surface as `WorkerError` (`WorkerTimeoutError` for timeouts).

```ts
// src/workers/index.ts — add yours here
export const projectWorkers = {
  slugify: inlineWorker<string, string>({ handler: (t) => toSlug(t) }),
  processFile: threadWorker<ProcessFileInput, ProcessFileResult>({
    script: scriptPath(import.meta.url, './process-file.script'),
    concurrency: 4,
  }),
  buildReport: processWorker<BuildReportInput, BuildReportResult>({
    script: scriptPath(import.meta.url, './build-report.script'),
  }),
  sendWelcome: queueWorker<{ userId: string; email: string }>({
    queue: 'welcome-email',
    maxAttempts: 3,
    handler: async (job, ctx) => {
      /* send */
    },
  }),
};

// anywhere: app.workers, or inside modules/commands/routes via the container
const workers = await resolveWorkers<ProjectWorkers>(container);
const result = await workers.processFile.execute(payload); // typed ProcessFileResult
await workers.sendWelcome.enqueue({ userId, email }); // returns when queued, not when done
```

**Four execution models — they are not interchangeable:**

| Model                         | Helper          | Runs where                                                                                                        | Use for                                                 | Caveats                                                                                                                                                                                                                                                       |
| ----------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Normal async task          | `inlineWorker`  | Main event loop                                                                                                   | I/O-bound glue (HTTP calls, DB)                         | **Not another thread.** CPU-bound code blocks the server. A timeout rejects the caller and aborts `ctx.signal`, but JavaScript cannot kill a running function — handlers must honour the signal                                                               |
| 2. Queue-based background job | `queueWorker`   | Wherever the queue consumer runs (`MemoryQueue`: this process; `RabbitMqQueue`: any process consuming that queue) | Emails, webhooks, anything fire-and-forget with retries | `enqueue()` returns before processing. Failures retry up to `maxAttempts`, then dead-letter (`MemoryQueue.deadLetters`, `<queue>.dead` in RabbitMQ). Needs a `queue`; if none is provided the app still starts (warning) and `enqueue()` throws a clear error |
| 3. Node.js worker thread      | `threadWorker`  | New `worker_threads` thread per call                                                                              | CPU-bound work (hashing, parsing, image/crypto)         | Input/output must be structured-cloneable; the script is a separate module (`export default (input) => result`); timeout terminates the thread                                                                                                                |
| 4. Separate process           | `processWorker` | New `child_process.fork` per call                                                                                 | Isolation, untrusted/leaky code, native crashes         | Slower startup; same script contract; timeout kills the process (`SIGKILL`)                                                                                                                                                                                   |

Notes: thread/process scripts are TypeScript in development (loaded through `tsx`) and compiled JS in production — `scriptPath(import.meta.url, './x.script')`
picks the right extension. Threads/processes are spawned per call (simple and predictable); if you need a warm pool, wrap a pool library behind an `inlineWorker`.
`concurrency` limits simultaneous executions per worker (excess calls wait; the timeout starts when execution starts).

**Execution tracking:** `runtime.tracker.stats()` → `{ started, succeeded, failed, timedOut, running, totalDurationMs }` per worker and `recent()` → last executions
(also served at `GET /workers/stats`). Run them all: `npm run example:workers`.

**Registering background workers** = `queueWorker` in the `workers` map **plus** a `queue` passed to `createApplication`; the application starts the consumers
after infrastructure connects and stops them (waiting for running jobs) on shutdown. To react to events with jobs, see
`src/modules/notifications/notifications.module.ts` (enqueue a welcome email on `user:registered`, only if a queue exists).

## 12. Infrastructure

Every component is an interface with a working in-memory implementation and at least one real one. Pass only what you use; absent
components are skipped (health checks, startup, shutdown). `createInfrastructure(config, logger)` picks from env and imports real drivers lazily.

| Component | Interface                    | Mock (works today)                                           | Real                                                                    |
| --------- | ---------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Database  | `Database` / `Collection<T>` | `InMemoryDatabase`                                           | `PostgresDatabase` (`pg`), `MongoDatabase` (`mongoose`)                 |
| Cache     | `Cache`                      | `MemoryCache` (TTL, injectable clock)                        | `RedisCache` (`ioredis`)                                                |
| Queue     | `JobQueue`                   | `MemoryQueue` (concurrency, retries, dead letters, `idle()`) | `RabbitMqQueue` (`amqplib`, durable, retries, `<q>.dead`)               |
| Broker    | `MessageBroker`              | `MemoryBroker` (fan-out, failing subscribers isolated)       | `RabbitMqBroker` (topic exchange)                                       |
| Storage   | `Storage`                    | `MemoryStorage`                                              | `LocalStorage` (path-traversal safe), `S3Storage` (AWS S3 / MinIO / R2) |
| Logging   | pino `Logger`                | `createLogger({ level: 'silent' })`                          | `createLogger({ pretty })`                                              |

**PostgreSQL** — `docker compose up -d postgres`, then in `.env`: `DATABASE_DRIVER=postgres` and `DATABASE_URL=postgres://app:app@localhost:5432/app`.
Collections are created lazily as `table(id TEXT PRIMARY KEY, data JSONB)`; for relational schemas use `requirePool()` and migrations.

**MongoDB** — `docker compose up -d mongo`; `DATABASE_DRIVER=mongo`, `MONGODB_URI=mongodb://localhost:27017/app`. Documents use the collection's `_id` as `id`.

**Redis** — `docker compose up -d redis`; `CACHE_DRIVER=redis`, `REDIS_URL=redis://localhost:6379`. Keys are prefixed with `APP_NAME:`; values are JSON with TTL.

**RabbitMQ** — `docker compose up -d rabbitmq`; `QUEUE_DRIVER=rabbitmq`, `BROKER_DRIVER=rabbitmq`, `RABBITMQ_URL=amqp://app:app@localhost:5672`. UI: http://localhost:15672 (`app`/`app`).

**Storage** — `STORAGE_DRIVER=local` + `STORAGE_LOCAL_DIR=./data/uploads`, or `STORAGE_DRIVER=s3` + `S3_BUCKET` (+ `S3_ENDPOINT` for MinIO/R2, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; with plain AWS leave credentials unset to use the default provider chain).

**Pub/sub and events:** `broker.subscribe('user.registered', handler)` / `broker.publish(...)` is cross-process; `EventBus` is in-process. `UserService` does both.
Demonstration of everything above, switchable by env: `npm run example:infra` (see §14).

**Connection lifecycle:** `connect()` fails fast with `InfrastructureError`; the app rolls back what was already connected. `close()` runs in reverse order on shutdown. `health()` feeds `GET /health/ready`.

## 13. Docker

Docker is **not required**. Install Docker Desktop (macOS/Windows) or Docker Engine + the compose plugin (Linux: https://docs.docker.com/engine/install/),
then check: `docker --version && docker compose version`. Compose reads `docker-compose.yml` in this folder. No service starts by default.

| Service    | Image                             | Container           | Port                 | Env (in compose)                          | Volume                                       | Health check                | Connection string                       |
| ---------- | --------------------------------- | ------------------- | -------------------- | ----------------------------------------- | -------------------------------------------- | --------------------------- | --------------------------------------- |
| `postgres` | `postgres:16-alpine`              | `template-postgres` | `5432`               | `POSTGRES_USER/PASSWORD/DB = app/app/app` | `postgres-data` → `/var/lib/postgresql/data` | `pg_isready`                | `postgres://app:app@localhost:5432/app` |
| `mongo`    | `mongo:7`                         | `template-mongo`    | `27017`              | — (no auth, local dev only)               | `mongo-data` → `/data/db`                    | `mongosh ping`              | `mongodb://localhost:27017/app`         |
| `redis`    | `redis:7-alpine`                  | `template-redis`    | `6379`               | — (AOF persistence on)                    | `redis-data` → `/data`                       | `redis-cli ping`            | `redis://localhost:6379`                |
| `rabbitmq` | `rabbitmq:3.13-management-alpine` | `template-rabbitmq` | `5672`, `15672` (UI) | `RABBITMQ_DEFAULT_USER/PASS = app/app`    | `rabbitmq-data` → `/var/lib/rabbitmq`        | `rabbitmq-diagnostics ping` | `amqp://app:app@localhost:5672`         |

```bash
docker compose up -d postgres          # start ONLY PostgreSQL in the background (pulls the image the first time)
docker compose up -d redis             # start ONLY Redis
docker compose up -d rabbitmq          # start ONLY RabbitMQ
docker compose up -d redis rabbitmq    # start several
docker compose --profile all up -d     # start everything
docker compose ps                      # list services and their health (starting / healthy / unhealthy)
docker compose logs -f rabbitmq        # follow one service's logs (Ctrl+C stops following, not the service)
docker compose stop redis              # stop a service; its data is kept
docker compose down                    # stop and REMOVE containers; named volumes (your data) are KEPT
docker compose down -v                 # ⚠️  stop, remove containers AND DELETE ALL VOLUMES = ALL DATA. Cannot be undone.
```

Passwords in the compose file are development defaults — never reuse them outside your machine.
Run the opt-in tests against real services:

```bash
docker compose up -d postgres mongo redis rabbitmq     # wait until `docker compose ps` shows "healthy"
TEST_POSTGRES_URL=postgres://app:app@localhost:5432/app TEST_MONGODB_URI=mongodb://localhost:27017/app \
TEST_REDIS_URL=redis://localhost:6379 TEST_RABBITMQ_URL=amqp://app:app@localhost:5672 npm run test:integration
```

## 14. Mocks and real integrations

Mocks implement the _same interface and behaviour_ as the real classes, so swapping never changes your code:

```bash
npm run example:infra                              # everything in memory — no Docker
docker compose up -d redis rabbitmq postgres
CACHE_DRIVER=redis REDIS_URL=redis://localhost:6379 \
QUEUE_DRIVER=rabbitmq BROKER_DRIVER=rabbitmq RABBITMQ_URL=amqp://app:app@localhost:5672 \
DATABASE_DRIVER=postgres DATABASE_URL=postgres://app:app@localhost:5432/app \
npm run example:infra                              # same script, real services
```

Programmatic swap (no env): replace the object you pass to `createApplication`:

```ts
// mock                                   // real
database: new InMemoryDatabase()          database: new PostgresDatabase({ connectionString: process.env.DATABASE_URL! })
cache:    new MemoryCache()               cache:    new RedisCache({ url: process.env.REDIS_URL! })
queue:    new MemoryQueue()               queue:    new RabbitMqQueue({ url: process.env.RABBITMQ_URL! })
storage:  new MemoryStorage()             storage:  new S3Storage({ bucket: 'my-bucket' })
```

Use mocks for unit tests and demos (`tests/helpers.ts` → `buildTestApp()`); they are volatile and single-process, so do not run production on them.

## 15. Extending the template

**Add an infrastructure integration** (e.g. a `Mailer`, or Memcached as a `Cache`):

1. Define a small interface (or reuse `Cache`, `Storage`, ...). Extend `Connectable` if it has a connection lifecycle.
2. Implement it under `src/infrastructure/<area>/` (plus a memory version for tests).
3. Add a token in `core/tokens.ts` (`export const MAILER = createToken<Mailer>('mailer')`).
4. Pass it to `createApplication` — or, for something outside the built-in five, register it from a module:
   `container.registerFactory(MAILER, ..., { dispose })`.
5. For env-driven selection add the driver to `config.ts` and a `case` to `infrastructure/factory.ts` (use `await import()` so unused drivers never load).

Adding a new `Cache` implementation requires **no changes to core**: implement `Cache`, pass it in. That is the Open/Closed seam.

**Add a transport** (cron, gRPC, WebSocket, queue consumer...): implement `Transport` and pass it as `extraTransports`. Pass a _factory_ to receive the
container, so your transport uses the same shared services as HTTP and the bot:

```ts
class CronTransport implements Transport {
  readonly name = 'cron';
  private timer?: NodeJS.Timeout;
  constructor(private readonly services: Resolver) {}
  async start() {
    const users = await this.services.resolve(USER_SERVICE);                 // same shared service
    this.timer = setInterval(() => void users.list(), 60_000);
  }
  async stop() { clearInterval(this.timer); }
}

const app = await createApplication({ ..., extraTransports: [(services) => new CronTransport(services)] });
```

Extra transports start after the built-in ones and stop first. If a transport should be switchable by env like `server`/`bot`, follow `application.ts`: put its code in
`transports/<name>/index.ts` and load it with a dynamic `import()` only when enabled, so a disabled transport is never imported.

## 16. The Fastify HTTP layer

**Plugin registration** (`transports/server/create-app.ts`), in order: `decorate('services')` → hooks (`plugins/hooks.ts`) → `setErrorHandler`/`setNotFoundHandler` (`plugins/error-handler.ts`) →
security plugins (`plugins/security.ts`: `@fastify/helmet`, `@fastify/cors`, `@fastify/compress`, `@fastify/rate-limit`, `@fastify/multipart`, `xssSanitizer`) → route plugins with prefixes (`/health`, `/users`, `/files`, workers) → your `routes`.

**Hooks used:** `onSend` echoes `x-request-id`; `preValidation` (inside `xssSanitizer`) sanitizes the parsed JSON body (skips `password`); `onClose` logs shutdown. Request ids honour an incoming `x-request-id`
(`requestIdHeader`) and appear in every log line as `requestId`.

**Fastify-native error handling:** thrown errors (sync or async) reach `setErrorHandler`, which maps `ZodError` → 400, `AppError` subclasses → their status, Fastify/plugin client errors (malformed JSON, body or file too large, rate limit) → their 4xx, everything else → 500 with a generic message. `setNotFoundHandler` returns the same JSON shape for unknown routes.

**Services in routes:** routes are `FastifyPluginAsync`s; the container is available as `app.services` (typed through declaration merging in `transports/server/types.ts`).

**Multipart:** `request.file()` + `toBuffer()` enforce `MAX_UPLOAD_MB` (413 when exceeded). Files are buffered in memory — for very large uploads stream with `part.file` to storage yourself.

Common to both: errors are always `{ "error": { "code", "message", "details?", "requestId" } }`; 5xx messages never leak internals; every response carries `x-request-id`;
security headers (helmet), CORS, compression, rate limiting, body size limits and XSS sanitization are on by default.

**Add routes without touching the template:**

```ts
import type { RouteRegistrar } from './transports/server/index.js';

const hello: RouteRegistrar = (app, services) => {
  app.get('/hello', async () => {
    const users = await services.resolve(USER_SERVICE);          // shared business service
    return { users: (await users.list()).length };
  });
};

createApplication({ ..., transports: { server: { routes: [hello] } } });
// { includeDefaultRoutes: false } disables the example users/files/workers routes
```

## 17. Bots

The bot transport knows only the `BotProvider` interface (`start`, `stop`, `send`, `onMessage`, `onEvent`). It routes `/commands`, plain messages and provider events to your handlers, which receive a
context with the **shared DI container** (`ctx.services`) — the same services the HTTP routes use.

```ts
const hello: BotCommand = {
  name: 'hello', description: 'Say hello',
  async execute(ctx) {
    const users = await ctx.services.resolve(USER_SERVICE);            // shared business service
    await ctx.reply(`Hi ${ctx.message.userName}, we have ${(await users.list()).length} users`);
  },
};
const naughty: BotMessageHandler = { name: 'no-spam', async handle(ctx) { if (/spam/i.test(ctx.message.text)) { await ctx.reply('no'); return true; } } };
const joined:  BotEventHandler  = { event: 'member_joined', handle: (ctx) => ctx.reply(`Welcome ${ctx.event.userName}`) };

createApplication({ ..., transports: { bot: { provider, commands: [hello], messageHandlers: [naughty], eventHandlers: [joined] } } });
```

Providers shipped: `MockBotProvider` (drive it from code/tests: `await provider.simulateMessage('/ping')` returns the replies), `ConsoleBotProvider` (chat in your terminal),
`TelegramBotProvider` (Telegram Bot API over HTTPS long polling, no SDK). **Telegram is the only provider that talks to a real network, and it has not been tested against a live bot token** — it is
small and documented so you can verify it yourself: create a bot with @BotFather, then `TRANSPORTS=bot BOT_PROVIDER=telegram TELEGRAM_BOT_TOKEN=<token> npm run dev`.

**Integrate another provider (Discord, Slack, grammY, discord.js...):** implement `BotProvider` in `src/transports/bot/providers/<name>-provider.ts`:
translate the SDK's incoming message to `BotMessage` and call the registered handler, implement `send`, map SDK events to `BotEvent`, add a `case` in `transports/bot/index.ts → providerFromConfig`, and extend `BOT_PROVIDER` in `config.ts`.
Business logic and commands do not change. Built-ins: `/start /help /ping /users /user <id> /slug <text> /report <numbers> /stats`.

## 18. Production deployment

- **Build and run:** `npm ci && npm run build && npm prune --omit=dev && node dist/index.js` with `NODE_ENV=production`, `LOG_PRETTY=false` (JSON logs → your log shipper).
- **Config:** set real drivers explicitly (`DATABASE_DRIVER=postgres`, `CACHE_DRIVER=redis`, `QUEUE_DRIVER=rabbitmq`, ...). The memory defaults are for first-run convenience and **lose data on restart and do not work across multiple instances**.
- **Secrets:** inject through the platform (never commit `.env`). Logs redact `authorization`, `cookie`, `password`, `passwordHash`.
- **Graceful shutdown:** SIGTERM/SIGINT → stop accepting requests, finish in-flight ones, stop consumers, close connections; hard exit after `SHUTDOWN_TIMEOUT_MS`. Set your orchestrator's termination grace period above it.
- **Health:** `GET /health` (liveness) and `GET /health/ready` (readiness: every configured dependency). Wire them to your platform's probes.
- **Behind a proxy/load balancer:** rate limiting keys on the client IP — configure trusted proxy settings (`TRUST_PROXY=true`, which sets Fastify's `trustProxy`) or every client looks like the proxy.
- **Scaling:** HTTP is stateless; run N replicas. Memory queue/broker/cache are per-process — use RabbitMQ/Redis. Queue workers scale by running more consumers. Workers (threads/processes) run on the replica that received the call.
- **Containers:** a minimal image is `node:22-alpine` + `COPY package*.json` → `npm ci --omit=dev` → `COPY dist` → `CMD ["node","dist/index.js"]`; `bcrypt` needs a matching libc (use the same base image for build and run). _(No Dockerfile is shipped; the Docker-based checks in this repo only cover docker-compose for dev services.)_
- **Security checklist:** put real CORS origins in `CORS_ORIGINS`; tune `RATE_LIMIT_*`; terminate TLS at the proxy; add authentication (the users module has `verifyCredentials`; issue tokens with the library of your choice — none is imposed); replace the JSONB/`_id` collection storage with real schemas/migrations where needed.
- **Observability:** pino JSON logs include `requestId`, `worker`, `executionId`; add metrics/tracing with your preferred stack (not included).

## 19. Design principles and honest limits

- **SRP:** one job per file (repository ≠ service ≠ route). **Open/Closed:** new databases/caches/transports/providers are added, not edited in (`extraTransports`, interfaces, `factory.ts` cases).
  **Liskov:** mocks and real adapters implement the same interface with the same observable behaviour (e.g. `ConflictError` on duplicate ids, `null` for missing documents); the opt-in integration tests run one shared `Database` contract against PostgreSQL and MongoDB. **Interface segregation:** `Cache`, `Storage`, `JobQueue`, `MessageBroker` are 3–5 methods each; modules depend only on what they use.
  **Dependency inversion:** modules import interfaces and tokens, never drivers or Fastify. Composition over inheritance everywhere; no base classes.
- **Not included on purpose:** authentication/authorization scheme, ORM/migrations, OpenAPI generation, metrics/tracing, a Dockerfile. Add what your project needs.
- **Known limits:** equality-only collection filters; workers spawn a thread/process per call (no pool); `MemoryQueue` is not durable; the Telegram provider and the S3/PostgreSQL/MongoDB/Redis/RabbitMQ adapters need real services to be exercised — see `npm run test:integration`; they were **not** executed in the environment where this template was produced.

MIT-style template: use it however you like.
