import { createToken } from '../../core/container.js';
import type { AppModule } from '../../core/module.js';
import { STORAGE } from '../../core/tokens.js';
import { resolveWorkers } from '../../infrastructure/workers/index.js';
import type { ProjectWorkers } from '../../workers/index.js';
import { FileService } from './file.service.js';

export const FILE_SERVICE = createToken<FileService>('file-service');

/** Requires: storage + the project's `processFile` and `slugify` workers. */
export const filesModule: AppModule = {
  name: 'files',
  register(container) {
    container.registerFactory(FILE_SERVICE, async (r) => {
      const workers = await resolveWorkers<ProjectWorkers>(r);
      return new FileService({
        storage: await r.resolve(STORAGE),
        process: (input) => workers.processFile.execute(input),
        slugify: (text) => workers.slugify.execute(text),
      });
    });
  },
};
