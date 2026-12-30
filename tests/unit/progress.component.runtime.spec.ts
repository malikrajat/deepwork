import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressComponent } from '../../src/app/pages/progress/progress.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { DailyBreakdownService } from '../../src/app/core/services/daily-breakdown.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { ProgressService } from '../../src/app/core/services/progress.service';
import { ProgressReminderService } from '../../src/app/core/services/progress-reminder.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';

type ProgressAccess = ProgressComponent & {
  formatDuration(minutes: number): string;
  formatDays(days: number | null): string;
  formatDay(key: string): string;
  bucketPercent(value: number, buckets: ReadonlyArray<{ cumulativeMinutes: number }>): number;
  miniPercent(
    value: number,
    periods: ReadonlyArray<{ plannedUnits: number; completedUnits: number }>,
  ): number;
  statusLabel(key: string): string;
  statusDescription(key: string): string;
  categoryLabel(category: string): string;
  disruptionKindLabel(kind: string): string;
  feedbackKindLabel(kind: string): string;
  feedbackTargetLabel(target: string): string;
  itemKindLabel(kind: string): string;
  changeKindLabel(kind: string): string;
  formatVarianceDays(days: number | null): string;
  loading(): boolean;
  notice(): string;
  patchSummary(patch: Record<string, unknown>): string;
  disruptionKind(): string;
  disruptionCapacity(): number;
  onDisruptionKindInput(event: Event): void;
  onDisruptionLabelInput(event: Event): void;
  onDisruptionStartInput(event: Event): void;
  onDisruptionEndInput(event: Event): void;
  onDisruptionCapacityInput(event: Event): void;
  onDisruptionNotesInput(event: Event): void;
  submitDisruption(event: Event): Promise<void>;
  removeDisruption(id: string): Promise<void>;
  applyProposal(proposal: unknown): Promise<void>;
  applyTaskDeadlineShifts(): Promise<void>;
  applyAllReschedules(): Promise<void>;
  applyPatch(patch: Record<string, unknown>, label: string): Promise<void>;
  onPrefNumber(key: string, event: Event): Promise<void>;
  onPrefText(key: string, event: Event): Promise<void>;
  onPrefSelect(key: string, event: Event): Promise<void>;
  onPrefToggle(key: string, event: Event): Promise<void>;
  onTipToggle(category: string, event: Event): Promise<void>;
  feedbackKind(): string;
  feedbackTarget(): string;
  feedbackRating(): number;
  feedbackMessage(): string;
  onFeedbackKindInput(event: Event): void;
  onFeedbackTargetInput(event: Event): void;
  onFeedbackRatingInput(event: Event): void;
  onFeedbackMessageInput(event: Event): void;
  submitFeedback(event: Event): Promise<void>;
  removeFeedback(id: string): Promise<void>;
  runCheckIn(): Promise<void>;
  clearHistory(): Promise<void>;
  refinementFor(id: string): unknown;
  isDue(trigger: unknown): boolean;
  jumpTo(id: string): void;
};

function valueEvent(value: string): Event {
  return { target: { value }, preventDefault: vi.fn() } as unknown as Event;
}

function checkedEvent(checked: boolean): Event & { target: { checked: boolean } } {
  return { target: { checked }, preventDefault: vi.fn() } as unknown as Event & {
    target: { checked: boolean };
  };
}

describe('ProgressComponent runtime behavior', () => {
  let db: Record<string, ReturnType<typeof vi.fn>>;
  let taskService: Record<string, unknown>;
  let goalService: Record<string, unknown>;
  let schedule: Record<string, unknown>;
  let progress: Record<string, unknown>;
  let reminder: { tick: ReturnType<typeof vi.fn> };
  let component: ProgressAccess;

  beforeEach(() => {
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getAllSessions: vi.fn().mockResolvedValue([]),
      getJournalEntries: vi.fn().mockResolvedValue([]),
      getHabits: vi.fn().mockResolvedValue([]),
    };
    taskService = {
      tasks: signal([]),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      updateTask: vi.fn().mockResolvedValue(undefined),
    };
    goalService = {
      goals: signal([]),
      loadGoals: vi.fn().mockResolvedValue(undefined),
      updateGoal: vi.fn().mockResolvedValue(undefined),
    };
    schedule = {
      load: vi.fn().mockResolvedValue(undefined),
      plannedFocusBlocks: () => [],
      selectedDate: signal('2026-12-27'),
      queue: signal([]),
      prefs: signal({ dayStart: 540, dayEnd: 1080 }),
      focusMinutes: signal(25),
      shortBreakMinutes: signal(5),
      longBreakMinutes: signal(15),
      pomodorosBeforeLongBreak: signal(4),
    };
    progress = {
      preferences: signal({
        focusBlockMinutes: 25,
        breakEveryMinutes: 50,
        preferredStartTime: '09:00',
        planningIntensity: 'balanced',
        energyPeak: 'morning',
        workEnvironment: 'quiet-room',
        batchShallowWork: true,
        reminderLeadDays: 3,
        checkInTime: '09:00',
        checkInCadence: 'daily',
        notifySessionStart: true,
        notifyMilestoneCheckIn: true,
        notifyDeadlineRisk: true,
        quietHoursEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
        tipCategories: ['time-boxing', 'environment'],
        workflowNotes: '',
      }),
      disruptions: signal([]),
      feedback: signal([]),
      appliedReschedules: signal([]),
      sentTriggerKeys: signal(new Set<string>()),
      checkInLog: signal([]),
      load: vi.fn().mockResolvedValue(undefined),
      updatePreferences: vi.fn().mockResolvedValue(undefined),
      addDisruption: vi.fn(),
      removeDisruption: vi.fn().mockResolvedValue(undefined),
      recordAppliedReschedule: vi.fn().mockResolvedValue(undefined),
      addFeedback: vi.fn(),
      removeFeedback: vi.fn().mockResolvedValue(undefined),
      clearTriggerHistory: vi.fn().mockResolvedValue(undefined),
    };
    reminder = { tick: vi.fn().mockResolvedValue([]) };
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
        { provide: GoalService, useValue: goalService },
        {
          provide: GoalPlanService,
          useValue: { load: vi.fn().mockResolvedValue(undefined), doneIds: signal(new Set()) },
        },
        {
          provide: DailyBreakdownService,
          useValue: { load: vi.fn().mockResolvedValue(undefined), records: signal({}) },
        },
        { provide: ScheduleService, useValue: schedule },
        { provide: ProgressService, useValue: progress },
        {
          provide: ProgressReminderService,
          useValue: reminder,
        },
        { provide: I18nService, useValue: i18n },
      ],
    });
    component = TestBed.runInInjectionContext(
      () => new ProgressComponent(),
    ) as unknown as ProgressAccess;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('formats durations, signed days and day keys', () => {
    expect(component.formatDuration(0)).toBeTruthy();
    expect(component.formatDuration(90)).toBeTruthy();
    expect(component.formatDays(null)).toBeTruthy();
    expect(component.formatDays(2)).toContain('2');
    expect(component.formatDays(-3)).toContain('3');
    expect(component.formatDay('2026-12-27')).toBeTruthy();
  });

  it('scales chart bar percentages with readable minimums', () => {
    expect(component.bucketPercent(0, [{ cumulativeMinutes: 100 }])).toBe(2);
    expect(component.bucketPercent(50, [{ cumulativeMinutes: 100 }])).toBe(50);
    expect(component.bucketPercent(1, [{ cumulativeMinutes: 100 }])).toBe(4);

    expect(component.miniPercent(0, [{ plannedUnits: 10, completedUnits: 5 }])).toBe(0);
    expect(component.miniPercent(5, [{ plannedUnits: 10, completedUnits: 5 }])).toBe(50);
    expect(component.miniPercent(1, [{ plannedUnits: 10, completedUnits: 5 }])).toBe(10);
  });

  it('localizes status, category and change labels', () => {
    for (const label of [
      component.statusLabel('on-track'),
      component.categoryLabel('focus'),
      component.disruptionKindLabel('sickness'),
      component.feedbackKindLabel('adjust'),
      component.feedbackTargetLabel('schedule'),
      component.changeKindLabel('move'),
      component.formatVarianceDays(null),
      component.formatVarianceDays(4),
      component.formatVarianceDays(-2),
    ]) {
      expect(label).toBeTruthy();
    }
    expect(component.itemKindLabel('action-block')).toBeTruthy();
    expect(component.itemKindLabel('unknown-kind')).toBeTruthy();
  });

  it('loads its inputs on init and leaves loading state', async () => {
    await component.ngOnInit();

    expect(db['init']).toHaveBeenCalledTimes(1);
    expect(db['getAllSessions']).toHaveBeenCalledTimes(1);
    expect(taskService['loadTasks'] as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1);
    expect(component.loading()).toBe(false);
  });

  it('summarises every preference patch field and falls back when empty', () => {
    expect(component.patchSummary({})).toBeTruthy();
    const summary = component.patchSummary({
      focusBlockMinutes: 45,
      breakEveryMinutes: 50,
      energyPeak: 'morning',
      planningIntensity: 'balanced',
      preferredStartTime: '09:00',
      checkInTime: '10:00',
      checkInCadence: 'daily',
      reminderLeadDays: 3,
      notifySessionStart: true,
      notifyMilestoneCheckIn: false,
      notifyDeadlineRisk: true,
      batchShallowWork: false,
      tipCategories: ['time-boxing', 'energy'],
      workflowNotes: 'notes',
    });
    expect(summary).toContain('45');
    expect(summary).toContain('·');
  });

  it('validates and saves disruption windows and clears the form', async () => {
    component.onDisruptionKindInput(valueEvent('travel'));
    expect(component.disruptionKind()).toBe('travel');
    expect(component.disruptionCapacity()).toBe(25);

    component.onDisruptionCapacityInput(valueEvent('250'));
    expect(component.disruptionCapacity()).toBe(100);
    component.onDisruptionCapacityInput(valueEvent('-5'));
    expect(component.disruptionCapacity()).toBe(0);
    component.onDisruptionCapacityInput(valueEvent('not-a-number'));
    expect(component.disruptionCapacity()).toBe(0);
    component.onDisruptionCapacityInput(valueEvent('50'));

    component.onDisruptionLabelInput(valueEvent('Trip'));
    component.onDisruptionStartInput(valueEvent('not-a-date'));
    component.onDisruptionEndInput(valueEvent('2026-12-31'));
    component.onDisruptionNotesInput(valueEvent('Away'));
    await component.submitDisruption(valueEvent('submit'));
    expect(progress['addDisruption']).not.toHaveBeenCalled();
    expect(component.notice()).toBeTruthy();

    component.onDisruptionStartInput(valueEvent('2026-12-28'));
    (progress['addDisruption'] as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 'd1',
      kind: 'travel',
      label: 'Trip',
      startDate: '2026-12-28',
      endDate: '2026-12-31',
      capacityPercent: 50,
      notes: 'Away',
      createdAt: '2026-12-27T00:00:00.000Z',
    });
    await component.submitDisruption(valueEvent('submit'));
    expect(progress['addDisruption']).toHaveBeenCalledWith({
      kind: 'travel',
      label: 'Trip',
      startDate: '2026-12-28',
      endDate: '2026-12-31',
      capacityPercent: 50,
      notes: 'Away',
    });
    expect(component.notice()).toContain('Trip');

    (progress['addDisruption'] as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    await component.submitDisruption(valueEvent('submit'));
    expect(component.notice()).toBeTruthy();

    await component.removeDisruption('d1');
    expect(progress['removeDisruption']).toHaveBeenCalledWith('d1');
  });

  it('applies proposals and deadline shifts, and ignores missing targets', async () => {
    const proposal = {
      id: 'p1',
      goalId: 'g1',
      goalName: 'Goal one',
      generatedFor: '2026-12-27',
      disruptionIds: ['d1'],
      reasons: [],
      slipDays: 2,
      slipped: true,
      originalStartDate: '2026-12-20',
      originalEndDate: '2026-12-30',
      newEndDate: '2027-01-01',
      milestoneShifts: [],
      changes: [],
      affectedItemCount: 0,
      displacedSessions: 0,
      preservedDoneCount: 0,
      projectedEndDate: null,
      summary: 'Shifted',
    };
    await component.applyProposal(proposal);
    expect(goalService['updateGoal']).not.toHaveBeenCalled();
    expect(component.notice()).toBeTruthy();

    (goalService['goals'] as ReturnType<typeof signal>).set([
      {
        id: 'g1',
        name: 'Goal one',
        why: '',
        domain: 'professional',
        startDate: '2026-12-20',
        endDate: '2026-12-30',
        frequency: { cadence: 'daily', interval: 1, days: [], sessionsPerWeek: 5, note: '' },
        breakdownMethod: 'milestones',
        breakdownNote: '',
        milestones: [],
        parentId: null,
        linkedTaskIds: [],
        focusAlignment: 80,
        origin: 'manual',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        completedAt: null,
      },
    ]);
    await component.applyProposal(proposal);
    expect(goalService['updateGoal']).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'g1', endDate: '2027-01-01' }),
    );
    expect(progress['recordAppliedReschedule']).toHaveBeenCalled();

    await component.applyTaskDeadlineShifts();
    expect(progress['recordAppliedReschedule']).toHaveBeenCalledTimes(1);

    (taskService['tasks'] as ReturnType<typeof signal>).set([
      {
        id: 't1',
        title: 'Overdue task',
        description: '',
        priority: 3,
        status: 'todo',
        quadrant: null,
        deadline: '2000-01-01',
        tags: [],
        recurrence: null,
        todayOrder: null,
        todayOrderDate: null,
        createdAt: '2000-01-01T00:00:00.000Z',
        completedAt: null,
      },
    ]);
    await component.applyTaskDeadlineShifts();
    expect(taskService['updateTask']).toHaveBeenCalledWith(
      expect.objectContaining({ id: 't1', deadline: expect.any(String) }),
    );
    await component.applyAllReschedules();
    expect(progress['recordAppliedReschedule']).toHaveBeenCalledTimes(3);
    expect(component.notice()).toBeTruthy();
  });

  it('saves preference changes from numbers, text, selects and toggles', async () => {
    await component.applyPatch({}, 'Empty');
    expect(progress['updatePreferences']).not.toHaveBeenCalled();
    await component.applyPatch({ focusBlockMinutes: 45 }, 'Focus');
    expect(progress['updatePreferences']).toHaveBeenCalledWith({ focusBlockMinutes: 45 });

    (progress['updatePreferences'] as ReturnType<typeof vi.fn>).mockClear();
    await component.onPrefNumber('focusBlockMinutes', valueEvent('nonsense'));
    expect(progress['updatePreferences']).not.toHaveBeenCalled();
    await component.onPrefNumber('focusBlockMinutes', valueEvent('45'));
    expect(progress['updatePreferences']).toHaveBeenCalledWith({ focusBlockMinutes: 45 });

    await component.onPrefText('preferredStartTime', valueEvent('9:00'));
    expect(progress['updatePreferences']).toHaveBeenCalledTimes(1);
    await component.onPrefText('preferredStartTime', valueEvent('09:30'));
    expect(progress['updatePreferences']).toHaveBeenLastCalledWith({ preferredStartTime: '09:30' });
    await component.onPrefText('workflowNotes', valueEvent('Deep work blocks'));
    expect(progress['updatePreferences']).toHaveBeenLastCalledWith({
      workflowNotes: 'Deep work blocks',
    });

    await component.onPrefSelect('energyPeak', valueEvent('evening'));
    expect(progress['updatePreferences']).toHaveBeenLastCalledWith({ energyPeak: 'evening' });
    await component.onPrefToggle('notifySessionStart', checkedEvent(false));
    expect(progress['updatePreferences']).toHaveBeenLastCalledWith({ notifySessionStart: false });

    (progress['updatePreferences'] as ReturnType<typeof vi.fn>).mockClear();
    await component.onTipToggle('energy', checkedEvent(true));
    expect(progress['updatePreferences']).toHaveBeenCalledWith({
      tipCategories: ['time-boxing', 'environment', 'energy'],
    });
    const removeEvent = checkedEvent(false);
    await component.onTipToggle('environment', removeEvent);
    expect(progress['updatePreferences']).toHaveBeenLastCalledWith({
      tipCategories: ['time-boxing'],
    });
    (progress['updatePreferences'] as ReturnType<typeof vi.fn>).mockClear();
    (progress['preferences'] as ReturnType<typeof signal>).set({
      ...(progress['preferences'] as () => Record<string, unknown>)(),
      tipCategories: ['time-boxing'],
    });
    const lastTip = checkedEvent(false);
    await component.onTipToggle('time-boxing', lastTip);
    expect(lastTip.target.checked).toBe(true);
    expect(progress['updatePreferences']).not.toHaveBeenCalled();
  });

  it('captures and removes feedback with validation and clamped ratings', async () => {
    component.onFeedbackKindInput(valueEvent('blocker'));
    component.onFeedbackTargetInput(valueEvent('routine'));
    component.onFeedbackRatingInput(valueEvent('9'));
    component.onFeedbackRatingInput(valueEvent('0'));
    component.onFeedbackRatingInput(valueEvent('3'));
    expect(component.feedbackRating()).toBe(3);
    component.onFeedbackRatingInput(valueEvent('abc'));
    expect(component.feedbackRating()).toBe(3);
    expect(component.feedbackKind()).toBe('blocker');
    expect(component.feedbackTarget()).toBe('routine');

    const emptyEvent = valueEvent('submit');
    await component.submitFeedback(emptyEvent);
    expect(emptyEvent.preventDefault).toHaveBeenCalled();
    expect(progress['addFeedback']).not.toHaveBeenCalled();

    component.onFeedbackMessageInput(valueEvent('  Too many meetings  '));
    expect(component.feedbackMessage()).toBe('  Too many meetings  ');
    (progress['addFeedback'] as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    await component.submitFeedback(valueEvent('submit'));
    expect(component.notice()).toBeTruthy();

    (progress['addFeedback'] as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 'f1',
      createdAt: '2026-12-27T00:00:00.000Z',
      kind: 'blocker',
      target: 'routine',
      rating: 3,
      message: 'Too many meetings',
    });
    await component.submitFeedback(valueEvent('submit'));
    expect(progress['addFeedback']).toHaveBeenLastCalledWith({
      kind: 'blocker',
      target: 'routine',
      rating: 3,
      message: 'Too many meetings',
    });
    expect(component.feedbackMessage()).toBe('');

    await component.removeFeedback('f1');
    expect(progress['removeFeedback']).toHaveBeenCalledWith('f1');
  });

  it('runs check-ins, clears trigger history, jumps to sections and looks up refinements', async () => {
    (reminder.tick as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { title: 'Morning check-in' },
    ]);
    await component.runCheckIn();
    expect(reminder.tick).toHaveBeenCalledTimes(1);
    expect(component.notice()).toContain('Morning check-in');

    (reminder.tick as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    await component.runCheckIn();
    expect(component.notice()).toBeTruthy();

    await component.clearHistory();
    expect(progress['clearTriggerHistory']).toHaveBeenCalledTimes(1);

    const section = document.createElement('div');
    section.id = 'progress-macro';
    const scrollIntoView = vi.fn();
    section.scrollIntoView = scrollIntoView;
    document.body.appendChild(section);
    component.jumpTo('progress-macro');
    component.jumpTo('missing-section');
    expect(scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'start', behavior: expect.any(String) }),
    );
    section.remove();

    expect(component.refinementFor('missing')).toBeNull();
    expect(component.statusDescription('on-track')).toBeTruthy();
    expect(typeof component.isDue({} as never)).toBe('boolean');
  });
});
