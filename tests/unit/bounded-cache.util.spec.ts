import { describe, expect, it, vi } from 'vitest';
import {
  BoundedCache,
  type BoundedCacheEvictionReason,
} from '../../src/app/core/utils/bounded-cache.util';

function clocked(start = 1_000): { now: () => number; advance: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('BoundedCache: capacity and weight bounds', () => {
  it('evicts the least recently used entry once the entry limit is exceeded', () => {
    const cache = new BoundedCache<string, number>({ maxEntries: 3 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    // Reading `a` makes `b` the oldest entry.
    expect(cache.get('a')).toBe(1);
    cache.set('d', 4);

    expect(cache.size).toBe(3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.get('d')).toBe(4);
  });

  it('evicts by total weight as well as by entry count', () => {
    const cache = new BoundedCache<string, string>({
      maxEntries: 10,
      maxWeight: 10,
      weight: (value) => value.length,
    });
    cache.set('a', '1234');
    cache.set('b', '1234');
    expect(cache.weight).toBe(8);
    cache.set('c', '1234');

    expect(cache.weight).toBe(8);
    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('1234');
    expect(cache.get('c')).toBe('1234');
  });

  it('refuses an entry heavier than the whole weight budget without clearing the cache', () => {
    const evicted = vi.fn();
    const cache = new BoundedCache<string, string>({
      maxEntries: 10,
      maxWeight: 5,
      weight: (value) => value.length,
      onEvict: evicted,
    });
    cache.set('ok', '1234');
    expect(cache.set('huge', '123456')).toBe(false);
    expect(cache.get('ok')).toBe('1234');
    expect(cache.get('huge')).toBeUndefined();
  });

  it('replacing an existing key updates its weight without double-counting', () => {
    const cache = new BoundedCache<string, string>({
      maxEntries: 10,
      maxWeight: 10,
      weight: (value) => value.length,
    });
    cache.set('a', '12');
    cache.set('a', '12345');

    expect(cache.size).toBe(1);
    expect(cache.weight).toBe(5);
    expect(cache.get('a')).toBe('12345');
  });
});

describe('BoundedCache: TTL and pruning', () => {
  it('expires entries lazily on get and in bulk on prune', () => {
    const clock = clocked();
    const reasons: BoundedCacheEvictionReason[] = [];
    const cache = new BoundedCache<string, string>({
      maxEntries: 10,
      now: clock.now,
      onEvict: (_key, _value, reason) => reasons.push(reason),
    });
    cache.set('short', 'a', 100);
    cache.set('long', 'b', 1_000);
    cache.set('forever', 'c', 0);

    clock.advance(150);
    expect(cache.get('short')).toBeUndefined();
    expect(reasons).toEqual(['expired']);

    clock.advance(1_000);
    const pruned = cache.prune();
    expect(pruned).toEqual({ removed: 1, releasedWeight: 1 });
    expect(cache.get('forever')).toBe('c');
    expect(cache.size).toBe(1);
  });

  it('uses the default TTL and removes expired entries from values and keys', () => {
    const clock = clocked();
    const cache = new BoundedCache<string, number>({
      maxEntries: 10,
      ttlMs: 50,
      now: clock.now,
    });
    cache.set('a', 1);
    cache.set('b', 2);
    clock.advance(60);

    expect(cache.values()).toEqual([]);
    expect(cache.keys()).toEqual([]);
    expect(cache.size).toBe(0);
    expect(cache.stats().weight).toBe(0);
  });
});

describe('BoundedCache: lifecycle helpers', () => {
  it('reports eviction reasons, survives throwing callbacks, and clears cleanly', () => {
    const reasons: BoundedCacheEvictionReason[] = [];
    const cache = new BoundedCache<string, number>({
      maxEntries: 2,
      onEvict: (_key, _value, reason) => {
        reasons.push(reason);
        throw new Error('listener failure must not break eviction');
      },
    });
    cache.set('a', 1);
    cache.set('a', 2);
    cache.set('b', 3);
    cache.set('c', 4);
    cache.delete('c');
    cache.set('d', 5);
    cache.set('e', 6);
    cache.clear();

    expect(reasons).toContain('replaced');
    expect(reasons).toContain('capacity');
    expect(reasons).toContain('deleted');
    expect(reasons).toContain('cleared');
    expect(cache.size).toBe(0);
    expect(cache.weight).toBe(0);
  });

  it('peeks without refreshing recency and reports its limits', () => {
    const cache = new BoundedCache<string, number>({ maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.peek('a')).toBe(1);
    expect(cache.has('a')).toBe(true);
    cache.set('c', 3);
    // peek did not make `a` recent, so `a` was still evicted.
    expect(cache.get('a')).toBeUndefined();
    expect(cache.stats()).toEqual({
      entries: 2,
      weight: 2,
      maxEntries: 2,
      maxWeight: null,
    });
  });
});
