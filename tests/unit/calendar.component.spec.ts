import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarComponent } from '../../src/app/pages/calendar/calendar.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { TaskEditorService } from '../../src/app/core/services/task-editor.service';
import { FocusLauncherService } from '../../src/app/core/services/focus-launcher.service';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import type { Task } from '../../src/app/core/models/task.model';
import { localDayKey } from '../../src/app/core/utils/task-day.util';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title: 'Planned task',
    description: '',
    priority: 2,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: localDayKey(),
    tags: [],
    recurrence: null,
    todayOrder: null,
    todayOrderDate: null,
    createdAt: new Date().toISOString(),
    completedAt: null,
    ...overrides,
  };
}

function makeMockDb() {
  return {
    init: vi.fn().mockResolvedValue(undefined),
    getTasks: vi.fn().mockResolvedValue([]),
    createTask: vi.fn().mockResolvedValue(undefined),
    updateTask: vi.fn().mockResolvedValue(undefined),
    deleteTask: vi.fn().mockResolvedValue(undefined),
    searchTasks: vi.fn().mockResolvedValue([]),
    clearStaleTodayPins: vi.fn().mockResolvedValue(undefined),
    getAppState: vi.fn().mockResolvedValue(null),
    setAppState: vi.fn().mockResolvedValue(undefined),
    getSettings: vi.fn().mockResolvedValue({ ...DEFAULT_SETTINGS }),
    saveSettings: vi.fn().mockResolvedValue(undefined),
  };
}

interface CalendarAccess {
  selectedDate(): string;
  isToday(): boolean;
  init(): Promise<void>;
  duration(minutes: number): string;
  hourLabel(hour: number): string;
  minuteToPx(minute: number): number;
  pxPerHour(): number;
  queueGroups(): Array<{
    id: string;
    label: string;
    items: Array<{ task: Task; seq: number; pomodoros: number; atLabel: string }>;
  }>;
  unassignedItems(): Array<{ task: Task; atLabel: string }>;
  weekStrip(): Array<{ date: string; weekday: string; dayNumber: number; isToday: boolean }>;
  selectDate(date: string): void;
  shiftDay(delta: number): void;
  goToday(): void;
  toggleGroup(id: string): void;
  isGroupCollapsed(id: string): boolean;
  allGroupsCollapsed(): boolean;
  toggleAllGroups(): void;
  onDateInput(event: Event): void;
  onDayStart(event: Event): void;
  onDayEnd(event: Event): void;
  clearPins(): void;
  fitDay(): void;
  reorder(task: Task, delta: number, event: Event): Promise<void>;
  togglePin(task: Task, event: Event): Promise<void>;
  assignToQuadrant(task: Task, event: Event): Promise<void>;
  slotQuadrantLabel(): string;
  complete(task: Task, event: Event): Promise<void>;
  canStartFocus(task: Task): boolean;
  startFocus(task: Task, event: Event): void;
  focusFirst(): void;
  editTask(task: Task, event: Event): void;
  openPanel(block: unknown, event: Event): void;
  onBlockKeydown(event: KeyboardEvent, block: unknown): void;
  closePanel(): void;
  panel(): { startMin: number; blockId: string | null } | null;
  panelSubtitle(): string;
  panelTasks(): Task[];
  candidates(): Task[];
  search(): string;
  newTitle(): string;
  newPomodoros(): number;
  dragTaskId(): string | null;
  dragPreviewStart(): number | null;
  dragGhost(): { x: number; y: number; title: string } | null;
  breakLabel(block: { kind: string }): string;
  quadrantLabel(task: Task): string;
  quadrantColor(task: Task): string;
  quadrantTint(task: Task): string;
  taskTimeLabel(task: Task): string;
  pomodoros(taskId: string): number;
  isPinned(taskId: string): boolean;
  blockTop(item: unknown): number;
  onSearch(event: Event): void;
  onNewTitle(event: Event): void;
  insertIntoNewTitle(text: string): void;
  onNewPomodoros(event: Event): void;
  addExisting(task: Task, startMin: number): Promise<void>;
  createTask(startMin: number): Promise<void>;
  nudge(task: Task, delta: number, event: Event): Promise<void>;
  bumpPomodoros(task: Task, delta: number, event: Event): Promise<void>;
  unschedule(task: Task, event: Event): Promise<void>;
  onGridClick(event: MouseEvent): void;
  onItemPointerDown(event: PointerEvent, task: Task): void;
  onBlockPointerDown(event: PointerEvent, item: unknown): void;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(event: PointerEvent): void;
  onEscape(): void;
  onResizePointerDown(event: PointerEvent, item: unknown): void;
  daySchedule(): {
    blocks: Array<{
      kind: string;
      id: string;
      startMin: number;
      endMin: number;
      taskIds?: string[];
    }>;
    viewStartMin: number;
    viewEndMin: number;
    placements: Array<{ taskId: string; startMin: number; endMin: number; pinned: boolean }>;
  };
  layout(): Array<{
    block: { kind: string; id: string; startMin: number; endMin: number };
    top: number;
  }>;
  ngOnDestroy(): void;
}

function clickEvent(): Event {
  return {
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
    target: document.body,
    currentTarget: document.body,
  } as unknown as Event;
}

function pointerEvent(overrides: Partial<Record<string, unknown>> = {}): PointerEvent & {
  preventDefault: ReturnType<typeof vi.fn>;
  stopPropagation: ReturnType<typeof vi.fn>;
} {
  return {
    button: 0,
    clientX: 0,
    clientY: 0,
    pointerId: 1,
    target: { closest: () => null },
    currentTarget: {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      hasPointerCapture: () => true,
    },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...overrides,
  } as unknown as PointerEvent & {
    preventDefault: ReturnType<typeof vi.fn>;
    stopPropagation: ReturnType<typeof vi.fn>;
  };
}

function attachGrid(
  component: CalendarAccess,
  rect = { top: 0, left: 0, right: 800, bottom: 2000 },
): void {
  Object.defineProperty(component, 'gridRef', {
    configurable: true,
    value: () => ({ nativeElement: { getBoundingClientRect: () => rect } }),
  });
}

function inputEvent(value: string): Event {
  const event = new Event('input');
  Object.defineProperty(event, 'target', { value: { value } });
  return event;
}

describe('CalendarComponent behavior', () => {
  let db: ReturnType<typeof makeMockDb>;
  let schedule: ScheduleService;
  let speech: { stopOwner: ReturnType<typeof vi.fn> };
  let taskEditor: { openEdit: ReturnType<typeof vi.fn>; openAdd: ReturnType<typeof vi.fn> };
  let focusLauncher: { canStart: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> };
  let component: CalendarAccess;

  function mount(): CalendarAccess {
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
        ScheduleService,
        TaskService,
        SettingsService,
        { provide: DbService, useValue: db },
        { provide: TaskEditorService, useValue: taskEditor },
        { provide: FocusLauncherService, useValue: focusLauncher },
        { provide: SpeechService, useValue: speech },
        { provide: I18nService, useValue: i18n },
      ],
    });
    schedule = TestBed.inject(ScheduleService);
    return TestBed.runInInjectionContext(
      () => new CalendarComponent(),
    ) as unknown as CalendarAccess;
  }

  beforeEach(() => {
    localStorage.clear();
    db = makeMockDb();
    speech = { stopOwner: vi.fn() };
    taskEditor = { openEdit: vi.fn(), openAdd: vi.fn() };
    focusLauncher = { canStart: vi.fn(() => true), start: vi.fn() };
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    component?.ngOnDestroy();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('loads the plan and tasks, and derives the queue and timeline totals', async () => {
    const task = makeTask({ title: 'Deep work' });
    db.getTasks.mockResolvedValue([task]);
    component = mount();

    await component.init();

    expect(schedule.selectedDate()).toBe(localDayKey());
    const q1 = component.queueGroups().find((group) => group.id === 'urgent-important')!;
    expect(q1.items.map((item) => item.task.title)).toEqual(['Deep work']);
    expect(q1.items[0].seq).toBe(1);
    expect(q1.items[0].pomodoros).toBe(1);
    expect(q1.items[0].atLabel).toMatch(/^\d{2}:\d{2}/);
    expect(component.weekStrip()).toHaveLength(7);
    expect(component.weekStrip().some((day) => day.isToday)).toBe(true);
  });

  it('navigates between days and returns to today', async () => {
    component = mount();
    await component.init();

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    component.shiftDay(1);
    expect(component.selectedDate()).toBe(localDayKey(tomorrow));
    component.shiftDay(-1);
    expect(component.selectedDate()).toBe(localDayKey());

    component.selectDate('2026-10-05');
    expect(component.selectedDate()).toBe('2026-10-05');
    expect(component.isToday()).toBe(false);
    component.goToday();
    expect(component.selectedDate()).toBe(localDayKey());
    expect(component.isToday()).toBe(true);
  });

  it('formats durations, hours and timeline positions', () => {
    component = mount();

    expect(component.hourLabel(9)).toBe('09:00');
    expect(component.hourLabel(25)).toBe('01:00');
    expect(component.pxPerHour()).toBeCloseTo(108);
    expect(component.minuteToPx(0)).toBeCloseTo(-540 * 1.8);
    expect(component.duration(0)).toBeTruthy();
    expect(component.duration(45)).toContain('45');
    expect(component.duration(60)).toMatch(/1/);
    expect(component.duration(90)).toMatch(/1.*30/);
  });

  it('folds queue groups and persists the collapsed state', () => {
    component = mount();

    expect(component.isGroupCollapsed('urgent-important')).toBe(false);
    component.toggleGroup('urgent-important');
    expect(component.isGroupCollapsed('urgent-important')).toBe(true);
    expect(localStorage.getItem('deepwork_calendar_collapsed_groups')).toContain(
      'urgent-important',
    );
    component.toggleGroup('urgent-important');
    expect(component.isGroupCollapsed('urgent-important')).toBe(false);
  });

  it('updates the day window, clears pins and fits the day through the schedule service', async () => {
    component = mount();
    await component.init();

    component.onDayStart(inputEvent('07:30'));
    component.onDayEnd(inputEvent('19:00'));
    await Promise.resolve();
    expect(schedule.prefs().dayStart).toBe(7 * 60 + 30);
    expect(schedule.prefs().dayEnd).toBe(19 * 60);

    component.clearPins();
    component.fitDay();
    await Promise.resolve();
    expect(db.setAppState).toHaveBeenCalledWith('schedule_prefs', expect.any(Object));
  });

  it('completes a task, opens the shared editor, starts focus and stops speech on destroy', async () => {
    const task = makeTask({ title: 'Finish calendar work' });
    db.getTasks.mockResolvedValue([task]);
    component = mount();
    await component.init();
    const click = new Event('click');

    await component.complete(task, click);
    await component.complete({ ...task, status: 'in-progress' }, click);
    expect(db.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: task.id, status: 'done' }),
    );

    component.canStartFocus(task);
    expect(focusLauncher.canStart).toHaveBeenCalledWith(task);
    component.editTask(task, click);
    expect(taskEditor.openEdit).toHaveBeenCalledWith(task);
    component.startFocus(task, click);
    expect(focusLauncher.start).toHaveBeenCalledWith(task);

    component.ngOnDestroy();
    expect(speech.stopOwner).toHaveBeenCalledWith('calendar-new-title');
  });

  it('folds every queue group, reads the date input and formats labels', async () => {
    const task = makeTask({
      title: 'Labeled task',
      quadrant: 'urgent-important',
      deadline: localDayKey(),
    });
    db.getTasks.mockResolvedValue([task]);
    component = mount();
    await component.init();

    expect(component.allGroupsCollapsed()).toBe(false);
    component.toggleAllGroups();
    expect(component.allGroupsCollapsed()).toBe(true);
    expect(
      JSON.parse(localStorage.getItem('deepwork_calendar_collapsed_groups') ?? '{}'),
    ).toMatchObject({
      'urgent-important': true,
      important: true,
      urgent: true,
      neither: true,
      unassigned: true,
    });
    component.toggleAllGroups();
    expect(component.allGroupsCollapsed()).toBe(false);

    component.onDateInput(inputEvent(''));
    expect(component.selectedDate()).toBe(localDayKey());
    component.onDateInput(inputEvent('2026-10-05'));
    expect(component.selectedDate()).toBe('2026-10-05');
    component.goToday();
    expect(component.selectedDate()).toBe(localDayKey());

    expect(component.breakLabel({ kind: 'long-break' })).toBeTruthy();
    expect(component.breakLabel({ kind: 'short-break' })).toBeTruthy();
    expect(component.quadrantLabel(task)).toBeTruthy();
    expect(component.quadrantColor(task)).toMatch(/^#/);
    expect(component.quadrantTint(task)).toMatch(/^rgba\(/);
    expect(component.quadrantLabel({ ...task, quadrant: null })).toBeTruthy();
    expect(component.taskTimeLabel({ ...task, id: 'unplaced' })).toBeTruthy();
    expect(component.taskTimeLabel(task)).toMatch(/\d{2}:\d{2}/);
    expect(component.isPinned(task.id)).toBe(false);
    expect(component.pomodoros(task.id)).toBeGreaterThanOrEqual(1);
    expect(component.hourLabel(9)).toBe('09:00');
    expect(component.pxPerHour()).toBeCloseTo(108);
    expect(component.duration(0)).toBeTruthy();
  });

  it('reorders, pins, nudges, bumps and unschedules through the schedule service', async () => {
    const first = makeTask({ title: 'First', quadrant: 'urgent-important' });
    const second = makeTask({ title: 'Second', quadrant: 'urgent-important' });
    db.getTasks.mockResolvedValue([first, second]);
    component = mount();
    await component.init();

    const move = vi.spyOn(schedule, 'moveTaskToQuadrant').mockResolvedValue(undefined);
    const pin = vi.spyOn(schedule, 'togglePin').mockResolvedValue(undefined);
    const pinTask = vi.spyOn(schedule, 'pinTask').mockResolvedValue(undefined);
    const sequence = vi.spyOn(schedule, 'applySequence').mockResolvedValue(undefined);
    const nudge = vi.spyOn(schedule, 'nudgeTask').mockResolvedValue(undefined);
    const pomodoros = vi.spyOn(schedule, 'setPomodoros').mockResolvedValue(undefined);
    const remove = vi.spyOn(schedule, 'removeFromSlot').mockResolvedValue(undefined);
    vi.spyOn(schedule, 'tasksInQuadrant').mockReturnValue([first, second]);
    vi.spyOn(schedule, 'scheduledTaskIds').mockReturnValue([first.id, second.id]);
    vi.spyOn(schedule, 'pomodorosOf').mockReturnValue(2);

    const reorderEvent = clickEvent();
    await component.reorder(first, 1, reorderEvent);
    expect(reorderEvent.stopPropagation).toHaveBeenCalled();
    expect(move).toHaveBeenCalledWith(first.id, 'urgent-important', 1);

    await component.reorder(first, -1, clickEvent());
    expect(move).toHaveBeenCalledTimes(1);
    await component.reorder({ ...first, quadrant: null }, 1, clickEvent());
    expect(move).toHaveBeenCalledTimes(1);

    await component.togglePin(first, clickEvent());
    expect(pin).toHaveBeenCalledWith(first.id);
    await component.assignToQuadrant({ ...first, quadrant: 'important' }, clickEvent());
    expect(move).toHaveBeenLastCalledWith(first.id, 'urgent-important', 0);

    await component.addExisting(second, 500);
    expect(pinTask).toHaveBeenCalledWith(second.id, 500);
    expect(sequence).toHaveBeenCalled();
    expect(component.search()).toBe('');

    await component.nudge(second, 15, clickEvent());
    expect(nudge).toHaveBeenCalledWith(second.id, 15);
    await component.bumpPomodoros(second, 1, clickEvent());
    expect(pomodoros).toHaveBeenCalledWith(second.id, 3);
    await component.bumpPomodoros(second, -5, clickEvent());
    expect(pomodoros).toHaveBeenCalledTimes(1);
    await component.unschedule(second, clickEvent());
    expect(remove).toHaveBeenCalledWith(second.id);
  });

  it('opens the slot panel, filters candidates and creates a task in the panel quadrant', async () => {
    const existing = makeTask({
      title: 'Existing',
      quadrant: 'important',
      deadline: localDayKey(),
    });
    db.getTasks.mockResolvedValue([existing]);
    component = mount();
    await component.init();
    const focusBlock = component.daySchedule().blocks.find(
      (
        block,
      ): block is {
        kind: 'focus';
        id: string;
        startMin: number;
        endMin: number;
        taskIds: string[];
      } => block.kind === 'focus' && block.taskIds?.includes(existing.id) === true,
    );
    const block =
      focusBlock ??
      ({
        kind: 'focus',
        id: 'focus-1',
        startMin: 480,
        endMin: 505,
        taskIds: [existing.id],
      } as const);

    const openEvent = clickEvent();
    component.openPanel(block, openEvent);
    expect(openEvent.stopPropagation).toHaveBeenCalled();
    expect(component.panel()?.startMin).toBe(block.startMin);
    expect(component.panelSubtitle()).toBeTruthy();

    const previewBlock = {
      kind: 'long-break',
      id: 'break-1',
      startMin: 520,
      endMin: 540,
      index: 1,
      afterId: block.id,
    };
    component.openPanel(previewBlock, clickEvent());
    expect(component.panelSubtitle()).toBeTruthy();

    component.closePanel();
    expect(component.panel()).toBeNull();

    component.onSearch(inputEvent('ex'));
    expect(component.search()).toBe('ex');
    component.onSearch(inputEvent('zzz'));
    expect(component.candidates()).toEqual([]);
    component.onSearch(inputEvent(''));
    expect(component.candidates().map((task) => task.id)).toContain(existing.id);
    expect(component.slotQuadrantLabel()).toBeTruthy();

    component.onNewTitle(inputEvent(''));
    await component.createTask(480);
    expect(db.createTask).not.toHaveBeenCalled();

    const create = vi.spyOn(TestBed.inject(TaskService), 'createTask');
    const pinTask = vi.spyOn(schedule, 'pinTask').mockResolvedValue(undefined);
    vi.spyOn(schedule, 'applySequence').mockResolvedValue(undefined);
    component.onNewTitle(inputEvent('New calendar task'));
    component.onNewPomodoros(inputEvent('3'));
    expect(component.newPomodoros()).toBe(3);
    await component.createTask(480);
    expect(create).toHaveBeenCalledWith({
      title: 'New calendar task',
      quadrant: 'urgent-important',
      deadline: component.selectedDate(),
      status: 'todo',
    });
    expect(pinTask).toHaveBeenCalledWith(expect.any(String), 480, 3);
    expect(component.newTitle()).toBe('');

    const keydown = {
      key: 'Enter',
      target: null,
      currentTarget: null,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent;
    (keydown as unknown as { target: unknown }).target = keydown.currentTarget;
    component.onBlockKeydown(keydown, block);
    expect(component.panel()?.blockId).toBe(block.id);
    const otherKey = { ...keydown, key: 'a' } as unknown as KeyboardEvent;
    (otherKey as unknown as { target: unknown }).target = otherKey.currentTarget;
    component.onBlockKeydown(otherKey, block);
    expect(keydown.preventDefault).toHaveBeenCalled();
    component.onEscape();
    expect(component.panel()).toBeNull();
    component.insertIntoNewTitle('hello');
    expect(component.newTitle()).toBe('');
  });

  it('drags, resizes and drops blocks onto the snap grid', async () => {
    const task = makeTask({ title: 'Draggable', quadrant: 'urgent-important' });
    db.getTasks.mockResolvedValue([task]);
    component = mount();
    await component.init();
    attachGrid(component);

    const pinTask = vi.spyOn(schedule, 'pinTask').mockResolvedValue(undefined);
    const sequence = vi.spyOn(schedule, 'applySequence').mockResolvedValue(undefined);
    const pomodoros = vi.spyOn(schedule, 'setPomodoros').mockResolvedValue(undefined);
    vi.spyOn(schedule, 'placementOf').mockReturnValue({
      taskId: task.id,
      startMin: 480,
      endMin: 505,
      blockIds: ['focus-1'],
      pomodoros: 1,
      pinned: false,
      quadrant: 'urgent-important',
    });
    vi.spyOn(schedule, 'pomodorosOf').mockReturnValue(1);
    const focusItem = {
      block: {
        kind: 'focus',
        id: 'focus-1',
        startMin: 480,
        endMin: 505,
        taskIds: [task.id],
      },
      top: 0,
    };

    const ignored = pointerEvent({ button: 2 });
    component.onItemPointerDown(ignored, task);
    expect(component.dragTaskId()).toBeNull();

    const down = pointerEvent({ clientX: 10, clientY: 5 });
    component.onBlockPointerDown(down, focusItem);
    expect(component.dragTaskId()).toBe(task.id);
    expect(component.dragGhost()).not.toBeNull();
    component.onBlockKeydown(
      { key: 'Enter', target: {}, currentTarget: {} } as unknown as KeyboardEvent,
      focusItem.block,
    );
    component.onPointerMove(pointerEvent({ clientX: 30, clientY: 120 }));
    expect(component.dragPreviewStart()).not.toBeNull();
    const up = pointerEvent({ clientX: 30, clientY: 120 });
    component.onPointerUp(up);
    expect(up.preventDefault).toHaveBeenCalled();
    expect(component.dragTaskId()).toBeNull();
    await vi.waitFor(() => expect(pinTask).toHaveBeenCalledWith(task.id, expect.any(Number)));
    expect(sequence).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));

    component.onEscape();
    component.onItemPointerDown(pointerEvent({ clientX: 10, clientY: 10 }), task);
    expect(component.dragTaskId()).toBe(task.id);
    component.onPointerMove(pointerEvent({ clientX: 12, clientY: 12 }));
    component.onPointerUp(pointerEvent({ clientX: 12, clientY: 12 }));
    expect(component.dragTaskId()).toBeNull();

    const resizeDown = pointerEvent({ clientY: 40 });
    vi.spyOn(schedule, 'focusMinutes').mockReturnValue(25);
    component.onResizePointerDown(resizeDown, focusItem);
    component.onPointerMove(pointerEvent({ clientY: 140 }));
    expect(pomodoros).toHaveBeenCalled();
    component.onPointerUp(pointerEvent());

    component.onPointerMove(pointerEvent({ clientX: 20, clientY: 20 }));
    component.onPointerUp(pointerEvent());

    const gridClick = {
      target: { closest: () => null },
      clientY: 95,
    } as unknown as MouseEvent;
    component.onGridClick(gridClick);
    expect(component.panel()).not.toBeNull();
    component.onEscape();
    expect(component.panel()).toBeNull();
  });

  it('derives overlapping layout columns and block positions', async () => {
    const first = makeTask({ title: 'Focus one', quadrant: 'urgent-important' });
    const second = makeTask({ title: 'Focus two', quadrant: 'important' });
    db.getTasks.mockResolvedValue([first, second]);
    component = mount();
    await component.init();

    const layout = component.layout();
    expect(layout.length).toBeGreaterThan(0);
    for (const item of layout) {
      expect(Number.isFinite(item.top)).toBe(true);
    }
    const item = layout[0];
    expect(component.blockTop(item)).toBe(item.top);
    component.focusFirst();
    expect(focusLauncher.start).toHaveBeenCalled();
  });
});
