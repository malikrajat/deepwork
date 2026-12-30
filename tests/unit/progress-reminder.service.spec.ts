import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ProgressReminderService } from '../../src/app/core/services/progress-reminder.service';
import { ProgressService } from '../../src/app/core/services/progress.service';
import { AttentionService } from '../../src/app/core/services/attention.service';
import { DailyBreakdownService } from '../../src/app/core/services/daily-breakdown.service';
import { DbService } from '../../src/app/core/services/db.service';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import { LogService } from '../../src/app/core/services/log.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { Goal } from '../../src/app/core/models/goal.model';
import { localDateKey } from '../../src/app/core/utils/goal.util';

function shiftDay(base: Date, days: number): string {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 12, 0, 0, 0);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

describe('ProgressReminderService', () => {
  let db: ReturnType<typeof makeDb>;
  let notifications: { announce: ReturnType<typeof vi.fn> };
  let attention: { paused: ReturnType<typeof signal<boolean>> };
  let goalsSignal: ReturnType<typeof signal<Goal[]>>;
  let tasksSignal: ReturnType<typeof signal<never[]>>;
  let service: ProgressReminderService;
  let progress: ProgressService;
  let now: Date;
  let today: string;

  function makeDb() {
    return {
      init: vi.fn().mockResolvedValue(undefined),
      getAppState: vi.fn().mockResolvedValue(null),
      setAppState: vi.fn().mockResolvedValue(undefined),
      getAllSessions: vi.fn().mockResolvedValue([]),
    };
  }

  function riskGoal(): Goal {
    return {
      id: 'risk-goal',
      name: 'Launch pricing page',
      why: 'Deadline this week.',
      domain: 'professional',
      startDate: shiftDay(now, -3),
      endDate: shiftDay(now, 1),
      frequency: { cadence: 'daily', interval: 1, days: [], sessionsPerWeek: 5, note: '' },
      breakdownMethod: 'focus-blocks',
      breakdownNote: '',
      milestones: [],
      parentId: null,
      linkedTaskIds: [],
      focusAlignment: 80,
      origin: 'manual',
      createdAt: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 4, 10).toISOString(),
      updatedAt: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 4, 10).toISOString(),
      completedAt: null,
    };
  }

  beforeEach(() => {
    now = new Date();
    now.setHours(8, 30, 0, 0);
    today = localDateKey(now);
    db = makeDb();
    notifications = { announce: vi.fn().mockResolvedValue(true) };
    attention = { paused: signal(false) };
    goalsSignal = signal<Goal[]>([riskGoal()]);
    tasksSignal = signal<never[]>([]);

    TestBed.configureTestingModule({
      providers: [
        ProgressReminderService,
        ProgressService,
        { provide: DbService, useValue: db },
        {
          provide: TaskService,
          useValue: { loadTasks: vi.fn().mockResolvedValue(undefined), tasks: tasksSignal },
        },
        {
          provide: GoalService,
          useValue: { loadGoals: vi.fn().mockResolvedValue(undefined), goals: goalsSignal },
        },
        {
          provide: GoalPlanService,
          useValue: {
            load: vi.fn().mockResolvedValue(undefined),
            doneIds: signal<ReadonlySet<string>>(new Set()),
          },
        },
        {
          provide: DailyBreakdownService,
          useValue: {
            load: vi.fn().mockResolvedValue(undefined),
            records: signal<Record<string, never>>({}),
          },
        },
        {
          provide: ScheduleService,
          useValue: {
            load: vi.fn().mockResolvedValue(undefined),
            plannedFocusBlocks: () => [],
            prefs: () => ({ dayStart: 9 * 60, dayEnd: 18 * 60 }),
            focusMinutes: () => 25,
          },
        },
        { provide: NotificationService, useValue: notifications },
        { provide: AttentionService, useValue: attention },
        { provide: LogService, useValue: { info: vi.fn(), warn: vi.fn() } },
      ],
    });
    service = TestBed.inject(ProgressReminderService);
    progress = TestBed.inject(ProgressService);
  });

  afterEach(() => {
    service.stop();
    TestBed.resetTestingModule();
  });

  it('fires due triggers only at their time, records them once and never repeats', async () => {
    // Make reminders independent of the wall clock's quiet hours.
    await progress.updatePreferences({ quietHoursStart: '00:00', quietHoursEnd: '00:00' });

    // 08:30 — only the deadline-risk trigger (due 00:00) is due; session start
    // and the daily check-in wait for 09:00.
    const first = await service.tick(now);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      kind: 'deadline-risk',
      key: `deadline-risk:goal:risk-goal:${today}`,
      title: 'Deadline risk: Launch pricing page',
    });
    expect(notifications.announce).toHaveBeenCalledTimes(1);
    expect(notifications.announce).toHaveBeenCalledWith(
      'Deadline risk: Launch pricing page',
      expect.stringContaining('Due in 1 day'),
      { tag: 'deepwork-progress-risk:risk-goal' },
    );
    expect(service.lastFired()?.key).toBe(first[0].key);
    expect(progress.isTriggerSent(first[0].key)).toBe(true);
    expect(progress.checkInLog()).toHaveLength(1);
    expect(progress.checkInLog()[0].firedAt).toBe(now.toISOString());

    // Same moment again: nothing new fires.
    expect(await service.tick(now)).toEqual([]);
    expect(notifications.announce).toHaveBeenCalledTimes(1);

    // 09:00 — the session start and daily check-in become due; the sent risk
    // trigger is not repeated.
    const later = new Date(now.getTime());
    later.setHours(9, 0, 0, 0);
    const second = await service.tick(later);
    expect(second.map((entry) => entry.kind).toSorted()).toEqual([
      'milestone-checkin',
      'session-start',
    ]);
    expect(second.some((entry) => entry.kind === 'deadline-risk')).toBe(false);
    expect(notifications.announce).toHaveBeenCalledTimes(3);
    expect(notifications.announce).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ tag: expect.stringContaining('deepwork-progress-') }),
    );
    expect(progress.checkInLog()).toHaveLength(3);

    // A reload restores the sent keys from the persisted payload.
    const payload = db.setAppState.mock.calls.at(-1)?.[1];
    db.getAppState.mockResolvedValue(payload);
    await progress.load(true);
    expect(progress.isTriggerSent(first[0].key)).toBe(true);
    expect(await service.tick(later)).toEqual([]);
  });

  it('holds check-ins during quiet hours and while paused', async () => {
    await progress.updatePreferences({ quietHoursStart: '21:00', quietHoursEnd: '07:00' });
    const quiet = new Date(now.getTime());
    quiet.setHours(22, 0, 0, 0);
    expect(await service.tick(quiet)).toEqual([]);
    expect(notifications.announce).not.toHaveBeenCalled();

    await progress.updatePreferences({ quietHoursStart: '00:00', quietHoursEnd: '00:00' });
    attention.paused.set(true);
    expect(await service.tick(quiet)).toEqual([]);
    expect(notifications.announce).not.toHaveBeenCalled();

    attention.paused.set(false);
    const fired = await service.tick(quiet);
    expect(fired.length).toBeGreaterThan(0);
  });

  it('honours trigger toggles and does no work when every trigger is off', async () => {
    await progress.updatePreferences({
      quietHoursStart: '00:00',
      quietHoursEnd: '00:00',
      notifySessionStart: false,
      notifyMilestoneCheckIn: false,
      notifyDeadlineRisk: false,
    });
    expect(await service.tick(now)).toEqual([]);
    expect(notifications.announce).not.toHaveBeenCalled();
    expect(db.getAllSessions).not.toHaveBeenCalled();

    await progress.updatePreferences({ notifyDeadlineRisk: true });
    const fired = await service.tick(now);
    expect(fired.map((entry) => entry.kind)).toEqual(['deadline-risk']);
  });

  it('start and stop manage the timer loop safely', () => {
    vi.useFakeTimers();
    try {
      service.start();
      expect(service.running()).toBe(true);
      service.start();
      expect(service.running()).toBe(true);
      service.stop();
      expect(service.running()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
