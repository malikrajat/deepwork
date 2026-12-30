/**
 * Deterministic disposal for resources Angular's tracing GC cannot release.
 *
 * V8 collects plain objects and arrays on its own. It does not know about
 * timers, DOM event listeners, Tauri event subscriptions, workers, audio
 * contexts or open media streams: those are owned by the browser or the OS and
 * must be handed back explicitly. A DisposalScope groups those cleanups so a
 * component or service can release them in one idempotent call.
 *
 * The scope never frees JavaScript heap objects and never calls a garbage
 * collector. It is the frontend counterpart to Rust's `Drop`: deterministic,
 * LIFO, and safe to run twice.
 */
export type Disposer = () => void;

interface DisposalEntry {
  label: string;
  dispose: Disposer;
}

export class DisposalScope {
  private entries: DisposalEntry[] = [];
  private _disposed = false;

  constructor(readonly label = 'scope') {}

  get disposed(): boolean {
    return this._disposed;
  }

  /** Number of cleanups still registered. */
  get size(): number {
    return this.entries.length;
  }

  /**
   * Registers a cleanup and returns an idempotent function that removes it
   * without running it. If the scope has already been disposed the cleanup runs
   * immediately, so a late registration cannot leak the resource it names.
   */
  add(dispose: Disposer, label = 'cleanup'): () => void {
    if (this._disposed) {
      runSafely(dispose);
      return () => undefined;
    }

    const entry: DisposalEntry = { label, dispose };
    this.entries.push(entry);
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      const index = this.entries.indexOf(entry);
      if (index >= 0) this.entries.splice(index, 1);
    };
  }

  /** Registers anything with a `dispose()` method (e.g. a recognition session). */
  register(resource: { dispose(): void }, label = 'resource'): () => void {
    return this.add(() => resource.dispose(), label);
  }

  /**
   * Adds a DOM/EventTarget listener and returns its unregister function. The
   * listener is always removed when the scope is disposed, even if the caller
   * forgets to unregister it.
   */
  addEventListener(
    target: EventTarget | null | undefined,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): () => void {
    if (!target) return () => undefined;
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options), `${type} listener`);
  }

  /** setTimeout owned by this scope. Firing early or disposing cancels it. */
  setTimeout(handler: () => void, timeoutMs: number, label = 'timeout'): () => void {
    if (this._disposed) return () => undefined;
    const id = setTimeout(() => {
      unsubscribe();
      handler();
    }, timeoutMs);
    const unsubscribe = this.add(() => clearTimeout(id), label);
    return unsubscribe;
  }

  /** setInterval owned by this scope. Disposing the scope clears it. */
  setInterval(handler: () => void, intervalMs: number, label = 'interval'): () => void {
    if (this._disposed) return () => undefined;
    const id = setInterval(handler, intervalMs);
    return this.add(() => clearInterval(id), label);
  }

  /**
   * Runs every registered cleanup in reverse order (LIFO), clears the list and
   * marks the scope disposed. Idempotent. One failing cleanup does not prevent
   * the rest from running.
   */
  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    const entries = this.entries;
    this.entries = [];
    for (let index = entries.length - 1; index >= 0; index--) {
      runSafely(entries[index].dispose);
    }
  }
}

function runSafely(dispose: Disposer): void {
  try {
    dispose();
  } catch {
    // Cleanup is best effort: a resource that is already gone must not stop
    // the other resources in the scope from being released.
  }
}
