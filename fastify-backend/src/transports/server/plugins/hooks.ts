import type { FastifyInstance } from 'fastify';

/** Lifecycle hooks: echo the request id on every response, log when the server closes. */
export function registerHooks(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply) => {
    void reply.header('x-request-id', request.id);
  });
  app.addHook('onClose', async (instance) => {
    instance.log.debug('fastify instance closed');
  });
}
