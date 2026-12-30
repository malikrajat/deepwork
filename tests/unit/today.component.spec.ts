import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { TodayComponent } from '../../src/app/pages/today/today.component';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { TaskEditorService } from '../../src/app/core/services/task-editor.service';
import { FocusLauncherService } from '../../src/app/core/services/focus-launcher.service';
import type { Task } from '../../src/app/core/models/task.model';
import { clearFocusedTaskId, saveFocusedTaskId } from '../../src/app/core/utils/focus-task.util';

describe('TodayComponent (file presence)', () => {
  it('source file should exist and export class', () => {
    const p = resolve(__dirname, '../../src/app/pages/today/today.component.ts');
    const src = readFileSync(p, 'utf8');
    expect(src.includes('export class TodayComponent')).toBe(true);
  });
});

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
    todayOrder: 0,
    todayOrderDate: new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
    completedAt: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('TodayComponent behavior', () => {
  let todayBoardTasks: ReturnType<typeof signal<Task[]>>;
  let todayTasks: ReturnType<typeof signal<Task[]>>;
  let taskService: {
    todayBoardTasks: ReturnType<typeof signal<Task[]>>;
    todayTasks: ReturnType<typeof signal<Task[]>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
    setStatus: ReturnType<typeof vi.fn>;
    reorderToday: ReturnType<typeof vi.fn>;
    setQuadrant: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
  };
  let db: { init: ReturnType<typeof vi.fn> };
  let focusLauncher: {
    canStart: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  };
  let taskEditor: {
    openEdit: ReturnType<typeof vi.fn>;
    openAdd: ReturnType<typeof vi.fn>;
  };

  function mount(): TodayComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskService, useValue: taskService },
        { provide: DbService, useValue: db },
        { provide: FocusLauncherService, useValue: focusLauncher },
        { provide: TaskEditorService, useValue: taskEditor },
      ],
    });
    return TestBed.runInInjectionContext(() => new TodayComponent());
  }

  beforeEach(() => {
    localStorage.clear();
    todayBoardTasks = signal<Task[]>([]);
    todayTasks = signal<Task[]>([]);
    taskService = {
      todayBoardTasks,
      todayTasks,
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
      setStatus: vi.fn().mockResolvedValue(undefined),
      reorderToday: vi.fn().mockResolvedValue(undefined),
      setQuadrant: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
    };
    db = { init: vi.fn().mockResolvedValue(undefined) };
    focusLauncher = {
      canStart: vi.fn(() => true),
      start: vi.fn().mockResolvedValue(true),
    };
    taskEditor = {
      openEdit: vi.fn(),
      openAdd: vi.fn(),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('counts open and completed work and filters by status and search text', () => {
    const open = task({ title: 'Write chapter', description: 'outline first' });
    const done = task({
      title: 'Send invoice',
      status: 'done',
      completedAt: new Date().toISOString(),
    });
    const other = task({ title: 'Book train', description: 'window seat' });
    todayBoardTasks.set([open, done, other]);
    const component = mount();

    expect(component.openCount()).toBe(2);
    expect(component.completedCount()).toBe(1);
    expect(component.filteredBoardTasks()).toHaveLength(3);

    component.statusFilter.set('open');
    expect(component.filteredBoardTasks().map((item) => item.id)).toEqual([open.id, other.id]);

    component.statusFilter.set('done');
    expect(component.filteredBoardTasks().map((item) => item.id)).toEqual([done.id]);

    component.statusFilter.set('all');
    component.onSearchInput({ target: { value: 'OUTLINE' } } as unknown as Event);
    expect(component.filteredBoardTasks().map((item) => item.id)).toEqual([open.id]);

    component.clearSearch();
    expect(component.filteredBoardTasks()).toHaveLength(3);
  });

  it('starts the next focusable task and does nothing when none can start', async () => {
    const blocked = task({ title: 'Blocked' });
    const ready = task({ title: 'Ready' });
    todayTasks.set([blocked, ready]);
    focusLauncher.canStart.mockImplementation((item: Task) => item.id === ready.id);
    const component = mount();

    expect(component.nextFocusTask()?.id).toBe(ready.id);
    await component.focusNext();
    expect(focusLauncher.start).toHaveBeenCalledWith(ready);

    todayTasks.set([]);
    focusLauncher.start.mockClear();
    await component.focusNext();
    expect(focusLauncher.start).not.toHaveBeenCalled();
  });

  it('reorders today when a card moves and only writes status when it changed', async () => {
    const first = task({ id: 'a', status: 'todo' });
    const second = task({ id: 'b', status: 'in-progress' });
    todayBoardTasks.set([first, second]);
    const component = mount();

    await component.onMoved({ task: second, status: 'in-progress', index: 0 });
    expect(taskService.setStatus).not.toHaveBeenCalled();
    expect(taskService.reorderToday).toHaveBeenCalledWith(['a', 'b']);

    taskService.reorderToday.mockClear();
    await component.onMoved({ task: second, status: 'done', index: 0 });
    expect(taskService.setStatus).toHaveBeenCalledWith(second, 'done');
    expect(taskService.reorderToday).toHaveBeenCalledTimes(1);
  });

  it('routes quadrant changes only when the quadrant differs', async () => {
    const item = task({ quadrant: 'important' });
    const component = mount();

    await component.onQuadrantRequested({ task: item, quadrant: 'important' });
    expect(taskService.setQuadrant).not.toHaveBeenCalled();

    await component.onQuadrantRequested({ task: item, quadrant: 'urgent-important' });
    expect(taskService.setQuadrant).toHaveBeenCalledWith(item.id, 'urgent-important');
  });

  it('deletes tasks, focuses through the launcher and delegates editor actions', async () => {
    const item = task();
    const component = mount();

    await component.deleteTask(item);
    expect(taskService.deleteTask).toHaveBeenCalledWith(item.id);

    await component.focusTask(item);
    expect(focusLauncher.start).toHaveBeenCalledWith(item);
    expect(component.focusedTaskId()).toBe(item.id);

    focusLauncher.start.mockResolvedValue(false);
    const other = task();
    await component.focusTask(other);
    expect(component.focusedTaskId()).toBe(item.id);

    component.editTask(item);
    expect(taskEditor.openEdit).toHaveBeenCalledWith(item);
    component.addTask();
    expect(taskEditor.openAdd).toHaveBeenCalledWith({ addToToday: true });
  });

  it('restores today focus on init and loads the day board', async () => {
    const item = task();
    saveFocusedTaskId(item.id);
    const component = mount();

    component.ngOnInit();

    expect(component.focusedTaskId()).toBe(item.id);
    await vi.waitFor(() => expect(taskService.runDailyUpkeep).toHaveBeenCalledTimes(1));
    expect(db.init).toHaveBeenCalledTimes(1);
    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    clearFocusedTaskId();
  });
});
