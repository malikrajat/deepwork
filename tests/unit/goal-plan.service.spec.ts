import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { DbService } from '../../src/app/core/services/db.service';

const makeMockDb = () => ({
  getAppState: vi.fn().mockResolvedValue(null),
  setAppState: vi.fn().mockResolvedValue(undefined),
});

describe('GoalPlanService', () => {
  let service: GoalPlanService;
  let db: ReturnType<typeof makeMockDb>;

  beforeEach(() => {
    db = makeMockDb();
    TestBed.configureTestingModule({
      providers: [GoalPlanService, { provide: DbService, useValue: db }],
    });
    service = TestBed.inject(GoalPlanService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('loads stored completion state once and accepts legacy array payloads', async () => {
    db.getAppState.mockResolvedValueOnce({ doneIds: ['b', 'a', '', 42, null, 'a'] });
    await service.load();
    await service.load(); // cached
    expect(db.getAppState).toHaveBeenCalledTimes(1);
    expect(db.getAppState).toHaveBeenCalledWith('goal_plan_done', null);
    expect([...service.doneIds()].toSorted()).toEqual(['a', 'b']);

    db.getAppState.mockResolvedValueOnce(['legacy']);
    await service.load(true);
    expect([...service.doneIds()]).toEqual(['legacy']);

    db.getAppState.mockResolvedValueOnce(null);
    await service.load(true);
    expect([...service.doneIds()]).toEqual([]);
  });

  it('marks one item done and undone and persists a sorted snapshot', async () => {
    await service.setDone('b', true);
    await service.setDone('a', true);
    expect(db.setAppState).toHaveBeenLastCalledWith('goal_plan_done', { doneIds: ['a', 'b'] });
    expect(service.doneIds().has('a')).toBe(true);
    expect(service.doneIds().has('b')).toBe(true);

    await service.setDone('a', false);
    expect(db.setAppState).toHaveBeenLastCalledWith('goal_plan_done', { doneIds: ['b'] });
    expect(service.doneIds().has('a')).toBe(false);
  });

  it('updates many ids in one call and ignores blank ids', async () => {
    await service.setManyDone(['c', 'a', 'c', ''], true);
    expect(service.doneIds().size).toBe(2);
    expect(db.setAppState).toHaveBeenLastCalledWith('goal_plan_done', { doneIds: ['a', 'c'] });

    await service.setManyDone(['c', 'missing', ''], false);
    expect([...service.doneIds()]).toEqual(['a']);
    expect(db.setAppState).toHaveBeenLastCalledWith('goal_plan_done', { doneIds: ['a'] });
  });

  it('applies mixed batches atomically for milestone and goal completion changes', async () => {
    await service.setManyDone(['a', 'b', 'c'], true);
    await service.applyDoneState([
      { id: 'a', done: false },
      { id: 'd', done: true },
      { id: '', done: true },
      { id: 'b', done: true },
    ]);
    expect([...service.doneIds()].toSorted()).toEqual(['b', 'c', 'd']);
    expect(db.setAppState).toHaveBeenLastCalledWith('goal_plan_done', {
      doneIds: ['b', 'c', 'd'],
    });
  });

  it('stages the latest extraction candidates in memory for Breakdown', () => {
    const candidates = [{ id: 'extracted-ship' } as never];
    service.setExtractedCandidates(candidates);
    expect(service.extractedCandidates()).toEqual(candidates);
    expect(service.extractedCandidates()).not.toBe(candidates);

    service.setExtractedCandidates([]);
    expect(service.extractedCandidates()).toEqual([]);
    service.setExtractedCandidates(undefined as never);
    expect(service.extractedCandidates()).toEqual([]);
  });

  it('publishes a fresh set instance so OnPush consumers see every update', async () => {
    const before = service.doneIds();
    await service.setDone('a', true);
    const after = service.doneIds();
    expect(after).not.toBe(before);
    expect(before.has('a')).toBe(false);
  });
});
