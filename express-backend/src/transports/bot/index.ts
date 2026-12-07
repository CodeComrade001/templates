import type { Resolver } from '../../core/container.js';
import type { AppConfig } from '../../core/config.js';
import type { Logger } from '../../core/logger.js';
import { BotTransport } from './bot-transport.js';
import {
  defaultCommands,
  defaultEventHandlers,
  defaultMessageHandlers,
} from './commands/default-commands.js';
import type { BotProvider, BotTransportOptions } from './types.js';

export * from './types.js';
export { BotTransport } from './bot-transport.js';
export { MockBotProvider } from './providers/mock-provider.js';
export { ConsoleBotProvider } from './providers/console-provider.js';
export {
  defaultCommands,
  defaultMessageHandlers,
  defaultEventHandlers,
} from './commands/default-commands.js';

async function providerFromConfig(config: AppConfig, logger: Logger): Promise<BotProvider> {
  switch (config.BOT_PROVIDER) {
    case 'console':
      return new (await import('./providers/console-provider.js')).ConsoleBotProvider();
    case 'telegram':
      return new (await import('./providers/telegram-provider.js')).TelegramBotProvider(
        config.TELEGRAM_BOT_TOKEN as string,
        logger,
      );
    default:
      return new (await import('./providers/mock-provider.js')).MockBotProvider();
  }
}

export async function createBotTransport(deps: {
  services: Resolver;
  config: AppConfig;
  logger: Logger;
  options?: BotTransportOptions;
}): Promise<BotTransport> {
  const { options = {}, config, logger } = deps;
  const defaults = options.includeDefaults ?? true;
  return new BotTransport({
    provider: options.provider ?? (await providerFromConfig(config, logger)),
    services: deps.services,
    logger: logger.child({ transport: 'bot' }),
    commands: [...(defaults ? defaultCommands : []), ...(options.commands ?? [])],
    messageHandlers: [
      ...(options.messageHandlers ?? []),
      ...(defaults ? defaultMessageHandlers : []),
    ],
    eventHandlers: [...(defaults ? defaultEventHandlers : []), ...(options.eventHandlers ?? [])],
  });
}
