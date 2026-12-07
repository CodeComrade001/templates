import { createHash } from 'node:crypto';

export interface ProcessFileInput {
  name: string;
  data: Uint8Array;
}
export interface ProcessFileResult {
  name: string;
  bytes: number;
  sha256: string;
  lines: number;
}

/** Runs inside a worker thread (CPU-bound hashing keeps the HTTP event loop free). */
export default function processFile(input: ProcessFileInput): ProcessFileResult {
  const buf = Buffer.from(input.data);
  let lines = buf.length === 0 ? 0 : 1;
  for (const byte of buf) if (byte === 0x0a) lines += 1;
  return {
    name: input.name,
    bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
    lines: buf.length > 0 && buf[buf.length - 1] === 0x0a ? lines - 1 : lines,
  };
}
