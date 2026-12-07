import type { Logger } from '../../core/logger.js';
import type { Awaitable } from '../../core/types.js';

export interface WorkerContext {
  readonly executionId: string;
  readonly workerName: string;
  readonly logger: Logger;
  /** Aborted on timeout. Inline handlers must observe it to actually stop (JS cannot kill a running function). */
  readonly signal: AbortSignal;
}

interface BaseDef {
  /** Per-execution timeout. Defaults to WORKER_DEFAULT_TIMEOUT_MS. Excludes time waiting for a concurrency slot. */
  timeoutMs?: number;
  /** Max simultaneous executions of this worker. Default: unlimited. */
  concurrency?: number;
}

/** 1. Normal async task: runs on the main thread's event loop. NOT parallel, NOT isolated. */
export interface InlineWorkerDef<I, O> extends BaseDef {
  kind: 'inline';
  handler: (input: I, ctx: WorkerContext) => Awaitable<O>;
}

/** 3. Node.js worker thread: real parallelism for CPU-bound work. Input/output must be structured-cloneable. */
export interface ThreadWorkerDef<I, O> extends BaseDef {
  kind: 'thread';
  /** Absolute path of a module that default-exports `(input: I) => O | Promise<O>`. Use scriptPath(). */
  script: string;
  readonly _io?: { input: I; output: O };
}

/** 4. Separate process (child_process.fork): full isolation, own memory, killable on timeout. */
export interface ProcessWorkerDef<I, O> extends BaseDef {
  kind: 'process';
  script: string;
  readonly _io?: { input: I; output: O };
}

/** 2. Queue-based background worker: fire-and-forget; runs wherever the queue consumer runs. */
export interface QueueWorkerDef<I> extends BaseDef {
  kind: 'queue';
  queue: string;
  handler: (input: I, ctx: WorkerContext) => Awaitable<void>;
  maxAttempts?: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnyWorkerDef =
  | InlineWorkerDef<any, any>
  | ThreadWorkerDef<any, any>
  | ProcessWorkerDef<any, any>
  | QueueWorkerDef<any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export type WorkerDefinitions = Record<string, AnyWorkerDef>;

export interface ExecutableWorker<I, O> {
  readonly name: string;
  readonly kind: 'inline' | 'thread' | 'process';
  execute(input: I): Promise<O>;
}
export interface QueueWorkerHandle<I> {
  readonly name: string;
  readonly kind: 'queue';
  /** Publishes a job; resolves when the job is queued, not when it has been processed. */
  enqueue(input: I): Promise<void>;
}

export type WorkerHandle<D> =
  D extends InlineWorkerDef<infer I, infer O>
    ? ExecutableWorker<I, O>
    : D extends ThreadWorkerDef<infer I, infer O>
      ? ExecutableWorker<I, O>
      : D extends ProcessWorkerDef<infer I, infer O>
        ? ExecutableWorker<I, O>
        : D extends QueueWorkerDef<infer I>
          ? QueueWorkerHandle<I>
          : never;

export type Workers<D extends WorkerDefinitions> = { readonly [K in keyof D]: WorkerHandle<D[K]> };

export interface ExecutionRecord {
  id: string;
  worker: string;
  kind: string;
  status: 'running' | 'succeeded' | 'failed' | 'timeout';
  startedAt: string;
  durationMs?: number;
  error?: string;
}
export interface WorkerStats {
  started: number;
  succeeded: number;
  failed: number;
  timedOut: number;
  running: number;
  totalDurationMs: number;
}
