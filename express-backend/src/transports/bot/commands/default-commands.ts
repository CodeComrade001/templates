import { ValidationError } from '../../../core/errors.js';
import { WORKER_RUNTIME } from '../../../core/tokens.js';
import { resolveWorkers } from '../../../infrastructure/workers/index.js';
import { USER_SERVICE } from '../../../modules/users/users.module.js';
import type { ProjectWorkers } from '../../../workers/index.js';
import type { BotCommand, BotEventHandler, BotMessageHandler } from '../types.js';

/**
 * Example commands. They call shared business services through the DI container,
 * exactly like HTTP routes do: that is what "server + bot share services" means.
 */
export const defaultCommands: BotCommand[] = [
  {
    name: 'start',
    description: 'Greet the bot',
    execute: (ctx) =>
      ctx.reply(`Hello ${ctx.message.userName ?? 'there'}! Send /help to see commands.`),
  },
  {
    name: 'help',
    description: 'List commands',
    execute: (ctx) =>
      ctx.reply(ctx.commands.map((c) => `/${c.name} - ${c.description}`).join('\n')),
  },
  { name: 'ping', description: 'Health check', execute: (ctx) => ctx.reply('pong') },
  {
    name: 'users',
    description: 'Count registered users',
    async execute(ctx) {
      const users = await (await ctx.services.resolve(USER_SERVICE)).list();
      await ctx.reply(`${users.length} registered user(s)`);
    },
  },
  {
    name: 'user',
    description: 'Look up a user: /user <id>',
    async execute(ctx) {
      const id = ctx.args[0];
      if (!id) throw new ValidationError('Usage: /user <id>');
      const user = await (await ctx.services.resolve(USER_SERVICE)).getById(id);
      await ctx.reply(`${user.name} <${user.email}>`);
    },
  },
  {
    name: 'slug',
    description: 'Slugify text (inline worker): /slug Hello World',
    async execute(ctx) {
      const workers = await resolveWorkers<ProjectWorkers>(ctx.services);
      await ctx.reply(await workers.slugify.execute(ctx.args.join(' ')));
    },
  },
  {
    name: 'report',
    description: 'Stats for numbers in a child process: /report 1 2 3',
    async execute(ctx) {
      const values = ctx.args.map(Number);
      if (values.length === 0 || values.some(Number.isNaN))
        throw new ValidationError('Usage: /report 1 2 3');
      const workers = await resolveWorkers<ProjectWorkers>(ctx.services);
      const r = await workers.buildReport.execute({ title: 'chat', values });
      await ctx.reply(`count=${r.count} sum=${r.sum} avg=${r.average} (pid ${r.pid})`);
    },
  },
  {
    name: 'stats',
    description: 'Worker execution stats',
    async execute(ctx) {
      const runtime = await ctx.services.resolve(WORKER_RUNTIME);
      await ctx.reply(JSON.stringify(runtime.tracker.stats()));
    },
  },
];

/** Message handler example: reacts to plain (non-command) text. */
export const defaultMessageHandlers: BotMessageHandler[] = [
  {
    name: 'greeting',
    async handle(ctx) {
      if (/\b(hi|hello|hey)\b/i.test(ctx.message.text)) {
        await ctx.reply(`Hi ${ctx.message.userName ?? ''}! Try /help.`.replace('  ', ' '));
        return true;
      }
    },
  },
  {
    name: 'fallback',
    async handle(ctx) {
      await ctx.reply(`You said: ${ctx.message.text}`);
      return true;
    },
  },
];

/** Event handler example: provider events (e.g. someone joined a chat). */
export const defaultEventHandlers: BotEventHandler[] = [
  {
    event: 'member_joined',
    handle: (ctx) => ctx.reply(`Welcome, ${ctx.event.userName ?? 'friend'}!`),
  },
];
