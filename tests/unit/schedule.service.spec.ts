import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DbService } from '../../src/app/core/services/db.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import { Task } from '../../src/app/core/models/task.model';
import { localDayKey } from '../../src/app/core/utils/task-day.util';

const dayKey = (offsetDays: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return localDayKey(date);
};

const yesterdayStamp = (): string => {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return date.toISOString();
};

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

describe('ScheduleService today queue', () => {
  let schedule: ScheduleService;
  let taskService: TaskService;
  let settings: SettingsService;
  let mockDb: ReturnType<typeof makeMockDb>;

  function makeMockDb() {
    return {
      getTasks: vi.fn().mockResolvedValue([]),
      createTask: vi.fn().mockResolvedValue(undefined),
      updateTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      searchTasks: vi.fn().mockResolvedValue([]),
      clearStaleTodayPins: vi.fn().mockResolvedValue(undefined),
      getAppState: vi.fn().mockResolvedValue(null),
      setAppState: vi.fn().mockResolvedValue(undefined),
      saveSettings: vi.fn().mockResolvedValue(undefined),
    };
  }

  const setCarryForward = (enabled: boolean): void => {
    settings.settings.set({ ...DEFAULT_SETTINGS, carryForwardTasks: enabled });
  };

  const yesterdayCarried = () =>
    makeTask({
      title: 'Yesterday open',
      deadline: dayKey(-1),
      createdAt: yesterdayStamp(),
      status: 'in-progress',
      quadrant: 'urgent-important',
    });

  const todayTask = () =>
    makeTask({
      title: 'Today task',
      deadline: dayKey(0),
      createdAt: new Date().toISOString(),
      status: 'todo',
      quadrant: 'urgent-important',
    });

  beforeEach(() => {
    mockDb = makeMockDb();
    TestBed.configureTestingModule({
      providers: [
        ScheduleService,
        TaskService,
        SettingsService,
        { provide: DbService, useValue: mockDb },
      ],
    });
    schedule = TestBed.inject(ScheduleService);
    taskService = TestBed.inject(TaskService);
    settings = TestBed.inject(SettingsService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('keeps yesterday out of today’s quadrant queue when carry-forward is off', async () => {
    const carried = yesterdayCarried();
    const today = todayTask();
    mockDb.getTasks.mockResolvedValueOnce([carried, today]);
    setCarryForward(false);
    await taskService.loadTasks();

    expect(schedule.tasksInQuadrant('urgent-important').map((task) => task.id)).toEqual([today.id]);
  });

  it('includes carried work on today’s quadrant queue only when the user opted in', async () => {
    const carried = yesterdayCarried();
    const today = todayTask();
    mockDb.getTasks.mockResolvedValueOnce([carried, today]);
    setCarryForward(true);
    await taskService.loadTasks();

    expect(schedule.tasksInQuadrant('urgent-important').map((task) => task.id)).toEqual([
      carried.id,
      today.id,
    ]);
  });

  it('starts on the user’s local calendar day rather than the UTC date', () => {
    expect(schedule.selectedDate()).toBe(localDayKey());
  });

  it('reloads stored defaults on a forced load, as a backup restore needs', async () => {
    mockDb.getAppState.mockClear();
    schedule.prefs.set({ dayStart: 600, dayEnd: 720 });
    await schedule.load();
    const afterFirstLoad = mockDb.getAppState.mock.calls.length;

    // A second ordinary load does not re-read storage.
    await schedule.load();
    expect(mockDb.getAppState.mock.calls.length).toBe(afterFirstLoad);

    // A forced reload re-reads the (now empty) store and resets preferences.
    await schedule.load(true);
    expect(mockDb.getAppState.mock.calls.length).toBe(afterFirstLoad + 2);
    expect(schedule.prefs()).toEqual({ dayStart: 9 * 60, dayEnd: 18 * 60 });
  });
});
