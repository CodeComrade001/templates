import type { Logger } from './logger.js';

/**
 * In-process application events. Extend with declaration merging:
 *   declare module './core/events.js' { interface AppEvents { 'order:paid': { id: string } } }
 */
export interface AppEvents {
  'app:starting': Record<string, never>;
  'app:started': Record<string, never>;
  'app:stopping': Record<string, never>;
  'app:stopped': Record<string, never>;
  'user:registered': { userId: string; email: string };
  'user:deleted': { userId: string };
}

type Handler<P> = (payload: P) => void | Promise<void>;

export class EventBus<E extends object = AppEvents> {
  private readonly handlers = new Map<keyof E, Set<Handler<never>>>();

  constructor(private readonly logger?: Logger) {}

  on<K extends keyof E>(event: K, handler: Handler<E[K]>): () => void {
    const set = this.handlers.get(event) ?? new Set();
    set.add(handler as Handler<never>);
    this.handlers.set(event, set);
    return () => set.delete(handler as Handler<never>);
  }

  /** Awaits every handler; a failing handler is logged and never breaks the emitter. */
  async emit<K extends keyof E>(event: K, payload: E[K]): Promise<void> {
    const set = this.handlers.get(event);
    if (!set) return;
    const results = await Promise.allSettled([...set].map((h) => (h as Handler<E[K]>)(payload)));
    for (const r of results) {
      if (r.status === 'rejected') {
        this.logger?.error({ err: r.reason, event: String(event) }, 'event handler failed');
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
