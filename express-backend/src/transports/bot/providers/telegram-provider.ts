import { InfrastructureError } from '../../../core/errors.js';
import type { Logger } from '../../../core/logger.js';
import type { BotEvent, BotMessage, BotProvider } from '../types.js';

interface TgUser {
  id: number;
  first_name: string;
}
interface TgUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    from?: TgUser;
    text?: string;
    new_chat_members?: TgUser[];
  };
}

/**
 * Real-provider example: Telegram Bot API over plain HTTPS long polling (no SDK needed).
 * To use grammY/telegraf/discord.js instead, implement the same BotProvider interface.
 * Not covered by automated tests (needs a real bot token).
 */
export class TelegramBotProvider implements BotProvider {
  readonly name = 'telegram';
  private abort?: AbortController;
  private loop?: Promise<void>;
  private messageHandler?: (m: BotMessage) => Promise<void>;
  private eventHandler?: (e: BotEvent) => Promise<void>;
  private readonly api: string;

  constructor(
    token: string,
    private readonly logger: Logger,
    private readonly pollSeconds = 25,
  ) {
    this.api = `https://api.telegram.org/bot${token}`;
  }

  onMessage(handler: (m: BotMessage) => Promise<void>) {
    this.messageHandler = handler;
  }
  onEvent(handler: (e: BotEvent) => Promise<void>) {
    this.eventHandler = handler;
  }

  private async call<T>(method: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const res = await fetch(`${this.api}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const json = (await res.json()) as { ok: boolean; result: T; description?: string };
    if (!json.ok)
      throw new InfrastructureError(`Telegram ${method} failed: ${json.description ?? res.status}`);
    return json.result;
  }

  async start(): Promise<void> {
    await this.call('getMe', {}); // fail fast on a bad token
    this.abort = new AbortController();
    this.loop = this.poll(this.abort.signal);
  }
  async stop(): Promise<void> {
    this.abort?.abort();
    await this.loop?.catch(() => undefined);
  }
  async send(chatId: string, text: string): Promise<void> {
    await this.call('sendMessage', { chat_id: chatId, text });
  }

  private async poll(signal: AbortSignal): Promise<void> {
    let offset = 0;
    while (!signal.aborted) {
      try {
        const updates = await this.call<TgUpdate[]>(
          'getUpdates',
          { offset, timeout: this.pollSeconds },
          signal,
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          await this.dispatch(u);
        }
      } catch (err) {
        if (signal.aborted) return;
        this.logger.error({ err }, 'telegram polling failed; retrying in 3s');
        await new Promise((r) => setTimeout(r, 3_000));
      }
    }
  }

  private async dispatch(u: TgUpdate): Promise<void> {
    const m = u.message;
    if (!m) return;
    const chatId = String(m.chat.id);
    for (const member of m.new_chat_members ?? []) {
      await this.eventHandler?.({
        name: 'member_joined',
        chatId,
        userId: String(member.id),
        userName: member.first_name,
      });
    }
    if (m.text) {
      await this.messageHandler?.({
        chatId,
        userId: String(m.from?.id ?? ''),
        userName: m.from?.first_name,
        text: m.text,
      });
    }
  }
}
