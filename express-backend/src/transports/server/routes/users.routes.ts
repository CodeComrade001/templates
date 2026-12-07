import { Router } from 'express';
import { z } from 'zod';
import type { Resolver } from '../../../core/container.js';
import { USER_SERVICE } from '../../../modules/users/users.module.js';

const idParam = z.string().min(1).max(100);

export function usersRoutes(services: Resolver): Router {
  const router = Router();
  const users = () => services.resolve(USER_SERVICE);

  // Express 5 forwards rejected promises from async handlers to the error middleware automatically.
  router.post('/', async (req, res) => {
    res.status(201).json({ data: await (await users()).register(req.body) });
  });
  router.get('/', async (_req, res) => {
    res.json({ data: await (await users()).list() });
  });
  router.get('/:id', async (req, res) => {
    res.json({ data: await (await users()).getById(idParam.parse(req.params.id)) });
  });
  router.delete('/:id', async (req, res) => {
    await (await users()).delete(idParam.parse(req.params.id));
    res.status(204).end();
  });
  return router;
}
