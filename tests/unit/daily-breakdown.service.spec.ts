import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  DAILY_BREAKDOWN_STATE_KEY,
  DailyBreakdownService,
} from '../../src/app/core/services/daily-breakdown.service';
import { DbService } from '../../src/app/core/services/db.service';

const makeMockDb = () => ({
  getAppState: vi.fn().mockResolvedValue(null),
  setAppState: vi.fn().mockResolvedValue(undefined),
});

describe('DailyBreakdownService', () => {
  let service: DailyBreakdownService;
  let db: ReturnType<typeof makeMockDb>;

  beforeEach(() => {
    db = makeMockDb();
    TestBed.configureTestingModule({
      providers: [DailyBreakdownService, { provide: DbService, useValue: db }],
    });
    service = TestBed.inject(DailyBreakdownService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('loads once, caches and sanitises malformed persisted records', async () => {
    db.getAppState.mockResolvedValueOnce({
      sessions: {
        b: { status: 'BOGUS', actualMinutes: 'nope' },
        a: { status: 'COMPLETED', actualMinutes: 12.6 },
        c: null,
        '': { status: 'TODO', actualMinutes: 0 },
      },
    });
    await service.load();
    await service.load(); // cached
    expect(db.getAppState).toHaveBeenCalledTimes(1);
    expect(db.getAppState).toHaveBeenCalledWith(DAILY_BREAKDOWN_STATE_KEY, null);
    expect(service.records()).toEqual({
      a: { status: 'COMPLETED', actualMinutes: 13 },
      b: { status: 'TODO', actualMinutes: 0 },
    });

    db.getAppState.mockResolvedValueOnce(null);
    await service.load(true);
    expect(service.records()).toEqual({});

    db.getAppState.mockResolvedValueOnce('not-an-object');
    await service.load(true);
    expect(service.records()).toEqual({});

    db.getAppState.mockResolvedValueOnce({ sessions: 'bad' });
    await service.load(true);
    expect(service.records()).toEqual({});
  });

  it('tracks statuses and actual minutes per Session ID and publishes fresh snapshots', async () => {
    const before = service.records();
    await service.setStatus('daily:task-1:step:2', 'IN_PROGRESS');
    expect(db.setAppState).toHaveBeenLastCalledWith('daily_breakdown', {
      sessions: { 'daily:task-1:step:2': { status: 'IN_PROGRESS', actualMinutes: 0 } },
    });
    expect(service.records()).not.toBe(before);
    expect(service.records()['daily:task-1:step:2']).toEqual({
      status: 'IN_PROGRESS',
      actualMinutes: 0,
    });

    await service.setActualMinutes('daily:task-1:step:2', 18.4);
    expect(service.records()['daily:task-1:step:2']).toEqual({
      status: 'IN_PROGRESS',
      actualMinutes: 18,
    });
    // Logging actuals before starting keeps the default [TODO] status.
    await service.setActualMinutes('daily:task-1:step:1', 7);
    expect(service.records()['daily:task-1:step:1']).toEqual({
      status: 'TODO',
      actualMinutes: 7,
    });
  });

  it('defaults completed actuals to the estimate or the existing logged time', async () => {
    await service.setStatus('s1', 'COMPLETED', { fallbackActualMinutes: 25 });
    expect(service.records()['s1']).toEqual({ status: 'COMPLETED', actualMinutes: 25 });

    await service.setStatus('s2', 'IN_PROGRESS');
    await service.setActualMinutes('s2', 14);
    await service.setStatus('s2', 'COMPLETED');
    expect(service.records()['s2']).toEqual({ status: 'COMPLETED', actualMinutes: 14 });

    await service.setStatus('s3', 'COMPLETED', { actualMinutes: 0 });
    expect(service.records()['s3']).toEqual({ status: 'COMPLETED', actualMinutes: 0 });

    await service.setActualMinutes('s4', -10);
    expect(service.records()['s4'].actualMinutes).toBe(0);
    await service.setActualMinutes('s4', 5000);
    expect(service.records()['s4'].actualMinutes).toBe(1440);
    await service.setActualMinutes('s4', Number.NaN);
    expect(service.records()['s4'].actualMinutes).toBe(0);

    // Unknown statuses fall back to [TODO].
    await service.setStatus('s5', 'DONE' as never);
    expect(service.records()['s5'].status).toBe('TODO');
  });

  it('resets a session back to [TODO] and ignores blank ids', async () => {
    await service.setStatus('s1', 'COMPLETED', { fallbackActualMinutes: 25 });
    await service.setStatus('s2', 'IN_PROGRESS');
    await service.resetSession('s1');
    expect(service.records()['s1']).toBeUndefined();
    expect(service.records()['s2']).toEqual({ status: 'IN_PROGRESS', actualMinutes: 0 });
    expect(db.setAppState).toHaveBeenLastCalledWith('daily_breakdown', {
      sessions: { s2: { status: 'IN_PROGRESS', actualMinutes: 0 } },
    });

    const calls = db.setAppState.mock.calls.length;
    await service.setStatus('', 'IN_PROGRESS');
    await service.setActualMinutes('', 10);
    await service.resetSession('');
    expect(db.setAppState).toHaveBeenCalledTimes(calls);
  });
});
