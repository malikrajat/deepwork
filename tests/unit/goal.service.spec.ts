import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { GoalService } from '../../src/app/core/services/goal.service';
import { DbService } from '../../src/app/core/services/db.service';
import { Goal } from '../../src/app/core/models/goal.model';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    name: 'Ship the next milestone',
    why: 'Because it matters.',
    domain: 'professional',
    startDate: '2026-12-16',
    endDate: '2026-12-30',
    frequency: {
      cadence: 'weekly',
      interval: 1,
      days: [1, 3, 5],
      sessionsPerWeek: 3,
      note: '',
    },
    breakdownMethod: 'weekly-sprints',
    breakdownNote: 'Three checkpoints.',
    milestones: [
      { id: 'ms-1', title: 'One', targetDate: '2026-12-21', done: false },
      { id: 'ms-2', title: 'Two', targetDate: '2026-12-30', done: false },
    ],
    parentId: null,
    linkedTaskIds: ['t1'],
    focusAlignment: 70,
    origin: 'manual',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

const makeMockDb = () => ({
  getGoals: vi.fn().mockResolvedValue([]),
  createGoal: vi.fn().mockResolvedValue(undefined),
  updateGoal: vi.fn().mockResolvedValue(undefined),
  deleteGoal: vi.fn().mockResolvedValue(undefined),
});

describe('GoalService', () => {
  let service: GoalService;
  let db: ReturnType<typeof makeMockDb>;

  beforeEach(() => {
    db = makeMockDb();
    TestBed.configureTestingModule({
      providers: [GoalService, { provide: DbService, useValue: db }],
    });
    service = TestBed.inject(GoalService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('loads goals once and normalises malformed stored values', async () => {
    db.getGoals.mockResolvedValueOnce([
      makeGoal({
        name: `  ${'x'.repeat(200)}  `,
        focusAlignment: 150.4,
        linkedTaskIds: ['t1', 't1', 't2'],
        why: undefined as unknown as string,
      }),
    ]);
    await service.loadGoals();
    await service.loadGoals(); // cached
    expect(db.getGoals).toHaveBeenCalledTimes(1);
    const loaded = service.goals()[0];
    expect(loaded.name).toHaveLength(120);
    expect(loaded.focusAlignment).toBe(100);
    expect(loaded.linkedTaskIds).toEqual(['t1', 't2']);
    expect(loaded.why).toBe('');

    db.getGoals.mockResolvedValueOnce([]);
    await service.loadGoals(true);
    expect(db.getGoals).toHaveBeenCalledTimes(2);
    expect(service.goals()).toEqual([]);
  });

  it('creates a normalised goal and replaces any existing row with the same id', async () => {
    const goal = makeGoal({
      name: '  Focused objective  ',
      focusAlignment: -5,
      linkedTaskIds: ['a', 'a', 'b'],
    });
    const created = await service.createGoal(goal);
    expect(created.name).toBe('Focused objective');
    expect(created.focusAlignment).toBe(0);
    expect(created.linkedTaskIds).toEqual(['a', 'b']);
    expect(db.createGoal).toHaveBeenCalledWith(created);
    expect(service.goals()).toEqual([created]);

    const again = await service.createGoal(makeGoal({ name: 'Replacement', focusAlignment: 80.6 }));
    expect(again.focusAlignment).toBe(81);
    expect(service.goals()).toHaveLength(1);
    expect(service.goals()[0].name).toBe('Replacement');
  });

  it('updates a goal, stamps updatedAt and keeps list order', async () => {
    const first = makeGoal({ id: 'a', name: 'First' });
    const second = makeGoal({ id: 'b', name: 'Second' });
    service.goals.set([first, second]);
    const updated = await service.updateGoal({ ...second, name: '  Renamed  ' });
    expect(updated.name).toBe('Renamed');
    expect(updated.updatedAt).not.toBe(second.updatedAt);
    expect(db.updateGoal).toHaveBeenCalledWith(updated);
    expect(service.goals().map((goal) => goal.name)).toEqual(['First', 'Renamed']);
  });

  it('deletes a goal and promotes its children to top-level', async () => {
    const parent = makeGoal({ id: 'parent' });
    const child = makeGoal({ id: 'child', parentId: 'parent' });
    const other = makeGoal({ id: 'other' });
    service.goals.set([parent, child, other]);

    await service.deleteGoal('parent');
    expect(db.deleteGoal).toHaveBeenCalledWith('parent');
    expect(service.goals().map((goal) => goal.id)).toEqual(['child', 'other']);
    expect(service.goals()[0].parentId).toBeNull();
  });

  it('toggles milestones and completes the goal when the last one is checked', async () => {
    const goal = makeGoal();
    service.goals.set([goal]);

    expect(await service.toggleMilestone('missing', 'ms-1')).toBe(false);
    expect(await service.toggleMilestone('goal-1', 'missing')).toBe(false);

    expect(await service.toggleMilestone('goal-1', 'ms-1')).toBe(true);
    let current = service.goals()[0];
    expect(current.milestones.map((milestone) => milestone.done)).toEqual([true, false]);
    expect(current.completedAt).toBeNull();

    await service.toggleMilestone('goal-1', 'ms-2');
    current = service.goals()[0];
    expect(current.milestones.every((milestone) => milestone.done)).toBe(true);
    expect(current.completedAt).not.toBeNull();

    // Unchecking one milestone reopens a completed goal.
    await service.toggleMilestone('goal-1', 'ms-2');
    current = service.goals()[0];
    expect(current.completedAt).toBeNull();
    expect(current.milestones.map((milestone) => milestone.done)).toEqual([true, false]);
  });

  it('completes a goal by checking every milestone, and reopens without changing them', async () => {
    const goal = makeGoal({ completedAt: null });
    service.goals.set([goal]);

    expect(await service.setCompleted('missing', true)).toBe(false);
    expect(await service.setCompleted('goal-1', true)).toBe(true);
    let current = service.goals()[0];
    expect(current.completedAt).not.toBeNull();
    expect(current.milestones.every((milestone) => milestone.done)).toBe(true);

    expect(await service.setCompleted('goal-1', false)).toBe(true);
    current = service.goals()[0];
    expect(current.completedAt).toBeNull();
    expect(current.milestones.every((milestone) => milestone.done)).toBe(true);
  });
});
