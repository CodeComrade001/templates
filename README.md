# Backend Templates

Two **independent**, production-oriented TypeScript backend templates. Pick one folder, copy it out, and start building:
everything ships inside the folder — no shared package, no cross-imports, no common abstraction over Express/Fastify.

|                             | [`express-backend/`](express-backend)                                                            | [`fastify-backend/`](fastify-backend)                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| HTTP framework              | Express 5                                                                                        | Fastify 5                                                                                                            |
| Security / middleware       | `helmet`, `cors`, `express-rate-limit`, `compression`, body-sanitizing middleware built on `xss` | `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/compress`, `xssSanitizer` plugin built on `xss` |
| File uploads                | `multer` (memory storage)                                                                        | `@fastify/multipart`                                                                                                 |
| Request logging             | `pino-http`                                                                                      | Fastify's built-in logger fed by the app's pino instance                                                             |
| Async errors                | Express 5 forwards rejected promises to the error middleware                                     | Fastify awaits handlers and calls `setErrorHandler`                                                                  |
| Structure of the HTTP layer | `middleware/` + `routes/` (Routers)                                                              | `plugins/` + `routes/` (plugins with prefixes, hooks)                                                                |
| Extension point             | `RouteRegistrar = (app: Express, services)`                                                      | `RouteRegistrar = (app: FastifyInstance, services)`                                                                  |

Everything else is the same _in behaviour_ and deliberately duplicated _in code_ so each template stays independently maintainable:
DI container, zod config, pino logging, typed worker runtime (inline / queue / thread / process), database + cache + queue + broker + storage
abstractions with working mocks and real drivers (`pg`, `mongoose`, `ioredis`, `amqplib`, S3), a provider-independent bot transport,
`createApplication()` lifecycle with graceful shutdown, Docker Compose for PostgreSQL / MongoDB / Redis / RabbitMQ, examples and tests.

```bash
cd express-backend   # or fastify-backend
npm install
npm run dev          # zero config: everything runs in memory, HTTP on :3000
npm run verify       # typecheck + lint + tests + build + every example + compiled-build smoke test
```

Start with the template's own `README.md` (architecture, env vars, every how-to, Docker, production notes).

## Which one?

- **Express** — largest ecosystem, most familiar middleware model, easiest to hire for.
- **Fastify** — schema/plugin-oriented, encapsulated plugin scopes, generally higher throughput. Pick it if you like its plugin and hook model.

Business logic (`src/modules`, `src/workers`, `src/infrastructure`, bot) is framework-free in both, so moving a _module_ from one template to the other is copy-and-paste;
only `src/transports/server/` differs.

## Notes on dependency choices

The dependency set was recovered from the earlier attempt's `package.json` and your list (`pg`, `mongoose`, `bcrypt`, `dotenv`, `pino` + `pino-pretty`, `@fastify/multipart`, `@fastify/cors`, `@fastify/rate-limit`, an XSS plugin) and kept.
Changes and additions, with reasons:

- **Express equivalents** (researched, no Fastify packages used): `cors`, `express-rate-limit`, `multer`, `helmet`, `pino-http`, `compression`, and the `xss` library for sanitization.
- **XSS:** no `fastify-xss*` package was resolvable in the npm registry available during the build (every probed name returned 404). Both templates therefore sanitize with the maintained `xss` library through a small in-repo middleware/plugin (passwords are never altered).
  Swap in a published plugin if you have one you trust.
- **Added** `@fastify/helmet`, `@fastify/compress`, `fastify-plugin` (Fastify); `ioredis`, `amqplib`, `@aws-sdk/client-s3` (infrastructure adapters, loaded lazily); `zod`, `vitest`, `tsx`, ESLint, Prettier (requirements).
- **Removed from the earlier attempt:** `supertest` and `@types/amqplib` (tests use Node's `fetch`; `amqplib` 2.x ships its own types).

## What was wrong with the earlier attempt

It left a partially built Express `src/` and a `build/shared` staging folder: no tests, no examples, no README, no Fastify template, no ZIP. It was rebuilt from scratch rather than patched.
