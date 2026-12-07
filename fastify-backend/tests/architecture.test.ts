import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

const importsOf = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map(
    (m) => m[1] as string,
  );

const FRAMEWORKS = [
  'express',
  'fastify',
  '@fastify/',
  'multer',
  'cors',
  'helmet',
  'pino-http',
  'telegraf',
  'grammy',
  'discord.js',
  'node-telegram-bot-api',
];
const DRIVERS = ['pg', 'mongoose', 'ioredis', 'amqplib', '@aws-sdk/'];
const matches = (spec: string, list: string[]) =>
  list.some((l) => spec === l || spec.startsWith(l.endsWith('/') ? l : `${l}/`));

describe('dependency boundaries', () => {
  it('business modules and core never import a web framework, bot SDK or concrete driver', () => {
    const offenders = [...files('src/modules'), ...files('src/core')].flatMap((f) =>
      importsOf(f)
        .filter((s) => matches(s, [...FRAMEWORKS, ...DRIVERS]))
        .map((s) => `${f} -> ${s}`),
    );
    expect(offenders).toEqual([]);
  });

  it('modules never import transports', () => {
    const offenders = files('src/modules').flatMap((f) =>
      importsOf(f)
        .filter((s) => s.includes('/transports/'))
        .map((s) => `${f} -> ${s}`),
    );
    expect(offenders).toEqual([]);
  });

  it('the bot transport does not import the HTTP framework, and the server transport does not import the bot', () => {
    const bot = files('src/transports/bot').flatMap((f) =>
      importsOf(f).filter((s) => matches(s, FRAMEWORKS)),
    );
    const server = files('src/transports/server').flatMap((f) =>
      importsOf(f).filter((s) => s.includes('transports/bot')),
    );
    expect(bot).toEqual([]);
    expect(server).toEqual([]);
  });

  it('only application.ts loads transports (via dynamic import)', () => {
    const offenders = files('src')
      .filter(
        (f) =>
          !f.includes('/transports/') &&
          !f.endsWith('application.ts') &&
          !f.endsWith('default-commands.ts'),
      )
      .flatMap((f) =>
        importsOf(f)
          .filter((s) => /transports\/(server|bot)\//.test(s))
          .map((s) => `${f} -> ${s}`),
      );
    expect(offenders).toEqual([]);
  });
});
