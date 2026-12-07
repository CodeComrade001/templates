import { describe, expect, it } from 'vitest';
import { MockBotProvider } from '../src/transports/bot/index.js';
import type {
  BotCommand,
  BotEventHandler,
  BotMessageHandler,
} from '../src/transports/bot/index.js';
import { USER_SERVICE } from '../src/modules/users/users.module.js';
import { buildTestApp } from './helpers.js';

async function startBot(
  extra: {
    commands?: BotCommand[];
    messageHandlers?: BotMessageHandler[];
    eventHandlers?: BotEventHandler[];
  } = {},
) {
  const provider = new MockBotProvider();
  const { app } = await buildTestApp({ transports: { bot: { provider, ...extra } } });
  await app.start();
  return { app, provider };
}

describe('bot transport', () => {
  it('routes built-in commands', async () => {
    const { app, provider } = await startBot();
    expect(await provider.simulateMessage('/start')).toEqual([
      'Hello tester! Send /help to see commands.',
    ]);
    expect((await provider.simulateMessage('/help'))[0]).toContain('/ping - Health check');
    expect(await provider.simulateMessage('/slug Hello Wörld  Again')).toEqual([
      'hello-world-again',
    ]);
    await app.stop();
  });

  it('runs worker threads/processes from commands', async () => {
    const { app, provider } = await startBot();
    const [reply] = await provider.simulateMessage('/report 2 4 6');
    expect(reply).toMatch(/count=3 sum=12 avg=4 \(pid \d+\)/);
    expect(reply).not.toContain(`pid ${process.pid})`);
    await app.stop();
  });

  it('reports unknown commands, usage errors and domain errors without leaking internals', async () => {
    const { app, provider } = await startBot();
    expect(await provider.simulateMessage('/nope')).toEqual(['Unknown command /nope. Try /help.']);
    expect(await provider.simulateMessage('/user')).toEqual(['Usage: /user <id>']);
    expect(await provider.simulateMessage('/user missing-id')).toEqual([
      'User missing-id not found',
    ]);
    await app.stop();
  });

  it('answers plain messages through message handlers (custom first, defaults after)', async () => {
    const custom: BotMessageHandler = {
      name: 'secret',
      async handle(ctx) {
        if (ctx.message.text === 'open sesame') {
          await ctx.reply('welcome');
          return true;
        }
      },
    };
    const { app, provider } = await startBot({ messageHandlers: [custom] });
    expect(await provider.simulateMessage('open sesame')).toEqual(['welcome']);
    expect(await provider.simulateMessage('hello bot')).toEqual(['Hi tester! Try /help.']);
    expect(await provider.simulateMessage('whatever')).toEqual(['You said: whatever']);
    await app.stop();
  });

  it('dispatches provider events to event handlers', async () => {
    const { app, provider } = await startBot();
    expect(await provider.simulateEvent('member_joined', 'room', 'Ada')).toEqual(['Welcome, Ada!']);
    expect(await provider.simulateEvent('unknown_event')).toEqual([]);
    await app.stop();
  });

  it('accepts custom commands that use shared services', async () => {
    const whoami: BotCommand = {
      name: 'count',
      description: 'count users',
      async execute(ctx) {
        const users = await ctx.services.resolve(USER_SERVICE);
        await users.register({ email: 'c@example.com', name: 'C', password: 'password123' });
        await ctx.reply(`now ${(await users.list()).length}`);
      },
    };
    const { app, provider } = await startBot({ commands: [whoami] });
    expect(await provider.simulateMessage('/count')).toEqual(['now 1']);
    await app.stop();
  });

  it('survives a throwing handler and replies generically', async () => {
    const bad: BotCommand = {
      name: 'bad',
      description: 'throws',
      execute: async () => {
        throw new Error('secret internals');
      },
    };
    const { app, provider } = await startBot({ commands: [bad] });
    expect(await provider.simulateMessage('/bad')).toEqual(['Something went wrong.']);
    expect(await provider.simulateMessage('/ping')).toEqual(['pong']);
    await app.stop();
  });
});
