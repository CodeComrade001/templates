import { fork } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { WorkerError } from '../../core/errors.js';
import { execArgvFor, scriptPath } from './scripts.js';

const HOST = scriptPath(import.meta.url, './execution-host');

interface HostReply {
  ok: boolean;
  result?: unknown;
  error?: { name?: string; message: string };
}

const fail = (name: string, e?: { name?: string; message: string }) =>
  new WorkerError(
    `Worker "${name}" failed: ${e?.message ?? 'unknown error'}`,
    'WORKER_FAILED',
    500,
  );

/** Runs `script` in a fresh worker thread. Aborting the signal terminates the thread. */
export function runInThread(
  name: string,
  script: string,
  input: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(HOST, {
      workerData: { script, input },
      execArgv: execArgvFor(script),
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      void worker.terminate();
      fn();
    };
    const onAbort = () =>
      finish(() => reject(new WorkerError(`Worker "${name}" aborted`, 'WORKER_ABORTED')));
    signal.addEventListener('abort', onAbort, { once: true });
    worker.once('message', (m: HostReply) =>
      finish(() => (m.ok ? resolve(m.result) : reject(fail(name, m.error)))),
    );
    worker.once('error', (e) => finish(() => reject(fail(name, e))));
    worker.once('exit', (code) =>
      finish(() => reject(fail(name, { message: `exited with code ${code}` }))),
    );
  });
}

/** Runs `script` in a forked child process. Aborting the signal kills the process. */
export function runInProcess(
  name: string,
  script: string,
  input: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = fork(HOST, [], {
      env: { ...process.env, WORKER_SCRIPT: script },
      execArgv: execArgvFor(script),
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      child.kill('SIGKILL');
      fn();
    };
    const onAbort = () =>
      finish(() => reject(new WorkerError(`Worker "${name}" aborted`, 'WORKER_ABORTED')));
    signal.addEventListener('abort', onAbort, { once: true });
    child.once('message', (m: HostReply) =>
      finish(() => (m.ok ? resolve(m.result) : reject(fail(name, m.error)))),
    );
    child.once('error', (e) => finish(() => reject(fail(name, e))));
    child.once('exit', (code) =>
      finish(() => reject(fail(name, { message: `exited with code ${code}` }))),
    );
    child.send({ input });
  });
}
