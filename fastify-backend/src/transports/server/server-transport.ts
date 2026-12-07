import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../core/config.js';
import type { Resolver } from '../../core/container.js';
import { InfrastructureError } from '../../core/errors.js';
import type { Logger } from '../../core/logger.js';
import type { Transport } from '../../core/types.js';
import { createFastifyApp } from './create-app.js';
import type { ServerTransportOptions } from './types.js';

export class ServerTransport implements Transport {
  readonly name = 'server';
  private app?: FastifyInstance;

  constructor(
    private readonly deps: {
      services: Resolver;
      config: AppConfig;
      logger: Logger;
      options: ServerTransportOptions;
    },
  ) {}

  async start(): Promise<void> {
    const { config, logger } = this.deps;
    const app = await createFastifyApp(this.deps);
    try {
      await app.listen({ port: config.PORT, host: config.HOST });
    } catch (cause) {
      await app.close().catch(() => undefined);
      throw new InfrastructureError(
        `HTTP server failed to listen on ${config.HOST}:${config.PORT}`,
        { cause },
      );
    }
    this.app = app;
    logger.info({ ...this.address() }, 'http server listening');
  }

  /** The underlying Fastify instance (e.g. for app.inject() in tests). */
  get fastify(): FastifyInstance {
    if (!this.app) throw new InfrastructureError('HTTP server is not running');
    return this.app;
  }

  /** Actual bound address (useful when PORT=0). */
  address(): { host: string; port: number } {
    const a = this.app?.server.address() as AddressInfo | null | undefined;
    if (!a) throw new InfrastructureError('HTTP server is not listening');
    return { host: a.address, port: a.port };
  }

  /** app.close() stops accepting connections and waits for in-flight requests; stragglers are cut after 5s. */
  async stop(): Promise<void> {
    const app = this.app;
    if (!app) return;
    this.app = undefined;
    const force = setTimeout(() => app.server.closeAllConnections(), 5_000);
    force.unref();
    try {
      await app.close();
    } finally {
      clearTimeout(force);
    }
    this.deps.logger.info('http server stopped');
  }
}
