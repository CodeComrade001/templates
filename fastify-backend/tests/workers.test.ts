import { describe, expect, it } from 'vitest';
import { WorkerError, WorkerTimeoutError } from '../src/core/errors.js';
import { sleep } from '../src/core/utils.js';
import { MemoryQueue } from '../src/infrastructure/queue/memory-queue.js';
import {
  inlineWorker,
  processWorker,
  queueWorker,
  scriptPath,
  threadWorker,
  WorkerRuntime,
} from '../src/infrastructure/workers/index.js';
import { projectWorkers } from '../src/workers/index.js';
import { silentLogger } from './helpers.js';

const runtime = (queue?: MemoryQueue) =>
  new WorkerRuntime({ logger: silentLogger(), defaultTimeoutMs: 5_000, queue });

describe('inline workers', () => {
  it('executes with typed input/output and tracks the execution', async () => {
    const rt = runtime();
    const w = rt.build({ double: inlineWorker<number, number>({ handler: (n) => n * 2 }) });
    expect(await w.double.execute(21)).toBe(42);
    expect(rt.tracker.stats().double).toMatchObject({
      started: 1,
      succeeded: 1,
      failed: 0,
      running: 0,
    });
    expect(rt.tracker.recent(1)[0]).toMatchObject({ worker: 'double', status: 'succeeded' });
  });

  it('wraps handler errors in WorkerError and keeps the cause', async () => {
    const rt = runtime();
    const w = rt.build({
      bad: inlineWorker<void, void>({
        handler: () => {
          throw new TypeError('kaput');
        },
      }),
    });
    const err = await w.bad.execute().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkerError);
    expect((err as WorkerError).message).toContain('kaput');
    expect((err as WorkerError).cause).toBeInstanceOf(TypeError);
    expect(rt.tracker.stats().bad).toMatchObject({ failed: 1, succeeded: 0 });
  });

  it('times out and aborts the signal handlers can observe', async () => {
    const rt = runtime();
    let aborted = false;
    const w = rt.build({
      slow: inlineWorker<void, void>({
        timeoutMs: 30,
        handler: (_i, ctx) =>
          new Promise<void>((resolve) =>
            ctx.signal.addEventListener('abort', () => {
              aborted = true;
              resolve();
            }),
          ),
      }),
    });
    await expect(w.slow.execute()).rejects.toBeInstanceOf(WorkerTimeoutError);
    expect(aborted).toBe(true);
    expect(rt.tracker.stats().slow).toMatchObject({ timedOut: 1, running: 0 });
  });

  it('limits concurrency per worker', async () => {
    const rt = runtime();
    let active = 0;
    let peak = 0;
    const w = rt.build({
      limited: inlineWorker<number, number>({
        concurrency: 2,
        handler: async (n) => {
          active++;
          peak = Math.max(peak, active);
          await sleep(15);
          active--;
          return n;
        },
      }),
    });
    const out = await Promise.all([1, 2, 3, 4, 5].map((n) => w.limited.execute(n)));
    expect(out).toEqual([1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
  });
});

describe('thread workers (real worker_threads)', () => {
  it('runs a TypeScript script in another thread', async () => {
    const rt = runtime();
    const w = rt.build({ processFile: projectWorkers.processFile });
    const data = new TextEncoder().encode('line one\nline two\n');
    const result = await w.processFile.execute({ name: 'a.txt', data });
    expect(result).toMatchObject({ name: 'a.txt', bytes: 18, lines: 2 });
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('turns a thrown error into a WorkerError', async () => {
    const rt = runtime();
    const w = rt.build({
      t: threadWorker<{ message: string }, never>({
        script: scriptPath(import.meta.url, './fixtures/throwing.script'),
      }),
    });
    await expect(w.t.execute({ message: 'thread exploded' })).rejects.toThrow(/thread exploded/);
  });

  it('terminates the thread on timeout', async () => {
    const rt = runtime();
    const w = rt.build({
      s: threadWorker<{ ms: number }, string>({
        timeoutMs: 100,
        script: scriptPath(import.meta.url, './fixtures/sleeping.script'),
      }),
    });
    await expect(w.s.execute({ ms: 5_000 })).rejects.toBeInstanceOf(WorkerTimeoutError);
  });
});

describe('process workers (real child processes)', () => {
  it('runs in a different OS process', async () => {
    const rt = runtime();
    const w = rt.build({ buildReport: projectWorkers.buildReport });
    const r = await w.buildReport.execute({ title: 't', values: [1, 2, 3, 4] });
    expect(r).toMatchObject({ count: 4, sum: 10, average: 2.5, min: 1, max: 4 });
    expect(r.pid).not.toBe(process.pid);
  });

  it('propagates script errors and kills the child on timeout', async () => {
    const rt = runtime();
    const w = rt.build({
      boom: processWorker<{ message: string }, never>({
        script: scriptPath(import.meta.url, './fixtures/throwing.script'),
      }),
      slow: processWorker<{ ms: number }, string>({
        timeoutMs: 150,
        script: scriptPath(import.meta.url, './fixtures/sleeping.script'),
      }),
    });
    await expect(w.boom.execute({ message: 'child exploded' })).rejects.toThrow(/child exploded/);
    await expect(w.slow.execute({ ms: 5_000 })).rejects.toBeInstanceOf(WorkerTimeoutError);
  });
});

describe('queue workers', () => {
  it('enqueue() returns immediately and the consumer processes the job', async () => {
    const queue = new MemoryQueue();
    await queue.connect();
    const handled: string[] = [];
    const rt = runtime(queue);
    const w = rt.build({
      mail: queueWorker<{ to: string }>({
        queue: 'mail',
        handler: async (j) => void handled.push(j.to),
      }),
    });
    await rt.start();
    await w.mail.enqueue({ to: 'a@b.c' });
    await queue.idle();
    expect(handled).toEqual(['a@b.c']);
    expect(rt.tracker.stats().mail).toMatchObject({ succeeded: 1 });
    await rt.stop();
  });

  it('retries failing jobs via the queue and records every failed execution', async () => {
    const queue = new MemoryQueue();
    await queue.connect();
    let calls = 0;
    const rt = runtime(queue);
    const w = rt.build({
      flaky: queueWorker<number>({
        queue: 'flaky',
        maxAttempts: 2,
        handler: () => {
          calls++;
          throw new Error('nope');
        },
      }),
    });
    await rt.start();
    await w.flaky.enqueue(1);
    await queue.idle();
    expect(calls).toBe(2);
    expect(rt.tracker.stats().flaky).toMatchObject({ failed: 2 });
    expect(queue.deadLetters).toHaveLength(1);
  });

  it('explains how to fix a missing queue', async () => {
    const rt = runtime();
    const w = rt.build({ q: queueWorker<number>({ queue: 'q', handler: () => undefined }) });
    expect(() => w.q.enqueue(1)).toThrow(/needs a queue/);
  });
});

describe('queue workers without a queue', () => {
  it('start() does not fail just because an unused queue worker is registered', async () => {
    const rt = runtime();
    rt.build({ q: queueWorker<number>({ queue: 'q', handler: () => undefined }) });
    await expect(rt.start()).resolves.toBeUndefined();
  });
});
