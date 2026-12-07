import type { Resolver } from '../core/container.js';
import { BROKER, CACHE, DATABASE, QUEUE, STORAGE } from '../core/tokens.js';
import type { HealthStatus } from '../core/types.js';

/** Checks every infrastructure component that is actually registered; absent ones are skipped. */
export async function collectHealth(
  resolver: Resolver,
): Promise<{ ok: boolean; checks: Record<string, HealthStatus> }> {
  const checks: Record<string, HealthStatus> = {};
  const probes: Array<[string, () => Promise<HealthStatus> | undefined]> = [
    [
      'database',
      () =>
        resolver.has(DATABASE) ? resolver.resolve(DATABASE).then((d) => d.health()) : undefined,
    ],
    [
      'cache',
      () => (resolver.has(CACHE) ? resolver.resolve(CACHE).then((d) => d.health()) : undefined),
    ],
    [
      'queue',
      () => (resolver.has(QUEUE) ? resolver.resolve(QUEUE).then((d) => d.health()) : undefined),
    ],
    [
      'broker',
      () => (resolver.has(BROKER) ? resolver.resolve(BROKER).then((d) => d.health()) : undefined),
    ],
    [
      'storage',
      () => (resolver.has(STORAGE) ? resolver.resolve(STORAGE).then((d) => d.health()) : undefined),
    ],
  ];
  for (const [label, probe] of probes) {
    const result = await probe();
    if (result) checks[label] = result;
  }
  return { ok: Object.values(checks).every((c) => c.ok), checks };
}
