import type { Resolver } from '../../core/container.js';
import { errorMessage, isAppError } from '../../core/errors.js';
import type { Logger } from '../../core/logger.js';
import type { Transport } from '../../core/types.js';
import { ZodError } from 'zod';
import type {
  BotCommand,
  BotContext,
  BotEvent,
  BotEventHandler,
  BotMessage,
  BotMessageHandler,
  BotProvider,
} from './types.js';

export interface BotTransportDeps {
  provider: BotProvider;
  services: Resolver;
  logger: Logger;
  commands: BotCommand[];
  messageHandlers: BotMessageHandler[];
  eventHandlers: BotEventHandler[];
}

/** Routes provider messages to commands / message handlers and provider events to event handlers. */
export class BotTransport implements Transport {
  readonly name = 'bot';
  private readonly commands = new Map<string, BotCommand>();

  constructor(private readonly deps: BotTransportDeps) {
    for (const c of deps.commands) this.commands.set(c.name.toLowerCase(), c);
  }

  get provider(): BotProvider {
    return this.deps.provider;
  }

  async start(): Promise<void> {
    const { provider, logger } = this.deps;
    provider.onMessage((m) => this.handleMessage(m));
    provider.onEvent((e) => this.handleEvent(e));
    await provider.start();
    logger.info({ provider: provider.name, commands: [...this.commands.keys()] }, 'bot started');
  }

  async stop(): Promise<void> {
    await this.deps.provider.stop();
    this.deps.logger.info('bot stopped');
  }

  private context(message: BotMessage, args: string[]): BotContext {
    return {
      message,
      args,
      reply: (text) => this.deps.provider.send(message.chatId, text),
      services: this.deps.services,
      logger: this.deps.logger.child({ chatId: message.chatId, userId: message.userId }),
      commands: [...this.commands.values()],
    };
  }

  async handleMessage(message: BotMessage): Promise<void> {
    const ctx = this.context(message, []);
    try {
      const text = message.text.trim();
      if (text.startsWith('/')) {
        const [raw = '', ...args] = text.slice(1).split(/\s+/);
        const name = raw.split('@')[0]?.toLowerCase() ?? ''; // Telegram style "/help@my_bot"
        const command = this.commands.get(name);
        if (!command) return await ctx.reply(`Unknown command /${name}. Try /help.`);
        return await command.execute({ ...ctx, args });
      }
      for (const handler of this.deps.messageHandlers) {
        if ((await handler.handle(ctx)) === true) return;
      }
    } catch (err) {
      ctx.logger.error({ err }, 'bot handler failed');
      const safe =
        err instanceof ZodError
          ? 'Invalid input.'
          : isAppError(err) && err.statusCode < 500
            ? err.message
            : 'Something went wrong.';
      await ctx
        .reply(safe)
        .catch((e) => ctx.logger.error({ err: errorMessage(e) }, 'reply failed'));
    }
  }

  async handleEvent(event: BotEvent): Promise<void> {
    const base = this.context({ chatId: event.chatId, userId: event.userId ?? '', text: '' }, []);
    for (const handler of this.deps.eventHandlers.filter((h) => h.event === event.name)) {
      try {
        await handler.handle({ ...base, event });
      } catch (err) {
        base.logger.error({ err, event: event.name }, 'bot event handler failed');
      }
    }
  }
}
