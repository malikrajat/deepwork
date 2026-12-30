import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TimerService } from '../../src/app/core/services/timer.service';
import { DbService } from '../../src/app/core/services/db.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import { localDayKey } from '../../src/app/core/utils/nudge-schedule.util';

const makeMockDb = () => ({
  init: vi.fn().mockResolvedValue(undefined),
  getSettings: vi.fn().mockResolvedValue({ ...DEFAULT_SETTINGS }),
  getTimerState: vi.fn().mockResolvedValue(null),
  saveTimerState: vi.fn().mockResolvedValue(undefined),
  saveSession: vi.fn().mockResolvedValue(undefined),
});

describe('TimerService', () => {
  let svc: TimerService;
  let mockDb: ReturnType<typeof makeMockDb>;
  let mockNotifications: {
    init: ReturnType<typeof vi.fn>;
    fireTimerComplete: ReturnType<typeof vi.fn>;
    onAlertAction: ReturnType<typeof vi.fn>;
    dismiss: ReturnType<typeof vi.fn>;
  };
  let mockSettings: {
    settings: ReturnType<typeof signal<typeof DEFAULT_SETTINGS>>;
    loadSettings: ReturnType<typeof vi.fn>;
    saveSettings: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockDb = makeMockDb();
    mockSettings = {
      settings: signal({ ...DEFAULT_SETTINGS }),
      loadSettings: vi.fn(async () => mockSettings.settings.set(await mockDb.getSettings())),
      saveSettings: vi.fn(async (settings) => mockSettings.settings.set(settings)),
    };
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 10, 0, 0));
    mockNotifications = {
      init: vi.fn().mockResolvedValue(undefined),
      fireTimerComplete: vi.fn().mockResolvedValue(undefined),
      onAlertAction: vi.fn(),
      dismiss: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        TimerService,
        { provide: DbService, useValue: mockDb },
        { provide: SettingsService, useValue: mockSettings },
        { provide: NotificationService, useValue: mockNotifications },
      ],
    });
    svc = TestBed.inject(TimerService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  // ── Initial state ────────────────────────────────────────────────────

  it('starts not running', () => expect(svc.isRunning()).toBe(false));

  it('starts with work timer type', () => expect(svc.timerType()).toBe('work'));

  it('starts with full work duration', () =>
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration));

  it('starts at session count 0', () => expect(svc.sessionCount()).toBe(0));

  it('starts with no linked task', () => expect(svc.currentTaskId()).toBeNull());

  it('displayTime formats remaining seconds as MM:SS', () => {
    // 1500s = 25:00
    expect(svc.displayTime()).toBe('25:00');
  });

  it('progress is 0 before any elapsed time', () => expect(svc.progress()).toBe(0));

  it('totalDuration matches work duration from default settings', () =>
    expect(svc.totalDuration()).toBe(DEFAULT_SETTINGS.workDuration));

  // ── init() ───────────────────────────────────────────────────────────

  it('init() loads settings and timer state from db', async () => {
    await svc.init();
    expect(mockDb.getSettings).toHaveBeenCalled();
    expect(mockDb.getTimerState).toHaveBeenCalled();
  });

  it('init() is idempotent (only runs once)', async () => {
    await svc.init();
    await svc.init();
    expect(mockDb.getSettings).toHaveBeenCalledTimes(1);
  });

  it('init() does not resume yesterday’s task on today’s session', async () => {
    // What an interrupted session leaves behind: still running, still naming the
    // task it was for. Carrying that task into a new day is how a session started
    // without picking one ended up filed against a task from weeks earlier.
    mockDb.getTimerState.mockResolvedValue({
      isRunning: true,
      type: 'work',
      remainingSeconds: 900,
      taskId: 'task-from-yesterday',
      sessionCount: 3,
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      lastActiveDate: '2000-01-01',
    });

    await svc.init();

    expect(svc.currentTaskId()).toBeNull();
  });

  it('init() keeps the task of a session interrupted earlier today', async () => {
    mockDb.getTimerState.mockResolvedValue({
      isRunning: true,
      type: 'work',
      remainingSeconds: 900,
      taskId: 'task-from-today',
      sessionCount: 3,
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      lastActiveDate: localDayKey(new Date()),
    });

    await svc.init();

    expect(svc.currentTaskId()).toBe('task-from-today');
  });

  it('init() starts a fresh cycle on a new day instead of restoring yesterday’s', async () => {
    // The report: two focus sessions yesterday and one today, and the third
    // completion celebrated yesterday's cycle. Nothing about the old day — its
    // count, its break type, its task — may come back with the new one.
    mockDb.getTimerState.mockResolvedValue({
      isRunning: true,
      type: 'short-break',
      remainingSeconds: 120,
      taskId: 'task-from-yesterday',
      sessionCount: 3,
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      lastActiveDate: '2000-01-01',
    });

    await svc.init();

    expect(svc.timerType()).toBe('work');
    expect(svc.sessionCount()).toBe(0);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration);
    expect(svc.currentTaskId()).toBeNull();
    expect(svc.hasInterruptedSession()).toBe(false);
  });

  it('starts a new cycle when the app is left open past midnight', async () => {
    vi.setSystemTime(new Date(2026, 0, 15, 23, 59, 0));
    mockDb.getTimerState.mockResolvedValue({
      isRunning: false,
      type: 'work',
      remainingSeconds: 100,
      taskId: null,
      sessionCount: 3,
      startedAt: null,
      lastActiveDate: localDayKey(new Date(2026, 0, 15, 23, 59, 0)),
    });

    await svc.init();
    expect(svc.sessionCount()).toBe(3);

    vi.setSystemTime(new Date(2026, 0, 16, 0, 1, 0));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(svc.sessionCount()).toBe(0);
    expect(svc.timerType()).toBe('work');
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration);
  });

  // ── start / pause / stop ─────────────────────────────────────────────

  it('start() sets isRunning to true', async () => {
    await svc.init();
    svc.start();
    expect(svc.isRunning()).toBe(true);
  });

  it('pause() stops the timer and sets isRunning to false', async () => {
    await svc.init();
    svc.start();
    svc.pause();
    expect(svc.isRunning()).toBe(false);
  });

  it('start() is a no-op when already running', async () => {
    await svc.init();
    svc.start();
    svc.start(); // second call ignored
    expect(svc.isRunning()).toBe(true);
  });

  it('answers a ringing alert whenever the next session is started', async () => {
    // The Dashboard and the widget dismiss the alert from their own Start
    // buttons; the keyboard shortcut and any other caller start the clock
    // directly. Starting is the answer either way — otherwise the user is asked
    // again three minutes later about the session they are already in.
    await svc.init();
    svc.start();

    expect(mockNotifications.dismiss).toHaveBeenCalledTimes(1);
  });

  it('stop() resets remaining seconds to full work duration', async () => {
    await svc.init();
    svc.start();
    vi.advanceTimersByTime(5000);
    svc.stop();
    expect(svc.isRunning()).toBe(false);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration);
  });

  it('stop() records the linked task’s name on the session', async () => {
    await svc.init();
    svc.linkTask('task-abc', 'Code review');
    svc.start();
    vi.advanceTimersByTime(5000);
    svc.stop();

    expect(mockDb.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: 'task-abc', taskTitle: 'Code review' }),
    );
  });

  it('tick reduces remainingSeconds by 1 per second', async () => {
    await svc.init();
    svc.start();
    vi.advanceTimersByTime(3000);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration - 3);
  });

  // ── skip / advance ────────────────────────────────────────────────────

  it('skip() on work advances to short-break', async () => {
    await svc.init();
    svc.skip();
    expect(svc.timerType()).toBe('short-break');
  });

  it('skip() on work increments sessionCount', async () => {
    await svc.init();
    svc.skip();
    expect(svc.sessionCount()).toBe(1);
  });

  it('skip() on short-break returns to work', async () => {
    await svc.init();
    svc.skip(); // work → short-break
    svc.skip(); // short-break → work
    expect(svc.timerType()).toBe('work');
  });

  it('skip() after 4 work sessions advances to long-break', async () => {
    await svc.init();
    // 3 work/break cycles then 4th work → long-break
    for (let i = 0; i < 3; i++) {
      svc.skip(); // work → short-break
      svc.skip(); // short-break → work
    }
    svc.skip(); // 4th work → long-break (4 % 4 === 0)
    expect(svc.timerType()).toBe('long-break');
    expect(svc.sessionCount()).toBe(4);
  });

  it('uses the updated session cycle setting when advancing to a break', async () => {
    await svc.init();
    mockSettings.settings.update((settings) => ({ ...settings, sessionsBeforeLongBreak: 2 }));

    svc.skip(); // work → short-break
    svc.skip(); // short-break → work
    svc.skip(); // work → long-break

    expect(svc.timerType()).toBe('long-break');
    expect(svc.sessionCount()).toBe(2);
  });

  it('skip() on long-break returns to work', async () => {
    await svc.init();
    for (let i = 0; i < 3; i++) {
      svc.skip();
      svc.skip();
    }
    svc.skip(); // work → long-break
    svc.skip(); // long-break → work
    expect(svc.timerType()).toBe('work');
  });

  // ── reset / linkTask ─────────────────────────────────────────────────

  // ── announcing a finished session ─────────────────────────────────────

  it('announces a finished focus session, and says what comes next', async () => {
    await svc.init();
    svc.start();
    vi.advanceTimersByTime(DEFAULT_SETTINGS.workDuration * 1000);

    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledTimes(1);
    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledWith('work', 'short-break');
  });

  it('announces a finished short break', async () => {
    // The report this exists for: a 5:00 break ran out and nothing at all
    // happened — no tone, no card, no system notification.
    await svc.init();
    svc.skip(); // work → short-break
    svc.start();
    vi.advanceTimersByTime(DEFAULT_SETTINGS.shortBreak * 1000);

    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledTimes(1);
    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledWith('short-break', 'work');
  });

  it('announces a finished long break', async () => {
    await svc.init();
    for (let i = 0; i < 7; i++) svc.skip(); // three breaks and a fourth focus → long-break
    expect(svc.timerType()).toBe('long-break');

    svc.start();
    vi.advanceTimersByTime(DEFAULT_SETTINGS.longBreak * 1000);

    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledTimes(1);
    expect(mockNotifications.fireTimerComplete).toHaveBeenCalledWith('long-break', 'work');
  });

  it('says nothing when the user skips or stops a session early', async () => {
    // The alert means "your time is up". A session the user ended themselves is
    // not news, and ringing for it would train them to ignore the tone.
    await svc.init();
    svc.start();
    svc.skip();
    svc.start();
    svc.stop();

    expect(mockNotifications.fireTimerComplete).not.toHaveBeenCalled();
  });

  // ── reset / linkTask ─────────────────────────────────────────────────

  it('reset() restores initial state', async () => {
    await svc.init();
    svc.skip(); // advance state
    svc.reset();
    expect(svc.timerType()).toBe('work');
    expect(svc.sessionCount()).toBe(0);
    expect(svc.isRunning()).toBe(false);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.workDuration);
  });

  it('linkTask() sets and clears currentTaskId', () => {
    svc.linkTask('task-abc');
    expect(svc.currentTaskId()).toBe('task-abc');
    svc.linkTask(null);
    expect(svc.currentTaskId()).toBeNull();
  });

  // ── answering from the alert's own buttons ────────────────────────────

  /**
   * Presses one of the four answers the completion alert offers.
   *
   * The service hands its handler to `NotificationService` once, so the press a
   * Windows toast reports arrives here through that callback — the same path a
   * press on the card takes.
   */
  function alertAction(action: string): void {
    const handler = mockNotifications.onAlertAction.mock.calls[0]?.[0] as
      ((pressed: string) => void) | undefined;
    expect(handler).toBeTypeOf('function');
    handler?.(action);
  }

  it('registers itself as the alert’s clock, once', () => {
    expect(mockNotifications.onAlertAction).toHaveBeenCalledTimes(1);
  });

  it('pauses the session a pressed Pause found running', async () => {
    // The toast outlives the alert — it waits in the notification centre — so
    // Pause has to act on whatever is running when it is pressed, not on the
    // session that finished.
    await svc.init();
    svc.start();

    alertAction('pause');

    expect(svc.isRunning()).toBe(false);
  });

  it('moves past the queued session when Skip current is pressed, and starts the next', async () => {
    // Skip current is exactly the step it names: the session at the head of the
    // queue is left behind, and the one after it begins straight away. A skip
    // that left the next block waiting made the user press Start to do what the
    // button already said it would do.
    await svc.init();

    alertAction('skip');

    expect(svc.timerType()).toBe('short-break');
    expect(svc.isRunning()).toBe(true);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.shortBreak);
  });

  it('Skip current stops a running session and starts the one after it', async () => {
    // A toast waits in the notification centre long after the alert stops
    // ringing, so Skip current can be pressed while something is running. It is
    // still "not this one": the running session is stopped and the next starts.
    await svc.init();
    svc.start();

    alertAction('skip');

    expect(svc.timerType()).toBe('short-break');
    expect(svc.isRunning()).toBe(true);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.shortBreak);
  });

  it('starts the session that is waiting when Start is pressed', async () => {
    await svc.init();

    alertAction('start');

    expect(svc.isRunning()).toBe(true);
    expect(svc.timerType()).toBe('work');
  });

  it('Start leaves the session a skip already started alone', async () => {
    // A skip now carries on by itself, so Start is only the way to begin a
    // session that is genuinely waiting — not a second press to finish a skip.
    await svc.init();
    svc.skip(); // work → short-break, already running
    expect(svc.timerType()).toBe('short-break');
    expect(svc.isRunning()).toBe(true);

    alertAction('start');

    expect(svc.timerType()).toBe('short-break');
    expect(svc.isRunning()).toBe(true);
    expect(svc.remainingSeconds()).toBe(DEFAULT_SETTINGS.shortBreak);
  });

  it('Start resumes a paused session from where it stopped', async () => {
    // The user's "resume from where we paused": the remaining time is the
    // session's own, not a fresh full block.
    await svc.init();
    svc.start();
    vi.advanceTimersByTime(60_000);
    svc.pause();
    const remaining = svc.remainingSeconds();
    expect(remaining).toBe(DEFAULT_SETTINGS.workDuration - 60);

    alertAction('start');

    expect(svc.isRunning()).toBe(true);
    expect(svc.remainingSeconds()).toBe(remaining);
  });

  it('leaves the clock alone when Silent is pressed', async () => {
    // Silent is the answer that only closes the alert: nothing started,
    // nothing skipped, nothing paused.
    await svc.init();
    svc.start();

    alertAction('silent');

    expect(svc.isRunning()).toBe(true);
    expect(svc.timerType()).toBe('work');
    expect(svc.sessionCount()).toBe(0);
  });

  it('reloads an imported timer state without letting the old interval overwrite it', async () => {
    await svc.init();
    svc.start();
    expect(svc.isRunning()).toBe(true);
    const today = localDayKey(new Date());
    mockDb.getTimerState.mockResolvedValueOnce({
      isRunning: true,
      type: 'short-break',
      remainingSeconds: 200,
      taskId: 'imported-task',
      sessionCount: 3,
      startedAt: new Date(Date.now() - 5_000).toISOString(),
      lastActiveDate: today,
    });

    await svc.reloadFromDb();

    expect(svc.isRunning()).toBe(false);
    expect(svc.timerType()).toBe('short-break');
    expect(svc.sessionCount()).toBe(3);
    expect(svc.currentTaskId()).toBe('imported-task');
    expect(svc.remainingSeconds()).toBe(195);
    expect(svc.hasInterruptedSession()).toBe(true);
    expect(svc.activeStartedAt()).not.toBeNull();
  });
});
