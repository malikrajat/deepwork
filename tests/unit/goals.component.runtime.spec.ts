import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsComponent } from '../../src/app/pages/goals/goals.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { ConfirmDialogService } from '../../src/app/core/services/confirm-dialog.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';
import { buildSampleLog } from '../../src/app/core/utils/goal-extraction.util';
import type {
  Goal,
  GoalCadence,
  GoalDomain,
  GoalFrequency,
} from '../../src/app/core/models/goal.model';
import type { Task } from '../../src/app/core/models/task.model';

type GoalsAccess = GoalsComponent & {
  statusLabel(key: string): string;
  statusDescription(key: string): string;
  domainLabel(domain: GoalDomain): string;
  breakdownLabel(method: string): string;
  breakdownHint(method: string): string;
  cadenceLabel(cadence: GoalCadence): string;
  weekdayShort(day: number): string;
  weekdayLong(day: number): string;
  frequencyLabel(frequency: GoalFrequency): string;
  openCreateGoal(): void;
  openEditGoal(goal: Goal): void;
  cancelForm(): void;
  onTextInput(field: string, event: Event): void;
  onDateInput(field: string, event: Event): void;
  onDomainChange(event: Event): void;
  onBreakdownChange(event: Event): void;
  onCadenceChange(event: Event): void;
  onIntervalInput(event: Event): void;
  onParentChange(event: Event): void;
  toggleWeekday(day: number): void;
  toggleLinkedTask(taskId: string, event: Event): void;
  saveForm(event: Event): Promise<void>;
  form(): Record<string, unknown> & { days: number[]; linkedTaskIds: string[] };
  formError(): string;
  formOpen(): boolean;
  editingId(): string | null;
  notice(): string;
  intervalSuffix(): string;
  cadenceNotePlaceholder(): string;
  onPastedInput(event: Event): void;
  onIncludeRecords(event: Event): void;
  runExtraction(announce?: boolean): void;
  clearExtraction(): void;
  extraction(): { candidates: Goal[] } | null;
  extractionStale(): boolean;
  pastedText(): string;
  includeRecords(): boolean;
  untrackedCandidates(): Array<{ goal: Goal }>;
  isTracked(id: string): boolean;
  trackCandidate(goal: Goal): Promise<void>;
  trackAll(): Promise<void>;
  toggleMilestone(goalId: string, milestoneId: string): Promise<void>;
  setCompleted(goal: Goal, complete: boolean): Promise<void>;
  deleteGoal(goal: Goal): Promise<void>;
  priorityRank(goalId: string): number | null;
  doneMilestones(goal: Goal): number;
  issueSummary(view: unknown): string;
  linkedTaskNames(view: unknown): string;
  activeCount(): number;
  attentionCount(): number;
  headerAlignment(): number;
  parentOptions(): Goal[];
  linkedTaskList(): Task[];
};

function selectEvent(value: string): Event {
  return { target: { value } } as unknown as Event;
}

function checkboxEvent(checked: boolean): Event {
  return { target: { checked } } as unknown as Event;
}

function submitEvent(): Event & { preventDefault: ReturnType<typeof vi.fn> } {
  return { preventDefault: vi.fn() } as unknown as Event & {
    preventDefault: ReturnType<typeof vi.fn>;
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'A task',
    description: '',
    priority: 3,
    status: 'todo',
    quadrant: null,
    deadline: null,
    tags: [],
    recurrence: null,
    todayOrder: null,
    todayOrderDate: null,
    createdAt: '2026-12-27T00:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function inputEvent(value: string): Event {
  const event = new Event('input');
  Object.defineProperty(event, 'target', { value: { value } });
  return event;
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

describe('GoalsComponent runtime behavior', () => {
  let db: Record<string, ReturnType<typeof vi.fn>>;
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
  };
  let planService: {
    load: ReturnType<typeof vi.fn>;
    doneIds: ReturnType<typeof signal<Set<string>>>;
    setExtractedCandidates: ReturnType<typeof vi.fn>;
  };
  let confirmDialog: { confirm: ReturnType<typeof vi.fn> };
  let goalService: {
    goals: ReturnType<typeof signal<Goal[]>>;
    loadGoals: ReturnType<typeof vi.fn>;
    createGoal: ReturnType<typeof vi.fn>;
    updateGoal: ReturnType<typeof vi.fn>;
    toggleMilestone: ReturnType<typeof vi.fn>;
    setCompleted: ReturnType<typeof vi.fn>;
    deleteGoal: ReturnType<typeof vi.fn>;
  };
  let component: GoalsAccess;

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
      updateGoal: vi.fn().mockResolvedValue(undefined),
      toggleMilestone: vi.fn().mockResolvedValue(undefined),
      setCompleted: vi.fn().mockResolvedValue(undefined),
      deleteGoal: vi.fn().mockResolvedValue(undefined),
    };
    taskService = {
      tasks: signal<Task[]>([]),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
    };
    planService = {
      load: vi.fn().mockResolvedValue(undefined),
      doneIds: signal(new Set<string>()),
      setExtractedCandidates: vi.fn(),
    };
    confirmDialog = { confirm: vi.fn().mockResolvedValue(true) };
    const scheduleService = {
      load: vi.fn().mockResolvedValue(undefined),
      plannedFocusBlocks: () => [],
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
        { provide: GoalPlanService, useValue: planService },
        { provide: ConfirmDialogService, useValue: confirmDialog },
        { provide: I18nService, useValue: i18n },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => null } } },
        },
      ],
    });
    component = TestBed.runInInjectionContext(() => new GoalsComponent()) as unknown as GoalsAccess;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('produces localized labels for domains, breakdown methods and cadences', () => {
    expect(component.statusLabel('active')).toBeTruthy();
    expect(component.statusDescription('active')).toBeTruthy();
    expect(component.domainLabel('professional')).toBeTruthy();
    expect(component.domainLabel('personal')).toBeTruthy();
    expect(component.breakdownLabel('weekly-sprints')).toBeTruthy();
    expect(component.breakdownHint('weekly-sprints')).toBeTruthy();
    expect(component.cadenceLabel('weekly')).toBeTruthy();
    expect(component.weekdayShort(1)).toBeTruthy();
    expect(component.weekdayLong(1)).toBeTruthy();
  });

  it('describes daily, weekly and custom frequencies including notes', () => {
    expect(
      component.frequencyLabel({
        cadence: 'daily',
        interval: 1,
        days: [],
        sessionsPerWeek: 0,
        note: '',
      }),
    ).toBeTruthy();
    const everyTwoDays = component.frequencyLabel({
      cadence: 'daily',
      interval: 2,
      days: [],
      sessionsPerWeek: 0,
      note: '',
    });
    expect(everyTwoDays).toContain('2');
    const weekly = component.frequencyLabel({
      cadence: 'weekly',
      interval: 1,
      days: [1, 3],
      sessionsPerWeek: 2,
      note: '',
    });
    expect(weekly).toBeTruthy();
    const custom = component.frequencyLabel({
      cadence: 'custom',
      interval: 1,
      days: [],
      sessionsPerWeek: 3,
      note: 'Evenings only',
    });
    expect(custom).toContain('Evenings only');
    expect(
      component.frequencyLabel({
        cadence: 'weekly',
        interval: 2,
        days: [],
        sessionsPerWeek: 0,
        note: '',
      }),
    ).toContain('2');
    expect(
      component.frequencyLabel({
        cadence: 'custom',
        interval: 1,
        days: [2],
        sessionsPerWeek: 0,
        note: '',
      }),
    ).toBeTruthy();
  });

  it('opens and cancels the create/edit form and updates its fields', () => {
    component.openCreateGoal();
    expect((component as unknown as { formOpen(): boolean }).formOpen()).toBe(true);
    expect((component as unknown as { editingId(): string | null }).editingId()).toBeNull();

    component.onTextInput('name', inputEvent('Ship v5'));
    expect((component as unknown as { form(): { name: string } }).form().name).toBe('Ship v5');
    component.onDateInput('endDate', inputEvent('2027-02-01'));
    expect((component as unknown as { form(): { endDate: string } }).form().endDate).toBe(
      '2027-02-01',
    );
    const domainEvent = new Event('change');
    Object.defineProperty(domainEvent, 'target', { value: { value: 'personal' } });
    component.onDomainChange(domainEvent);
    expect((component as unknown as { form(): { domain: string } }).form().domain).toBe('personal');

    const existing = goal();
    component.openEditGoal(existing);
    expect((component as unknown as { editingId(): string | null }).editingId()).toBe('goal-1');
    expect((component as unknown as { form(): { name: string } }).form().name).toBe('Launch');

    component.cancelForm();
    expect((component as unknown as { formOpen(): boolean }).formOpen()).toBe(false);
  });

  it('loads existing goals and local records during init', async () => {
    goalService.goals.set([goal({ id: 'saved', name: 'Saved goal' })]);
    db['getJournalEntries'].mockResolvedValue([{ date: '2026-12-27', content: 'A good day' }]);

    await component.ngOnInit();

    expect(db['init']).toHaveBeenCalledTimes(1);
    expect(goalService.loadGoals).toHaveBeenCalledTimes(1);
    expect((component as unknown as { goals(): Goal[] }).goals().map((g) => g.id)).toEqual([
      'saved',
    ]);
    expect((component as unknown as { journal(): unknown[] }).journal()).toHaveLength(1);
    expect(
      (component as unknown as { localRecordCount(): number }).localRecordCount(),
    ).toBeGreaterThan(0);
    expect(component.extraction()).toBeNull();
    expect(component.untrackedCandidates()).toEqual([]);
    expect(planService.setExtractedCandidates).toHaveBeenCalledWith([]);
  });

  it('updates every form field and derived cadence labels', () => {
    component.openCreateGoal();
    expect(component.form().days).toEqual([]);
    component.onBreakdownChange(selectEvent('milestones'));
    expect(component.form().breakdownMethod).toBe('milestones');
    component.onCadenceChange(selectEvent('daily'));
    component.onIntervalInput(inputEvent('0'));
    expect(component.form().interval).toBe(1);
    expect(component.intervalSuffix()).toBeTruthy();
    component.onIntervalInput(inputEvent('99'));
    expect(component.form().interval).toBe(52);
    component.onIntervalInput(inputEvent('nonsense'));
    expect(component.form().interval).toBe(1);
    component.onCadenceChange(selectEvent('weekly'));
    expect(component.intervalSuffix()).toBeTruthy();
    component.onCadenceChange(selectEvent('custom'));
    expect(component.intervalSuffix()).toBeTruthy();
    expect(component.cadenceNotePlaceholder()).toBeTruthy();

    component.onParentChange(selectEvent('goal-1'));
    expect(component.form().parentId).toBe('goal-1');
    component.onParentChange(selectEvent(''));
    expect(component.form().parentId).toBeNull();

    component.toggleWeekday(1);
    expect(component.form().days).toContain(1);
    component.toggleWeekday(1);
    expect(component.form().days).not.toContain(1);

    component.toggleLinkedTask('t1', checkboxEvent(true));
    component.toggleLinkedTask('t1', checkboxEvent(true));
    expect(component.form().linkedTaskIds).toEqual(['t1']);
    component.toggleLinkedTask('t2', checkboxEvent(true));
    component.toggleLinkedTask('t1', checkboxEvent(false));
    expect(component.form().linkedTaskIds).toEqual(['t2']);
  });

  it('validates and saves new and edited goals with linked tasks', async () => {
    taskService.tasks.set([makeTask({ id: 't1', title: 'Linked task' })]);
    component.openCreateGoal();
    const empty = submitEvent();
    await component.saveForm(empty);
    expect(empty.preventDefault).toHaveBeenCalled();
    expect(component.formError()).toBeTruthy();
    expect(goalService.createGoal).not.toHaveBeenCalled();

    component.onTextInput('name', inputEvent('Ship v6'));
    component.onDateInput('startDate', inputEvent('bad-date'));
    await component.saveForm(submitEvent());
    expect(component.formError()).toBeTruthy();
    expect(component.formError()).toBe(component.formError());

    component.onDateInput('startDate', inputEvent('2026-12-27'));
    component.onDateInput('endDate', inputEvent('2026-12-20'));
    await component.saveForm(submitEvent());
    expect(goalService.createGoal).not.toHaveBeenCalled();

    component.onDateInput('endDate', inputEvent('2027-02-01'));
    component.onTextInput('why', inputEvent('  Why it matters  '));
    component.onTextInput(
      'stepsText',
      inputEvent('  Draft the plan  \n\nReview it\nDraft the plan'),
    );
    component.onBreakdownChange(selectEvent('milestones'));
    component.onCadenceChange(selectEvent('weekly'));
    component.onIntervalInput(inputEvent('2'));
    component.toggleLinkedTask('t1', checkboxEvent(true));
    await component.saveForm(submitEvent());
    expect(goalService.createGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ship v6',
        why: 'Why it matters',
        startDate: '2026-12-27',
        endDate: '2027-02-01',
        breakdownMethod: 'milestones',
        linkedTaskIds: ['t1'],
        frequency: expect.objectContaining({ cadence: 'weekly', interval: 2, days: [] }),
        milestones: expect.arrayContaining([
          expect.objectContaining({ title: 'Draft the plan' }),
          expect.objectContaining({ title: 'Review it' }),
        ]),
      }),
    );
    expect(goalService.createGoal.mock.calls[0][0].focusAlignment).toBeGreaterThanOrEqual(0);
    expect(goalService.createGoal.mock.calls[0][0].milestones).toHaveLength(2);
    expect(component.formOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();

    const existing = goal({
      id: 'goal-1',
      name: 'Launch',
      breakdownNote: 'Existing note',
      milestones: [{ id: 'm1', title: 'One', targetDate: '2027-01-01', done: true }],
    });
    goalService.goals.set([existing]);
    component.openEditGoal(existing);
    expect(component.parentOptions().map((item) => item.id)).not.toContain(existing.id);
    component.onTextInput('name', inputEvent('Launch v2'));
    component.onBreakdownChange(selectEvent(existing.breakdownMethod));
    component.onCadenceChange(selectEvent('custom'));
    component.onTextInput('customNote', inputEvent('Evenings'));
    await component.saveForm(submitEvent());
    expect(goalService.updateGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'goal-1',
        name: 'Launch v2',
        breakdownNote: 'Existing note',
        frequency: expect.objectContaining({ cadence: 'custom', days: [], note: 'Evenings' }),
      }),
    );
    expect(component.doneMilestones(existing)).toBe(1);
    expect(component.editingId()).toBeNull();
    expect(component.cancelForm()).toBeUndefined();
  });

  it('runs extraction from pasted logs and local records and tracks candidates', async () => {
    component.onIncludeRecords(checkboxEvent(false));
    component.onPastedInput(inputEvent(buildSampleLog(new Date())));
    component.runExtraction();
    expect(component.extraction()).not.toBeNull();
    expect(planService.setExtractedCandidates).toHaveBeenCalled();
    expect(component.includeRecords()).toBe(false);
    expect(component.notice()).toBeTruthy();

    component.onPastedInput(inputEvent('more notes'));
    expect(component.pastedText()).toBe('more notes');
    expect(component.extractionStale()).toBe(true);
    component.onIncludeRecords(checkboxEvent(true));
    expect(component.includeRecords()).toBe(true);
    component.runExtraction(false);
    expect(component.extractionStale()).toBe(false);

    const candidates = component.extraction()?.candidates ?? [];
    expect(candidates.length).toBeGreaterThan(0);
    const [candidate] = candidates;
    goalService.goals.set(candidates.slice(1));
    expect(component.untrackedCandidates().map((view) => view.goal.id)).toEqual([candidate.id]);
    expect(component.isTracked(candidate.id)).toBe(false);
    await component.trackCandidate(candidate);
    expect(goalService.createGoal).toHaveBeenCalledWith(candidate);
    expect(component.isTracked(candidate.id)).toBe(false);
    await component.trackAll();
    expect(goalService.createGoal).toHaveBeenCalledTimes(2);

    goalService.goals.set([...candidates]);
    expect(component.isTracked(candidate.id)).toBe(true);
    await component.trackCandidate(candidate);
    expect(goalService.createGoal).toHaveBeenCalledTimes(2);
    expect(component.untrackedCandidates()).toEqual([]);

    component.onPastedInput(inputEvent(''));
    component.clearExtraction();
    expect(component.extraction()).toBeNull();
    expect(component.extractionStale()).toBe(false);
    expect(component.notice()).toBe('');

    component.runExtraction();
    expect(component.notice()).toBeTruthy();
  });

  it('toggles milestones, completion, deletion, priorities and summaries', async () => {
    const first = goal({
      id: 'g1',
      name: 'First goal',
      focusAlignment: 90,
      milestones: [
        { id: 'm1', title: 'One', targetDate: '2027-01-01', done: true },
        { id: 'm2', title: 'Two', targetDate: '2027-01-08', done: false },
      ],
    });
    const second = goal({ id: 'g2', name: 'Second goal', focusAlignment: 60 });
    goalService.goals.set([first, second]);
    taskService.tasks.set([
      makeTask({ id: 't1', title: 'Done task', status: 'done' }),
      makeTask({ id: 't2', title: 'Open task' }),
    ]);
    component.openCreateGoal();

    await component.toggleMilestone(first.id, 'm1');
    expect(goalService.toggleMilestone).toHaveBeenCalledWith(first.id, 'm1');
    await component.setCompleted(first, true);
    expect(goalService.setCompleted).toHaveBeenCalledWith(first.id, true);
    expect(component.notice()).toBeTruthy();
    await component.setCompleted(first, false);
    expect(component.notice()).toBeTruthy();

    confirmDialog.confirm.mockResolvedValueOnce(false);
    await component.deleteGoal(first);
    expect(goalService.deleteGoal).not.toHaveBeenCalled();
    confirmDialog.confirm.mockResolvedValueOnce(true);
    await component.deleteGoal(first);
    expect(goalService.deleteGoal).toHaveBeenCalledWith(first.id);
    expect(component.notice()).toBeTruthy();

    expect(component.priorityRank(first.id)).toBeGreaterThanOrEqual(1);
    expect(component.priorityRank('missing')).toBeNull();
    expect(component.doneMilestones(first)).toBe(1);
    expect(component.activeCount()).toBeGreaterThanOrEqual(1);
    expect(component.attentionCount()).toBeGreaterThanOrEqual(0);
    expect(component.headerAlignment()).toBeGreaterThan(0);
    expect(component.linkedTaskList().map((task) => task.id)).toEqual(['t2', 't1']);

    const view = {
      goal: first,
      validation: { errors: ['error'], warnings: [] },
      linkedTasks: [makeTask({ id: 't2', title: 'Open task' })],
    };
    expect(component.issueSummary(view)).toBeTruthy();
    expect(
      component.issueSummary({ ...view, validation: { errors: [], warnings: ['warn'] } }),
    ).toBeTruthy();
    expect(
      component.issueSummary({ ...view, validation: { errors: [], warnings: [] } }),
    ).toBeTruthy();
    expect(component.linkedTaskNames(view)).toBe('Open task');
  });
});
