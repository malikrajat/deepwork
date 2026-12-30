/**
 * A bounded, optional-TTL cache with least-recently-used eviction.
 *
 * This is the software-level half of memory management: JavaScript objects
 * themselves remain owned by the engine's tracing GC (V8 in the WebView2
 * runtime), so nothing here tries to free a live object. What a long-running
 * desktop app accumulates instead is *retained* state — plain Maps and arrays
 * that stay reachable for as long as the process lives and therefore never
 * become eligible for collection. This cache puts a hard ceiling on that
 * retention:
 *
 * - at most `maxEntries` keys,
 * - at most `maxWeight` total weight (bytes, for example),
 * - and each entry can expire after a TTL.
 *
 * Eviction is deterministic and immediate, so it never conflicts with the
 * engine GC or with Rust's ownership-based cleanup: an evicted value is simply
 * unreferenced here, and V8 frees its memory when it next collects. Nothing in
 * this class calls a GC or touches memory outside its own map.
 */

export interface BoundedCacheOptions<K, V> {
  /** Hard limit on retained entries. Must be at least 1. */
  maxEntries: number;
  /** Optional hard limit on the sum of entry weights. */
  maxWeight?: number;
  /** Default lifetime in milliseconds; `0` or omitted means no expiry. */
  ttlMs?: number;
  /** Weight of one value, e.g. a byte estimate. Defaults to 1 per entry. */
  weight?: (value: V, key: K) => number;
  /** Clock injection for deterministic tests. */
  now?: () => number;
  /** Called after an entry leaves the cache, with the reason it left. */
  onEvict?: (key: K, value: V, reason: BoundedCacheEvictionReason) => void;
}

export type BoundedCacheEvictionReason =
  'expired' | 'capacity' | 'replaced' | 'deleted' | 'cleared';

export interface BoundedCacheStats {
  entries: number;
  weight: number;
  maxEntries: number;
  maxWeight: number | null;
}

export interface BoundedCachePruneResult {
  removed: number;
  releasedWeight: number;
}

interface CacheEntry<V> {
  value: V;
  weight: number;
  expiresAt: number | null;
}

export class BoundedCache<K, V> {
  private readonly entries = new Map<K, CacheEntry<V>>();
  private readonly maxEntries: number;
  private readonly maxWeight: number | null;
  private readonly defaultTtlMs: number;
  private readonly weigh: (value: V, key: K) => number;
  private readonly clock: () => number;
  private readonly onEvict?: (key: K, value: V, reason: BoundedCacheEvictionReason) => void;
  private totalWeight = 0;

  constructor(options: BoundedCacheOptions<K, V>) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.maxWeight = options.maxWeight === undefined ? null : Math.max(0, options.maxWeight);
    this.defaultTtlMs = Math.max(0, options.ttlMs ?? 0);
    this.weigh = options.weight ?? (() => 1);
    this.clock = options.now ?? (() => Date.now());
    this.onEvict = options.onEvict;
  }

  /** Number of retained entries (expired entries are removed by {@link prune}). */
  get size(): number {
    return this.entries.size;
  }

  /** Sum of the weights of retained entries. */
  get weight(): number {
    return this.totalWeight;
  }

  /**
   * Reads a value and marks it as most recently used.
   *
   * An expired entry is removed on the way out rather than returned.
   */
  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.isExpired(entry)) {
      this.removeEntry(key, entry, 'expired');
      return undefined;
    }
    // Re-insert to move this key to the end of Map's insertion order, which is
    // what makes the first key the least recently used one.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  /** Reads a value without changing its recency or removing expired entries. */
  peek(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    return this.isExpired(entry) ? undefined : entry.value;
  }

  has(key: K): boolean {
    return this.peek(key) !== undefined;
  }

  /**
   * Stores a value, evicting the least recently used entries when either
   * budget would be exceeded. An entry heavier than the whole weight budget is
   * refused rather than silently dropping every other entry.
   */
  set(key: K, value: V, ttlMs = this.defaultTtlMs): boolean {
    const weight = Math.max(
      0,
      Number.isFinite(this.weigh(value, key)) ? this.weigh(value, key) : 0,
    );
    if (this.maxWeight !== null && weight > this.maxWeight) {
      this.delete(key, 'deleted');
      return false;
    }

    const existing = this.entries.get(key);
    if (existing) this.removeEntry(key, existing, 'replaced');

    const lifetime = Math.max(0, ttlMs);
    const entry: CacheEntry<V> = {
      value,
      weight,
      expiresAt: lifetime > 0 ? this.clock() + lifetime : null,
    };
    this.entries.set(key, entry);
    this.totalWeight += weight;
    this.enforceCapacity();
    return this.entries.get(key) === entry;
  }

  delete(key: K, reason: BoundedCacheEvictionReason = 'deleted'): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.removeEntry(key, entry, reason);
    return true;
  }

  clear(): void {
    if (this.entries.size === 0) return;
    const entries = [...this.entries.entries()];
    this.entries.clear();
    this.totalWeight = 0;
    for (const [key, entry] of entries) this.notify(key, entry, 'cleared');
  }

  /**
   * Drops every entry whose TTL has elapsed. Safe to call periodically from a
   * software-GC maintenance pass: it only touches entries this cache owns.
   */
  prune(now = this.clock()): BoundedCachePruneResult {
    let removed = 0;
    let releasedWeight = 0;
    for (const [key, entry] of [...this.entries.entries()]) {
      if (entry.expiresAt === null || entry.expiresAt > now) continue;
      this.removeEntry(key, entry, 'expired');
      removed++;
      releasedWeight += entry.weight;
    }
    return { removed, releasedWeight };
  }

  /** Current values, most-recently-used order last. Prunes expired entries first. */
  values(): V[] {
    this.prune();
    return [...this.entries.values()].map((entry) => entry.value);
  }

  /** Current keys, least-recently-used first. Prunes expired entries first. */
  keys(): K[] {
    this.prune();
    return [...this.entries.keys()];
  }

  stats(): BoundedCacheStats {
    return {
      entries: this.entries.size,
      weight: this.totalWeight,
      maxEntries: this.maxEntries,
      maxWeight: this.maxWeight,
    };
  }

  private isExpired(entry: CacheEntry<V>): boolean {
    return entry.expiresAt !== null && entry.expiresAt <= this.clock();
  }

  private enforceCapacity(): void {
    while (
      this.entries.size > this.maxEntries ||
      (this.maxWeight !== null && this.totalWeight > this.maxWeight)
    ) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      const entry = this.entries.get(oldest.value);
      if (!entry) break;
      this.removeEntry(oldest.value, entry, 'capacity');
    }
  }

  private removeEntry(key: K, entry: CacheEntry<V>, reason: BoundedCacheEvictionReason): void {
    if (this.entries.get(key) !== entry) return;
    this.entries.delete(key);
    this.totalWeight = Math.max(0, this.totalWeight - entry.weight);
    this.notify(key, entry, reason);
  }

  private notify(key: K, entry: CacheEntry<V>, reason: BoundedCacheEvictionReason): void {
    try {
      this.onEvict?.(key, entry.value, reason);
    } catch {
      // A listener must never stop the cache from releasing the entry.
    }
  }
}
