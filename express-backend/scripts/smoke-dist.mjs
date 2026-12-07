// Starts the COMPILED app (node dist/index.js), exercises HTTP + worker scripts from dist, then sends SIGTERM
// and requires a clean (exit code 0) graceful shutdown. Run after `npm run build`.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const port = 3900 + Math.floor(Math.random() * 90);
const child = spawn(process.execPath, ['dist/index.js'], {
  env: {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    LOG_LEVEL: 'warn',
    BCRYPT_ROUNDS: '4',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const exited = new Promise((resolve) =>
  child.once('exit', (code, signal) => resolve({ code, signal })),
);
const url = `http://127.0.0.1:${port}`;

let ok = true;
const check = (label, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  ok &&= cond;
};

try {
  let up = false;
  for (let i = 0; i < 50 && !up; i++) {
    up = await fetch(`${url}/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (!up) await sleep(100);
  }
  check('dist server starts', up);
  const report = await fetch(`${url}/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 't', values: [1, 2, 3] }),
  }).then((r) => r.json());
  check(
    'process worker runs from compiled .js',
    report?.data?.sum === 6 && report.data.pid !== process.pid,
  );
  const form = new FormData();
  form.append('file', new Blob(['a\nb\n']), 'x.txt');
  const file = await fetch(`${url}/files`, { method: 'POST', body: form }).then((r) => r.json());
  check('thread worker runs from compiled .js', file?.data?.lines === 2);
} finally {
  child.kill('SIGTERM');
}
const { code } = await exited;
check('graceful shutdown on SIGTERM (exit code 0)', code === 0);
process.exit(ok ? 0 : 1);
