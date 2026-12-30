import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TaskService } from '../../src/app/core/services/task.service';
import { DbService } from '../../src/app/core/services/db.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { Task } from '../../src/app/core/models/task.model';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';

const dayKey = (offsetDays: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};

const today = dayKey(0);

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: crypto.randomUUID(),
  title: 'Test task',
  description: '',
  priority: 3,
  status: 'todo',
  quadrant: null,
  deadline: null,
  tags: [],
  recurrence: null,
  todayOrder: null,
  createdAt: new Date().toISOString(),
  completedAt: null,
  ...overrides,
});

const makeMockDb = () => ({
  init: vi.fn().mockResolvedValue(undefined),
  getTasks: vi.fn().mockResolvedValue([]),
  createTask: vi.fn().mockResolvedValue(undefined),
  updateTask: vi.fn().mockResolvedValue(undefined),
  deleteTask: vi.fn().mockResolvedValue(undefined),
  searchTasks: vi.fn().mockResolvedValue([]),
  clearStaleTodayPins: vi.fn().mockResolvedValue(undefined),
});

describe('TaskService', () => {
  let svc: TaskService;
  let mockDb: ReturnType<typeof makeMockDb>;

  /** Yesterday's timestamp, for a task written yesterday. */
  const yesterdayIso = (): string => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return date.toISOString();
  };
  const yesterdayDay = (): string => dayKey(-1);

  /** Set the carry-forward choice the way the Settings page does. */
  const setCarryForward = (enabled: boolean): void => {
    TestBed.inject(SettingsService).settings.set({
      ...DEFAULT_SETTINGS,
      carryForwardTasks: enabled,
    });
  };

  beforeEach(() => {
    mockDb = makeMockDb();
    TestBed.configureTestingModule({
      providers: [TaskService, { provide: DbService, useValue: mockDb }],
    });
    svc = TestBed.inject(TaskService);
  });

  afterEach(() => TestBed.resetTestingModule());

  // ── initial state ─────────────────────────────────────────────────────

  it('starts with empty tasks array', () => {
    expect(svc.tasks()).toHaveLength(0);
  });

  // ── loadTasks ─────────────────────────────────────────────────────────

  it('loadTasks() fetches from db and populates signal', async () => {
    const t = makeTask({ title: 'From DB' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.tasks()).toHaveLength(1);
    expect(svc.tasks()[0].title).toBe('From DB');
  });

  it('loadTasks() replaces existing tasks on subsequent calls', async () => {
    mockDb.getTasks.mockResolvedValueOnce([makeTask()]);
    await svc.loadTasks();
    mockDb.getTasks.mockResolvedValueOnce([]);
    await svc.loadTasks();
    expect(svc.tasks()).toHaveLength(0);
  });

  // ── createTask ────────────────────────────────────────────────────────

  it('createTask() calls db.createTask and adds task to signal', async () => {
    const created = await svc.createTask({ title: 'New task' });
    expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    expect(svc.tasks().find((t) => t.id === created.id)).toBeDefined();
  });

  it('createTask() assigns default status todo and priority 3', async () => {
    const created = await svc.createTask({ title: 'Task' });
    expect(created.status).toBe('todo');
    expect(created.priority).toBe(3);
    expect(created.completedAt).toBeNull();
  });

  it('createTask() uses provided priority', async () => {
    const created = await svc.createTask({ title: 'Urgent', priority: 1 });
    expect(created.priority).toBe(1);
  });

  // ── deleteTask ────────────────────────────────────────────────────────

  it('deleteTask() removes task from signal', async () => {
    const t = makeTask();
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.deleteTask(t.id);
    expect(mockDb.deleteTask).toHaveBeenCalledWith(t.id);
    expect(svc.tasks().find((x) => x.id === t.id)).toBeUndefined();
  });

  // ── updateTask ────────────────────────────────────────────────────────

  it('updateTask() persists and reflects change in signal', async () => {
    const t = makeTask();
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.updateTask({ ...t, title: 'Updated title' });
    expect(mockDb.updateTask).toHaveBeenCalled();
    expect(svc.tasks().find((x) => x.id === t.id)?.title).toBe('Updated title');
  });

  // ── toggleStatus ──────────────────────────────────────────────────────

  it('toggleStatus() cycles todo → in-progress', async () => {
    const t = makeTask({ status: 'todo' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.toggleStatus(t);
    expect(svc.tasks().find((x) => x.id === t.id)?.status).toBe('in-progress');
  });

  it('toggleStatus() cycles in-progress → done and sets completedAt', async () => {
    const t = makeTask({ status: 'in-progress' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.toggleStatus(t);
    const updated = svc.tasks().find((x) => x.id === t.id)!;
    expect(updated.status).toBe('done');
    expect(updated.completedAt).not.toBeNull();
  });

  it('toggleStatus() cycles done → todo and clears completedAt', async () => {
    const t = makeTask({ status: 'done', completedAt: new Date().toISOString() });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.toggleStatus(t);
    const updated = svc.tasks().find((x) => x.id === t.id)!;
    expect(updated.status).toBe('todo');
    expect(updated.completedAt).toBeNull();
  });

  // ── setStatus (what the board's drag & drop writes) ───────────────────

  it('setStatus() moves a task straight to the dropped status', async () => {
    const t = makeTask({ status: 'todo' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.setStatus(t, 'done');
    const updated = svc.tasks().find((x) => x.id === t.id)!;
    expect(updated.status).toBe('done');
    expect(updated.completedAt).not.toBeNull();
    expect(mockDb.updateTask).toHaveBeenCalledTimes(1);
  });

  it('setStatus() clears completedAt when a done task leaves the Done column', async () => {
    const t = makeTask({ status: 'done', completedAt: new Date().toISOString() });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.setStatus(t, 'in-progress');
    const updated = svc.tasks().find((x) => x.id === t.id)!;
    expect(updated.status).toBe('in-progress');
    expect(updated.completedAt).toBeNull();
  });

  it('setStatus() ignores a drop in the column the task is already in', async () => {
    const t = makeTask({ status: 'in-progress' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.setStatus(t, 'in-progress');
    expect(mockDb.updateTask).not.toHaveBeenCalled();
  });

  // ── todayTasks computed ───────────────────────────────────────────────

  it('todayTasks() includes tasks with today deadline', async () => {
    const t = makeTask({ deadline: today, status: 'todo' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeDefined();
  });

  it('todayTasks() excludes done tasks', async () => {
    const t = makeTask({ deadline: today, status: 'done' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeUndefined();
  });

  it('todayTasks() excludes tasks with future deadline', async () => {
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    // createdAt is yesterday so it won't match today; deadline is in the future
    const t = makeTask({
      deadline: future.toISOString().slice(0, 10),
      status: 'todo',
      createdAt: yesterday.toISOString(),
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeUndefined();
  });

  it('todayTasks() leaves a task dated for another day out, even when it was written today', async () => {
    // The import case: a sheet dated for tomorrow is tomorrow's work. Landing in
    // the app today is not the same as being today's task.
    const t = makeTask({ deadline: dayKey(1), status: 'todo' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayBoardTasks().find((x) => x.id === t.id)).toBeUndefined();
  });

  it('todayTasks() keeps an overdue task on today, where the slip is visible', async () => {
    const t = makeTask({ deadline: '2001-02-03', status: 'todo' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeDefined();
  });

  it("todayTasks() carries yesterday's unfinished work forward when the setting is on", async () => {
    setCarryForward(true);
    const t = makeTask({
      deadline: dayKey(-1),
      createdAt: yesterdayIso(),
      status: 'in-progress',
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();

    const carried = svc.todayTasks().find((x) => x.id === t.id);
    expect(carried).toBeDefined();
    expect(carried?.status).toBe('in-progress');
    expect(svc.todayBoardTasks().find((x) => x.id === t.id)?.status).toBe('in-progress');
    // Carrying forward is a view, not a rewrite: own day and status stay put.
    expect(svc.tasks()[0].deadline).toBe(dayKey(-1));
    expect(svc.tasks()[0].status).toBe('in-progress');
    expect(mockDb.updateTask).not.toHaveBeenCalled();
  });

  it("todayTasks() leaves yesterday's task off today when carry-forward is off, without closing it", async () => {
    setCarryForward(false);
    const t = makeTask({
      deadline: dayKey(-1),
      createdAt: yesterdayIso(),
      status: 'in-progress',
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();

    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeUndefined();
    expect(svc.todayBoardTasks().find((x) => x.id === t.id)).toBeUndefined();
    // History keeps the task exactly as it was left: own date, own status.
    expect(svc.tasks()[0].deadline).toBe(dayKey(-1));
    expect(svc.tasks()[0].status).toBe('in-progress');
    expect(mockDb.updateTask).not.toHaveBeenCalled();
  });

  it('defaults carry-forward off, so yesterday stays off today until the user opts in', async () => {
    const t = makeTask({
      deadline: dayKey(-1),
      createdAt: yesterdayIso(),
      status: 'in-progress',
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();

    expect(svc.todayTasks()).toHaveLength(0);
    expect(svc.todayBoardTasks()).toHaveLength(0);
    expect(svc.tasks()[0].status).toBe('in-progress');
  });

  it('todayBoardTasks() keeps a carried task finished today in Done, but drops one finished earlier', async () => {
    setCarryForward(true);
    const finishedToday = makeTask({
      title: 'finished today',
      deadline: dayKey(-1),
      createdAt: yesterdayIso(),
      status: 'done',
      completedAt: new Date().toISOString(),
    });
    const finishedEarlier = makeTask({
      title: 'finished earlier',
      deadline: dayKey(-2),
      createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
      status: 'done',
      completedAt: yesterdayIso(),
    });
    mockDb.getTasks.mockResolvedValueOnce([finishedToday, finishedEarlier]);
    await svc.loadTasks();

    expect(svc.todayBoardTasks().map((task) => task.title)).toEqual(['finished today']);
    expect(svc.todayTasks()).toHaveLength(0);
  });

  it('carry-forward does not pull future-dated or finished-earlier work onto today', async () => {
    setCarryForward(true);
    const future = makeTask({
      title: 'future',
      deadline: dayKey(3),
      createdAt: yesterdayIso(),
      status: 'todo',
    });
    const doneEarlier = makeTask({
      title: 'done earlier',
      deadline: dayKey(-1),
      createdAt: yesterdayIso(),
      status: 'done',
      completedAt: yesterdayIso(),
    });
    mockDb.getTasks.mockResolvedValueOnce([future, doneEarlier]);
    await svc.loadTasks();

    expect(svc.todayTasks()).toHaveLength(0);
    expect(svc.todayBoardTasks()).toHaveLength(0);
  });

  it('todayTasks() honours "Add to Today" over the date, because the user said so', async () => {
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const t = makeTask({
      deadline: future.toISOString().slice(0, 10),
      todayOrder: 1,
      todayOrderDate: today,
      status: 'todo',
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeDefined();
  });

  it("todayTasks() leaves yesterday's star off today, even though the position is still set", async () => {
    // The report this answers: every task finished on one day was still sitting
    // on today's board the next morning. The star ("Add to Today") was sticky:
    // `todayOrder` was written once and never expired, so yesterday's work — and
    // the import that had answered "Add to Today" for three hundred rows — was
    // still today's. A star now belongs to the day it was set on.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayDay = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const stale = makeTask({
      title: 'Finished yesterday',
      deadline: future.toISOString().slice(0, 10),
      createdAt: yesterday.toISOString(),
      todayOrder: 1,
      todayOrderDate: yesterdayDay,
      status: 'done',
      completedAt: yesterday.toISOString(),
    });

    mockDb.getTasks.mockResolvedValueOnce([stale]);
    await svc.loadTasks();

    expect(svc.todayTasks()).toHaveLength(0);
    expect(svc.todayBoardTasks()).toHaveLength(0);
  });

  // ── todayBoardTasks (the Today board keeps its Done column) ────────────

  it('todayBoardTasks() keeps done tasks so nothing vanishes out of a column', async () => {
    const t = makeTask({ deadline: today, status: 'done', completedAt: new Date().toISOString() });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayBoardTasks().find((x) => x.id === t.id)).toBeDefined();
    expect(svc.todayTasks().find((x) => x.id === t.id)).toBeUndefined();
  });

  it('todayBoardTasks() follows the day sequence: quadrant, then todayOrder', async () => {
    const later = makeTask({
      deadline: today,
      todayOrder: 2,
      todayOrderDate: today,
      title: 'Second',
    });
    const first = makeTask({
      deadline: today,
      todayOrder: 1,
      todayOrderDate: today,
      title: 'First',
    });
    mockDb.getTasks.mockResolvedValueOnce([later, first]);
    await svc.loadTasks();
    expect(svc.todayBoardTasks().map((t) => t.title)).toEqual(['First', 'Second']);
  });

  it('todayBoardTasks() leaves out tasks that are not on today', async () => {
    const future = new Date();
    future.setDate(future.getDate() + 5);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const t = makeTask({
      deadline: future.toISOString().slice(0, 10),
      createdAt: yesterday.toISOString(),
    });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    expect(svc.todayBoardTasks()).toHaveLength(0);
  });

  it('shows a task once, not twice, when a copy for another day is on today too', async () => {
    // The same work added for an earlier day and added again today, with the
    // earlier copy still starred onto today's board: both rows qualified, and
    // nothing on the cards said which was which.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const carriedOver = makeTask({
      title: 'Pay the electricity bill',
      deadline: yesterday.toISOString().slice(0, 10),
      createdAt: yesterday.toISOString(),
      todayOrder: 1,
      todayOrderDate: today,
    });
    const addedToday = makeTask({
      title: 'Pay the electricity bill',
      deadline: today,
      todayOrder: 2,
      todayOrderDate: today,
    });

    mockDb.getTasks.mockResolvedValueOnce([carriedOver, addedToday]);
    await svc.loadTasks();

    // One card on the board, and the dashboard and the timer count the same one.
    expect(svc.todayBoardTasks()).toHaveLength(1);
    expect(svc.todayTasks()).toHaveLength(1);
    // Today's own copy is the survivor: it is the one just written down, and the
    // one whose status is current.
    expect(svc.todayBoardTasks()[0].id).toBe(addedToday.id);
    // Nothing was deleted — the older row is still a task, and the Tasks page
    // files it under its own day.
    expect(svc.tasks()).toHaveLength(2);
  });

  it('treats a title that differs only in spacing or case as the same task', async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const carriedOver = makeTask({
      title: '  pay the electricity bill  ',
      deadline: yesterday.toISOString().slice(0, 10),
      createdAt: yesterday.toISOString(),
      todayOrder: 1,
      todayOrderDate: today,
    });
    const addedToday = makeTask({ title: 'Pay The Electricity Bill', deadline: today });

    mockDb.getTasks.mockResolvedValueOnce([carriedOver, addedToday]);
    await svc.loadTasks();

    expect(svc.todayBoardTasks()).toHaveLength(1);
    expect(svc.todayBoardTasks()[0].id).toBe(addedToday.id);
  });

  it('still shows two tasks that only share a day, not a title', async () => {
    const first = makeTask({ title: 'Pay the electricity bill', deadline: today });
    const second = makeTask({ title: 'Call the plumber', deadline: today });

    mockDb.getTasks.mockResolvedValueOnce([first, second]);
    await svc.loadTasks();

    expect(svc.todayBoardTasks().map((t) => t.title)).toEqual([
      'Pay the electricity bill',
      'Call the plumber',
    ]);
  });

  // ── addToToday / removeFromToday ──────────────────────────────────────

  it('addToToday() sets todayOrder to a positive number, stamped with today', async () => {
    const t = makeTask();
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.addToToday(t.id);
    const updated = svc.tasks().find((x) => x.id === t.id);
    expect(updated?.todayOrder).toBeGreaterThanOrEqual(1);
    expect(updated?.todayOrderDate).toBe(today);
  });

  it('addToToday() replaces a star left over from an earlier day', async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const staleDay = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const t = makeTask({ todayOrder: 7, todayOrderDate: staleDay });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.addToToday(t.id);
    const updated = svc.tasks().find((x) => x.id === t.id);
    expect(updated?.todayOrder).toBeGreaterThanOrEqual(1);
    expect(updated?.todayOrderDate).toBe(today);
  });

  it('addToToday() is idempotent when already in today', async () => {
    const t = makeTask({ todayOrder: 1, todayOrderDate: today });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.addToToday(t.id);
    expect(mockDb.updateTask).not.toHaveBeenCalled();
  });

  it('removeFromToday() clears both the position and the day', async () => {
    const t = makeTask({ todayOrder: 2, todayOrderDate: today });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.removeFromToday(t.id);
    const updated = svc.tasks().find((x) => x.id === t.id);
    expect(updated?.todayOrder).toBeNull();
    expect(updated?.todayOrderDate).toBeNull();
  });

  // ── setQuadrant ───────────────────────────────────────────────────────

  it('setQuadrant() updates quadrant on the task', async () => {
    const t = makeTask();
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.setQuadrant(t.id, 'urgent-important');
    expect(svc.tasks().find((x) => x.id === t.id)?.quadrant).toBe('urgent-important');
  });

  it('setQuadrant() can clear quadrant to null', async () => {
    const t = makeTask({ quadrant: 'important' });
    mockDb.getTasks.mockResolvedValueOnce([t]);
    await svc.loadTasks();
    await svc.setQuadrant(t.id, null);
    expect(svc.tasks().find((x) => x.id === t.id)?.quadrant).toBeNull();
  });

  // ── searchTasks ───────────────────────────────────────────────────────

  it('searchTasks() returns all tasks for empty query', async () => {
    const tasks = [makeTask(), makeTask()];
    mockDb.getTasks.mockResolvedValueOnce(tasks);
    await svc.loadTasks();
    const result = await svc.searchTasks('');
    expect(result).toHaveLength(2);
  });

  it('searchTasks() delegates non-empty query to db', async () => {
    const t = makeTask({ title: 'specific task' });
    mockDb.searchTasks.mockResolvedValueOnce([t]);
    const result = await svc.searchTasks('specific');
    expect(mockDb.searchTasks).toHaveBeenCalledWith('specific');
    expect(result).toHaveLength(1);
  });

  // ── expireTodayPins (a star is for one day) ───────────────────────────

  it("expireTodayPins() clears yesterday's stars and legacy stars in one quiet write", async () => {
    const pinnedToday = makeTask({ title: 'today', todayOrder: 1, todayOrderDate: today });
    const pinnedYesterday = makeTask({
      title: 'yesterday',
      todayOrder: 2,
      todayOrderDate: yesterdayDay(),
    });
    // A row written before a star had a day to carry: it cannot be today's.
    const legacy = makeTask({ title: 'legacy', todayOrder: 3 });
    mockDb.getTasks.mockResolvedValueOnce([pinnedToday, pinnedYesterday, legacy]);
    await svc.loadTasks();

    expect(await svc.expireTodayPins()).toBe(2);
    expect(mockDb.clearStaleTodayPins).toHaveBeenCalledWith(today);

    const byTitle = (title: string) => svc.tasks().find((task) => task.title === title);
    expect(byTitle('today')?.todayOrder).toBe(1);
    expect(byTitle('today')?.todayOrderDate).toBe(today);
    expect(byTitle('yesterday')?.todayOrder).toBeNull();
    expect(byTitle('yesterday')?.todayOrderDate).toBeNull();
    expect(byTitle('legacy')?.todayOrder).toBeNull();
    // Housekeeping must not stamp the tasks as freshly edited.
    expect(mockDb.updateTask).not.toHaveBeenCalled();
  });

  it('expireTodayPins() writes nothing when every star is today’s', async () => {
    const task = makeTask({ todayOrder: 1, todayOrderDate: today });
    mockDb.getTasks.mockResolvedValueOnce([task]);
    await svc.loadTasks();

    expect(await svc.expireTodayPins()).toBe(0);
    expect(mockDb.clearStaleTodayPins).not.toHaveBeenCalled();
  });

  // ── runDailyUpkeep (the one call every page makes at start-up) ────────

  it('runDailyUpkeep() clears expired stars before the rest of the day', async () => {
    const legacy = makeTask({ todayOrder: 4 });
    mockDb.getTasks.mockResolvedValueOnce([legacy]);
    await svc.loadTasks();

    await svc.runDailyUpkeep();

    expect(mockDb.clearStaleTodayPins).toHaveBeenCalledWith(today);
    expect(svc.tasks()[0].todayOrder).toBeNull();
  });

  it('runDailyUpkeep() leaves earlier days exactly as they were left — status, quadrant and date', async () => {
    setCarryForward(false);
    const history = [
      makeTask({
        title: 'open',
        deadline: yesterdayDay(),
        createdAt: yesterdayIso(),
        status: 'todo',
        quadrant: 'urgent',
      }),
      makeTask({
        title: 'doing',
        deadline: yesterdayDay(),
        createdAt: yesterdayIso(),
        status: 'in-progress',
        quadrant: 'important',
      }),
      makeTask({
        title: 'done',
        deadline: yesterdayDay(),
        createdAt: yesterdayIso(),
        status: 'done',
        completedAt: yesterdayIso(),
        quadrant: 'urgent-important',
      }),
      makeTask({
        title: 'no deadline',
        deadline: null,
        createdAt: yesterdayIso(),
        status: 'in-progress',
        quadrant: 'neither',
      }),
    ];
    mockDb.getTasks.mockResolvedValueOnce(history);
    await svc.loadTasks();

    await svc.runDailyUpkeep();

    expect(mockDb.updateTask).not.toHaveBeenCalled();
    expect(mockDb.createTask).not.toHaveBeenCalled();
    expect(
      svc.tasks().map((task) => [task.title, task.status, task.quadrant, task.deadline]),
    ).toEqual([
      ['open', 'todo', 'urgent', yesterdayDay()],
      ['doing', 'in-progress', 'important', yesterdayDay()],
      ['done', 'done', 'urgent-important', yesterdayDay()],
      ['no deadline', 'in-progress', 'neither', null],
    ]);
  });

  it('runDailyUpkeep() keeps carried work visible on today in the same state it was left in', async () => {
    setCarryForward(true);
    const open = makeTask({
      title: 'open',
      deadline: yesterdayDay(),
      createdAt: yesterdayIso(),
      status: 'todo',
    });
    const doing = makeTask({
      title: 'doing',
      deadline: yesterdayDay(),
      createdAt: yesterdayIso(),
      status: 'in-progress',
    });
    const done = makeTask({
      title: 'done',
      deadline: yesterdayDay(),
      createdAt: yesterdayIso(),
      status: 'done',
      completedAt: yesterdayIso(),
    });
    mockDb.getTasks.mockResolvedValueOnce([open, doing, done]);
    await svc.loadTasks();

    await svc.runDailyUpkeep();

    expect(mockDb.updateTask).not.toHaveBeenCalled();
    expect(svc.todayTasks().map((task) => [task.title, task.status])).toEqual([
      ['open', 'todo'],
      ['doing', 'in-progress'],
    ]);
    // All three still live on yesterday's date, in their original states.
    expect(svc.tasks().map((task) => [task.title, task.status, task.deadline])).toEqual([
      ['open', 'todo', yesterdayDay()],
      ['doing', 'in-progress', yesterdayDay()],
      ['done', 'done', yesterdayDay()],
    ]);
  });

  // ── recurring tasks (today's instance, and no duplicates) ─────────────

  describe('recurring tasks', () => {
    /** Saturday 26 December 2026, local time. */
    const NOW = new Date(2026, 11, 26, 9, 0, 0);
    const RECUR_TODAY = '2026-12-26';

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const localIso = (year: number, month: number, day: number): string =>
      new Date(year, month - 1, day, 9, 0, 0).toISOString();

    it('generates today’s instance from a daily template, even when the template is marked done', async () => {
      const template = makeTask({
        title: 'Stand-up',
        description: 'Daily sync',
        priority: 1,
        quadrant: 'urgent-important',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        status: 'done',
        completedAt: localIso(2026, 12, 25),
        tags: ['work'],
        recurrence: { frequency: 'daily', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([template]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      const instances = svc.tasks().filter((task) => task.id !== template.id);
      expect(instances).toHaveLength(1);
      expect(instances[0]).toMatchObject({
        title: 'Stand-up',
        description: 'Daily sync',
        priority: 1,
        quadrant: 'urgent-important',
        status: 'todo',
        deadline: RECUR_TODAY,
        recurrence: { frequency: 'daily', interval: 1 },
      });
      expect(instances[0].tags).toEqual(['work', 'recurring']);
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
      // The template itself is untouched on yesterday's date in Done.
      expect(template.status).toBe('done');
      expect(template.deadline).toBe('2026-12-25');
    });

    it('keeps the repeat rule on a generated occurrence without treating it as another template', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        recurrence: { frequency: 'daily', interval: 1 },
        tags: ['work'],
      });
      mockDb.getTasks.mockResolvedValueOnce([template]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();
      await svc.generateRecurringInstances();

      const occurrences = svc.tasks().filter((task) => task.id !== template.id);
      expect(occurrences).toHaveLength(1);
      expect(occurrences[0]).toMatchObject({
        title: 'Stand-up',
        recurrence: { frequency: 'daily', interval: 1 },
      });
      expect(occurrences[0].tags).toContain('recurring');
      // The occurrence carries the rule for display, but only the original
      // template is allowed to create the next day's card.
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    });

    it('repairs older occurrences that were stored without a repeat rule', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      const olderOccurrence = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-24',
        createdAt: localIso(2026, 12, 24),
        recurrence: null,
        tags: ['recurring'],
      });
      mockDb.getTasks.mockResolvedValueOnce([template, olderOccurrence]);
      await svc.loadTasks();

      await svc.runDailyUpkeep();

      expect(svc.tasks().find((task) => task.id === olderOccurrence.id)?.recurrence).toEqual({
        frequency: 'daily',
        interval: 1,
      });
      // The repaired card still does not act as a second template.
      expect(
        svc.tasks().filter((task) => task.title === 'Stand-up' && task.deadline === RECUR_TODAY),
      ).toHaveLength(1);
    });

    it('editing No repeat on an occurrence stops the whole series', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      const occurrence = makeTask({
        title: 'Stand-up',
        deadline: RECUR_TODAY,
        createdAt: NOW.toISOString(),
        recurrence: { frequency: 'daily', interval: 1 },
        tags: ['recurring'],
      });
      mockDb.getTasks.mockResolvedValueOnce([template, occurrence]);
      await svc.loadTasks();

      await svc.updateTask({ ...occurrence, recurrence: null });

      expect(svc.tasks().find((task) => task.id === occurrence.id)?.recurrence).toBeNull();
      expect(svc.tasks().find((task) => task.id === template.id)?.recurrence).toBeNull();
    });

    it('editing No repeat on the template clears the occurrence’s repeat badge too', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      const occurrence = makeTask({
        title: 'Stand-up',
        deadline: RECUR_TODAY,
        createdAt: NOW.toISOString(),
        recurrence: { frequency: 'daily', interval: 1 },
        tags: ['recurring'],
      });
      mockDb.getTasks.mockResolvedValueOnce([template, occurrence]);
      await svc.loadTasks();

      await svc.updateTask({ ...template, recurrence: null });

      expect(svc.tasks().find((task) => task.id === occurrence.id)?.recurrence).toBeNull();
    });

    it('does not duplicate today’s instance when upkeep runs again', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([template]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();
      await svc.generateRecurringInstances();

      expect(svc.tasks().filter((task) => task.title === 'Stand-up')).toHaveLength(2);
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    });

    it('treats a recurring task dated today as today’s occurrence instead of adding a copy', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: RECUR_TODAY,
        createdAt: NOW.toISOString(),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([template]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(mockDb.createTask).not.toHaveBeenCalled();
    });

    it('does not start a future-dated recurring task before its own day', async () => {
      const futureTemplate = makeTask({
        title: 'New year review',
        deadline: '2027-01-01',
        createdAt: NOW.toISOString(),
        recurrence: { frequency: 'daily', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([futureTemplate]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(mockDb.createTask).not.toHaveBeenCalled();
    });

    it('does not generate a recurring instance past its end date', async () => {
      const ended = makeTask({
        title: 'Old habit',
        deadline: '2026-12-20',
        createdAt: localIso(2026, 12, 20),
        recurrence: { frequency: 'daily', interval: 1, endDate: '2026-12-25' },
      });
      mockDb.getTasks.mockResolvedValueOnce([ended]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(mockDb.createTask).not.toHaveBeenCalled();
    });

    it('weekly without chosen days repeats on the start day’s weekday', async () => {
      const dueToday = makeTask({
        title: 'Weekend review',
        deadline: '2026-12-19', // Saturday, a week before today
        createdAt: localIso(2026, 12, 19),
        recurrence: { frequency: 'weekly', interval: 1 },
      });
      const wrongWeekday = makeTask({
        title: 'Monday review',
        deadline: '2026-12-21', // Monday
        createdAt: localIso(2026, 12, 21),
        recurrence: { frequency: 'weekly', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([dueToday, wrongWeekday]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(
        svc
          .tasks()
          .filter((task) => task.id !== dueToday.id && task.id !== wrongWeekday.id)
          .map((task) => task.title),
      ).toEqual(['Weekend review']);
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    });

    it('weekly with chosen days repeats only on those days', async () => {
      const saturday = makeTask({
        title: 'Saturday chore',
        deadline: '2026-12-20',
        createdAt: localIso(2026, 12, 20),
        recurrence: { frequency: 'weekly', interval: 1, days: [6] },
      });
      const friday = makeTask({
        title: 'Friday chore',
        deadline: '2026-12-20',
        createdAt: localIso(2026, 12, 20),
        recurrence: { frequency: 'weekly', interval: 1, days: [5] },
      });
      mockDb.getTasks.mockResolvedValueOnce([saturday, friday]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(
        svc
          .tasks()
          .filter((task) => task.id !== saturday.id && task.id !== friday.id)
          .map((task) => task.title),
      ).toEqual(['Saturday chore']);
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    });

    it('monthly repeats on the start day’s day of the month', async () => {
      const dueToday = makeTask({
        title: 'Monthly report',
        deadline: '2026-11-26',
        createdAt: localIso(2026, 11, 26),
        recurrence: { frequency: 'monthly', interval: 1 },
      });
      const wrongDay = makeTask({
        title: 'Monthly invoice',
        deadline: '2026-11-25',
        createdAt: localIso(2026, 11, 25),
        recurrence: { frequency: 'monthly', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([dueToday, wrongDay]);
      await svc.loadTasks();

      await svc.generateRecurringInstances();

      expect(
        svc
          .tasks()
          .filter((task) => task.id !== dueToday.id && task.id !== wrongDay.id)
          .map((task) => task.title),
      ).toEqual(['Monthly report']);
      expect(mockDb.createTask).toHaveBeenCalledTimes(1);
    });

    it('upkeep generates today’s recurring instance without touching earlier occurrences', async () => {
      const template = makeTask({
        title: 'Stand-up',
        deadline: '2026-12-25',
        createdAt: localIso(2026, 12, 25),
        status: 'in-progress',
        recurrence: { frequency: 'daily', interval: 1 },
      });
      mockDb.getTasks.mockResolvedValueOnce([template]);
      await svc.loadTasks();

      await svc.runDailyUpkeep();

      expect(template.status).toBe('in-progress');
      expect(template.deadline).toBe('2026-12-25');
      expect(mockDb.updateTask).not.toHaveBeenCalled();
      expect(svc.tasks().filter((task) => task.title === 'Stand-up')).toHaveLength(2);
    });
  });

  // ── focusQuadrant (which quadrant the start-focus button follows) ─────────

  it('focusQuadrant() is null when no open work has a quadrant', async () => {
    mockDb.getTasks.mockResolvedValueOnce([
      makeTask({ title: 'unassigned' }),
      makeTask({ title: 'done', quadrant: 'urgent-important', status: 'done' }),
    ]);
    await svc.loadTasks();

    expect(svc.focusQuadrant()).toBeNull();
  });

  it('focusQuadrant() follows Do First before the later quadrants', async () => {
    mockDb.getTasks.mockResolvedValueOnce([
      makeTask({ title: 'schedule', quadrant: 'important' }),
      makeTask({ title: 'do first', quadrant: 'urgent-important' }),
      makeTask({ title: 'delegate', quadrant: 'urgent' }),
    ]);
    await svc.loadTasks();

    expect(svc.focusQuadrant()).toBe('urgent-important');
  });

  it('focusQuadrant() moves on when the current quadrant has no open work left', async () => {
    mockDb.getTasks.mockResolvedValueOnce([
      makeTask({ title: 'finished', quadrant: 'urgent-important', status: 'done' }),
      makeTask({ title: 'next', quadrant: 'important' }),
    ]);
    await svc.loadTasks();

    expect(svc.focusQuadrant()).toBe('important');
  });

  it('focusQuadrant() skips an empty quadrant instead of reporting it', async () => {
    mockDb.getTasks.mockResolvedValueOnce([makeTask({ title: 'delegate', quadrant: 'urgent' })]);
    await svc.loadTasks();

    expect(svc.focusQuadrant()).toBe('urgent');
  });
});
