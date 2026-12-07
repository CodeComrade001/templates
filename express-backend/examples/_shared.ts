import { loadConfig } from '../src/core/config.js';
import { createLogger } from '../src/core/logger.js';

/** `npm run example:xxx -- --smoke` runs a scripted scenario and exits (used by `npm run smoke`). */
export const isSmoke = process.argv.includes('--smoke');

export function exampleSetup(env: Record<string, string> = {}) {
  const config = loadConfig({
    ...process.env,
    ...(isSmoke
      ? {
          PORT: '0',
          HOST: '127.0.0.1',
          LOG_LEVEL: 'warn',
          BCRYPT_ROUNDS: '4',
          RATE_LIMIT_MAX: '1000',
        }
      : {}),
    ...env,
  });
  const logger = createLogger({ name: config.APP_NAME, level: config.LOG_LEVEL, pretty: !isSmoke });
  return { config, logger };
}

export function check(label: string, ok: boolean, extra?: unknown): void {
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}${extra !== undefined ? `  ${JSON.stringify(extra)}` : ''}`,
  );
  if (!ok) process.exitCode = 1;
}

export const post = (url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
