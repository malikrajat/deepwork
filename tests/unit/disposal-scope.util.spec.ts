import { afterEach, describe, expect, it, vi } from 'vitest';
import { DisposalScope } from '../../src/app/core/utils/disposal-scope.util';

afterEach(() => {
  vi.useRealTimers();
});

describe('DisposalScope', () => {
  it('disposes cleanups once, in reverse order, and isolates failures', () => {
    const order: string[] = [];
    const scope = new DisposalScope('test');
    scope.add(() => order.push('first'));
    scope.add(() => {
      order.push('throws');
      throw new Error('already gone');
    });
    scope.add(() => order.push('last'));

    expect(scope.size).toBe(3);
    scope.dispose();
    scope.dispose();

    expect(scope.disposed).toBe(true);
    expect(scope.size).toBe(0);
    expect(order).toEqual(['last', 'throws', 'first']);
  });

  it('supports unregistering a cleanup without running it', () => {
    const cleanup = vi.fn();
    const scope = new DisposalScope();
    const unregister = scope.add(cleanup);
    unregister();
    unregister();
    scope.dispose();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('runs a cleanup registered after disposal immediately', () => {
    const cleanup = vi.fn();
    const scope = new DisposalScope();
    scope.dispose();
    scope.add(cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('removes event listeners and registered resources', () => {
    const target = new EventTarget();
    const handler = vi.fn();
    const resource = { dispose: vi.fn() };
    const scope = new DisposalScope();
    scope.addEventListener(target, 'ping', handler);
    scope.register(resource);

    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);

    scope.dispose();
    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(resource.dispose).toHaveBeenCalledTimes(1);
  });

  it('cancels scoped timeouts and intervals on disposal', () => {
    vi.useFakeTimers();
    const timeout = vi.fn();
    const interval = vi.fn();
    const scope = new DisposalScope();
    scope.setTimeout(timeout, 100);
    scope.setInterval(interval, 50);

    vi.advanceTimersByTime(60);
    expect(interval).toHaveBeenCalledTimes(1);
    expect(timeout).not.toHaveBeenCalled();

    scope.dispose();
    vi.advanceTimersByTime(500);
    expect(interval).toHaveBeenCalledTimes(1);
    expect(timeout).not.toHaveBeenCalled();
  });

  it('cleans up a fired timeout registration from the scope', () => {
    vi.useFakeTimers();
    const timeout = vi.fn();
    const scope = new DisposalScope();
    scope.setTimeout(timeout, 10);
    vi.advanceTimersByTime(10);
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(scope.size).toBe(0);
  });
});
