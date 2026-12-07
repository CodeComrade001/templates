/**
 * HOW TO ADD A MODULE: port (repository) + service + module + token, in ~60 lines.
 * Run:  npm run example:custom-module
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createApplication } from '../../src/application/index.js';
import { createToken } from '../../src/core/container.js';
import { NotFoundError } from '../../src/core/errors.js';
import type { AppModule } from '../../src/core/module.js';
import { DATABASE, EVENTS } from '../../src/core/tokens.js';
import type { Collection } from '../../src/infrastructure/database/database.js';
import { InMemoryDatabase } from '../../src/infrastructure/database/memory-database.js';
import { check, exampleSetup } from '../_shared.js';

// --- domain -----------------------------------------------------------------------------------
interface Note {
  id: string;
  text: string;
  done: boolean;
}
const createNote = z.object({ text: z.string().min(1).max(500) });

// --- port + adapter ---------------------------------------------------------------------------
interface NoteRepository {
  add(note: Note): Promise<Note>;
  get(id: string): Promise<Note | null>;
  list(): Promise<Note[]>;
  update(id: string, patch: Partial<Pick<Note, 'text' | 'done'>>): Promise<Note | null>;
}
const collectionRepository = (c: Collection<Note>): NoteRepository => ({
  add: (n) => c.insert(n),
  get: (id) => c.findById(id),
  list: () => c.find(),
  update: (id, patch) => c.update(id, patch),
});

// --- service (use cases) ----------------------------------------------------------------------
class NoteService {
  constructor(private readonly repo: NoteRepository) {}
  add(input: unknown) {
    return this.repo.add({ id: randomUUID(), done: false, ...createNote.parse(input) });
  }
  async complete(id: string) {
    const note = await this.repo.update(id, { done: true });
    if (!note) throw new NotFoundError(`Note ${id} not found`);
    return note;
  }
  list() {
    return this.repo.list();
  }
}

// --- module: registers the service under a token ----------------------------------------------
export const NOTE_SERVICE = createToken<NoteService>('note-service');
export const notesModule: AppModule = {
  name: 'notes',
  register(container) {
    container.registerFactory(NOTE_SERVICE, async (r) => {
      const db = await r.resolve(DATABASE);
      return new NoteService(collectionRepository(db.collection<Note>('notes')));
    });
  },
  async onStart(r) {
    (await r.resolve(EVENTS)).on('app:started', () => console.log('notes module is live'));
  },
};

// --- composition ------------------------------------------------------------------------------
const { config, logger } = exampleSetup({ LOG_LEVEL: 'warn' });
const app = await createApplication({
  config,
  logger,
  database: new InMemoryDatabase(),
  modules: [notesModule],
});
await app.start();
const notes = await app.container.resolve(NOTE_SERVICE);
const note = await notes.add({ text: 'ship the template' });
await notes.complete(note.id);
check('custom module works', (await notes.list())[0]?.done === true);
await app.stop();
