/** Runs every example in --smoke mode as a separate process and fails if any exits non-zero. */
import { spawnSync } from 'node:child_process';

const examples = [
  'examples/server-only/main.ts',
  'examples/bot-only/main.ts',
  'examples/server-and-bot/main.ts',
  'examples/worker-example/main.ts',
  'examples/infrastructure-examples/swap-infrastructure.ts',
  'examples/custom-module/main.ts',
];

let failed = 0;
for (const file of examples) {
  console.log(`\n=== ${file} ===`);
  const r = spawnSync('npx', ['tsx', file, '--smoke'], {
    stdio: 'inherit',
    timeout: 60_000,
    env: { ...process.env, LOG_LEVEL: 'warn' },
  });
  if (r.status !== 0) {
    failed++;
    console.error(`!! ${file} exited with ${r.status ?? r.signal}`);
  }
}
console.log(failed === 0 ? '\nAll examples passed.' : `\n${failed} example(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
