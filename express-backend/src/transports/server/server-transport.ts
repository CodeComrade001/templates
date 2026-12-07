import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AppConfig } from '../../core/config.js';
import type { Resolver } from '../../core/container.js';
import { InfrastructureError } from '../../core/errors.js';
import type { Logger } from '../../core/logger.js';
import type { Transport } from '../../core/types.js';
import { createExpressApp } from './create-app.js';
import type { ServerTransportOptions } from './types.js';

export class ServerTransport implements Transport {
  readonly name = 'server';
  private server?: Server;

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
    const app = await createExpressApp(this.deps);
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', (cause) =>
        reject(
          new InfrastructureError(`HTTP server failed to listen on ${config.HOST}:${config.PORT}`, {
            cause,
          }),
        ),
      );
      server.listen(config.PORT, config.HOST, resolve);
    });
    this.server = server;
    logger.info({ ...this.address() }, 'http server listening');
  }

  /** Actual bound address (useful when PORT=0). */
  address(): { host: string; port: number } {
    const a = this.server?.address() as AddressInfo | null | undefined;
    if (!a) throw new InfrastructureError('HTTP server is not listening');
    return { host: a.address, port: a.port };
  }

  /** Stops accepting connections, lets in-flight requests finish, then force-closes stragglers after 5s. */
  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => server.closeAllConnections(), 5_000);
      force.unref();
      server.close(() => {
        clearTimeout(force);
        resolve();
      });
      server.closeIdleConnections();
    });
    this.deps.logger.info('http server stopped');
  }
}
