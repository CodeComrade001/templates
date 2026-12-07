import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolves a sibling worker script with the right extension for the current runtime:
 * `.ts` when running from source (tsx / vitest), `.js` when running the compiled build.
 *   scriptPath(import.meta.url, './process-file.script')
 */
export function scriptPath(importMetaUrl: string, relative: string): string {
  const here = fileURLToPath(importMetaUrl);
  return resolve(dirname(here), relative + extname(here));
}

/** TypeScript worker scripts need the tsx loader in their own thread/process; compiled JS needs nothing. */
export function execArgvFor(script: string): string[] {
  return script.endsWith('.ts') ? ['--import', 'tsx'] : [];
}
