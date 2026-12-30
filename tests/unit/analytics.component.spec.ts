import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AnalyticsComponent } from '../../src/app/pages/analytics/analytics.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import type { PomodoroSession } from '../../src/app/core/models/session.model';
import type { Task } from '../../src/app/core/models/task.model';

describe('AnalyticsComponent', () => {
  it('should be defined', () => {
    expect(AnalyticsComponent).toBeDefined();
  });
});

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Write the report',
    description: '',
    priority: 2,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: null,
    tags: [],
    recurrence: null,
    todayOrder: null,
    todayOrderDate: null,
    createdAt: new Date().toISOString(),
    completedAt: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function session(overrides: Partial<PomodoroSession> = {}): PomodoroSession {
  return {
    id: crypto.randomUUID(),
    taskId: 'task-1',
    type: 'work',
    durationPlanned: 1500,
    durationActual: 1500,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    interrupted: false,
    ...overrides,
  };
}

describe('AnalyticsComponent behavior', () => {
  let sessions: PomodoroSession[];
  let db: {
    init: ReturnType<typeof vi.fn>;
    getAllSessions: ReturnType<typeof vi.fn>;
    getHabits: ReturnType<typeof vi.fn>;
    getAllHabitEntries: ReturnType<typeof vi.fn>;
    getJournalEntries: ReturnType<typeof vi.fn>;
  };
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
  };

  function mount(): AnalyticsComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: db },
        { provide: TaskService, useValue: taskService },
      ],
    });
    return TestBed.runInInjectionContext(() => new AnalyticsComponent());
  }

  beforeEach(() => {
    sessions = [];
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getAllSessions: vi.fn(async () => sessions),
      getHabits: vi.fn().mockResolvedValue([]),
      getAllHabitEntries: vi.fn().mockResolvedValue([]),
      getJournalEntries: vi.fn().mockResolvedValue([]),
    };
    taskService = {
      tasks: signal<Task[]>([task()]),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads records and builds the analytics report from all stores', async () => {
    sessions = [
      session({ durationActual: 3000, startedAt: new Date().toISOString() }),
      session({ type: 'short-break', durationActual: 300, taskId: null }),
    ];
    const component = mount();

    await component.ngOnInit();

    expect(db.init).toHaveBeenCalledTimes(1);
    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    expect(taskService.runDailyUpkeep).toHaveBeenCalledTimes(1);
    expect(component.sessions()).toHaveLength(2);
    expect(component.report().totals.sessions).toBe(1);
    expect(component.report().totals.focusMinutes).toBe(50);
    expect(component.report().totals.openTasks).toBe(1);
    expect(component.recentSessions()).toHaveLength(1);
    expect(component.recentSessions()[0].taskName).toBe('Write the report');
  });

  it('names an unknown task when a session points at a task that no longer exists', async () => {
    sessions = [session({ taskId: 'missing' })];
    const component = mount();
    await component.ngOnInit();

    expect(component.recentSessions()[0].taskName).toBe('Unknown');
  });

  it('maps heatmap cells to readable labels and levels', async () => {
    sessions = [session()];
    const component = mount();
    await component.ngOnInit();
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    const key = `${today.getFullYear()}-${month}-${day}`;
    const helpers = component as unknown as {
      levelFor(date: string): number;
      labelFor(date: string): string;
      twoDigit(value: number): string;
      sparkPoints(values: number[]): string;
    };

    expect(helpers.levelFor(key)).toBeGreaterThan(0);
    expect(helpers.labelFor(key)).toContain('focus');
    expect(helpers.labelFor('1999-01-01')).toBe('1999-01-01');
    expect(helpers.twoDigit(4)).toBe('04');
    expect(helpers.sparkPoints([])).toBe('');
    expect(helpers.sparkPoints([1, 2, 3])).toContain(' ');
  });

  it('shows the journal correlation only once both journalled and other days have data', async () => {
    const today = new Date();
    sessions = Array.from({ length: 6 }, (_, index) =>
      session({
        id: `s-${index}`,
        durationActual: 30 * 60,
        startedAt: new Date(
          today.getFullYear(),
          today.getMonth(),
          today.getDate() - index,
          10,
        ).toISOString(),
      }),
    );
    const component = mount();
    await component.ngOnInit();
    expect(component.journalCorrelation()).toBeNull();

    db.getJournalEntries.mockResolvedValue(
      [0, 1, 2].map((offset) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        return {
          id: `j-${offset}`,
          date: key,
          content: '<p>A meaningful reflection on the day.</p>',
          createdAt: date.toISOString(),
          updatedAt: date.toISOString(),
        };
      }),
    );
    await component.ngOnInit();
    expect(component.journalCorrelation()).not.toBeNull();
  });

  it('jumps to a section and respects the reduced-motion preference', () => {
    const component = mount();
    const target = document.createElement('div');
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    vi.spyOn(document, 'getElementById').mockReturnValue(target);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    );

    component.jumpTo('section-id');
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );
    component.jumpTo('section-id');
    expect(scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'start' });

    vi.spyOn(document, 'getElementById').mockReturnValue(null);
    expect(() => component.jumpTo('missing')).not.toThrow();
  });

  it('computes chart percentages, weekday labels and formatted durations', () => {
    const helpers = (component: AnalyticsComponent) =>
      component as unknown as {
        weekdayNames(): string[];
        totals(): unknown;
        flowPercent(value: number): number;
        journalPercent(words: number): number;
        minutes(seconds: number): string;
        formatTime(iso: string): string;
        dayLabel(iso: string): string;
      };
    sessions = [session({ durationActual: 3000 })];
    taskService.tasks.set([
      task({ status: 'todo', createdAt: new Date().toISOString() }),
      task({ id: 'task-2', status: 'done', completedAt: new Date().toISOString() }),
    ]);
    const mounted = mount();
    mounted.sessions.set(sessions);
    const access = helpers(mounted);

    expect(access.weekdayNames()).toHaveLength(7);
    expect(access.totals()).toEqual(mounted.report().totals);
    const flow = access.flowPercent(1);
    expect(Number.isFinite(flow)).toBe(true);
    expect(flow).toBeGreaterThanOrEqual(0);
    const journal = access.journalPercent(10);
    expect(Number.isFinite(journal)).toBe(true);
    expect(access.minutes(0)).toBeTruthy();
    expect(access.minutes(3600)).toContain('1');
    expect(access.minutes(5400)).toBeTruthy();
    expect(access.formatTime('not-a-date')).toBe('');
    expect(access.formatTime(new Date().toISOString())).toBeTruthy();
    expect(access.dayLabel('not-a-date')).toBe('');
    expect(access.dayLabel(new Date().toISOString())).toBeTruthy();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(access.dayLabel(yesterday.toISOString())).toBeTruthy();
    expect(access.dayLabel(new Date(2020, 0, 15, 12).toISOString())).toBeTruthy();
  });

  it('returns a null correlation for invalid session timestamps and handles empty data', () => {
    sessions = [session({ startedAt: 'not-a-date' })];
    const mounted = mount();
    mounted.sessions.set(sessions);
    expect(mounted.journalCorrelation()).toBeNull();
    expect(mounted.recentSessions()).toHaveLength(1);

    mounted.sessions.set([]);
    taskService.tasks.set([]);
    expect(mounted.report().totals.sessions).toBe(0);
    expect(mounted.report().totals.focusMinutes).toBe(0);
  });
});
