import type { Resolver } from '../../core/container.js';
import type { Logger } from '../../core/logger.js';

export interface BotMessage {
  chatId: string;
  userId: string;
  userName?: string;
  text: string;
}
/** Provider-level event, e.g. "member_joined". Providers decide which events they emit. */
export interface BotEvent {
  name: string;
  chatId: string;
  userId?: string;
  userName?: string;
}

/** The only thing the bot transport knows about Telegram/Discord/Slack/...: this interface. */
export interface BotProvider {
  readonly name: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(chatId: string, text: string): Promise<void>;
  onMessage(handler: (message: BotMessage) => Promise<void>): void;
  onEvent(handler: (event: BotEvent) => Promise<void>): void;
}

export interface BotContext {
  readonly message: BotMessage;
  /** Command arguments (empty for plain messages). */
  readonly args: string[];
  reply(text: string): Promise<void>;
  /** The shared DI container: `await ctx.services.resolve(USER_SERVICE)`. */
  readonly services: Resolver;
  readonly logger: Logger;
  readonly commands: readonly BotCommand[];
}

export interface BotCommand {
  /** Without the leading slash. */
  name: string;
  description: string;
  execute(ctx: BotContext): Promise<void>;
}
/** Handles non-command messages. Return `true` from `handle` to stop later handlers. */
export interface BotMessageHandler {
  name: string;
  handle(ctx: BotContext): Promise<boolean | void>;
}
export interface BotEventHandler {
  event: string;
  handle(ctx: Omit<BotContext, 'message' | 'args'> & { event: BotEvent }): Promise<void>;
}

export interface BotTransportOptions {
  /** Defaults to the provider selected by BOT_PROVIDER. */
  provider?: BotProvider;
  commands?: BotCommand[];
  messageHandlers?: BotMessageHandler[];
  eventHandlers?: BotEventHandler[];
  /** Include the template's example commands/handlers. Default true. */
  includeDefaults?: boolean;
}
