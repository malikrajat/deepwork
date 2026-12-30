import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BreakdownComponent } from '../../src/app/pages/breakdown/breakdown.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { DailyBreakdownService } from '../../src/app/core/services/daily-breakdown.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';
import type { Goal } from '../../src/app/core/models/goal.model';
import type { Task } from '../../src/app/core/models/task.model';

interface BreakdownAccess {
  dailyChipLabel(key: string): string;
  domainLabel(domain: string): string;
  quadrantLabel(quadrant: string): string;
  frequencyLabel(frequency: unknown): string;
  isSuggested(goalId: string): boolean;
  trackGoal(goal: Goal): Promise<void>;
  breakdownLabel(method: string): string;
  issueSummary(plan: { validation: { errors: unknown[]; warnings: unknown[] } }): string;
  sessionSummary(item: { sessions: unknown[] }): string;
  loading(): boolean;
  notice(): string;
  trackedIds(): Set<string>;
  ngOnInit(): Promise<void>;
  planResult(): {
    plans: Array<{
      goal: Goal;
      leaves: Array<{
        id: string;
        done: boolean;
        sessions: Array<{ date: string; startMin: number; endMin: number }>;
        dependsOn?: string[];
      }>;
    }>;
    planByGoalId: Map<string, { leaves: Array<{ id: string; done: boolean }> }>;
  };
  daily(): {
    sessions: Array<{
      sessionId: string;
      parentId: string;
      title: string;
      status: string;
      actualMinutes: number;
      estimatedMinutes: number;
      dependsOn: string[];
    }>;
    sprints: Array<{ parentId: string; completed: boolean; sessions: unknown[] }>;
    validation: { errors: unknown[]; warnings: unknown[] };
  };
  rows(): unknown[];
  toggleItem(goal: Goal, item: unknown): Promise<void>;
  dailyObjectives(): unknown[];
  dailyValidationContext(): unknown;
  isDailySprintOpen(sprint: { parentId: string; completed: boolean }): boolean;
  onDailySprintSummaryClick(sprint: { parentId: string; completed: boolean }, event: unknown): void;
  onDailySprintToggle(sprint: { parentId: string; completed: boolean }, event: Event): void;
  startDailySession(sprint: unknown, step: unknown): Promise<void>;
  completeDailySession(sprint: unknown, step: unknown): Promise<void>;
  reopenDailySession(sprint: unknown, step: unknown): Promise<void>;
  updateDailyActual(step: unknown, event: Event): Promise<void>;
  dailyRangeLabel(sprint: { startMin: number | null; endMin: number | null }): string;
  dailyIssueSummary(): string;
  formatMinutes(minutes: number): string;
  selectedSprintId(): string | null;
  selectedSessionId(): string | null;
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Daily task',
    description: '',
    priority: 2,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: '2026-12-27',
    tags: [],
    recurrence: null,
    todayOrder: null,
    todayOrderDate: null,
    createdAt: '2026-12-27T00:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    name: 'Launch',
    why: 'Ship the release',
    domain: 'professional',
    startDate: '2026-12-27',
    endDate: '2027-01-17',
    frequency: { cadence: 'weekly', interval: 1, days: [1, 3, 5], sessionsPerWeek: 3, note: '' },
    breakdownMethod: 'weekly-sprints',
    breakdownNote: '',
    milestones: [],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 70,
    origin: 'manual',
    createdAt: '2026-12-27T08:00:00.000Z',
    updatedAt: '2026-12-27T08:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

describe('BreakdownComponent runtime behavior', () => {
  let db: Record<string, ReturnType<typeof vi.fn>>;
  let goalService: {
    goals: ReturnType<typeof signal<Goal[]>>;
    loadGoals: ReturnType<typeof vi.fn>;
    createGoal: ReturnType<typeof vi.fn>;
    setCompleted: ReturnType<typeof vi.fn>;
  };
  let planState: {
    load: ReturnType<typeof vi.fn>;
    doneIds: ReturnType<typeof signal<Set<string>>>;
    extractedCandidates: ReturnType<typeof signal<Goal[]>>;
    setManyDone: ReturnType<typeof vi.fn>;
    setExtractedCandidates: ReturnType<typeof vi.fn>;
    applyDoneState: ReturnType<typeof vi.fn>;
  };
  let dailyState: {
    load: ReturnType<typeof vi.fn>;
    records: ReturnType<typeof signal<Record<string, unknown>>>;
    setStatus: ReturnType<typeof vi.fn>;
    resetSession: ReturnType<typeof vi.fn>;
    setActualMinutes: ReturnType<typeof vi.fn>;
  };
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    todayTasks: ReturnType<typeof signal<Task[]>>;
    loadTasks: ReturnType<typeof vi.fn>;
  };
  let component: BreakdownAccess;

  beforeEach(() => {
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getAllSessions: vi.fn().mockResolvedValue([]),
      getJournalEntries: vi.fn().mockResolvedValue([]),
      getHabits: vi.fn().mockResolvedValue([]),
    };
    goalService = {
      goals: signal<Goal[]>([]),
      loadGoals: vi.fn().mockResolvedValue(undefined),
      createGoal: vi.fn().mockResolvedValue(undefined),
      setCompleted: vi.fn().mockResolvedValue(undefined),
    };
    planState = {
      load: vi.fn().mockResolvedValue(undefined),
      doneIds: signal(new Set<string>()),
      extractedCandidates: signal<Goal[]>([]),
      setManyDone: vi.fn().mockResolvedValue(undefined),
      setExtractedCandidates: vi.fn(),
      applyDoneState: vi
        .fn()
        .mockImplementation(async (changes: Array<{ id: string; done: boolean }>) => {
          const next = new Set(planState.doneIds());
          for (const change of changes) {
            if (change.done) next.add(change.id);
            else next.delete(change.id);
          }
          planState.doneIds.set(next);
        }),
    };
    taskService = {
      tasks: signal<Task[]>([]),
      todayTasks: signal<Task[]>([]),
      loadTasks: vi.fn().mockResolvedValue(undefined),
    };
    const scheduleService = {
      load: vi.fn().mockResolvedValue(undefined),
      plannedFocusBlocks: () => [],
      selectedDate: signal('2026-12-27'),
      prefs: signal({ dayStart: 540, dayEnd: 1080 }),
      focusMinutes: signal(25),
      shortBreakMinutes: signal(5),
      longBreakMinutes: signal(15),
      pomodorosBeforeLongBreak: signal(4),
      pomodorosOf: () => 0,
      queue: signal([]),
    };
    dailyState = {
      load: vi.fn().mockResolvedValue(undefined),
      records: signal<Record<string, unknown>>({}),
      setStatus: vi.fn().mockResolvedValue(undefined),
      resetSession: vi.fn().mockResolvedValue(undefined),
      setActualMinutes: vi.fn().mockResolvedValue(undefined),
    };
    const i18n = {
      locale: signal('en-US'),
      t: vi.fn((key: string, paramsOrFallback?: unknown, fallback?: string) => {
        if (typeof paramsOrFallback === 'string') {
          return translate('en-US', key, {}, { fallback: paramsOrFallback });
        }
        return translate(
          'en-US',
          key,
          (paramsOrFallback as Record<string, string | number> | undefined) ?? {},
          { fallback },
        );
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: db },
        { provide: TaskService, useValue: taskService },
        { provide: ScheduleService, useValue: scheduleService },
        { provide: GoalService, useValue: goalService },
        { provide: GoalPlanService, useValue: planState },
        { provide: DailyBreakdownService, useValue: dailyState },
        { provide: I18nService, useValue: i18n },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: { get: () => null } },
            queryParamMap: { subscribe: vi.fn() },
          },
        },
        { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
      ],
    });
    component = TestBed.runInInjectionContext(
      () => new BreakdownComponent(),
    ) as unknown as BreakdownAccess;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('localizes labels and formats plan copy', () => {
    expect(component.dailyChipLabel('todo')).toBeTruthy();
    expect(component.domainLabel('professional')).toBeTruthy();
    expect(component.quadrantLabel('urgent-important')).toBeTruthy();
    expect(
      component.frequencyLabel({ cadence: 'one-time', interval: 1, days: [], note: '' }),
    ).toBeTruthy();
    expect(
      component.frequencyLabel({ cadence: 'daily', interval: 1, days: [], note: '' }),
    ).toBeTruthy();
    expect(
      component.frequencyLabel({ cadence: 'weekly', interval: 2, days: [1, 3], note: 'Notes' }),
    ).toContain('Notes');
    expect(
      component.frequencyLabel({ cadence: 'custom', interval: 1, days: [2], note: '' }),
    ).toBeTruthy();
    expect(component.breakdownLabel('weekly-sprints')).toBeTruthy();
  });

  it('tracks a suggested goal once and leaves already tracked goals alone', async () => {
    const suggestion = goal({ id: 'suggested', name: 'Suggested goal' });
    expect(component.isSuggested(suggestion.id)).toBe(true);

    await component.trackGoal(suggestion);

    expect(goalService.createGoal).toHaveBeenCalledWith(suggestion);
    expect(component.notice()).toBeTruthy();

    goalService.createGoal.mockClear();
    goalService.goals.set([suggestion]);
    expect(component.isSuggested(suggestion.id)).toBe(false);
    await component.trackGoal(suggestion);
    expect(goalService.createGoal).not.toHaveBeenCalled();
  });

  it('loads goals and plan state during init and derives the tracked set', async () => {
    goalService.goals.set([goal({ id: 'tracked-goal' })]);

    await component.ngOnInit();

    expect(db['init']).toHaveBeenCalledTimes(1);
    expect(goalService.loadGoals).toHaveBeenCalledTimes(1);
    expect(planState.load).toHaveBeenCalledTimes(1);
    expect(component.loading()).toBe(false);
    expect(component.trackedIds().has('tracked-goal')).toBe(true);
  });

  it('starts clean when local records exist but no goal has been created or extracted', async () => {
    taskService.tasks.set([makeTask({ id: 'existing-task', title: 'Existing task' })]);
    taskService.todayTasks.set([makeTask({ id: 'existing-task', title: 'Existing task' })]);
    db['getAllSessions'].mockResolvedValue([{ id: 'session-1', taskTitle: 'Existing task' }]);
    db['getJournalEntries'].mockResolvedValue([
      { date: '2026-12-27', content: 'Existing journal note' },
    ]);
    db['getHabits'].mockResolvedValue([{ name: 'Existing habit' }]);

    await component.ngOnInit();

    expect(component.planResult().plans).toEqual([]);
    expect(component.rows()).toEqual([]);
    expect(component.trackedIds().size).toBe(0);
    expect(planState.setExtractedCandidates).not.toHaveBeenCalled();
  });

  it('shows only goals that are tracked or explicitly extracted on Goals', async () => {
    const explicit = goal({ id: 'explicit-goal', name: 'Explicitly extracted goal' });
    planState.extractedCandidates.set([explicit]);

    await component.ngOnInit();

    expect(component.planResult().plans.map((plan) => plan.goal.id)).toEqual(['explicit-goal']);
    expect(component.rows()).toHaveLength(1);
    expect(component.isSuggested('explicit-goal')).toBe(true);
  });

  it('summarises validation issues and sessions', () => {
    expect(component.issueSummary({ validation: { errors: [], warnings: [] } })).toBeTruthy();
    expect(
      component.issueSummary({ validation: { errors: ['Overlap'], warnings: [] } }),
    ).toBeTruthy();
    expect(
      component.issueSummary({ validation: { errors: [], warnings: ['Nearby'] } }),
    ).toBeTruthy();
    expect(component.sessionSummary({ sessions: [] })).toBeTruthy();
    expect(
      component.sessionSummary({ sessions: [{ date: '2026-12-27', startMin: 540, endMin: 565 }] }),
    ).toContain('2026-12-27');
  });

  it('builds the plan and daily breakdown, toggles plan items and tracks attention', async () => {
    const withMilestone = goal({
      id: 'planned-goal',
      breakdownMethod: 'milestones',
      milestones: [
        { id: 'm1', title: 'Milestone one', targetDate: '2027-01-05', done: false },
        { id: 'm2', title: 'Milestone two', targetDate: '2027-01-12', done: false },
      ],
    });
    goalService.goals.set([withMilestone]);
    taskService.todayTasks.set([makeTask({ id: 'today-task', status: 'todo' })]);
    taskService.tasks.set([makeTask({ id: 'today-task' })]);
    planState.doneIds.set(new Set());

    const planResult = component.planResult();
    const plan = planResult.plans.find((entry) => entry.goal.id === 'planned-goal')!;
    expect(plan).toBeTruthy();
    expect(component.rows().length).toBeGreaterThan(0);
    expect(component.dailyObjectives().length).toBeGreaterThan(0);
    expect(component.dailyValidationContext()).toBeTruthy();
    const daily = component.daily();
    expect(daily.sessions.length).toBeGreaterThan(0);
    expect(component.dailyIssueSummary()).toBeTruthy();

    const planEntry = planResult.planByGoalId.get('planned-goal')!;
    const firstLeaf = planEntry.leaves[0];
    expect(firstLeaf).toBeTruthy();
    await component.toggleItem(withMilestone, firstLeaf);
    expect(planState.applyDoneState).toHaveBeenCalledWith([
      { id: firstLeaf.id, done: !firstLeaf.done },
    ]);
    expect(component.notice()).toBeTruthy();
    await component.toggleItem({ ...withMilestone, id: 'missing-goal' }, firstLeaf);
    await component.toggleItem(withMilestone, { ...firstLeaf, id: 'empty', children: [] });

    const completedGoal = { ...withMilestone, completedAt: '2026-12-27T00:00:00.000Z' };
    const reopenLeaf = { ...firstLeaf, done: true };
    await component.toggleItem(completedGoal, reopenLeaf);
    expect(goalService.setCompleted).toHaveBeenCalledWith('planned-goal', false);

    planState.doneIds.set(new Set(planEntry.leaves.map((entry) => entry.id)));
    const doneLeaf = { ...firstLeaf, done: false };
    await component.toggleItem(withMilestone, doneLeaf);
    expect(goalService.setCompleted).toHaveBeenCalledWith('planned-goal', true);
  });

  it('opens, closes, starts, completes and reopens daily sprint sessions', async () => {
    taskService.todayTasks.set([makeTask({ id: 'daily-task', title: 'Daily work' })]);
    planState.doneIds.set(new Set());
    const daily = component.daily();
    const sprint = daily.sprints[0];
    const step = sprint.sessions[0] as {
      sessionId: string;
      parentId: string;
      title: string;
      status: string;
      actualMinutes: number;
      estimatedMinutes: number;
      dependsOn: string[];
    };

    expect(component.isDailySprintOpen(sprint)).toBe(false);
    component.onDailySprintSummaryClick(sprint, {});
    expect(component.selectedSprintId()).toBe(sprint.parentId);
    expect(component.isDailySprintOpen(sprint)).toBe(true);
    component.onDailySprintToggle(sprint, { target: { open: false } } as unknown as Event);
    expect(component.selectedSprintId()).toBeNull();
    component.onDailySprintToggle(sprint, { target: { open: true } } as unknown as Event);
    expect(component.selectedSprintId()).toBe(sprint.parentId);

    dailyState.setStatus.mockImplementation(async (sessionId: string, status: string) => {
      dailyState.records.set({
        ...dailyState.records(),
        [sessionId]: { status, actualMinutes: 25 },
      });
    });
    await component.startDailySession(sprint, { ...step, status: 'TODO' });
    expect(dailyState.setStatus).toHaveBeenCalledWith(step.sessionId, 'IN_PROGRESS');
    expect(component.notice()).toBeTruthy();

    await component.completeDailySession(sprint, {
      ...step,
      status: 'IN_PROGRESS',
      actualMinutes: 0,
    });
    expect(dailyState.setStatus).toHaveBeenLastCalledWith(step.sessionId, 'COMPLETED', {
      actualMinutes: step.estimatedMinutes,
      fallbackActualMinutes: step.estimatedMinutes,
    });

    await component.reopenDailySession(sprint, step);
    expect(dailyState.resetSession).toHaveBeenCalledWith(step.sessionId);
    expect(component.selectedSprintId()).toBe(sprint.parentId);

    const input = { value: '45' };
    await component.updateDailyActual(step, { target: input } as unknown as Event);
    expect(dailyState.setActualMinutes).toHaveBeenCalledWith(step.sessionId, 45);
    expect(input.value).toBe('45');
    const largeInput = { value: '9999' };
    await component.updateDailyActual(step, { target: largeInput } as unknown as Event);
    expect(largeInput.value).toBe('1440');
    const badInput = { value: 'nonsense' };
    await component.updateDailyActual(step, { target: badInput } as unknown as Event);
    expect(badInput.value).toBe(String(step.actualMinutes));

    expect(component.dailyRangeLabel({ startMin: 540, endMin: 600 })).toContain(':');
    expect(component.dailyRangeLabel({ startMin: null, endMin: null })).toBeTruthy();
    expect(component.formatMinutes(0)).toBe('0m');
    expect(component.formatMinutes(45)).toBe('45m');
    expect(component.formatMinutes(60)).toBe('1h');
    expect(component.formatMinutes(90)).toBe('1h 30m');
  });

  it('handles daily sprint collapse states and completion toggles', async () => {
    const sprint = { parentId: 'parent-1', completed: false };
    expect(component.isDailySprintOpen(sprint as never)).toBe(false);
    component.onDailySprintSummaryClick(sprint, undefined);
    expect(component.selectedSprintId()).toBe('parent-1');
    component.onDailySprintSummaryClick({ ...sprint, completed: true } as never, undefined);
    expect(component.selectedSprintId()).toBeNull();

    component.onDailySprintToggle(
      { ...sprint, completed: true } as never,
      {
        target: { open: true },
      } as unknown as Event,
    );
    expect(component.isDailySprintOpen({ ...sprint, completed: true } as never)).toBe(true);
    component.onDailySprintToggle(
      { ...sprint, completed: true } as never,
      {
        target: { open: false },
      } as unknown as Event,
    );
    expect(component.isDailySprintOpen({ ...sprint, completed: true } as never)).toBe(false);

    dailyState.records.set({});
    const step = {
      sessionId: 'missing-session',
      parentId: 'missing-parent',
      title: 'Missing',
      status: 'TODO',
      actualMinutes: 0,
      estimatedMinutes: 25,
      dependsOn: [],
    };
    await component.startDailySession(
      { parentId: 'missing-parent', completed: false } as never,
      step,
    );
    expect(dailyState.setStatus).not.toHaveBeenCalled();
    expect(component.notice()).toBeTruthy();
    await component.completeDailySession(
      { parentId: 'missing-parent', completed: false } as never,
      step,
    );
    expect(dailyState.setStatus).not.toHaveBeenCalled();

    (dailyState.setStatus as ReturnType<typeof vi.fn>).mockClear();
    dailyState.records.set({});
    taskService.todayTasks.set([makeTask({ id: 'second-task', title: 'Second daily task' })]);
    const freshDaily = component.daily();
    const freshSprint = freshDaily.sprints[0];
    const freshStep = freshSprint.sessions[0];
    await component.completeDailySession(freshSprint, {
      ...(freshStep as object),
      status: 'TODO',
    } as never);
    expect(dailyState.setStatus).toHaveBeenCalled();
  });
});
