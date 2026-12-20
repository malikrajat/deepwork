import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { DisposalScope } from '../utils/disposal-scope.util';
import { LogService } from './log.service';

/**
 * Cooperative software-level garbage collection for the Angular layer.
 *
 * ## What "garbage collection" means here
 *
 * DeepWork has three memory owners, and they do not overlap:
 *
 * 1. **Rust** owns native memory through ownership and `Drop`; there is no
 *    tracing GC in the desktop process.
 * 2. **The JavaScript engine** (V8 in WebView2, or the browser's engine on the
 *    web) owns the JS heap and traces reachable objects on its own schedule.
 * 3. **This service** owns only what neither of the first two can release
 *    deterministically: *retained application state* (caches, soft logs) and
 *    *unmanaged browser resources* (timers, listeners, workers, media
 *    streams, audio contexts, Tauri event handles).
 *
 * It therefore never calls `window.gc()`, never detaches live application
 * state, and never attempts to free objects the JS engine still owns. Cache
 * tasks can only discard entries from caches that are already bounded and
 * copy-safe (evicting an entry simply drops a reference, after which V8 frees
 * it normally). Disposal scopes release OS/browser handles explicitly and are
 * idempotent, so Angular's `DestroyRef`, a root service's `ngOnDestroy`, and
 * this service's final teardown cannot double-free or conflict.
 *
 * When {@link start} has run, maintenance passes happen:
 * - when the page becomes hidden (the desktop has just asked WebView2 to lower
 *   its memory target — see `set_webview_memory_target` in `lib.rs`),
 * - every {@link MAINTENANCE_INTERVAL_MS}, and
 * - when Chromium's optional `performance.memory` reading is over
 *   {@link HEAP_PRESSURE_RATIO} of its soft limit.
 *
 * Everything is best effort and isolated: one failing task never stops the
 * others, and a pass never overlaps itself.
 */

/** How often a passive maintenance pass runs. */
export const GC_MAINTENANCE_INTERVAL_MS = 5 * 60 * 1000;

/** Optional heap-pressure trigger (Chromium/WebView2 `performance.memory`). */
export const GC_HEAP_PRESSURE_RATIO = 0.72;

export type GcCollectReason = 'startup' | 'interval' | 'hidden' | 'memory-pressure' | 'manual';

export interface GcCleanupContext {
  now: number;
  reason: GcCollectReason;
}

export interface GcCleanupResult {
  /** Entries removed from an application cache or soft buffer. */
  releasedItems?: number;
  /** Approximate bytes those entries retained. */
  releasedBytes?: number;
}

export interface GcCleanupTask {
  /** Stable id; registering the same id again replaces the earlier task. */
  id: string;
  label: string;
  /**
   * Must only drop references owned by an ephemeral cache/buffer. It must not
   * clear live user state, call a GC, or touch Rust-owned memory.
   */
  run: (context: GcCleanupContext) => GcCleanupResult | void;
}

export interface GcStats {
  runs: number;
  lastRunAt: string | null;
  lastReason: GcCollectReason | null;
  releasedItems: number;
  releasedBytes: number;
  tasks: number;
  activeScopes: number;
  heapUsedBytes: number | null;
  heapLimitBytes: number | null;
}

export interface GcCollectResult {
  reason: GcCollectReason;
  ran: number;
  failures: number;
  releasedItems: number;
  releasedBytes: number;
  durationMs: number;
}

export interface GcHeapReading {
  usedBytes: number;
  limitBytes: number;
  ratio: number;
}

interface PerformanceMemory {
  usedJSHeapSize?: number;
  jsHeapSizeLimit?: number;
}

const INITIAL_STATS: GcStats = {
  runs: 0,
  lastRunAt: null,
  lastReason: null,
  releasedItems: 0,
  releasedBytes: 0,
  tasks: 0,
  activeScopes: 0,
  heapUsedBytes: null,
  heapLimitBytes: null,
};

@Injectable({ providedIn: 'root' })
export class SoftwareGcService implements OnDestroy {
  private readonly log = inject(LogService, { optional: true });

  /** Observable diagnostics for tests and future diagnostics panels. */
  readonly stats = signal<GcStats>({ ...INITIAL_STATS });

  private readonly tasks = new Map<string, GcCleanupTask>();
  private readonly scopes = new Set<DisposalScope>();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private stopVisibilityListener: (() => void) | null = null;
  private started = false;
  private collecting = false;

  /**
   * Starts passive maintenance. Idempotent; safe to call from an app
   * initializer and from a test.
   */
  start(): void {
    if (this.started) return;
    this.started = true;

    const doc = globalThis.document;
    if (doc?.addEventListener) {
      const onVisibilityChange = (): void => {
        if (doc.visibilityState === 'hidden') this.collect('hidden');
      };
      doc.addEventListener('visibilitychange', onVisibilityChange);
      this.stopVisibilityListener = () =>
        doc.removeEventListener('visibilitychange', onVisibilityChange);
    }

    this.intervalId = setInterval(() => this.maintenanceTick(), GC_MAINTENANCE_INTERVAL_MS);
  }

  /** Stops passive triggers. Registered cleanup tasks and scopes keep existing. */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.stopVisibilityListener?.();
    this.stopVisibilityListener = null;
  }

  /**
   * Creates a disposal scope tracked by this service. Callers normally dispose
   * it from their own `DestroyRef`/`ngOnDestroy`; if they forget, the
   * service's own teardown still releases it safely (disposal is idempotent).
   */
  createScope(label: string): DisposalScope {
    const scope = new DisposalScope(label);
    this.scopes.add(scope);
    scope.add(() => {
      this.scopes.delete(scope);
      this.syncCounts();
    }, 'gc-scope-registration');
    this.syncCounts();
    return scope;
  }

  /**
   * Registers a cache/buffer maintenance task. Returns an idempotent
   * unregister function. Re-registering the same id replaces the task rather
   * than stacking a second cleanup on the same cache.
   */
  registerTask(task: GcCleanupTask): () => void {
    this.tasks.set(task.id, task);
    this.syncCounts();
    return () => {
      if (this.tasks.get(task.id) === task) {
        this.tasks.delete(task.id);
        this.syncCounts();
      }
    };
  }

  /**
   * Runs one maintenance pass over registered cache tasks. Re-entrant calls
   * (for example a task that triggers a visibility change) are ignored rather
   * than causing recursion. Only ephemeral caches are pruned; no live state is
   * touched.
   */
  collect(reason: GcCollectReason = 'manual'): GcCollectResult {
    if (this.collecting) {
      return {
        reason,
        ran: 0,
        failures: 0,
        releasedItems: 0,
        releasedBytes: 0,
        durationMs: 0,
      };
    }
    this.collecting = true;
    const startedAt = Date.now();
    const now = startedAt;
    let ran = 0;
    let failures = 0;
    let releasedItems = 0;
    let releasedBytes = 0;

    try {
      // Snapshot so a task that unregisters itself during a pass is safe.
      for (const task of [...this.tasks.values()]) {
        ran++;
        try {
          const result = task.run({ now, reason });
          if (result) {
            releasedItems += Math.max(0, Math.floor(result.releasedItems ?? 0));
            releasedBytes += Math.max(0, Math.floor(result.releasedBytes ?? 0));
          }
        } catch (error) {
          failures++;
          this.log?.warn(
            'system',
            `software GC task "${task.id}" failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      this.collecting = false;
    }

    const heap = this.readHeap();
    const durationMs = Date.now() - startedAt;
    this.stats.update((current) => ({
      ...current,
      runs: current.runs + 1,
      lastRunAt: new Date(now).toISOString(),
      lastReason: reason,
      releasedItems: current.releasedItems + releasedItems,
      releasedBytes: current.releasedBytes + releasedBytes,
      tasks: this.tasks.size,
      activeScopes: this.scopes.size,
      heapUsedBytes: heap?.usedBytes ?? null,
      heapLimitBytes: heap?.limitBytes ?? null,
    }));

    return { reason, ran, failures, releasedItems, releasedBytes, durationMs };
  }

  /**
   * Chromium exposes non-standard `performance.memory`. It is treated as a
   * hint only — Firefox/Safari and locked-down webviews simply do not have it,
   * in which case the interval and hidden triggers still run.
   */
  readHeap(): GcHeapReading | null {
    try {
      const memory = (
        globalThis.performance as (Performance & { memory?: PerformanceMemory }) | undefined
      )?.memory;
      const used = memory?.usedJSHeapSize;
      const limit = memory?.jsHeapSizeLimit;
      if (
        typeof used !== 'number' ||
        typeof limit !== 'number' ||
        !Number.isFinite(used) ||
        !Number.isFinite(limit) ||
        used < 0 ||
        limit <= 0
      ) {
        return null;
      }
      return { usedBytes: used, limitBytes: limit, ratio: used / limit };
    } catch {
      return null;
    }
  }

  private maintenanceTick(): void {
    const heap = this.readHeap();
    this.collect(heap && heap.ratio >= GC_HEAP_PRESSURE_RATIO ? 'memory-pressure' : 'interval');
  }

  private syncCounts(): void {
    this.stats.update((current) => ({
      ...current,
      tasks: this.tasks.size,
      activeScopes: this.scopes.size,
    }));
  }

  ngOnDestroy(): void {
    this.stop();
    for (const scope of [...this.scopes]) scope.dispose();
    this.scopes.clear();
    this.tasks.clear();
    this.syncCounts();
  }
}
