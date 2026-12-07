import { describe, expect, it, vi } from 'vitest';
import { Container, createToken } from '../src/core/container.js';
import { DependencyError } from '../src/core/errors.js';

const A = createToken<string>('a');
const B = createToken<string>('b');
const C = createToken<string>('c');

describe('Container', () => {
  it('resolves values and async factories as singletons', async () => {
    const c = new Container();
    const factory = vi.fn(async () => ({ n: 1 }));
    const T = createToken<{ n: number }>('t');
    c.registerFactory(T, factory);
    const [x, y] = await Promise.all([c.resolve(T), c.resolve(T)]);
    expect(x).toBe(y);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('injects other dependencies through the resolver', async () => {
    const c = new Container();
    c.registerValue(A, 'hello');
    c.registerFactory(B, async (r) => `${await r.resolve(A)} world`);
    expect(await c.resolve(B)).toBe('hello world');
  });

  it('throws a helpful error for missing dependencies', async () => {
    await expect(new Container().resolve(A)).rejects.toThrow(/Token\(a\) is not registered/);
  });

  it('detects circular dependencies with the full path', async () => {
    const c = new Container();
    c.registerFactory(A, (r) => r.resolve(B));
    c.registerFactory(B, (r) => r.resolve(C));
    c.registerFactory(C, (r) => r.resolve(A));
    await expect(c.resolve(A)).rejects.toThrow(
      /Token\(a\) -> Token\(b\) -> Token\(c\) -> Token\(a\)/,
    );
  });

  it('refuses duplicate registrations unless override is set', async () => {
    const c = new Container().registerValue(A, '1');
    expect(() => c.registerValue(A, '2')).toThrow(DependencyError);
    c.registerValue(A, '2', { override: true });
    expect(await c.resolve(A)).toBe('2');
  });

  it('retries a factory after a failed initialization', async () => {
    const c = new Container();
    let calls = 0;
    c.registerFactory(A, async () => {
      if (++calls === 1) throw new Error('boom');
      return 'ok';
    });
    await expect(c.resolve(A)).rejects.toThrow('boom');
    expect(await c.resolve(A)).toBe('ok');
  });

  it('disposes created singletons in reverse creation order and collects errors', async () => {
    const order: string[] = [];
    const c = new Container();
    c.registerFactory(A, async () => 'a', { dispose: () => void order.push('a') });
    c.registerFactory(B, async (r) => (await r.resolve(A)) + 'b', {
      dispose: () => {
        order.push('b');
        throw new Error('dispose failed');
      },
    });
    c.registerFactory(C, async () => 'never created', { dispose: () => void order.push('c') });
    await c.resolve(B);
    const errors = await c.dispose();
    expect(order).toEqual(['b', 'a']);
    expect(errors.map((e) => e.message)).toEqual(['dispose failed']);
  });
});
