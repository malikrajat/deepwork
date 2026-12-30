import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TasksComponent } from '../../src/app/pages/tasks/tasks.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { TaskEditorService } from '../../src/app/core/services/task-editor.service';
import { FocusLauncherService } from '../../src/app/core/services/focus-launcher.service';
import type { Task } from '../../src/app/core/models/task.model';
import { localDayKey } from '../../src/app/core/utils/task-day.util';
import { sectionKeyFor } from '../../src/app/pages/tasks/task-date-groups.view';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title: 'Task',
    description: '',
    priority: 3,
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

function dayOffset(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return localDayKey(date);
}

describe('TasksComponent behavior', () => {
  let tasks: ReturnType<typeof signal<Task[]>>;
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    focusQuadrant: ReturnType<typeof signal<Task['quadrant']>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
    setStatus: ReturnType<typeof vi.fn>;
    setQuadrant: ReturnType<typeof vi.fn>;
    addToToday: ReturnType<typeof vi.fn>;
    removeFromToday: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
  };
  let db: { init: ReturnType<typeof vi.fn> };
  let route: {
    snapshot: { queryParamMap: { get: ReturnType<typeof vi.fn> } };
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let focusLauncher: {
    canStart: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  };
  let taskEditor: {
    lastSave: ReturnType<typeof signal<null>>;
    openAdd: ReturnType<typeof vi.fn>;
    openEdit: ReturnType<typeof vi.fn>;
  };

  function mount(): TasksComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: DbService, useValue: db },
        { provide: ActivatedRoute, useValue: route },
        { provide: Router, useValue: router },
        { provide: FocusLauncherService, useValue: focusLauncher },
        { provide: TaskEditorService, useValue: taskEditor },
      ],
    });
    return TestBed.runInInjectionContext(() => new TasksComponent());
  }

  beforeEach(() => {
    tasks = signal<Task[]>([]);
    taskService = {
      tasks,
      focusQuadrant: signal<Task['quadrant']>('urgent-important'),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
      setStatus: vi.fn().mockResolvedValue(undefined),
      setQuadrant: vi.fn().mockResolvedValue(undefined),
      addToToday: vi.fn().mockResolvedValue(undefined),
      removeFromToday: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
    };
    db = { init: vi.fn().mockResolvedValue(undefined) };
    route = {
      snapshot: { queryParamMap: { get: vi.fn().mockReturnValue(null) } },
    };
    router = { navigate: vi.fn().mockResolvedValue(true) };
    focusLauncher = {
      canStart: vi.fn((candidate: Task) => candidate.quadrant === 'urgent-important'),
      start: vi.fn().mockResolvedValue(true),
    };
    taskEditor = {
      lastSave: signal(null),
      openAdd: vi.fn(),
      openEdit: vi.fn(),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('loads tasks, runs upkeep and counts open and overdue work', async () => {
    const past = dayOffset(-2);
    const tomorrow = dayOffset(1);
    tasks.set([
      task({ title: 'Overdue', deadline: past, priority: 2 }),
      task({ title: 'Upcoming', deadline: tomorrow, priority: 1 }),
      task({ title: 'Finished', status: 'done', deadline: past, priority: 3 }),
    ]);
    const component = mount();

    await component.ngOnInit();

    expect(db.init).toHaveBeenCalledTimes(1);
    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    expect(taskService.runDailyUpkeep).toHaveBeenCalledTimes(1);
    expect(component.openCount()).toBe(2);
    expect(component.overdueCount()).toBe(1);
    expect(component.nextFocusTask()?.title).toBe('Overdue');
  });

  it('searches title and description and sorts by each supported key', () => {
    const a = task({
      title: 'Alpha report',
      description: 'quarterly numbers',
      priority: 2,
      deadline: dayOffset(3),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-05T00:00:00.000Z',
    });
    const b = task({
      title: 'Beta call',
      description: 'client review',
      priority: 1,
      deadline: dayOffset(1),
      createdAt: '2026-01-03T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    tasks.set([a, b]);
    const component = mount();

    component.searchForm.query().value.set('quarterly');
    expect(component.filteredTasks().map((item) => item.id)).toEqual([a.id]);

    component.clearSearch();
    component.sortBy.set('priority');
    expect(component.filteredTasks().map((item) => item.id)).toEqual([b.id, a.id]);

    component.sortBy.set('deadline');
    expect(component.filteredTasks().map((item) => item.id)).toEqual([b.id, a.id]);

    component.sortBy.set('newest');
    expect(component.filteredTasks().map((item) => item.id)).toEqual([b.id, a.id]);

    component.sortBy.set('updated');
    expect(component.filteredTasks().map((item) => item.id)).toEqual([a.id, b.id]);
  });

  it('answers the sort control and ignores unknown values', () => {
    const component = mount();

    component.onSortChange({ target: { value: 'priority' } } as unknown as Event);
    expect(component.sortBy()).toBe('priority');

    component.onSortChange({ target: { value: 'nonsense' } } as unknown as Event);
    expect(component.sortBy()).toBe('priority');
  });

  it('groups tasks by date and toggles sections independently or all at once', () => {
    tasks.set([task({ deadline: dayOffset(0) }), task({ deadline: dayOffset(2) })]);
    const component = mount();
    const groups = component.taskGroups();
    expect(groups).toHaveLength(2);

    const [first, second] = groups.map((group) => group.key);
    expect(component.isGroupOpen(first)).toBe(false);
    component.toggleGroup(first);
    expect(component.isGroupOpen(first)).toBe(true);
    expect(component.isGroupOpen(second)).toBe(false);

    component.toggleAllGroups();
    expect(component.allExpanded()).toBe(true);
    expect(component.openGroups()).toEqual(expect.arrayContaining([first, second]));

    component.toggleAllGroups();
    expect(component.openGroups()).toEqual([]);
  });

  it('starts the next focusable task and ignores one the launcher cannot take', async () => {
    tasks.set([
      task({ title: 'Later', quadrant: 'important' }),
      task({ title: 'Now', quadrant: 'urgent-important' }),
    ]);
    const component = mount();

    await component.focusNext();
    expect(focusLauncher.start).toHaveBeenCalledWith(expect.objectContaining({ title: 'Now' }));

    tasks.set([]);
    focusLauncher.start.mockClear();
    await component.focusNext();
    expect(focusLauncher.start).not.toHaveBeenCalled();
  });

  it('opens import panel, records ids and reveals new tasks after an import', async () => {
    const existing = task({ title: 'Existing', deadline: dayOffset(0) });
    tasks.set([existing]);
    const component = mount();
    component.openImportPanel();
    expect(component.importOpen()).toBe(true);

    const imported = task({ title: 'Imported', deadline: dayOffset(4) });
    tasks.set([existing, imported]);
    await component.onTasksImported({
      created: 1,
      updated: 0,
      skipped: 0,
      taskIds: [imported.id],
    } as never);

    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    expect(component.isGroupOpen(sectionKeyFor(imported))).toBe(true);

    component.closeImportPanel();
    expect(component.importOpen()).toBe(false);

    taskService.loadTasks.mockClear();
    await component.onTasksImported({ created: 0 } as never);
    expect(taskService.loadTasks).not.toHaveBeenCalled();
  });

  it('writes board moves and quadrant changes through the task service only when they differ', async () => {
    const item = task({ status: 'todo', quadrant: 'important' });
    const component = mount();

    await component.onMoved({ task: item, status: 'todo', index: 0 });
    expect(taskService.setStatus).not.toHaveBeenCalled();

    await component.onMoved({ task: item, status: 'done', index: 0 });
    expect(taskService.setStatus).toHaveBeenCalledWith(item, 'done');

    await component.onQuadrantRequested({ task: item, quadrant: 'important' });
    expect(taskService.setQuadrant).not.toHaveBeenCalled();
    await component.onQuadrantRequested({ task: item, quadrant: 'urgent-important' });
    expect(taskService.setQuadrant).toHaveBeenCalledWith(item.id, 'urgent-important');
  });

  it('toggles the today pin according to whether it is already pinned today', async () => {
    const component = mount();
    const today = localDayKey();
    const pinned = task({ todayOrder: 0, todayOrderDate: today });
    const unpinned = task({ todayOrder: 0, todayOrderDate: '2000-01-01' });

    await component.toggleToday(pinned);
    expect(taskService.removeFromToday).toHaveBeenCalledWith(pinned.id);

    await component.toggleToday(unpinned);
    expect(taskService.addToToday).toHaveBeenCalledWith(unpinned.id);
  });

  it('delegates editing, adding, focusing and deletion to the shared services', async () => {
    const item = task();
    const component = mount();

    component.openAddPanel();
    expect(taskEditor.openAdd).toHaveBeenCalledWith({});
    component.addTaskInGroup('2026-12-30');
    expect(taskEditor.openAdd).toHaveBeenLastCalledWith({ deadline: '2026-12-30' });
    expect(component.addDateFor('today')).toBe(dayOffset(0));

    component.openEditPanel(item);
    expect(taskEditor.openEdit).toHaveBeenCalledWith(item);

    component.startFocus(item);
    expect(focusLauncher.start).toHaveBeenCalledWith(item);

    await component.deleteTask(item.id);
    expect(taskService.deleteTask).toHaveBeenCalledWith(item.id);
  });

  it('answers a shared edit link once, then clears the query parameters', async () => {
    const item = task({ id: 'task-42', title: 'Linked task' });
    tasks.set([item]);
    route.snapshot.queryParamMap.get.mockImplementation((name: string) =>
      name === 'edit' ? 'task-42' : null,
    );
    const component = mount();

    await component.ngOnInit();

    expect(taskEditor.openEdit).toHaveBeenCalledWith(item);
    expect(router.navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ edit: null, add: null, date: null }),
        replaceUrl: true,
      }),
    );
  });

  it('answers a shared add link with its valid date, quadrant and today flag', async () => {
    const future = dayOffset(5);
    route.snapshot.queryParamMap.get.mockImplementation((name: string) => {
      if (name === 'add') return '1';
      if (name === 'date') return future;
      if (name === 'quadrant') return 'urgent-important';
      if (name === 'today') return '1';
      return null;
    });
    const component = mount();

    await component.ngOnInit();

    expect(taskEditor.openAdd).toHaveBeenCalledWith({
      deadline: future,
      quadrant: 'urgent-important',
      addToToday: true,
    });
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });
});
