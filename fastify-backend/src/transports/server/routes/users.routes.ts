import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { USER_SERVICE } from '../../../modules/users/users.module.js';

const idParams = z.object({ id: z.string().min(1).max(100) });

export const usersRoutes: FastifyPluginAsync = async (app) => {
  const users = () => app.services.resolve(USER_SERVICE);

  // Fastify awaits async handlers and routes thrown errors to setErrorHandler.
  app.post('/', async (request, reply) => {
    const data = await (await users()).register(request.body);
    return reply.status(201).send({ data });
  });
  app.get('/', async () => ({ data: await (await users()).list() }));
  app.get('/:id', async (request) => {
    const { id } = idParams.parse(request.params);
    return { data: await (await users()).getById(id) };
  });
  app.delete('/:id', async (request, reply) => {
    const { id } = idParams.parse(request.params);
    await (await users()).delete(id);
    return reply.status(204).send();
  });
};
