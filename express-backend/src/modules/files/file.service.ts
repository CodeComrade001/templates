import { randomUUID } from 'node:crypto';
import { NotFoundError, ValidationError } from '../../core/errors.js';
import type { Storage } from '../../infrastructure/storage/storage.js';

export interface FileProcessingResult {
  name: string;
  bytes: number;
  sha256: string;
  lines: number;
}
/** Business logic only needs "something that processes a file", not worker infrastructure. */
export type FileProcessor = (input: {
  name: string;
  data: Uint8Array;
}) => Promise<FileProcessingResult>;
export type Slugger = (text: string) => Promise<string>;

export interface StoredFile extends FileProcessingResult {
  key: string;
}

export class FileService {
  constructor(
    private readonly deps: { storage: Storage; process: FileProcessor; slugify: Slugger },
  ) {}

  async upload(originalName: string, data: Uint8Array, contentType?: string): Promise<StoredFile> {
    if (data.length === 0) throw new ValidationError('Uploaded file is empty');
    const base = originalName.replace(/\.[^.]*$/, '');
    const ext = /\.[A-Za-z0-9]{1,10}$/.exec(originalName)?.[0] ?? '';
    const key = `${randomUUID()}-${(await this.deps.slugify(base)) || 'file'}${ext.toLowerCase()}`;
    const processed = await this.deps.process({ name: originalName, data });
    await this.deps.storage.put(key, data, contentType);
    return { key, ...processed };
  }

  async download(key: string): Promise<Buffer> {
    const data = await this.deps.storage.get(key);
    if (!data) throw new NotFoundError(`File ${key} not found`);
    return data;
  }
}
