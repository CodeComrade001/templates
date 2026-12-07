import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors.js';
import { FILE_SERVICE } from '../../../modules/files/files.module.js';

const keyParams = z.object({ key: z.string().regex(/^[A-Za-z0-9._-]{1,200}$/) });

export const filesRoutes: FastifyPluginAsync = async (app) => {
  // @fastify/multipart is registered once in plugins/security.ts with the size limit from config.
  app.post('/', async (request, reply) => {
    const part = await request.file();
    if (!part) throw new ValidationError('Multipart field "file" is required');
    // toBuffer() throws a 413 (FST_REQ_FILE_TOO_LARGE) when the limit is exceeded.
    const buffer = await part.toBuffer();
    const files = await app.services.resolve(FILE_SERVICE);
    const stored = await files.upload(part.filename, buffer, part.mimetype);
    return reply.status(201).send({ data: stored });
  });

  app.get('/:key', async (request, reply) => {
    const { key } = keyParams.parse(request.params);
    const files = await app.services.resolve(FILE_SERVICE);
    return reply.type('application/octet-stream').send(await files.download(key));
  });
};
