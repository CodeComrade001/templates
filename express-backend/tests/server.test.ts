import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseUrl, buildTestApp } from './helpers.js';

type TestApp = Awaited<ReturnType<typeof buildTestApp>>['app'];
let app: TestApp;
let url: string;

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const newUser = (n: number) => ({
  email: `user${n}@example.com`,
  name: `User ${n}`,
  password: 'password123',
});

beforeAll(async () => {
  ({ app } = await buildTestApp({ transports: { server: true } }));
  await app.start();
  url = baseUrl(app);
});
afterAll(async () => {
  await app.stop();
});

describe('HTTP API', () => {
  it('liveness and readiness', async () => {
    expect((await fetch(`${url}/health`)).status).toBe(200);
    const ready = await fetch(`${url}/health/ready`);
    expect(ready.status).toBe(200);
    expect((await ready.json()) as object).toMatchObject({
      status: 'ready',
      checks: { database: { ok: true }, storage: { ok: true } },
    });
  });

  it('registers, reads, lists and deletes users', async () => {
    const created = await fetch(`${url}/users`, json(newUser(1)));
    expect(created.status).toBe(201);
    const { data } = (await created.json()) as { data: { id: string; passwordHash?: string } };
    expect(data.passwordHash).toBeUndefined();

    const got = await fetch(`${url}/users/${data.id}`);
    expect(got.status).toBe(200);
    expect(((await got.json()) as { data: { email: string } }).data.email).toBe(
      'user1@example.com',
    );
    expect(
      ((await (await fetch(`${url}/users`)).json()) as { data: unknown[] }).data.length,
    ).toBeGreaterThanOrEqual(1);

    expect((await fetch(`${url}/users/${data.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(`${url}/users/${data.id}`)).status).toBe(404);
  });

  it('validates input with a structured 400', async () => {
    const res = await fetch(
      `${url}/users`,
      json({ email: 'not-an-email', name: '', password: 'short' }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; details: Array<{ path: string }>; requestId: string };
    };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details.map((d) => d.path).sort()).toEqual(['email', 'name', 'password']);
    expect(body.error.requestId).toBeTruthy();
  });

  it('returns 409 for duplicate emails', async () => {
    await fetch(`${url}/users`, json(newUser(2)));
    const dup = await fetch(`${url}/users`, json(newUser(2)));
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: { code: string } }).error.code).toBe('CONFLICT');
  });

  it('handles malformed JSON, unknown routes and oversized bodies as JSON errors', async () => {
    const bad = await fetch(`${url}/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{oops',
    });
    expect(bad.status).toBe(400);
    const missing = await fetch(`${url}/nope`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    const big = await fetch(`${url}/users`, json({ name: 'x'.repeat(200 * 1024) }));
    expect(big.status).toBe(413);
  });

  it('sanitizes XSS in string fields but leaves passwords untouched', async () => {
    const res = await fetch(
      `${url}/users`,
      json({
        email: 'xss@example.com',
        name: 'Bob<script>alert(1)</script>',
        password: 'p<a>ssword1',
      }),
    );
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as { data: { name: string; id: string } };
    expect(data.name).not.toContain('<script>');
    // the raw password was hashed unchanged: login with it works
    const users = await app.container.resolve(
      (await import('../src/modules/users/users.module.js')).USER_SERVICE,
    );
    await expect(users.verifyCredentials('xss@example.com', 'p<a>ssword1')).resolves.toMatchObject({
      id: data.id,
    });
  });

  it('sets security headers, request ids and CORS', async () => {
    const res = await fetch(`${url}/health`, {
      headers: { origin: 'http://example.com', 'x-request-id': 'abc-123' },
    });
    expect(res.headers.get('x-request-id')).toBe('abc-123');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-powered-by')).toBeNull();
  });

  it('uploads a file (multipart), processes it in a worker thread, and downloads it', async () => {
    const form = new FormData();
    form.append('file', new Blob(['alpha\nbeta\ngamma\n'], { type: 'text/plain' }), 'My Notes.TXT');
    const up = await fetch(`${url}/files`, { method: 'POST', body: form });
    expect(up.status).toBe(201);
    const { data } = (await up.json()) as {
      data: { key: string; bytes: number; lines: number; sha256: string };
    };
    expect(data).toMatchObject({ bytes: 17, lines: 3 });
    expect(data.key).toMatch(/-my-notes\.txt$/);
    const down = await fetch(`${url}/files/${data.key}`);
    expect(await down.text()).toBe('alpha\nbeta\ngamma\n');
    expect((await fetch(`${url}/files/does-not-exist`)).status).toBe(404);
  });

  it('rejects uploads without a file or over the size limit', async () => {
    expect((await fetch(`${url}/files`, { method: 'POST', body: new FormData() })).status).toBe(
      400,
    );
    const { app: small } = await buildTestApp({
      env: { MAX_UPLOAD_MB: '0.001' },
      transports: { server: true },
    });
    await small.start();
    const form = new FormData();
    form.append('file', new Blob(['x'.repeat(5000)]), 'big.bin');
    const res = await fetch(`${baseUrl(small)}/files`, { method: 'POST', body: form });
    expect(res.status).toBe(413);
    await small.stop();
  });

  it('runs reports in a separate process and exposes worker stats', async () => {
    const res = await fetch(`${url}/reports`, json({ title: 'r', values: [1, 2, 3] }));
    const { data } = (await res.json()) as { data: { sum: number; pid: number } };
    expect(data.sum).toBe(6);
    expect(data.pid).not.toBe(process.pid);
    const stats = (await (await fetch(`${url}/workers/stats`)).json()) as {
      data: { stats: Record<string, { succeeded: number }> };
    };
    expect(stats.data.stats.buildReport?.succeeded).toBeGreaterThanOrEqual(1);
    expect((await fetch(`${url}/reports`, json({ title: 'r', values: [] }))).status).toBe(400);
  });

  it('rate limits when the window budget is exhausted', async () => {
    const { app: limited } = await buildTestApp({
      env: { RATE_LIMIT_MAX: '3' },
      transports: { server: true },
    });
    await limited.start();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await fetch(`${baseUrl(limited)}/health`)).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    await limited.stop();
  });

  it('lets applications mount their own routes', async () => {
    const { app: custom } = await buildTestApp({
      transports: {
        server: {
          routes: [
            (express) => void express.get('/custom', (_q, r) => void r.json({ hello: 'world' })),
          ],
        },
      },
    });
    await custom.start();
    expect(await (await fetch(`${baseUrl(custom)}/custom`)).json()).toEqual({ hello: 'world' });
    await custom.stop();
  });
});
