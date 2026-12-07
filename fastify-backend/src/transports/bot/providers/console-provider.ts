import { createInterface, type Interface } from 'node:readline';
import type { BotEvent, BotMessage, BotProvider } from '../types.js';

/** Terminal chat: type "/help" in your shell and read the replies. Good for local bot development. */
export class ConsoleBotProvider implements BotProvider {
  readonly name = 'console';
  private rl?: Interface;
  private handler?: (m: BotMessage) => Promise<void>;
  constructor(
    private readonly io: { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream } = {},
  ) {}

  async start(): Promise<void> {
    const output = this.io.output ?? process.stdout;
    this.rl = createInterface({ input: this.io.input ?? process.stdin, output, prompt: 'you> ' });
    this.rl.on('line', (line) => {
      void (
        this.handler?.({ chatId: 'console', userId: 'console-user', text: line }) ??
        Promise.resolve()
      ).then(() => this.rl?.prompt());
    });
    this.rl.prompt();
  }
  async stop(): Promise<void> {
    this.rl?.close();
    this.rl = undefined;
  }
  async send(_chatId: string, text: string): Promise<void> {
    (this.io.output ?? process.stdout).write(`bot> ${text}\n`);
  }
  onMessage(handler: (m: BotMessage) => Promise<void>): void {
    this.handler = handler;
  }
  onEvent(_handler: (e: BotEvent) => Promise<void>): void {
    // The console has no provider-level events.
  }
}
