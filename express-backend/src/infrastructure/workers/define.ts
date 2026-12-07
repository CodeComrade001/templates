import type {
  InlineWorkerDef,
  ProcessWorkerDef,
  QueueWorkerDef,
  ThreadWorkerDef,
  WorkerContext,
} from './types.js';
import type { Awaitable } from '../../core/types.js';

type Opts = { timeoutMs?: number; concurrency?: number };

/** Typed helpers: `inlineWorker<In, Out>({ handler })` fixes the input/output types for `execute()`. */
export const inlineWorker = <I, O>(
  def: Opts & { handler: (input: I, ctx: WorkerContext) => Awaitable<O> },
): InlineWorkerDef<I, O> => ({ kind: 'inline', ...def });

export const threadWorker = <I, O>(def: Opts & { script: string }): ThreadWorkerDef<I, O> => ({
  kind: 'thread',
  ...def,
});

export const processWorker = <I, O>(def: Opts & { script: string }): ProcessWorkerDef<I, O> => ({
  kind: 'process',
  ...def,
});

export const queueWorker = <I>(
  def: Opts & {
    queue: string;
    maxAttempts?: number;
    handler: (input: I, ctx: WorkerContext) => Awaitable<void>;
  },
): QueueWorkerDef<I> => ({ kind: 'queue', ...def });
