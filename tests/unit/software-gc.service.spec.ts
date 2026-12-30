import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  GC_HEAP_PRESSURE_RATIO,
  GC_MAINTENANCE_INTERVAL_MS,
  SoftwareGcService,
} from '../../src/app/core/services/software-gc.service';

describe('SoftwareGcService', () => {
  let service: SoftwareGcService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    service = TestBed.inject(SoftwareGcService);
  });

  afterEach(() => {
    service.ngOnDestroy();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('runs registered cleanup tasks and accumulates their released counts', () => {
    service.registerTask({
      id: 'cache.one',
      label: 'First cache',
      run: () => ({ releasedItems: 2, releasedBytes: 1_024 }),
    });
    service.registerTask({
      id: 'cache.two',
      label: 'Second cache',
      run: () => ({ releasedItems: 1, releasedBytes: 512 }),
    });

    const result = service.collect('manual');
    expect(result).toMatchObject({
      reason: 'manual',
      ran: 2,
      failures: 0,
      releasedItems: 3,
      releasedBytes: 1_536,
    });
    expect(service.stats()).toMatchObject({
      runs: 1,
      lastReason: 'manual',
      releasedItems: 3,
      releasedBytes: 1_536,
      tasks: 2,
    });
    expect(service.stats().lastRunAt).not.toBeNull();
  });

  it('replaces a task with the same id and respects unregistering', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = service.registerTask({ id: 'same', label: 'first', run: first });
    service.registerTask({ id: 'same', label: 'second', run: second });
    // Unregistering the replaced task must not remove its replacement.
    unregisterFirst();

    service.collect();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    const unregisterSecond = service.registerTask({ id: 'other', label: 'other', run: vi.fn() });
    unregisterSecond();
    expect(service.stats().tasks).toBe(1);
  });

  it('isolates a throwing task so the remaining tasks still run', () => {
    service.registerTask({
      id: 'broken',
      label: 'Broken',
      run: () => {
        throw new Error('boom');
      },
    });
    const after = vi.fn();
    service.registerTask({ id: 'after', label: 'After', run: after });

    const result = service.collect();
    expect(result.failures).toBe(1);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('creates scopes that are disposed by the service teardown and stay idempotent', () => {
    const disposer = vi.fn();
    const scope = service.createScope('component');
    scope.add(disposer);
    expect(service.stats().activeScopes).toBe(1);

    scope.dispose();
    scope.dispose();
    expect(disposer).toHaveBeenCalledTimes(1);
    expect(service.stats().activeScopes).toBe(0);

    const secondDisposer = vi.fn();
    const leaked = service.createScope('forgotten');
    leaked.add(secondDisposer);
    service.ngOnDestroy();
    expect(secondDisposer).toHaveBeenCalledTimes(1);
  });

  it('runs maintenance on the interval and honors hidden visibility', () => {
    const task = vi.fn();
    service.registerTask({ id: 'timer', label: 'Timer', run: task });
    service.start();
    service.start(); // idempotent

    vi.advanceTimersByTime(GC_MAINTENANCE_INTERVAL_MS);
    expect(task).toHaveBeenCalledTimes(1);
    expect(service.stats().lastReason).toBe('interval');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(task).toHaveBeenCalledTimes(2);
    expect(service.stats().lastReason).toBe('hidden');
    // Restore jsdom's own visibility for other tests.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  it('uses Chromium heap pressure as a hint when available', () => {
    const task = vi.fn();
    service.registerTask({ id: 'heap', label: 'Heap', run: task });
    const original = Object.getOwnPropertyDescriptor(performance, 'memory');
    Object.defineProperty(performance, 'memory', {
      configurable: true,
      value: {
        usedJSHeapSize: 900,
        jsHeapSizeLimit: 1_000,
      },
    });
    expect(service.readHeap()).toMatchObject({ usedBytes: 900, limitBytes: 1_000, ratio: 0.9 });
    expect(service.readHeap()!.ratio).toBeGreaterThan(GC_HEAP_PRESSURE_RATIO);

    service.start();
    vi.advanceTimersByTime(GC_MAINTENANCE_INTERVAL_MS);
    expect(service.stats().lastReason).toBe('memory-pressure');
    expect(service.stats().heapUsedBytes).toBe(900);

    if (original) Object.defineProperty(performance, 'memory', original);
    else delete (performance as unknown as { memory?: unknown }).memory;
  });

  it('reports no heap reading when performance.memory is absent or malformed', () => {
    const original = Object.getOwnPropertyDescriptor(performance, 'memory');
    Object.defineProperty(performance, 'memory', { configurable: true, value: undefined });
    expect(service.readHeap()).toBeNull();
    Object.defineProperty(performance, 'memory', {
      configurable: true,
      value: { usedJSHeapSize: 'nope', jsHeapSizeLimit: 0 },
    });
    expect(service.readHeap()).toBeNull();
    if (original) Object.defineProperty(performance, 'memory', original);
    else delete (performance as unknown as { memory?: unknown }).memory;
  });
});
