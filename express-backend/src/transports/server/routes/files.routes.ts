import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppConfig } from '../../../core/config.js';
import type { Resolver } from '../../../core/container.js';
import { ValidationError } from '../../../core/errors.js';
import { FILE_SERVICE } from '../../../modules/files/files.module.js';

const keyParam = z.string().regex(/^[A-Za-z0-9._-]{1,200}$/);

export function filesRoutes(services: Resolver, config: AppConfig): Router {
  const router = Router();
  // multer parses multipart/form-data into memory; the size limit is enforced while streaming.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: Math.floor(config.MAX_UPLOAD_MB * 1024 * 1024), files: 1 },
  });

  router.post('/', upload.single('file'), async (req, res) => {
    if (!req.file) throw new ValidationError('Multipart field "file" is required');
    const files = await services.resolve(FILE_SERVICE);
    const stored = await files.upload(req.file.originalname, req.file.buffer, req.file.mimetype);
    res.status(201).json({ data: stored });
  });

  router.get('/:key', async (req, res) => {
    const files = await services.resolve(FILE_SERVICE);
    const data = await files.download(keyParam.parse(req.params.key));
    res.type('application/octet-stream').send(data);
  });
  return router;
}
