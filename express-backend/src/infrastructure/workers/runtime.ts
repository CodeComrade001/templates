import { randomUUID } from 'node:crypto';
import {
  DependencyError,
  WorkerError,
  WorkerTimeoutError,
  errorMessage,
} from '../../core/errors.js';
import type { Resolver } from '../../core/container.js';
import type { Logger } from '../../core/logger.js';
import { WORKERS } from '../../core/tokens.js';
import type { Subscription } from '../../core/types.js';
import type { JobQueue } from '../queue/queue.js';
import { runInProcess, runInThread } from './runners.js';
import type {
  AnyWorkerDef,
  ExecutionRecord,
  WorkerContext,
  WorkerDefinitions,
  WorkerStats,
  Workers,
} from './types.js';

class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}
  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) await new Promise<void>((r) => this.waiting.push(r));
    else this.active += 1;
    return () => {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    };
  }
}

/** Execution tracking: bounded history + per-worker counters. */
export class ExecutionTracker {
  private readonly history: ExecutionRecord[] = [];
  private readonly counters = new Map<string, WorkerStats>();
  constructor(private readonly maxHistory = 100) {}

  begin(id: string, worker: string, kind: string): ExecutionRecord {
    const rec: ExecutionRecord = {
      id,
      worker,
      kind,
      status: 'running',
      startedAt: new Date().toISOString(),
    };
    this.history.push(rec);
    if (this.history.length > this.maxHistory) this.history.shift();
    const s = this.stat(worker);
    s.started += 1;
    s.running += 1;
    return rec;
  }
  end(
    rec: ExecutionRecord,
    status: 'succeeded' | 'failed' | 'timeout',
    durationMs: number,
    error?: string,
  ) {
    rec.status = status;
    rec.durationMs = durationMs;
    rec.error = error;
    const s = this.stat(rec.worker);
    s.running -= 1;
    s.totalDurationMs += durationMs;
    if (status === 'succeeded') s.succeeded += 1;
    else if (status === 'timeout') s.timedOut += 1;
    else s.failed += 1;
  }
  private stat(worker: string): WorkerStats {
    let s = this.counters.get(worker);
    if (!s)
      this.counters.set(
        worker,
        (s = { started: 0, succeeded: 0, failed: 0, timedOut: 0, running: 0, totalDurationMs: 0 }),
      );
    return s;
  }
  stats(): Record<string, WorkerStats> {
    return Object.fromEntries([...this.counters].map(([k, v]) => [k, { ...v }]));
  }
  recent(limit = 20): ExecutionRecord[] {
    return this.history
      .slice(-limit)
      .reverse()
      .map((r) => ({ ...r }));
  }
}

export interface WorkerRuntimeDeps {
  logger: Logger;
  defaultTimeoutMs: number;
  /** Only required if you register queue workers. */
  queue?: JobQueue;
  tracker?: ExecutionTracker;
}

/** Turns worker definitions into typed handles and owns queue consumers. */
export class WorkerRuntime {
  readonly tracker: ExecutionTracker;
  private readonly subscriptions: Subscription[] = [];
  private readonly queueStarters: Array<{ worker: string; start: () => Promise<Subscription> }> =
    [];
  private readonly inflight = new Set<Promise<unknown>>();

  constructor(private readonly deps: WorkerRuntimeDeps) {
    this.tracker = deps.tracker ?? new ExecutionTracker();
  }

  build<D extends WorkerDefinitions>(defs: D): Workers<D> {
    const handles: Record<string, unknown> = {};
    for (const [name, def] of Object.entries(defs)) {
      const semaphore = def.concurrency ? new Semaphore(def.concurrency) : undefined;
      if (def.kind === 'queue') {
        handles[name] = {
          name,
          kind: 'queue',
          enqueue: (input: unknown) => this.requireQueue(name).enqueue(def.queue, input),
        };
        this.queueStarters.push({
          worker: name,
          start: () =>
            this.requireQueue(name).consume(
              def.queue,
              (payload) => this.run(name, def, payload, semaphore) as Promise<void>,
              {
                concurrency: def.concurrency,
                maxAttempts: def.maxAttempts,
              },
            ),
        });
      } else {
        handles[name] = {
          name,
          kind: def.kind,
          execute: (input: unknown) => this.run(name, def, input, semaphore),
        };
      }
    }
    return handles as Workers<D>;
  }

  private requireQueue(worker: string): JobQueue {
    if (!this.deps.queue) {
      throw new DependencyError(
        `Queue worker "${worker}" needs a queue: pass \`queue\` to createApplication()`,
      );
    }
    return this.deps.queue;
  }

  /** Starts queue consumers. Call after the queue is connected. */
  async start(): Promise<void> {
    for (const { worker, start } of this.queueStarters) {
      if (!this.deps.queue) {
        // Not an error: the app may not use this worker. enqueue() will throw a clear error if it is called.
        this.deps.logger.warn(
          { worker },
          'queue worker registered but no queue was provided; its jobs cannot run',
        );
        continue;
      }
      this.subscriptions.push(await start());
    }
  }

  /** Stops consumers, then waits for running executions to settle. */
  async stop(): Promise<void> {
    for (const s of this.subscriptions.splice(0)) await s.stop().catch(() => undefined);
    await Promise.allSettled([...this.inflight]);
  }

  private run(
    name: string,
    def: AnyWorkerDef,
    input: unknown,
    semaphore?: Semaphore,
  ): Promise<unknown> {
    const p = this.runTracked(name, def, input, semaphore);
    this.inflight.add(p);
    const clear = () => this.inflight.delete(p);
    p.then(clear, clear);
    return p;
  }

  private async runTracked(
    name: string,
    def: AnyWorkerDef,
    input: unknown,
    semaphore?: Semaphore,
  ): Promise<unknown> {
    const release = await semaphore?.acquire();
    const id = randomUUID();
    const timeoutMs = def.timeoutMs ?? this.deps.defaultTimeoutMs;
    const logger = this.deps.logger.child({ worker: name, executionId: id });
    const record = this.tracker.begin(id, name, def.kind);
    const started = performance.now();
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    logger.debug({ kind: def.kind }, 'worker execution started');

    try {
      const ctx: WorkerContext = {
        executionId: id,
        workerName: name,
        logger,
        signal: controller.signal,
      };
      const work: Promise<unknown> =
        def.kind === 'thread'
          ? runInThread(name, def.script, input, controller.signal)
          : def.kind === 'process'
            ? runInProcess(name, def.script, input, controller.signal)
            : Promise.resolve().then(() => def.handler(input, ctx));
      work.catch(() => undefined); // a late rejection after timeout must not become unhandled
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new WorkerTimeoutError(name, timeoutMs)); // reject first so the timeout wins the race
          controller.abort(); // then stop the work (terminates the thread / kills the process)
        }, timeoutMs);
      });
      const result = await Promise.race([work, timeout]);
      const ms = performance.now() - started;
      this.tracker.end(record, 'succeeded', ms);
      logger.info({ durationMs: Math.round(ms) }, 'worker execution succeeded');
      return result;
    } catch (e) {
      const ms = performance.now() - started;
      const timedOut = e instanceof WorkerTimeoutError;
      this.tracker.end(record, timedOut ? 'timeout' : 'failed', ms, errorMessage(e));
      logger.error(
        { err: e, durationMs: Math.round(ms) },
        timedOut ? 'worker timed out' : 'worker execution failed',
      );
      if (e instanceof WorkerError) throw e;
      throw new WorkerError(`Worker "${name}" failed: ${errorMessage(e)}`, 'WORKER_FAILED', 500, {
        cause: e,
      });
    } finally {
      clearTimeout(timer);
      release?.();
    }
  }
}

/**
 * Typed access to the workers registered in the container.
 *   const workers = await resolveWorkers<ProjectWorkers>(container);
 */
export async function resolveWorkers<H extends object>(resolver: Resolver): Promise<H> {
  return (await resolver.resolve(WORKERS)) as H;
}
