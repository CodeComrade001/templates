import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config.js';
import { ConfigError } from '../src/core/errors.js';

describe('loadConfig', () => {
  it('applies zero-setup defaults', () => {
    const c = loadConfig({});
    expect(c).toMatchObject({
      PORT: 3000,
      DATABASE_DRIVER: 'memory',
      TRANSPORTS: ['server'],
      LOG_PRETTY: false,
    });
  });

  it('parses transports and booleans', () => {
    const c = loadConfig({ TRANSPORTS: 'server, bot', LOG_PRETTY: 'true' });
    expect(c.TRANSPORTS).toEqual(['server', 'bot']);
    expect(c.LOG_PRETTY).toBe(true);
  });

  it('fails fast and lists every problem', () => {
    try {
      loadConfig({ DATABASE_DRIVER: 'postgres', CACHE_DRIVER: 'redis' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const msg = (e as Error).message;
      expect(msg).toContain('DATABASE_URL');
      expect(msg).toContain('REDIS_URL');
    }
  });

  it('rejects malformed values', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
  });

  it('treats empty strings as unset', () => {
    expect(loadConfig({ PORT: '', TELEGRAM_BOT_TOKEN: '' }).PORT).toBe(3000);
  });

  it('requires a token only when the telegram bot is enabled', () => {
    expect(() => loadConfig({ BOT_PROVIDER: 'telegram' })).not.toThrow();
    expect(() => loadConfig({ BOT_PROVIDER: 'telegram', TRANSPORTS: 'bot' })).toThrow(
      /TELEGRAM_BOT_TOKEN/,
    );
  });

  it('rejects unknown transports', () => {
    expect(() => loadConfig({ TRANSPORTS: 'carrier-pigeon' })).toThrow(ConfigError);
  });
});
