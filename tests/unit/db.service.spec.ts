import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DbService } from '../../src/app/core/services/db.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import { Task } from '../../src/app/core/models/task.model';
import { PomodoroSession } from '../../src/app/core/models/session.model';
import { Goal } from '../../src/app/core/models/goal.model';
import { REMINDERS_STORAGE_KEY } from '../../src/app/core/constants/reminder.constants';
import { StandingReminder } from '../../src/app/core/models/reminder.model';
import { WaterEntry } from '../../src/app/core/models/water.model';

// All tests run in browser/localStorage fallback mode (no Tauri plugin available).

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

const makeSession = (overrides: Partial<PomodoroSession> = {}): PomodoroSession => ({
  id: crypto.randomUUID(),
  taskId: null,
  type: 'work',
  durationPlanned: 1500,
  durationActual: 1500,
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  interrupted: false,
  ...overrides,
});

describe('DbService (browser/localStorage mode)', () => {
  let db: DbService;

  beforeEach(() => {
    localStorage.clear();
    db = new DbService();
  });

  // ── init ─────────────────────────────────────────────────────────────

  it('init() sets browser fallback when Tauri plugin is absent', async () => {
    await db.init();
    const s = await db.getSettings();
    expect(s).toBeDefined();
  });

  it('init() is idempotent (safe to call multiple times)', async () => {
    await db.init();
    await db.init();
    const s = await db.getSettings();
    expect(s).toBeDefined();
  });

  it('does not reach for the SQL plugin outside the desktop app', async () => {
    // The browser build used to ask `@tauri-apps/plugin-sql` for a connection
    // anyway, and the TypeError it got back from a missing `__TAURI_INTERNALS__`
    // was caught only to be printed on every visit — a red stack for the normal
    // path. Nothing here may fail: the store is chosen before the plugin is asked.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});

    try {
      await db.init();

      expect(warn).not.toHaveBeenCalled();
      expect(db.failure()).toBeNull();
      expect(db.welcomed()).toBe(true);

      // And the store it chose really is localStorage.
      await db.createTask(makeTask({ title: 'chosen before asking' }));
      expect(localStorage.getItem('deepwork_tasks')).toContain('chosen before asking');
    } finally {
      warn.mockRestore();
      info.mockRestore();
    }
  });

  // ── Settings ──────────────────────────────────────────────────────────

  it('getSettings() returns DEFAULT_SETTINGS when nothing stored', async () => {
    await db.init();
    const s = await db.getSettings();
    expect(s.workDuration).toBe(DEFAULT_SETTINGS.workDuration);
    expect(s.shortBreak).toBe(DEFAULT_SETTINGS.shortBreak);
    expect(s.longBreak).toBe(DEFAULT_SETTINGS.longBreak);
    expect(s.sessionsBeforeLongBreak).toBe(DEFAULT_SETTINGS.sessionsBeforeLongBreak);
    expect(s.notificationSound).toBe(DEFAULT_SETTINGS.notificationSound);
  });

  it('saveSettings() / getSettings() roundtrip', async () => {
    await db.init();
    const custom = {
      ...DEFAULT_SETTINGS,
      workDuration: 3000,
      notificationSound: 'chime' as const,
    };
    await db.saveSettings(custom);
    const loaded = await db.getSettings();
    expect(loaded.workDuration).toBe(3000);
    expect(loaded.notificationSound).toBe('chime');
  });

  it('keeps the water reminder preferences, and ignores values it did not offer', async () => {
    await db.init();
    const chosen = {
      ...DEFAULT_SETTINGS,
      waterReminders: true,
      waterStart: '07:30',
      waterEnd: '16:45',
      waterIntervalMinutes: 45,
      waterAmountMl: 750,
      waterGoalMl: 3000,
      waterAutoLogWhenMinimized: false,
    };
    await db.saveSettings(chosen);

    const loaded = await db.getSettings();
    expect(loaded.waterReminders).toBe(true);
    expect(loaded.waterStart).toBe('07:30');
    expect(loaded.waterEnd).toBe('16:45');
    expect(loaded.waterIntervalMinutes).toBe(45);
    expect(loaded.waterAmountMl).toBe(750);
    expect(loaded.waterGoalMl).toBe(3000);
    expect(loaded.waterAutoLogWhenMinimized).toBe(false);

    // A window that cannot be read, and a cadence that is not on the menu,
    // fall back to the defaults rather than to a reminder at 03:00.
    await db.saveSettings({
      ...chosen,
      waterStart: 'soon',
      waterIntervalMinutes: 7,
      waterAutoLogWhenMinimized: 'yes' as unknown as boolean,
    });
    const repaired = await db.getSettings();
    expect(repaired.waterStart).toBe(DEFAULT_SETTINGS.waterStart);
    expect(repaired.waterIntervalMinutes).toBe(DEFAULT_SETTINGS.waterIntervalMinutes);
    // A hand-edited store cannot decide for the user either.
    expect(repaired.waterAutoLogWhenMinimized).toBe(DEFAULT_SETTINGS.waterAutoLogWhenMinimized);
  });

  it('starts with the water reminder off, counting 50 ml when it is turned on', async () => {
    await db.init();
    const s = await db.getSettings();

    // Off by default: the app offers the reminder instead of ringing uninvited.
    expect(s.waterReminders).toBe(false);
    expect(s.waterAmountMl).toBe(50);
    expect(s.waterGoalMl).toBe(2000);
    // A minimised window is left alone until the user asks otherwise.
    expect(s.waterAutoLogWhenMinimized).toBe(true);
  });

  it('keeps the stand-and-walk preferences, and repairs values it did not offer', async () => {
    await db.init();
    const chosen = {
      ...DEFAULT_SETTINGS,
      movementReminders: true,
      movementStart: '08:15',
      movementEnd: '17:30',
      movementIntervalMinutes: 30,
    };
    await db.saveSettings(chosen);

    const loaded = await db.getSettings();
    expect(loaded.movementReminders).toBe(true);
    expect(loaded.movementStart).toBe('08:15');
    expect(loaded.movementEnd).toBe('17:30');
    expect(loaded.movementIntervalMinutes).toBe(30);

    // A window that cannot be read, and a cadence that is not on the menu, fall
    // back to the defaults rather than to a reminder at 03:00 every 17 minutes.
    await db.saveSettings({
      ...chosen,
      movementStart: 'later',
      movementIntervalMinutes: 17,
      movementReminders: 'yes' as unknown as boolean,
    });
    const repaired = await db.getSettings();
    expect(repaired.movementStart).toBe(DEFAULT_SETTINGS.movementStart);
    expect(repaired.movementIntervalMinutes).toBe(DEFAULT_SETTINGS.movementIntervalMinutes);
    expect(repaired.movementReminders).toBe(DEFAULT_SETTINGS.movementReminders);
  });

  it('starts the stand-and-walk reminder off, at its everyday cadence', async () => {
    await db.init();
    const s = await db.getSettings();

    // Off by default, like the water reminder: the cadence is ready for when the
    // user accepts the offer, but nothing is scheduled until they do.
    expect(s.movementReminders).toBe(false);
    expect(s.movementStart).toBe('09:00');
    expect(s.movementEnd).toBe('18:00');
    expect(s.movementIntervalMinutes).toBe(45);
  });

  it('round-trips the carry-forward choice, and defaults it to off', async () => {
    await db.init();
    // Nothing stored yet: carrying yesterday's unfinished work onto today is an
    // explicit opt-in, so the app starts with it off.
    expect((await db.getSettings()).carryForwardTasks).toBe(false);

    await db.saveSettings({ ...DEFAULT_SETTINGS, carryForwardTasks: true });
    expect((await db.getSettings()).carryForwardTasks).toBe(true);

    await db.saveSettings({ ...DEFAULT_SETTINGS, carryForwardTasks: false });
    expect((await db.getSettings()).carryForwardTasks).toBe(false);

    // A store holding something that is not a boolean falls back to the
    // default rather than letting a stray string decide what happens to work.
    localStorage.setItem(
      'deepwork_settings',
      JSON.stringify({ ...DEFAULT_SETTINGS, carryForwardTasks: 'nope' }),
    );
    expect((await db.getSettings()).carryForwardTasks).toBe(DEFAULT_SETTINGS.carryForwardTasks);
  });

  it('migrates an old browser store that carried the previous on-by-default value', async () => {
    await db.init();
    localStorage.setItem(
      'deepwork_settings',
      JSON.stringify({ ...DEFAULT_SETTINGS, carryForwardTasks: true }),
    );

    expect((await db.getSettings()).carryForwardTasks).toBe(false);
    // The correction is one-time: an explicit choice saved afterwards survives.
    await db.saveSettings({ ...DEFAULT_SETTINGS, carryForwardTasks: true });
    expect((await db.getSettings()).carryForwardTasks).toBe(true);
  });

  // ── Water ─────────────────────────────────────────────────────────────

  it('adds drinks and reads the day back', async () => {
    await db.init();
    const today = new Date();
    await db.addWaterEntry({ id: 'w1', amountMl: 500, loggedAt: today.toISOString() });
    await db.addWaterEntry({ id: 'w2', amountMl: 250, loggedAt: today.toISOString() });

    const rows = await db.getWaterIntakeSince(new Date(today.setHours(0, 0, 0, 0)).toISOString());

    expect(rows.map((row) => row.amountMl)).toEqual([500, 250]);
  });

  it('leaves yesterday out of the current day', async () => {
    await db.init();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await db.addWaterEntry({ id: 'old', amountMl: 500, loggedAt: yesterday.toISOString() });
    await db.addWaterEntry({ id: 'new', amountMl: 250, loggedAt: new Date().toISOString() });

    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const rows = await db.getWaterIntakeSince(midnight.toISOString());

    expect(rows.map((row) => row.id)).toEqual(['new']);
  });

  it('removes a drink that was logged by mistake', async () => {
    await db.init();
    await db.addWaterEntry({ id: 'w1', amountMl: 500, loggedAt: new Date().toISOString() });

    await db.deleteWaterEntry('w1');

    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    expect(await db.getWaterIntakeSince(midnight.toISOString())).toHaveLength(0);
  });

  // ── Tasks ─────────────────────────────────────────────────────────────

  it('getTasks() returns empty array when nothing stored', async () => {
    await db.init();
    const tasks = await db.getTasks();
    expect(Array.isArray(tasks)).toBe(true);
    expect(tasks).toHaveLength(0);
  });

  it('createTask() / getTasks() roundtrip', async () => {
    await db.init();
    const t = makeTask({ title: 'Buy milk' });
    await db.createTask(t);
    const tasks = await db.getTasks();
    expect(tasks.find((x: Task) => x.id === t.id)).toBeDefined();
    expect(tasks.find((x: Task) => x.id === t.id)?.title).toBe('Buy milk');
  });

  it('updateTask() persists changes', async () => {
    await db.init();
    const t = makeTask();
    await db.createTask(t);
    await db.updateTask({ ...t, title: 'Updated', status: 'done' });
    const tasks = await db.getTasks();
    const found = tasks.find((x: Task) => x.id === t.id);
    expect(found?.title).toBe('Updated');
    expect(found?.status).toBe('done');
  });

  it('deleteTask() removes task', async () => {
    await db.init();
    const t = makeTask();
    await db.createTask(t);
    await db.deleteTask(t.id);
    const tasks = await db.getTasks();
    expect(tasks.find((x: Task) => x.id === t.id)).toBeUndefined();
  });

  it('clearStaleTodayPins() keeps today’s stars and clears older or undated ones', async () => {
    await db.init();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}`;
    const pinnedToday = makeTask({ title: 'today', todayOrder: 1, todayOrderDate: today });
    const pinnedYesterday = makeTask({
      title: 'yesterday',
      todayOrder: 2,
      todayOrderDate: '2026-01-01',
    });
    const legacy = makeTask({ title: 'legacy', todayOrder: 3 });
    await db.createTask(pinnedToday);
    await db.createTask(pinnedYesterday);
    await db.createTask(legacy);

    await db.clearStaleTodayPins(today);

    const tasks = await db.getTasks();
    const byTitle = (title: string) => tasks.find((task: Task) => task.title === title);
    expect(byTitle('today')?.todayOrder).toBe(1);
    expect(byTitle('today')?.todayOrderDate).toBe(today);
    expect(byTitle('yesterday')?.todayOrder).toBeNull();
    expect(byTitle('yesterday')?.todayOrderDate).toBeNull();
    expect(byTitle('legacy')?.todayOrder).toBeNull();
    // The task itself survives; only the expired star is forgotten.
    expect(tasks).toHaveLength(3);
  });

  it('can create and retrieve multiple tasks', async () => {
    await db.init();
    const t1 = makeTask({ title: 'Task A' });
    const t2 = makeTask({ title: 'Task B' });
    await db.createTask(t1);
    await db.createTask(t2);
    const tasks = await db.getTasks();
    expect(tasks.length).toBeGreaterThanOrEqual(2);
  });

  // ── Sessions ──────────────────────────────────────────────────────────

  it('getTodaySessions() returns empty array initially', async () => {
    await db.init();
    const sessions = await db.getTodaySessions();
    expect(Array.isArray(sessions)).toBe(true);
  });

  it('saveSession() / getTodaySessions() roundtrip', async () => {
    await db.init();
    const s = makeSession({ taskId: 'task-1', taskTitle: 'Code review' });
    await db.saveSession(s);
    const sessions = await db.getTodaySessions();
    const found = sessions.find((x: PomodoroSession) => x.id === s.id);
    expect(found).toBeDefined();
    // The name travels with the session so a later task deletion cannot erase it.
    expect(found?.taskTitle).toBe('Code review');
  });

  it('getAllSessions() includes all persisted sessions', async () => {
    await db.init();
    const s1 = makeSession({ type: 'work' });
    const s2 = makeSession({ type: 'short-break' });
    await db.saveSession(s1);
    await db.saveSession(s2);
    const all = await db.getAllSessions();
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  // ── Timer state ───────────────────────────────────────────────────────

  it('getTimerState() returns null initially', async () => {
    await db.init();
    const state = await db.getTimerState();
    expect(state).toBeNull();
  });

  it('saveTimerState() / getTimerState() roundtrip', async () => {
    await db.init();
    const state = {
      isRunning: false,
      type: 'work' as const,
      remainingSeconds: 900,
      taskId: null,
      sessionCount: 2,
      startedAt: null,
      lastActiveDate: null,
    };
    await db.saveTimerState(state);
    const loaded = await db.getTimerState();
    expect(loaded?.remainingSeconds).toBe(900);
    expect(loaded?.sessionCount).toBe(2);
    expect(loaded?.isRunning).toBe(false);
  });

  // ── Habits ────────────────────────────────────────────────────────────

  it('getHabits() returns empty array initially', async () => {
    await db.init();
    const habits = await db.getHabits();
    expect(Array.isArray(habits)).toBe(true);
    expect(habits).toHaveLength(0);
  });

  it('createHabit() / getHabits() roundtrip', async () => {
    await db.init();
    const habit = {
      id: crypto.randomUUID(),
      name: 'Meditate',
      icon: '🧘',
      targetFrequency: 'daily',
      createdAt: new Date().toISOString(),
    };
    await db.createHabit(habit);
    const habits = await db.getHabits();
    expect(habits.find((h: any) => h.id === habit.id)).toBeDefined();
    expect(habits.find((h: any) => h.id === habit.id)?.name).toBe('Meditate');
  });

  it('deleteHabit() removes habit', async () => {
    await db.init();
    const habit = {
      id: crypto.randomUUID(),
      name: 'Exercise',
      icon: '💪',
      targetFrequency: 'daily',
      createdAt: new Date().toISOString(),
    };
    await db.createHabit(habit);
    await db.deleteHabit(habit.id);
    const habits = await db.getHabits();
    expect(habits.find((h: any) => h.id === habit.id)).toBeUndefined();
  });

  // ── Goals ─────────────────────────────────────────────────────────────

  const makeGoal = (overrides: Partial<Goal> = {}): Goal => ({
    id: crypto.randomUUID(),
    name: 'Ship the next milestone',
    why: 'High-leverage work.',
    domain: 'professional',
    startDate: '2026-12-16',
    endDate: '2026-12-30',
    frequency: { cadence: 'weekly', interval: 1, days: [1, 3, 5], sessionsPerWeek: 3, note: '' },
    breakdownMethod: 'weekly-sprints',
    breakdownNote: 'Three checkpoints.',
    milestones: [
      { id: 'ms-1', title: 'Define the finish line', targetDate: '2026-12-21', done: false },
    ],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 72,
    origin: 'manual',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  });

  it('creates, reads and updates goals in the browser store', async () => {
    await db.init();
    const goal = makeGoal({ id: 'goal-1' });
    await db.createGoal(goal);
    await db.createGoal(makeGoal({ id: 'goal-2', name: 'Second' }));

    expect((await db.getGoals()).map((item) => item.id)).toEqual(['goal-2', 'goal-1']);

    await db.updateGoal({ ...goal, name: 'Renamed goal', focusAlignment: 88 });
    const updated = (await db.getGoals()).find((item) => item.id === 'goal-1');
    expect(updated?.name).toBe('Renamed goal');
    expect(updated?.focusAlignment).toBe(88);
    expect(updated?.frequency.days).toEqual([1, 3, 5]);
    expect(updated?.milestones[0].title).toBe('Define the finish line');
  });

  it('deleting a parent goal promotes its children to top-level', async () => {
    await db.init();
    const parent = makeGoal({ id: 'parent' });
    const child = makeGoal({ id: 'child', parentId: 'parent', name: 'Child' });
    await db.createGoal(parent);
    await db.createGoal(child);

    await db.deleteGoal('parent');
    const goals = await db.getGoals();
    expect(goals.map((goal) => goal.id)).toEqual(['child']);
    expect(goals[0].parentId).toBeNull();
  });

  it('exports, imports and clears goals with the rest of the backup', async () => {
    await db.init();
    const goal = makeGoal({ id: 'goal-export' });
    await db.createGoal(goal);

    const backup = await db.exportAll();
    expect(backup.goals).toHaveLength(1);
    expect(backup.goals[0].id).toBe('goal-export');

    await db.clearAllData();
    expect(await db.getGoals()).toEqual([]);

    await db.importBackup(backup);
    expect((await db.getGoals())[0]).toMatchObject({
      id: 'goal-export',
      name: goal.name,
      focusAlignment: 72,
    });
    expect((await db.getGoals())[0].milestones).toHaveLength(1);
  });

  it('exports, restores and clears breakdown completion state with the backup', async () => {
    await db.init();
    await db.setAppState('goal_plan_done', { doneIds: ['plan:goal-1:b:1'] });

    const backup = await db.exportAll();
    expect(backup.goalPlanDone).toEqual({ doneIds: ['plan:goal-1:b:1'] });

    await db.clearAllData();
    expect(await db.getAppState('goal_plan_done', null)).toEqual({ doneIds: [] });

    await db.importBackup(backup);
    expect(await db.getAppState('goal_plan_done', null)).toEqual({
      doneIds: ['plan:goal-1:b:1'],
    });
  });

  it('exports, restores and clears daily breakdown status and actual tracking with the backup', async () => {
    await db.init();
    const payload = {
      sessions: {
        'daily:task-1:step:1': { status: 'COMPLETED', actualMinutes: 22 },
        'daily:task-1:step:2': { status: 'IN_PROGRESS', actualMinutes: 5 },
      },
    };
    await db.setAppState('daily_breakdown', payload);

    const backup = await db.exportAll();
    expect(backup.dailyBreakdown).toEqual(payload);

    await db.clearAllData();
    expect(await db.getAppState('daily_breakdown', null)).toEqual({ sessions: {} });

    await db.importBackup(backup);
    expect(await db.getAppState('daily_breakdown', null)).toEqual(payload);

    // Older backups without dailyBreakdown keep the cleared default state.
    await db.clearAllData();
    await db.importBackup({ goals: [] });
    expect(await db.getAppState('daily_breakdown', null)).toEqual({ sessions: {} });
  });

  it('exports, restores and clears progress preferences, disruptions and check-in history with the backup', async () => {
    await db.init();
    const payload = {
      preferences: { focusBlockMinutes: 50, energyPeak: 'afternoon' },
      disruptions: [
        {
          id: 'disruption:flu',
          kind: 'sickness',
          label: 'Flu',
          startDate: '2026-12-17',
          endDate: '2026-12-19',
          capacityPercent: 0,
          notes: '',
          createdAt: '2026-12-17T08:00:00.000Z',
        },
      ],
      feedback: [],
      appliedReschedules: [],
      sentTriggerKeys: ['deadline-risk:goal:g1:2026-12-17'],
      checkInLog: [],
    };
    await db.setAppState('progress_state', payload);

    const backup = await db.exportAll();
    expect(backup.progressState).toEqual(payload);

    await db.clearAllData();
    expect(await db.getAppState('progress_state', 'missing')).toBeNull();

    await db.importBackup(backup);
    expect(await db.getAppState('progress_state', null)).toEqual(payload);

    // Older backups without progressState keep the cleared default state.
    await db.clearAllData();
    await db.importBackup({ goals: [] });
    expect(await db.getAppState('progress_state', 'missing')).toBeNull();
  });

  it('imports parent goals before their children regardless of backup order', async () => {
    await db.init();
    const child = makeGoal({ id: 'child', parentId: 'parent', name: 'Child' });
    const parent = makeGoal({ id: 'parent', name: 'Parent' });
    const callOrder: string[] = [];
    const createSpy = vi.spyOn(db, 'createGoal').mockImplementation(async (goal: Goal) => {
      callOrder.push(goal.id);
    });

    await db.importBackup({ goals: [child, parent] });
    expect(callOrder).toEqual(['parent', 'child']);
    createSpy.mockRestore();
  });

  it('stores offline voice vocabulary and dictionary cache rows locally', async () => {
    await db.init();
    const vocabulary = [
      {
        id: 'vocab:1',
        term: 'Kubernetes',
        weight: 8,
        kind: 'technical' as const,
        language: 'en' as const,
        variants: ['kuber netties'],
        builtIn: false,
      },
      {
        id: 'builtin:deepwork',
        term: 'DeepWork',
        weight: 10,
        kind: 'deepwork' as const,
        language: 'en' as const,
        variants: [],
        builtIn: true,
      },
    ];
    await db.replaceVoiceVocabulary(vocabulary);
    expect(await db.getVoiceVocabulary()).toEqual([vocabulary[0]]);

    const rows = [
      {
        id: 'en:es:task',
        sourceLang: 'en' as const,
        targetLang: 'es' as const,
        phrase: 'task',
        translation: 'tarea',
        category: 'deepwork' as const,
        updatedAt: '2026-12-17T08:00:00.000Z',
      },
      {
        id: 'en:es:new-task',
        sourceLang: 'en' as const,
        targetLang: 'es' as const,
        phrase: 'new task',
        translation: 'nueva tarea',
        category: 'commands' as const,
        updatedAt: '2026-12-17T08:00:00.000Z',
      },
    ];
    expect(await db.countVoiceDictionaryCache()).toBe(0);
    expect(await db.seedVoiceDictionaryCache(rows)).toBe(2);
    // Seeding again is idempotent and keeps the original rows.
    expect(await db.seedVoiceDictionaryCache(rows)).toBe(2);
    expect(await db.countVoiceDictionaryCache()).toBe(2);
    expect(await db.getVoiceDictionaryCache()).toEqual(rows);
    expect(await db.seedVoiceDictionaryCache([])).toBe(2);

    await db.clearVoiceDictionaryCache();
    expect(await db.countVoiceDictionaryCache()).toBe(0);
    expect(await db.getVoiceDictionaryCache()).toEqual([]);
  });

  it('exports, restores and clears offline voice state with the backup (never audio)', async () => {
    await db.init();
    const payload = {
      preferences: { language: 'hi', translationEnabled: true, cacheAudioEnabled: true },
      vocabulary: [
        {
          id: 'vocab:1',
          term: 'Aurora',
          weight: 7,
          kind: 'project' as const,
          language: 'en' as const,
          variants: [],
          builtIn: false,
        },
      ],
      history: [
        {
          id: 'h1',
          raw: 'buy milk',
          text: 'Buy milk',
          translated: null,
          sourceLanguage: 'en',
          targetLanguage: null,
          owner: 'voice-pad',
          engine: 'whisper-cpp',
          model: 'ggml-tiny-int8.bin',
          quantization: 'int8',
          latencyMs: 42,
          commands: [],
          intentKind: 'dictate',
          createdAt: '2026-12-17T08:00:00.000Z',
        },
      ],
    };
    await db.setAppState('voice_state', payload);
    await db.replaceVoiceVocabulary([{ ...payload.vocabulary[0], variants: [], builtIn: false }]);
    await db.seedVoiceDictionaryCache([
      {
        id: 'en:hi:task',
        sourceLang: 'en',
        targetLang: 'hi',
        phrase: 'task',
        translation: 'कार्य',
        category: 'deepwork',
        updatedAt: '2026-12-17T08:00:00.000Z',
      },
    ]);

    const backup = await db.exportAll();
    expect(backup.voiceState).toEqual(payload);
    expect(JSON.stringify(backup)).not.toContain('audioBase64');
    expect(JSON.stringify(backup)).not.toContain('pcmBase64');

    await db.clearAllData();
    expect(await db.getAppState('voice_state', 'missing')).toBeNull();
    expect(await db.getVoiceVocabulary()).toEqual([]);
    expect(await db.countVoiceDictionaryCache()).toBe(0);

    await db.importBackup(backup);
    expect(await db.getAppState('voice_state', null)).toEqual(payload);
    // The dictionary cache is rebuilt locally from the embedded packs, not from backups.
    expect(await db.countVoiceDictionaryCache()).toBe(0);

    // Older backups without voiceState keep the cleared default.
    await db.clearAllData();
    await db.importBackup({ goals: [] });
    expect(await db.getAppState('voice_state', 'missing')).toBeNull();
  });

  it('exports, restores and clears water intake and standing reminders', async () => {
    await db.init();
    const water: WaterEntry[] = [
      { id: 'w1', amountMl: 250, loggedAt: '2026-12-24T08:00:00.000Z' },
      { id: 'w2', amountMl: 500, loggedAt: '2026-12-26T09:30:00.000Z' },
    ];
    localStorage.setItem('deepwork_waterIntake', JSON.stringify(water));
    const reminders: StandingReminder[] = [
      {
        id: 'r1',
        title: 'Presentation',
        note: 'Room 4',
        dueAt: '2026-12-26T15:00:00.000Z',
        rhythm: 'insistent',
        status: 'scheduled',
        createdAt: '2026-12-26T08:00:00.000Z',
        fireCount: 0,
        lastRangAt: null,
        snoozes: 0,
        finishedAt: null,
      },
    ];
    localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(reminders));

    const backup = await db.exportAll();
    expect(backup.waterIntake).toEqual(water);
    expect(backup.standingReminders).toEqual(reminders);

    await db.clearAllData();
    expect(await db.getAllWaterIntake()).toEqual([]);
    expect(localStorage.getItem(REMINDERS_STORAGE_KEY)).toBeNull();

    await db.importBackup(backup);
    // Older days inside the backup survive the browser store round-trip.
    expect(await db.getAllWaterIntake()).toEqual(water);
    expect(JSON.parse(localStorage.getItem(REMINDERS_STORAGE_KEY) ?? '[]')).toEqual(reminders);

    // Older backups without the new keys leave both stores cleared.
    localStorage.setItem('deepwork_waterIntake', JSON.stringify(water));
    localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(reminders));
    await db.importBackup({ version: 1, goals: [] });
    expect(await db.getAllWaterIntake()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(REMINDERS_STORAGE_KEY) ?? '[]')).toEqual([]);
  });

  it('sanitises imported water entries and reminders', async () => {
    await db.init();
    await db.importBackup({
      version: 1,
      tasks: [],
      waterIntake: [
        null,
        { id: 'bad-amount', amountMl: -5, loggedAt: '2026-12-26T09:00:00.000Z' },
        { id: 'bad-date', amountMl: 200, loggedAt: 'not a date' },
        { id: 'w2', amountMl: 300, loggedAt: '2026-12-26T10:00:00.000Z' },
        { id: 'w1', amountMl: 200, loggedAt: '2026-12-26T08:00:00.000Z' },
        { id: 'w2', amountMl: 999, loggedAt: '2026-12-26T11:00:00.000Z' },
      ],
      standingReminders: [
        { id: '', title: 'ignored' },
        {
          id: 'r1',
          title: 'Call',
          note: '',
          dueAt: '2026-12-26T15:00:00.000Z',
          rhythm: 'steady',
          status: 'scheduled',
          createdAt: '2026-12-26T08:00:00.000Z',
          fireCount: 0,
          lastRangAt: null,
          snoozes: 0,
          finishedAt: null,
        },
        {
          id: 'r1',
          title: 'Duplicate',
          note: '',
          dueAt: '2026-12-26T16:00:00.000Z',
          rhythm: 'steady',
          status: 'scheduled',
          createdAt: '2026-12-26T08:00:00.000Z',
          fireCount: 0,
          lastRangAt: null,
          snoozes: 0,
          finishedAt: null,
        },
      ],
    });
    expect(await db.getAllWaterIntake()).toEqual([
      { id: 'w1', amountMl: 200, loggedAt: '2026-12-26T08:00:00.000Z' },
      { id: 'w2', amountMl: 300, loggedAt: '2026-12-26T10:00:00.000Z' },
    ]);
    const stored = JSON.parse(localStorage.getItem(REMINDERS_STORAGE_KEY) ?? '[]');
    expect(stored).toHaveLength(1);
    expect(stored[0].title).toBe('Call');
  });

  it('writes a safety backup before import, and rolls back a failed import', async () => {
    await db.init();
    await db.createTask(makeTask({ id: 'keep-me', title: 'Keep me' }));
    await db.setAppState('goal_plan_done', { doneIds: ['kept'] });

    const safety = await db.importBackup({
      version: 1,
      tasks: [makeTask({ id: 'new-task', title: 'New task' })],
    });
    expect(safety).toBe('localStorage:deepwork_pre_import_backup');
    expect((await db.getTasks()).map((task) => task.id)).toEqual(['new-task']);
    const snapshot = JSON.parse(localStorage.getItem('deepwork_pre_import_backup') ?? '{}');
    expect(snapshot.tasks.map((task: Task) => task.id)).toEqual(['keep-me']);

    // A failure while writing the replacement restores the previous state.
    await db.clearAllData();
    await db.createTask(makeTask({ id: 'keep-me', title: 'Keep me' }));
    const createTask = vi.spyOn(db, 'createTask').mockRejectedValueOnce(new Error('disk full'));
    await expect(
      db.importBackup({ version: 1, tasks: [makeTask({ id: 'new-task', title: 'New task' })] }),
    ).rejects.toThrow('disk full');
    createTask.mockRestore();
    expect((await db.getTasks()).map((task) => task.id)).toEqual(['keep-me']);
    expect(await db.getAppState('goal_plan_done', null)).toEqual({ doneIds: [] });

    await expect(db.importBackup(null)).rejects.toThrow('Invalid DeepWork backup.');
  });

  it('clears schedule app state with a data reset and reports a failed rollback', async () => {
    await db.init();
    await db.setAppState('schedule_days', {
      '2026-12-26': { date: '2026-12-26', entries: [], updatedAt: '2026-12-26T08:00:00.000Z' },
    });
    await db.setAppState('schedule_prefs', { dayStart: 600, dayEnd: 1020 });

    await db.clearAllData();

    expect(await db.getAppState('schedule_days', null)).toEqual({});
    expect(await db.getAppState('schedule_prefs', 'missing')).toBeNull();

    const internals = db as unknown as { applyBackup(data: unknown): Promise<void> };
    const original = internals.applyBackup.bind(db);
    let calls = 0;
    internals.applyBackup = async () => {
      calls += 1;
      if (calls === 1) throw new Error('disk full');
      throw new Error('rollback failed');
    };
    try {
      await expect(db.importBackup({ version: 1, tasks: [] })).rejects.toThrow(
        /Backup import failed \(disk full\) and restoring the previous data also failed \(rollback failed\).*localStorage:deepwork_pre_import_backup/s,
      );
    } finally {
      internals.applyBackup = original;
    }
  });
});
