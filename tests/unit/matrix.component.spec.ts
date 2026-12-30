import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatrixComponent } from '../../src/app/pages/matrix/matrix.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { TaskEditorService } from '../../src/app/core/services/task-editor.service';
import { FocusLauncherService } from '../../src/app/core/services/focus-launcher.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';
import type { Task } from '../../src/app/core/models/task.model';

const TODAY = new Date();
const day = (offset = 0): string => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + offset);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const date = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${date}`;
};

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title: 'A task',
    description: '',
    priority: 2,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: day(0),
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
    getSettings: vi.fn().mockResolvedValue({}),
    saveSettings: vi.fn().mockResolvedValue(undefined),
  };
}

async function initMatrix(component: MatrixComponent): Promise<void> {
  await (component as unknown as { initAsync(): Promise<void> }).initAsync();
}

describe('MatrixComponent behavior', () => {
  let db: ReturnType<typeof makeMockDb>;
  let taskService: TaskService;
  let notifications: { announceTaskCompleted: ReturnType<typeof vi.fn> };
  let taskEditor: { openAdd: ReturnType<typeof vi.fn>; openEdit: ReturnType<typeof vi.fn> };
  let focusLauncher: { canStart: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> };
  let component: MatrixComponent;

  function mount(): MatrixComponent {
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
        { provide: NotificationService, useValue: notifications },
        { provide: TaskEditorService, useValue: taskEditor },
        { provide: FocusLauncherService, useValue: focusLauncher },
        { provide: I18nService, useValue: i18n },
      ],
    });
    taskService = TestBed.inject(TaskService);
    return TestBed.runInInjectionContext(() => new MatrixComponent());
  }

  beforeEach(() => {
    localStorage.clear();
    db = makeMockDb();
    notifications = { announceTaskCompleted: vi.fn() };
    taskEditor = { openAdd: vi.fn(), openEdit: vi.fn() };
    focusLauncher = { canStart: vi.fn(() => true), start: vi.fn() };
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('loads tasks into quadrants and counts today and unassigned work', async () => {
    const q1 = makeTask({ title: 'Do first', quadrant: 'urgent-important' });
    const q2 = makeTask({ title: 'Schedule', quadrant: 'important' });
    const loose = makeTask({ title: 'Loose', quadrant: null, deadline: day(3), createdAt: day(2) });
    db.getTasks.mockResolvedValue([q1, q2, loose]);
    component = mount();

    await initMatrix(component);

    expect(db.init).toHaveBeenCalledTimes(1);
    expect(component.getQuadrantTasks('urgent-important').map((t) => t.id)).toEqual([q1.id]);
    expect(component.getQuadrantTasks('important').map((t) => t.id)).toEqual([q2.id]);
    expect(component.totalTodayTasks()).toBe(2);
    expect(component.assignedCount()).toBe(2);
    expect(component.taskService.getUnassignedTasks()).toEqual([]);
  });

  it('folds the board into an overview with previews and expands it again', async () => {
    const tasks = [
      makeTask({ title: 'One' }),
      makeTask({ title: 'Two' }),
      makeTask({ title: 'Three' }),
    ];
    db.getTasks.mockResolvedValue(tasks);
    component = mount();
    await initMatrix(component);

    component.collapseQuadrant('urgent-important');
    component.collapseQuadrant('important');
    component.collapseQuadrant('urgent');
    component.collapseQuadrant('neither');

    expect(component.allCollapsed()).toBe(true);
    const tile = component.foldedTiles().find((item) => item.id === 'urgent-important')!;
    expect(tile.tasks).toHaveLength(3);
    expect(tile.preview.map((task) => task.title)).toEqual(['One', 'Two']);
    expect(tile.more).toBe(1);
    expect(component.foldedSummary()).toContain('3');
    expect(JSON.parse(localStorage.getItem('deepwork_matrix_collapsed_quadrants') ?? '{}')).toEqual(
      {
        'urgent-important': true,
        important: true,
        urgent: true,
        neither: true,
      },
    );

    vi.useFakeTimers();
    component.openAllQuadrants();
    vi.runAllTimers();
    expect(component.allCollapsed()).toBe(false);
    expect(component.isQuadrantCollapsed('urgent-important')).toBe(false);
  });

  it('maximises one quadrant and restores the previous layout', () => {
    component = mount();
    component.collapseQuadrant('neither');

    component.toggleMaximized('urgent-important');
    expect(component.maximizedId()).toBe('urgent-important');
    expect(component.isQuadrantCollapsed('important')).toBe(true);
    expect(component.isQuadrantCollapsed('urgent-important')).toBe(false);

    component.restoreLayout();
    expect(component.maximizedId()).toBeNull();
    expect(component.isQuadrantCollapsed('neither')).toBe(true);
    expect(component.isQuadrantCollapsed('important')).toBe(false);
  });

  it('clamps pane resizing and persists the chosen width', () => {
    component = mount();

    component.setPaneWidth(50);
    expect(component.paneWidth()).toBe(component.minPaneWidth);
    component.setPaneWidth(9999);
    expect(component.paneWidth()).toBe(component.maxPaneWidth());
    expect(component.paneWidth()).toBe(760);

    component.setPaneWidth(360);
    expect(component.paneWidth()).toBe(360);
    component.resetPaneWidth();
    expect(component.paneWidth()).toBe(component.defaultPaneWidth);
    expect(localStorage.getItem('deepwork_matrix_pane_width')).toBe(
      String(component.defaultPaneWidth),
    );
  });

  it('toggles the unassigned pane and remembers it', () => {
    component = mount();
    expect(component.paneCollapsed()).toBe(false);

    component.togglePane();
    expect(component.paneCollapsed()).toBe(true);
    expect(localStorage.getItem('deepwork_matrix_pane_collapsed')).toBe('true');

    component.togglePane();
    expect(component.paneCollapsed()).toBe(false);
  });

  it('writes status switches to the task service and announces a finished task', async () => {
    const task = makeTask({ title: 'Finish me', status: 'todo' });
    db.getTasks.mockResolvedValue([task]);
    component = mount();
    await initMatrix(component);

    await component.setCardStatus(task, 'done');

    expect(db.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: task.id, status: 'done' }),
    );
    expect(notifications.announceTaskCompleted).toHaveBeenCalledWith('Finish me');
    expect(taskService.tasks().find((item) => item.id === task.id)?.status).toBe('done');
  });

  it('moves a dropped card into the target quadrant and closes the context menu', async () => {
    const task = makeTask({ title: 'Move me', quadrant: 'urgent-important' });
    db.getTasks.mockResolvedValue([task]);
    component = mount();
    await initMatrix(component);

    await component.onDrop({
      item: { data: task },
      container: { data: 'important' },
      currentIndex: 0,
    } as never);

    expect(db.updateTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: task.id, quadrant: 'important' }),
    );
    expect(component.getQuadrantTasks('important').map((item) => item.id)).toEqual([task.id]);

    component.contextMenu.set({ task, x: 10, y: 10 });
    component.closeContextMenu();
    expect(component.contextMenu()).toBeNull();
  });

  it('offers add/edit/focus actions through the shared shell services', () => {
    const task = makeTask({ title: 'Action task' });
    component = mount();

    component.addTask('urgent');
    expect(taskEditor.openAdd).toHaveBeenCalledWith({ quadrant: 'urgent', deadline: day(0) });
    component.editTask(task, new Event('click'));
    expect(taskEditor.openEdit).toHaveBeenCalledWith(task);
    component.startFocus(task, new Event('click'));
    expect(focusLauncher.start).toHaveBeenCalledWith(task);
    expect(component.dropListData(null)).toBe('unassigned');
    expect(component.dropListData('neither')).toBe('neither');
    expect(component.canStartFocus(task)).toBe(true);
  });

  it('resizes the pane from the keyboard, pointer and window bounds', () => {
    component = mount();
    const key = (key: string, shiftKey = false) =>
      ({ key, shiftKey, preventDefault: vi.fn() }) as unknown as KeyboardEvent & {
        preventDefault: ReturnType<typeof vi.fn>;
      };

    component.onSplitterKeydown(key('ArrowRight'));
    expect(component.paneWidth()).toBe(284);
    component.onSplitterKeydown(key('ArrowLeft', true));
    expect(component.paneWidth()).toBe(348);
    expect(localStorage.getItem('deepwork_matrix_pane_width')).toBe('348');
    component.onSplitterKeydown(key('Home'));
    expect(component.paneWidth()).toBe(220);
    component.onSplitterKeydown(key('End'));
    expect(component.paneWidth()).toBe(760);
    const ignoredKey = key('Tab');
    component.onSplitterKeydown(ignoredKey);
    expect(ignoredKey.preventDefault).not.toHaveBeenCalled();
    const enter = key('Enter');
    component.onSplitterKeydown(enter);
    expect(component.paneWidth()).toBe(300);
    expect(enter.preventDefault).not.toHaveBeenCalled();

    const rightClick = { button: 2 } as unknown as PointerEvent;
    component.onSplitterPointerDown(rightClick);
    expect(component.resizing()).toBe(false);
    const release = vi.fn();
    const capture = vi.fn();
    const element = {
      setPointerCapture: capture,
      releasePointerCapture: release,
      hasPointerCapture: () => true,
    };
    const down = {
      button: 0,
      clientX: 300,
      pointerId: 7,
      preventDefault: vi.fn(),
      currentTarget: element,
    } as unknown as PointerEvent;
    component.onSplitterPointerDown(down);
    expect(component.resizing()).toBe(true);
    expect(capture).toHaveBeenCalledWith(7);
    const move = {
      clientX: 260,
      preventDefault: vi.fn(),
    } as unknown as PointerEvent;
    component.onSplitterPointerMove(move);
    expect(component.paneWidth()).toBe(340);
    const up = { pointerId: 7, currentTarget: element } as unknown as PointerEvent;
    component.onSplitterPointerUp(up);
    expect(component.resizing()).toBe(false);
    expect(release).toHaveBeenCalledWith(7);
    expect(localStorage.getItem('deepwork_matrix_pane_width')).toBe('340');

    Object.defineProperty(component, 'wrapperRef', {
      configurable: true,
      value: () => ({ nativeElement: { clientWidth: 900 } }),
    });
    component.onWindowResize();
    expect(component.maxPaneWidth()).toBe(600);
    component.setPaneWidth(9999);
    expect(component.paneWidth()).toBe(600);
  });

  it('drags the column and row splitters and supports their keyboard control', () => {
    component = mount();
    Object.defineProperty(component, 'gridRef', {
      configurable: true,
      value: () => ({ nativeElement: { clientWidth: 800, clientHeight: 600 } }),
    });
    const element = {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      hasPointerCapture: () => true,
    };
    const columnDown = {
      button: 0,
      clientX: 100,
      pointerId: 1,
      preventDefault: vi.fn(),
      currentTarget: element,
    } as unknown as PointerEvent;
    component.onColumnSplitterDown(columnDown);
    expect(component.resizingAxis()).toBe('column');
    component.onColumnSplitterMove({ clientX: 180 } as unknown as PointerEvent);
    expect(component.columnWeights()).toEqual([0.6, 0.4]);
    component.onColumnSplitterUp({
      pointerId: 1,
      currentTarget: element,
    } as unknown as PointerEvent);
    expect(component.resizingAxis()).toBeNull();
    expect(JSON.parse(localStorage.getItem('deepwork_matrix_column_weights') ?? '[]')).toEqual([
      0.6, 0.4,
    ]);

    const rowDown = {
      button: 0,
      clientY: 100,
      pointerId: 2,
      preventDefault: vi.fn(),
      currentTarget: element,
    } as unknown as PointerEvent;
    component.onRowSplitterDown(rowDown);
    expect(component.resizingAxis()).toBe('row');
    component.onRowSplitterMove({ clientY: 160 } as unknown as PointerEvent);
    expect(component.rowWeights()).toEqual([0.6, 0.4]);
    component.onRowSplitterUp({ pointerId: 2, currentTarget: element } as unknown as PointerEvent);
    expect(component.resizingAxis()).toBeNull();
    expect(JSON.parse(localStorage.getItem('deepwork_matrix_row_weights') ?? '[]')).toEqual([
      0.6, 0.4,
    ]);

    const key = (key: string, shiftKey = false) =>
      ({ key, shiftKey, preventDefault: vi.fn() }) as unknown as KeyboardEvent;
    const left = key('ArrowLeft');
    component.onColumnSplitterKeydown(left);
    expect(component.columnWeights()[0]).toBeLessThan(0.6);
    component.onColumnSplitterKeydown(key('Home'));
    expect(component.columnWeights()).toEqual([0.5, 0.5]);
    component.onColumnSplitterKeydown(key('Tab'));
    const upKey = key('ArrowUp');
    component.onRowSplitterKeydown(upKey);
    expect(component.rowWeights()[0]).toBeLessThan(0.6);
    component.onRowSplitterKeydown(key('End'));
    expect(component.rowWeights()).toEqual([0.5, 0.5]);
    component.nudgeColumns(0.05);
    component.nudgeRows(0.05);
    expect(component.columnWeights()[0]).toBeGreaterThan(0.5);
    expect(component.rowWeights()[0]).toBeGreaterThan(0.5);
    component.evenColumns();
    component.evenRows();
    expect(component.columnWeights()).toEqual([0.5, 0.5]);
    expect(component.rowWeights()).toEqual([0.5, 0.5]);
  });

  it('moves cards from the keyboard and context menu and formats card labels', async () => {
    const task = makeTask({ title: 'Keyboard task', quadrant: 'urgent-important', status: 'todo' });
    const other = makeTask({ title: 'Other task', quadrant: 'important' });
    db.getTasks.mockResolvedValue([task, other]);
    component = mount();
    await initMatrix(component);
    const schedule = TestBed.inject(ScheduleService);
    const move = vi.spyOn(schedule, 'moveTaskToQuadrant').mockResolvedValue(undefined);
    const setStatus = vi.spyOn(taskService, 'setStatus').mockResolvedValue(undefined);

    const event = { key: '2', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    await component.onCardKeydown(task, event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(move).toHaveBeenCalledWith(task.id, 'important', 1, day(0));
    await component.onCardKeydown(task, {
      key: '0',
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent);
    expect(move).toHaveBeenLastCalledWith(task.id, null, 0, day(0));
    const unknown = { key: 'x', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    await component.onCardKeydown(task, unknown);
    expect(unknown.preventDefault).not.toHaveBeenCalled();

    const menuEvent = {
      clientX: 9999,
      clientY: 9999,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as MouseEvent;
    component.openContextMenu(task, menuEvent);
    expect(menuEvent.preventDefault).toHaveBeenCalled();
    expect(component.contextMenu()?.task).toBe(task);
    expect(component.contextMenu()?.x).toBeLessThanOrEqual(window.innerWidth);

    move.mockClear();
    await component.moveFromMenu(task, 'urgent-important');
    expect(move).not.toHaveBeenCalled();
    await component.setStatusFromMenu(task, 'in-progress');
    expect(setStatus).toHaveBeenCalledWith(task, 'in-progress');
    await component.setStatusFromMenu({ ...task, status: 'in-progress' }, 'in-progress');
    expect(setStatus).toHaveBeenCalledTimes(1);
    component.editTask(task, { stopPropagation: vi.fn() } as unknown as Event);
    component.editTaskFromMenu(task);
    expect(taskEditor.openEdit).toHaveBeenCalledTimes(2);
    component.startFocusFromMenu(task);
    expect(focusLauncher.start).toHaveBeenCalledWith(task);
    component.startFocus(task, { stopPropagation: vi.fn() } as unknown as Event);
    expect(focusLauncher.start).toHaveBeenCalledTimes(2);

    component.closeContextMenu();
    expect(component.contextMenu()).toBeNull();
    expect(component.cardLabel(task)).toBeTruthy();
    expect(component.cardTooltip(task)).toBeTruthy();
    expect(component.taskContextLabel(task)).toContain('·');
    expect(component.taskContextLabel({ ...task, quadrant: null, status: 'done' })).toBeTruthy();
    expect(component.formatDeadline(day(0))).toBeTruthy();
    expect(component.formatDeadline(day(1))).toBeTruthy();
    expect(component.formatDeadline(day(-1))).toBeTruthy();
    expect(component.formatDeadline(day(5))).toBeTruthy();
  });

  it('folds and reopens individual quadrants and updates the pane width', () => {
    vi.useFakeTimers();
    const task = makeTask({ title: 'Focus candidate' });
    component = mount();
    vi.spyOn(TestBed.inject(ScheduleService), 'tasksInQuadrant').mockReturnValue([task]);
    vi.useFakeTimers();

    component.toggleQuadrant('important');
    expect(component.isQuadrantCollapsed('important')).toBe(true);
    expect(component.placement('important')).toBeTruthy();
    component.toggleQuadrant('important');
    expect(component.isQuadrantCollapsed('important')).toBe(false);
    component.collapseQuadrant('neither');
    const tile = component.foldedTiles().find((item) => item.id === 'neither')!;
    expect(tile.more).toBe(0);
    expect(component.foldedTileLabel(tile)).toBeTruthy();
    expect(component.effectivePaneWidth()).toBe(300);
    component.togglePane();
    expect(component.effectivePaneWidth()).toBe(58);
    component.togglePane();
    expect(component.effectivePaneWidth()).toBe(300);
    expect(component.paneWidth()).toBeGreaterThanOrEqual(component.defaultPaneWidth);

    component.collapseQuadrant('neither');
    component.openQuadrant('neither');
    vi.runAllTimers();
    expect(component.isQuadrantCollapsed('neither')).toBe(false);
    component.toggleMaximized('urgent-important');
    component.toggleMaximized('urgent-important');
    expect(component.maximizedId()).toBeNull();
    component.collapseQuadrant('neither');
    component.openAllQuadrants();
    vi.runAllTimers();
    expect(component.isQuadrantCollapsed('neither')).toBe(false);
    expect(component.isQuadrantCollapsed('important')).toBe(false);

    vi.spyOn(TestBed.inject(ScheduleService), 'tasksInQuadrant').mockReturnValue([task]);
    component.focusFirst();
    expect(focusLauncher.start).toHaveBeenCalledWith(task);
  });
});
