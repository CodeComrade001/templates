import { InfrastructureError } from '../../../core/errors.js';
import type { BotEvent, BotMessage, BotProvider } from '../types.js';

/** In-memory provider: drive the bot from code or tests with simulateMessage(). No network, no credentials. */
export class MockBotProvider implements BotProvider {
  readonly name = 'mock';
  readonly sent: Array<{ chatId: string; text: string }> = [];
  private started = false;
  private messageHandler?: (m: BotMessage) => Promise<void>;
  private eventHandler?: (e: BotEvent) => Promise<void>;

  async start(): Promise<void> {
    this.started = true;
  }
  async stop(): Promise<void> {
    this.started = false;
  }
  async send(chatId: string, text: string): Promise<void> {
    this.sent.push({ chatId, text });
  }
  onMessage(handler: (m: BotMessage) => Promise<void>): void {
    this.messageHandler = handler;
  }
  onEvent(handler: (e: BotEvent) => Promise<void>): void {
    this.eventHandler = handler;
  }

  /** Delivers a message as a user would and returns the replies the bot sent while handling it. */
  async simulateMessage(text: string, from: Partial<BotMessage> = {}): Promise<string[]> {
    return this.collect(() =>
      this.requireStarted(this.messageHandler)({
        chatId: 'chat-1',
        userId: 'user-1',
        userName: 'tester',
        text,
        ...from,
      }),
    );
  }
  async simulateEvent(name: string, chatId = 'chat-1', userName = 'newcomer'): Promise<string[]> {
    return this.collect(() => this.requireStarted(this.eventHandler)({ name, chatId, userName }));
  }

  private requireStarted<T>(handler: T | undefined): T {
    if (!this.started || !handler) throw new InfrastructureError('MockBotProvider is not started');
    return handler;
  }
  private async collect(run: () => Promise<void>): Promise<string[]> {
    const before = this.sent.length;
    await run();
    return this.sent.slice(before).map((m) => m.text);
  }
}
