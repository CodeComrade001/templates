import type { AppConfig } from '../../core/config.js';
import type { Resolver } from '../../core/container.js';
import type { Logger } from '../../core/logger.js';
import { ServerTransport } from './server-transport.js';
import type { ServerTransportOptions } from './types.js';

export { ServerTransport } from './server-transport.js';
export { createFastifyApp } from './create-app.js';
export type { RouteRegistrar, ServerTransportOptions } from './types.js';

export async function createServerTransport(deps: {
  services: Resolver;
  config: AppConfig;
  logger: Logger;
  options: ServerTransportOptions;
}): Promise<ServerTransport> {
  return new ServerTransport({ ...deps, logger: deps.logger.child({ transport: 'server' }) });
}
