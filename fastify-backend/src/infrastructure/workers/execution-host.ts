/**
 * Bootstrap executed INSIDE a worker thread or a forked child process (never imported by app code).
 * It loads the user's script and runs its default export once with the given input.
 */
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';

type Handler = (input: unknown) => unknown;

async function run(script: string, input: unknown): Promise<unknown> {
  const mod = (await import(pathToFileURL(script).href)) as { default?: Handler };
  if (typeof mod.default !== 'function') {
    throw new Error(`Worker script ${script} must default-export a function`);
  }
  return mod.default(input);
}

const serialize = (e: unknown) =>
  e instanceof Error
    ? { name: e.name, message: e.message, stack: e.stack }
    : { message: String(e) };

if (!isMainThread && parentPort) {
  const port = parentPort;
  const { script, input } = workerData as { script: string; input: unknown };
  run(script, input).then(
    (result) => port.postMessage({ ok: true, result }),
    (error) => port.postMessage({ ok: false, error: serialize(error) }),
  );
} else if (typeof process.send === 'function') {
  const send = process.send.bind(process);
  process.once('message', (msg: { input: unknown }) => {
    run(process.env.WORKER_SCRIPT as string, msg.input).then(
      (result) => send({ ok: true, result }),
      (error) => send({ ok: false, error: serialize(error) }),
    );
  });
}
