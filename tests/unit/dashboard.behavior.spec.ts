import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { DashboardComponent } from '../../src/app/pages/dashboard/dashboard.component';
import { TimerService } from '../../src/app/core/services/timer.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { DbService } from '../../src/app/core/services/db.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { UiService } from '../../src/app/core/services/ui.service';
import { TaskEditorService } from '../../src/app/core/services/task-editor.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import type { PomodoroSession, TimerType } from '../../src/app/core/models/session.model';
import type { Task } from '../../src/app/core/models/task.model';
import { clearFocusedTaskId, readFocusedTaskId } from '../../src/app/core/utils/focus-task.util';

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

function keyEvent(key: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    code: init.code ?? '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    target: document.body,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...init,
  } as unknown as KeyboardEvent;
}

describe('DashboardComponent behavior', () => {
  let timer: {
    isRunning: ReturnType<typeof signal<boolean>>;
    activeStartedAt: ReturnType<typeof signal<string | null>>;
    remainingSeconds: ReturnType<typeof signal<number>>;
    totalDuration: ReturnType<typeof signal<number>>;
    sessionCount: ReturnType<typeof signal<number>>;
    timerType: ReturnType<typeof signal<TimerType>>;
    displayTime: ReturnType<typeof signal<string>>;
    progress: ReturnType<typeof signal<number>>;
    linkTask: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    skip: ReturnType<typeof vi.fn>;
    reset: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    init: ReturnType<typeof vi.fn>;
    onComplete: ReturnType<typeof vi.fn>;
  };
  let notifications: { dismiss: ReturnType<typeof vi.fn> };
  let db: { getTodaySessions: ReturnType<typeof vi.fn> };
  let taskService: {
    tasks: ReturnType<typeof signal<Task[]>>;
    todayTasks: ReturnType<typeof signal<Task[]>>;
    focusQuadrant: ReturnType<typeof signal<Task['quadrant']>>;
    loadTasks: ReturnType<typeof vi.fn>;
    runDailyUpkeep: ReturnType<typeof vi.fn>;
  };
  let settingsService: {
    settings: ReturnType<typeof signal<typeof DEFAULT_SETTINGS>>;
    loadSettings: ReturnType<typeof vi.fn>;
  };
  let ui: {
    isMiniMode: ReturnType<typeof signal<boolean>>;
    enterMiniMode: ReturnType<typeof vi.fn>;
    exitMiniMode: ReturnType<typeof vi.fn>;
  };
  let taskEditor: {
    openAdd: ReturnType<typeof vi.fn>;
    openEdit: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let sessions: PomodoroSession[];

  function mount(): DashboardComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: TimerService, useValue: timer },
        { provide: NotificationService, useValue: notifications },
        { provide: DbService, useValue: db },
        { provide: TaskService, useValue: taskService },
        { provide: SettingsService, useValue: settingsService },
        { provide: UiService, useValue: ui },
        { provide: TaskEditorService, useValue: taskEditor },
        { provide: Router, useValue: router },
      ],
    });
    return TestBed.runInInjectionContext(() => new DashboardComponent());
  }

  beforeEach(() => {
    localStorage.clear();
    sessions = [];
    timer = {
      isRunning: signal(false),
      activeStartedAt: signal<string | null>(null),
      remainingSeconds: signal(1500),
      totalDuration: signal(1500),
      sessionCount: signal(0),
      timerType: signal<TimerType>('work'),
      displayTime: signal('25:00'),
      progress: signal(0),
      linkTask: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      skip: vi.fn(),
      reset: vi.fn(),
      pause: vi.fn(),
      init: vi.fn().mockResolvedValue(undefined),
      onComplete: vi.fn(),
    };
    notifications = { dismiss: vi.fn() };
    db = { getTodaySessions: vi.fn(async () => sessions) };
    taskService = {
      tasks: signal<Task[]>([]),
      todayTasks: signal<Task[]>([]),
      focusQuadrant: signal<Task['quadrant']>('urgent-important'),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      runDailyUpkeep: vi.fn().mockResolvedValue(undefined),
    };
    settingsService = {
      settings: signal({ ...DEFAULT_SETTINGS, sessionsBeforeLongBreak: 4 }),
      loadSettings: vi.fn().mockResolvedValue(undefined),
    };
    ui = {
      isMiniMode: signal(false),
      enterMiniMode: vi.fn().mockResolvedValue(undefined),
      exitMiniMode: vi.fn().mockResolvedValue(undefined),
    };
    taskEditor = { openAdd: vi.fn(), openEdit: vi.fn() };
    router = { navigate: vi.fn().mockResolvedValue(true) };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.useRealTimers();
    clearFocusedTaskId();
    vi.restoreAllMocks();
  });

  it('derives the cycle, daily goal, focus totals and timer labels', () => {
    vi.useFakeTimers();
    const now = new Date(2026, 9, 19, 9, 0, 0);
    vi.setSystemTime(now);
    const component = mount();

    timer.sessionCount.set(3);
    expect(component.cyclePosition()).toBe(3);
    expect(component.cycleSteps().map((step) => step.current)).toEqual([false, false, false, true]);
    expect(component.cycleProgressPercent()).toBe(75);
    expect(component.nextBreakMessage()).toContain('1 more focus session');

    timer.sessionCount.set(4);
    expect(component.cyclePosition()).toBe(4);
    expect(component.cycleProgressPercent()).toBe(100);
    expect(component.nextBreakMessage()).toContain('4 more focus sessions');

    timer.isRunning.set(true);
    timer.activeStartedAt.set(new Date(now.getTime() - 90_000).toISOString());
    timer.remainingSeconds.set(1410);
    expect(component.activeElapsedSec()).toBe(90);
    expect(component.startLabel()).toBe('Resume');
    expect(component.quickStartLabel()).toBe('Resume timer');
    expect(component.scheduleHeadline()).toBe('Current focus block is in progress');
    expect(component.timerStateLabel()).toContain('in progress');
    expect(component.timerModeIcon()).toBe('target');

    const completed = session({ durationActual: 1500, startedAt: now.toISOString() });
    const long = session({ durationActual: 3000, startedAt: now.toISOString() });
    component.todaySessions.set([
      completed,
      long,
      session({ interrupted: true }),
      session({ type: 'short-break', durationActual: 300 }),
    ]);
    expect(component.completedWorkSessions()).toBe(2);
    expect(component.completedBreakSessions()).toBe(1);
    expect(component.focusTimeDisplay()).toBe('1h 40m');
    expect(component.averageFocusTimeDisplay()).toBe('38m');
    expect(component.dailyGoalProgress()).toBe('2/8');
    expect(component.dailyGoalPercentage()).toBe(25);
    expect(component.dailyGoalMessage()).toContain('6 more focus sessions');
    expect(component.recentSessions()).toHaveLength(4);

    component.todaySessions.set(Array.from({ length: 8 }, () => session({ durationActual: 1500 })));
    expect(component.dailyGoalPercentage()).toBe(100);
    expect(component.dailyGoalMessage()).toContain('achieved');
    expect(component.dailyGoalValueText()).toContain('8 of 8');

    timer.isRunning.set(false);
    timer.timerType.set('short-break');
    timer.remainingSeconds.set(300);
    timer.totalDuration.set(300);
    expect(component.startLabel()).toBe('Start Break');
    expect(component.quickStartLabel()).toBe('Start break');
    expect(component.scheduleHeadline()).toBe('Next up: short break');
    expect(component.nextBreakMessage()).toContain('Short break is ready');
    expect(component.timerModeIcon()).toBe('coffee');

    timer.timerType.set('long-break');
    expect(component.nextBreakMessage()).toContain('Long break is ready');
    expect(component.timerModeIcon()).toBe('moon');
  });

  it('groups today tasks, selects the next focus task and links it to the timer', () => {
    const selected = task({
      id: 'task-a',
      title: 'A very long task title that will be shortened for the picker',
      quadrant: 'urgent-important',
    });
    const next = task({ id: 'task-b', title: 'Second focus task', quadrant: 'urgent-important' });
    const other = task({ id: 'task-c', title: 'Later work', quadrant: 'important' });
    const loose = task({ id: 'task-d', title: 'Unassigned', quadrant: null });
    const all = [selected, next, other, loose];
    taskService.tasks.set(all);
    taskService.todayTasks.set(all);
    const component = mount();

    expect(component.taskGroups().map((group) => group.quadrant)).toEqual([
      'urgent-important',
      'important',
      'unassigned',
    ]);
    expect(component.openTodayTasks()).toBe(4);
    expect(component.taskOptionLabel(selected.title)).toHaveLength(42);
    expect(component.taskOptionLabel(selected.title).endsWith('…')).toBe(true);
    expect(component.taskOptionLabel('  short  ')).toBe('short');

    component.focusNextTask();
    expect(component.selectedTaskId()).toBe(selected.id);
    expect(component.taskSelectForm.taskId().value()).toBe(selected.id);
    expect(component.selectedTaskFullTitle()).toBe(selected.title);
    expect(component.selectedTaskQuadrant()).toBe('urgent-important');
    expect(component.activeTask()?.id).toBe(selected.id);
    expect(readFocusedTaskId()).toBe(selected.id);
    expect(timer.linkTask).toHaveBeenLastCalledWith(selected.id, selected.title);

    component.focusNextTask();
    expect(component.selectedTaskId()).toBe(next.id);

    component.taskSelectForm.taskId().value.set(other.id);
    component.onTaskSelect();
    expect(component.selectedTaskId()).toBe(other.id);
    expect(timer.linkTask).toHaveBeenLastCalledWith(other.id, other.title);

    component.startTaskNow(selected.id);
    expect(timer.linkTask).toHaveBeenLastCalledWith(selected.id, selected.title);
    expect(timer.start).toHaveBeenCalledTimes(1);

    component.clearFocusedTask();
    expect(component.selectedTaskId()).toBe('');
    expect(timer.linkTask).toHaveBeenLastCalledWith(null, null);
    expect(readFocusedTaskId()).toBeNull();
  });

  it('drives the timer controls and mini/fullscreen modes', async () => {
    const linked = task({ id: 'task-1', title: 'Linked work' });
    taskService.tasks.set([linked]);
    taskService.todayTasks.set([linked]);
    const component = mount();
    component.selectedTaskId.set(linked.id);

    component.startTimer();
    expect(notifications.dismiss).toHaveBeenCalledTimes(1);
    expect(timer.linkTask).toHaveBeenCalledWith(linked.id, linked.title);
    expect(timer.start).toHaveBeenCalledTimes(1);
    expect(db.getTodaySessions).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(component.sessionsLoading()).toBe(false));

    component.stopTimer();
    expect(timer.stop).toHaveBeenCalledTimes(1);
    component.skipTimer();
    expect(timer.skip).toHaveBeenCalledTimes(1);
    component.resetTimer();
    expect(timer.reset).toHaveBeenCalledTimes(1);

    expect(component.isFullscreen()).toBe(false);
    component.toggleFullscreen();
    expect(component.isFullscreen()).toBe(true);
    component.toggleFullscreen();
    expect(component.isFullscreen()).toBe(false);

    await component.toggleMiniMode();
    expect(ui.enterMiniMode).toHaveBeenCalledTimes(1);
    ui.isMiniMode.set(true);
    await component.toggleMiniMode();
    expect(ui.exitMiniMode).toHaveBeenCalledTimes(1);

    component.openPage('/settings');
    expect(router.navigate).toHaveBeenCalledWith(['/settings']);
    component.addTaskForToday();
    expect(taskEditor.openAdd).toHaveBeenCalledWith({ addToToday: true });
    component.selectedTaskId.set('');
    component.editActiveTask();
    expect(taskEditor.openEdit).not.toHaveBeenCalled();
    component.selectedTaskId.set(linked.id);
    component.editActiveTask();
    expect(taskEditor.openEdit).toHaveBeenCalledWith(linked);
  });

  it('initializes the dashboard, registers completion handling and cleans up its intervals', async () => {
    vi.useFakeTimers();
    const linked = task({ id: 'task-1', title: 'Linked work' });
    taskService.tasks.set([linked]);
    taskService.todayTasks.set([linked]);
    localStorage.setItem('deepwork_focusTaskId', linked.id);
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    localStorage.setItem('deepwork_focusTaskDay', day);
    const component = mount();

    component.ngOnInit();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(timer.onComplete).toHaveBeenCalled();
    expect(timer.init).toHaveBeenCalledTimes(1);
    expect(settingsService.loadSettings).toHaveBeenCalledTimes(1);
    expect(taskService.loadTasks).toHaveBeenCalledTimes(1);
    expect(taskService.runDailyUpkeep).toHaveBeenCalledTimes(1);
    expect(component.selectedTaskId()).toBe(linked.id);
    expect(component.sessionsLoading()).toBe(false);

    const onComplete = timer.onComplete.mock.calls[0][0] as (type: TimerType | null) => void;
    timer.sessionCount.set(4);
    onComplete('work');
    vi.advanceTimersByTime(300);
    expect(db.getTodaySessions).toHaveBeenCalledTimes(2);

    component.ngOnDestroy();
    expect(timer.onComplete).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.getTodaySessions).toHaveBeenCalledTimes(2);
  });

  it('filters, navigates and runs commands from the command palette', () => {
    vi.useFakeTimers();
    const component = mount();
    expect(component.commands().some((command) => command.id === 'start')).toBe(true);

    component.openPalette();
    expect(component.paletteOpen()).toBe(true);
    expect(component.paletteIndex()).toBe(0);

    component.onPaletteInput({ target: { value: 'reset' } } as unknown as Event);
    expect(component.paletteQuery()).toBe('reset');
    expect(component.filteredCommands()[0].id).toBe('reset');
    expect(component.paletteGroups().length).toBeGreaterThan(0);
    expect(component.activeCommandId()).toBe('dashboard-command-reset');

    const down = keyEvent('ArrowDown');
    component.onPaletteKeydown(down);
    expect(component.paletteIndex()).toBe(0);
    const escape = keyEvent('Escape');
    component.onPaletteKeydown(escape);
    expect(escape.preventDefault).toHaveBeenCalled();
    expect(component.paletteOpen()).toBe(false);

    component.openPalette();
    component.onPaletteInput({ target: { value: '' } } as unknown as Event);
    const end = keyEvent('End');
    component.onPaletteKeydown(end);
    expect(component.paletteIndex()).toBe(component.paletteCommands().length - 1);
    component.onPaletteKeydown(keyEvent('Home'));
    expect(component.paletteIndex()).toBe(0);
    component.onPaletteKeydown(keyEvent('ArrowUp'));
    expect(component.paletteIndex()).toBe(component.paletteCommands().length - 1);

    component.onPaletteInput({ target: { value: 'start focus' } } as unknown as Event);
    const enter = keyEvent('Enter');
    component.onPaletteKeydown(enter);
    expect(enter.preventDefault).toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(timer.start).toHaveBeenCalledTimes(1);
  });

  it('handles window shortcuts, typing targets and the shortcuts dialog', () => {
    vi.useFakeTimers();
    const linked = task({ id: 'task-1', title: 'Linked work' });
    taskService.tasks.set([linked]);
    taskService.todayTasks.set([linked]);
    const component = mount();

    const ctrlK = keyEvent('k', { ctrlKey: true });
    component.onWindowKeydown(ctrlK);
    expect(ctrlK.preventDefault).toHaveBeenCalled();
    expect(component.paletteOpen()).toBe(true);

    const paletteEscape = keyEvent('Escape');
    component.onWindowKeydown(paletteEscape);
    expect(component.paletteOpen()).toBe(false);

    const question = keyEvent('?', { shiftKey: true });
    component.onWindowKeydown(question);
    expect(component.shortcutsOpen()).toBe(true);
    const shortcutsEscape = keyEvent('Escape');
    component.onShortcutsKeydown(shortcutsEscape);
    expect(component.shortcutsOpen()).toBe(false);

    component.toggleFullscreen();
    const fullscreenEscape = keyEvent('Escape');
    component.onWindowKeydown(fullscreenEscape);
    expect(component.isFullscreen()).toBe(false);

    const skip = keyEvent('s');
    component.onWindowKeydown(skip);
    expect(timer.skip).toHaveBeenCalledTimes(1);

    const reset = keyEvent('r');
    component.onWindowKeydown(reset);
    expect(timer.reset).toHaveBeenCalled();

    const fullscreenKey = keyEvent('f');
    component.onWindowKeydown(fullscreenKey);
    expect(component.isFullscreen()).toBe(true);

    const nextKey = keyEvent('n');
    component.onWindowKeydown(nextKey);
    expect(component.selectedTaskId()).toBe(linked.id);

    const editKey = keyEvent('e');
    component.onWindowKeydown(editKey);
    expect(taskEditor.openEdit).toHaveBeenCalledWith(linked);

    const typing = keyEvent('s', { target: document.createElement('input') });
    component.onWindowKeydown(typing);
    expect(timer.skip).toHaveBeenCalledTimes(1);

    const prevented = keyEvent('s', { defaultPrevented: true });
    component.onWindowKeydown(prevented);
    expect(timer.skip).toHaveBeenCalledTimes(1);
  });
});
