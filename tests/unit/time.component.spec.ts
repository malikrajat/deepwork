import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TimeComponent } from '../../src/app/pages/time/time.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import type { PomodoroSession } from '../../src/app/core/models/session.model';
import type { Task } from '../../src/app/core/models/task.model';
import type { TimeBucket, TimeCadence } from '../../src/app/core/models/time-report.model';

type TimeAccess = {
  sessions: ReturnType<typeof signal<PomodoroSession[]>>;
  period: ReturnType<typeof signal<'today' | 'week' | 'month' | 'year' | 'all' | 'custom'>>;
  searchQuery: ReturnType<typeof signal<string>>;
  selectedKey: ReturnType<typeof signal<string | null>>;
  ngOnInit(): Promise<void>;
  customFrom: ReturnType<typeof signal<string>>;
  customTo: ReturnType<typeof signal<string>>;
  maxDate: string;
  report: () => {
    totals: { seconds: number };
    groups: Array<{ key: string; title: string; cadence: TimeCadence; buckets: TimeBucket[] }>;
  };
  totals: () => { seconds: number };
  periodOptions: () => Array<{ key: string; label: string }>;
  currentPeriod: () => {
    label: string;
    shortLabel: string;
    bucketHeader: string;
    bucketHeaderLower: string;
    description: string;
  };
  insights: () => string[];
  groups: () => Array<{ key: string; title: string; cadenceLabel: string }>;
  selectedGroup: () => { key: string } | null;
  filteredGroups: () => Array<{ key: string; title: string }>;
  allocation: () => { parts: Array<{ title: string; percent: number }>; rest: number };
  periodRange: () => string;
  duration: (seconds: number) => string;
  dayLabel: (value: string) => string;
  timeLabel: (value: string) => string;
  setPeriod(period: 'today' | 'week' | 'month' | 'year' | 'all' | 'custom'): void;
  onCustomFrom(event: Event): void;
  onCustomTo(event: Event): void;
  openGroup(key: string): void;
  closeDetail(): void;
  onEscape(event: Event): void;
  onSearchInput(event: Event): void;
  clearSearch(): void;
  percent(value: number): number;
  toneOf(group: { cadence: TimeCadence }): string;
  chartLabel(group: { title: string; buckets: TimeBucket[] }): string;
  allocationLabel(): string;
};

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title: 'Alpha project',
    description: '',
    priority: 2,
    status: 'in-progress',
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
    taskId: null,
    type: 'work',
    durationPlanned: 1500,
    durationActual: 1500,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    interrupted: false,
    ...overrides,
  };
}

describe('TimeComponent behavior', () => {
  let sessions: PomodoroSession[];
  let tasks: ReturnType<typeof signal<Task[]>>;
  let db: {
    init: ReturnType<typeof vi.fn>;
    getAllSessions: ReturnType<typeof vi.fn>;
  };
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
  };

  function mount(): TimeAccess {
    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: db },
        { provide: TaskService, useValue: taskService },
      ],
    });
    return TestBed.runInInjectionContext(() => new TimeComponent()) as unknown as TimeAccess;
  }

  beforeEach(() => {
    sessions = [];
    tasks = signal<Task[]>([]);
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getAllSessions: vi.fn(async () => sessions),
    };
    taskService = {
      tasks,
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('loads sessions and groups tracked time by work title', async () => {
    const alpha = task({ title: 'Alpha project' });
    const beta = task({ title: 'Beta project' });
    tasks.set([alpha, beta]);
    sessions = [
      session({ taskId: alpha.id, durationActual: 3600 }),
      session({ taskId: beta.id, durationActual: 1800 }),
      session({ taskId: null, durationActual: 600 }),
      session({ taskId: alpha.id, type: 'short-break', durationActual: 300 }),
    ];
    const component = mount();

    await component.ngOnInit();

    expect(db.init).toHaveBeenCalledTimes(1);
    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    expect(taskService.runDailyUpkeep).toHaveBeenCalledTimes(1);
    expect(component.sessions()).toHaveLength(4);
    expect(component.totals().seconds).toBe(6000);
    expect(component.groups().map((group) => group.title)).toEqual([
      'Alpha project',
      'Beta project',
      'Untasked focus',
    ]);
    expect(component.periodRange()).not.toBe('');
  });

  it('changes period windows, resets the open detail and clamps custom dates', () => {
    tasks.set([task({ title: 'Alpha project' })]);
    sessions = [session({ taskId: tasks()[0].id, durationActual: 3600 })];
    const component = mount();
    component.sessions.set(sessions);

    component.openGroup('alpha-project');
    component.setPeriod('week');
    expect(component.period()).toBe('week');
    expect(component.selectedKey()).toBeNull();

    const before = component.report().totals.seconds;
    component.setPeriod('today');
    expect(component.report().totals.seconds).toBe(before);
    expect(component.periodRange()).not.toBe('');

    const event = (value: string) => ({ target: { value } }) as unknown as Event;
    component.onCustomFrom(event('not-a-day'));
    expect(component.period()).toBe('today');

    component.onCustomFrom(event('1999-01-01'));
    expect(component.period()).toBe('custom');
    expect(component.customFrom()).toBe('1999-01-01');

    component.onCustomTo(event('2999-01-01'));
    expect(component.customTo()).toBe(component.maxDate);

    component.onCustomFrom(event('2999-01-01'));
    expect(component.customFrom()).toBe(component.maxDate);
  });

  it('filters grouped work by title and reports allocation from the current groups', () => {
    const alpha = task({ title: 'Alpha project' });
    const beta = task({ title: 'Beta project' });
    tasks.set([alpha, beta]);
    sessions = [
      session({ taskId: alpha.id, durationActual: 3600, startedAt: new Date().toISOString() }),
      session({ taskId: beta.id, durationActual: 1800, startedAt: new Date().toISOString() }),
    ];
    const component = mount();
    component.sessions.set(sessions);
    component.period.set('all');

    component.onSearchInput({ target: { value: 'beta' } } as unknown as Event);
    expect(component.filteredGroups().map((group) => group.title)).toEqual(['Beta project']);
    expect(component.searchQuery()).toBe('beta');

    component.clearSearch();
    expect(component.filteredGroups()).toHaveLength(2);

    const allocation = component.allocation();
    expect(allocation.parts[0].title).toBe('Alpha project');
    expect(allocation.parts[0].percent).toBeGreaterThan(50);
    expect(component.allocationLabel()).toContain('Alpha project');
  });

  it('opens and closes the detail sheet and handles Escape only while it is open', () => {
    const component = mount();
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as Event;

    component.onEscape(event);
    expect(event.preventDefault).not.toHaveBeenCalled();

    component.openGroup('group-key');
    expect(component.selectedGroup()?.key ?? null).toBeNull();

    component.onEscape(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(component.selectedKey()).toBeNull();

    component.openGroup('group-key');
    component.closeDetail();
    expect(component.selectedKey()).toBeNull();
  });

  it('follows the active locale for periods, labels, durations and insights', () => {
    const component = mount();
    const i18n = TestBed.inject(I18nService);
    const alpha = task({ title: 'Alpha project' });
    tasks.set([alpha]);
    const dayOffset = (offset: number): string => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return date.toISOString();
    };
    sessions = [
      session({ taskId: alpha.id, durationActual: 3600, startedAt: dayOffset(-2) }),
      session({ taskId: alpha.id, durationActual: 3600, startedAt: dayOffset(-1) }),
      session({ taskId: alpha.id, durationActual: 3600, startedAt: dayOffset(0) }),
    ];
    component.sessions.set(sessions);
    component.period.set('month');

    i18n.preference.set('de-DE');
    expect(component.periodOptions().find((option) => option.key === 'month')?.label).toBe(
      'Dieser Monat',
    );
    expect(component.dayLabel('2026-10-05')).toContain('Okt');
    expect(component.duration(3900)).toBe('1 Std. 5 Min.');
    expect(component.currentPeriod().bucketHeader).toBe('Woche');
    expect(component.groups()[0].cadenceLabel).toBe('Wiederholt sich täglich');
    expect(component.insights().join(' ')).toContain('Der Großteil dieses Zeitraums');
  });

  it('formats durations, labels and tone classes for the chart legend', () => {
    const component = mount();
    const buckets = [{ label: 'Today', seconds: 5400 }] as TimeBucket[];

    expect(component.percent(0.256)).toBe(26);
    expect(component.duration(0)).toBe('0m');
    expect(component.duration(30)).toBe('<1m');
    expect(component.duration(3600)).toBe('1h');
    expect(component.duration(3900)).toBe('1h 5m');
    expect(component.dayLabel('2026-09-19')).toBe('19 Sep 2026');
    expect(component.dayLabel('nonsense')).toBe('');
    expect(component.timeLabel('2026-09-19T10:05:00')).not.toBe('');
    expect(component.timeLabel('nonsense')).toBe('');
    expect(component.toneOf({ cadence: 'one-off' })).toBe('one-off');
    expect(component.toneOf({ cadence: 'multi-day' })).toBe('multi-day');
    expect(component.toneOf({ cadence: 'untasked' })).toBe('untasked');
    expect(component.toneOf({ cadence: 'daily' })).toBe('repeating');
    expect(component.chartLabel({ title: 'Alpha project', buckets })).toContain(
      'Alpha project: 1h 30m',
    );
    expect(component.allocationLabel()).toBe('No focus time in this period');
  });
});
