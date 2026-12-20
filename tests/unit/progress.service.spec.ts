import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  PROGRESS_STATE_KEY,
  ProgressService,
  sanitizeProgressPreferences,
} from '../../src/app/core/services/progress.service';
import { DbService } from '../../src/app/core/services/db.service';
import {
  DEFAULT_PROGRESS_PREFERENCES,
  ProgressTrigger,
} from '../../src/app/core/models/progress.model';

const makeMockDb = () => ({
  getAppState: vi.fn().mockResolvedValue(null),
  setAppState: vi.fn().mockResolvedValue(undefined),
});

const trigger: ProgressTrigger = {
  key: 'deadline-risk:goal:g1:2026-12-17',
  kind: 'deadline-risk',
  title: 'Deadline risk: Launch',
  body: 'Projected 3 days late.',
  entityId: 'g1',
  entityName: 'Launch',
  dueDate: '2026-12-17',
  dueTime: '00:00',
  priority: 'high',
  reason: 'Deadline-risk reminders are on.',
  tag: 'deepwork-progress-risk:g1',
};

describe('ProgressService', () => {
  let service: ProgressService;
  let db: ReturnType<typeof makeMockDb>;

  beforeEach(() => {
    db = makeMockDb();
    TestBed.configureTestingModule({
      providers: [ProgressService, { provide: DbService, useValue: db }],
    });
    service = TestBed.inject(ProgressService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('exposes defaults before loading and sanitises malformed persisted state', async () => {
    expect(service.preferences()).toEqual(DEFAULT_PROGRESS_PREFERENCES);
    expect(service.disruptions()).toEqual([]);
    expect(service.feedback()).toEqual([]);
    expect(service.appliedReschedules()).toEqual([]);
    expect(service.sentTriggerKeys().size).toBe(0);
    expect(service.checkInLog()).toEqual([]);

    db.getAppState.mockResolvedValueOnce({
      preferences: {
        focusBlockMinutes: 'nope',
        preferredStartTime: '7:5',
        energyPeak: 'night',
        planningIntensity: 'extreme',
        workEnvironment: 'moon',
        batchShallowWork: 'yes',
        breakEveryMinutes: 999,
        reminderLeadDays: 0,
        checkInTime: '25:00',
        checkInCadence: 'monthly',
        notifySessionStart: 'no',
        notifyMilestoneCheckIn: false,
        notifyDeadlineRisk: 0,
        quietHoursStart: 'bad',
        quietHoursEnd: '7:30',
        tipCategories: ['energy', 'bogus', 'energy'],
        workflowNotes: 42,
      },
      disruptions: [
        {
          id: 'd1',
          kind: 'sickness',
          label: '  Flu  ',
          startDate: '2026-12-19',
          endDate: '2026-12-17',
          capacityPercent: 150,
          notes: 7,
          createdAt: '2026-12-16T10:00:00.000Z',
        },
        {
          id: 'd2',
          kind: 'alien',
          label: '',
          startDate: '2026-12-20',
          endDate: '2026-12-21',
          capacityPercent: 'half',
        },
        { id: 'bad', startDate: 'soon', endDate: '2026-12-21', capacityPercent: 0 },
        { id: 'd1', startDate: '2026-12-18', endDate: '2026-12-18', capacityPercent: 0 },
        null,
      ],
      feedback: [
        {
          id: 'f1',
          createdAt: '2026-12-17T08:00:00.000Z',
          kind: 'adjust',
          target: 'energy',
          rating: 9,
          message: '  afternoons work best  ',
        },
        { id: 'blank', message: '   ' },
        { id: 'defaults', kind: 'weird', target: 'weird', rating: 'x', message: 'Need a note' },
        null,
      ],
      appliedReschedules: [
        {
          id: 'applied:1',
          appliedAt: '2026-12-17T09:00:00.000Z',
          disruptionIds: ['d1'],
          goalAdjustments: [
            {
              goalId: 'g1',
              goalName: 'Launch',
              previousEndDate: '2026-12-18',
              newEndDate: '2026-12-20',
              slipDays: 2,
            },
            { goalId: 7 },
          ],
          taskAdjustments: [
            {
              taskId: 't1',
              title: 'Task',
              previousDeadline: '2026-12-17',
              newDeadline: '2026-12-18',
              shiftDays: 1,
            },
            {},
          ],
          summary: '1 goal rescheduled',
        },
        'bad',
      ],
      sentTriggerKeys: ['b', 'a', 'a', 42, ''],
      checkInLog: [
        {
          id: 'log1',
          triggerKey: 'deadline-risk:goal:g1:2026-12-17',
          kind: 'deadline-risk',
          title: 'Deadline risk',
          body: 'Body',
          entityId: 'g1',
          entityName: 'Launch',
          firedAt: '2026-12-17T09:00:00.000Z',
        },
        { id: 'bad-kind', triggerKey: 'k', kind: 'nope' },
        { id: 'no-key', kind: 'session-start' },
      ],
    });

    await service.load();
    await service.load();
    expect(db.getAppState).toHaveBeenCalledTimes(1);
    expect(db.getAppState).toHaveBeenCalledWith(PROGRESS_STATE_KEY, null);

    const prefs = service.preferences();
    expect(prefs.focusBlockMinutes).toBe(25);
    expect(prefs.preferredStartTime).toBe('09:00');
    expect(prefs.energyPeak).toBe('morning');
    expect(prefs.planningIntensity).toBe('balanced');
    expect(prefs.workEnvironment).toBe('home-office');
    expect(prefs.batchShallowWork).toBe(true);
    expect(prefs.breakEveryMinutes).toBe(180);
    expect(prefs.reminderLeadDays).toBe(1);
    expect(prefs.checkInTime).toBe('09:00');
    expect(prefs.checkInCadence).toBe('daily');
    expect(prefs.notifySessionStart).toBe(true);
    expect(prefs.notifyMilestoneCheckIn).toBe(false);
    expect(prefs.notifyDeadlineRisk).toBe(true);
    expect(prefs.quietHoursStart).toBe('21:00');
    expect(prefs.quietHoursEnd).toBe('07:30');
    expect(prefs.tipCategories).toEqual(['energy']);
    expect(prefs.workflowNotes).toBe('');

    expect(service.disruptions()).toEqual([
      {
        id: 'd2',
        kind: 'other',
        label: 'Other disruption',
        startDate: '2026-12-20',
        endDate: '2026-12-21',
        capacityPercent: 0,
        notes: '',
        createdAt: '',
      },
      {
        id: 'd1',
        kind: 'sickness',
        label: 'Flu',
        startDate: '2026-12-17',
        endDate: '2026-12-19',
        capacityPercent: 100,
        notes: '',
        createdAt: '2026-12-16T10:00:00.000Z',
      },
    ]);

    expect(service.feedback()).toEqual([
      {
        id: 'f1',
        createdAt: '2026-12-17T08:00:00.000Z',
        kind: 'adjust',
        target: 'energy',
        rating: 5,
        message: 'afternoons work best',
      },
      {
        id: 'defaults',
        createdAt: '',
        kind: 'note',
        target: 'routine',
        rating: 3,
        message: 'Need a note',
      },
    ]);

    expect(service.appliedReschedules()).toHaveLength(1);
    expect(service.appliedReschedules()[0].goalAdjustments).toEqual([
      {
        goalId: 'g1',
        goalName: 'Launch',
        previousEndDate: '2026-12-18',
        newEndDate: '2026-12-20',
        slipDays: 2,
      },
    ]);
    expect(service.appliedReschedules()[0].taskAdjustments).toEqual([
      {
        taskId: 't1',
        title: 'Task',
        previousDeadline: '2026-12-17',
        newDeadline: '2026-12-18',
        shiftDays: 1,
      },
    ]);
    expect([...service.sentTriggerKeys()]).toEqual(['a', 'b']);
    expect(service.checkInLog()).toHaveLength(1);
    expect(service.checkInLog()[0].triggerKey).toBe(trigger.key);

    // Cached until forced; null / malformed payloads fall back to defaults.
    db.getAppState.mockResolvedValueOnce(null);
    await service.load(true);
    expect(db.getAppState).toHaveBeenCalledTimes(2);
    expect(service.preferences()).toEqual(DEFAULT_PROGRESS_PREFERENCES);
    expect(service.disruptions()).toEqual([]);
    expect(service.feedback()).toEqual([]);

    db.getAppState.mockResolvedValueOnce('not-an-object' as never);
    await service.load(true);
    expect(service.preferences().focusBlockMinutes).toBe(25);
  });

  it('sanitises preferences on direct helper calls', () => {
    const cleaned = sanitizeProgressPreferences({
      focusBlockMinutes: 90,
      preferredStartTime: '8:05',
      breakEveryMinutes: 45,
      reminderLeadDays: 7,
      tipCategories: ['time-boxing', 'recovery', 'time-boxing'],
      workflowNotes: 'note',
    });
    expect(cleaned).toMatchObject({
      focusBlockMinutes: 90,
      preferredStartTime: '08:05',
      breakEveryMinutes: 45,
      reminderLeadDays: 7,
      tipCategories: ['time-boxing', 'recovery'],
      workflowNotes: 'note',
    });
    expect(sanitizeProgressPreferences(null)).toEqual(DEFAULT_PROGRESS_PREFERENCES);
    expect(sanitizeProgressPreferences({ tipCategories: [] }).tipCategories).toEqual(
      DEFAULT_PROGRESS_PREFERENCES.tipCategories,
    );
  });

  it('merges and persists preference updates with fresh snapshots', async () => {
    const before = service.preferences();
    const next = await service.updatePreferences({
      focusBlockMinutes: 50,
      energyPeak: 'afternoon',
      quietHoursEnd: '6:15',
      notifyDeadlineRisk: false,
    });
    expect(service.preferences()).not.toBe(before);
    expect(next).toMatchObject({
      focusBlockMinutes: 50,
      energyPeak: 'afternoon',
      quietHoursEnd: '06:15',
      notifyDeadlineRisk: false,
      preferredStartTime: '09:00',
    });
    expect(db.setAppState).toHaveBeenLastCalledWith(
      PROGRESS_STATE_KEY,
      expect.objectContaining({
        preferences: expect.objectContaining({
          focusBlockMinutes: 50,
          energyPeak: 'afternoon',
          quietHoursEnd: '06:15',
          notifyDeadlineRisk: false,
        }),
        sentTriggerKeys: [],
        disruptions: [],
      }),
    );
  });

  it('adds, normalises and removes disruptions', async () => {
    expect(
      await service.addDisruption({
        kind: 'sickness',
        label: '',
        startDate: 'soon',
        endDate: '2026-12-19',
        capacityPercent: 0,
        notes: '',
      }),
    ).toBeNull();
    expect(db.setAppState).not.toHaveBeenCalled();

    const added = await service.addDisruption({
      kind: 'sickness',
      label: '  Flu  ',
      startDate: '2026-12-19',
      endDate: '2026-12-17',
      capacityPercent: 150,
      notes: '  rest  ',
    });
    expect(added).toMatchObject({
      kind: 'sickness',
      label: 'Flu',
      startDate: '2026-12-17',
      endDate: '2026-12-19',
      capacityPercent: 100,
      notes: 'rest',
    });
    expect(added?.id).toMatch(/^disruption:/);
    expect(service.disruptions()).toHaveLength(1);

    const second = await service.addDisruption({
      id: 'travel-1',
      kind: 'travel',
      label: '',
      startDate: '2026-12-20',
      endDate: '2026-12-21',
      capacityPercent: 25,
      notes: '',
      createdAt: '2026-12-16T10:00:00.000Z',
    });
    expect(second).toMatchObject({ id: 'travel-1', label: 'Travel / away', capacityPercent: 25 });
    expect(service.disruptions().map((entry) => entry.id)).toEqual(['travel-1', added!.id]);
    expect(db.setAppState).toHaveBeenLastCalledWith(
      PROGRESS_STATE_KEY,
      expect.objectContaining({
        disruptions: [
          expect.objectContaining({ id: 'travel-1' }),
          expect.objectContaining({ id: added!.id }),
        ],
      }),
    );

    await service.removeDisruption('missing');
    expect(db.setAppState).toHaveBeenCalledTimes(2);
    await service.removeDisruption('travel-1');
    expect(service.disruptions().map((entry) => entry.id)).toEqual([added!.id]);
    expect(db.setAppState).toHaveBeenCalledTimes(3);
  });

  it('captures, normalises and removes feedback', async () => {
    expect(
      await service.addFeedback({ kind: 'adjust', target: 'energy', rating: 4, message: '   ' }),
    ).toBeNull();
    expect(db.setAppState).not.toHaveBeenCalled();

    const first = await service.addFeedback({
      kind: 'adjust',
      target: 'energy',
      rating: 9,
      message: '  Afternoons are better  ',
      createdAt: '2026-12-17T08:00:00.000Z',
    });
    expect(first).toMatchObject({
      kind: 'adjust',
      target: 'energy',
      rating: 5,
      message: 'Afternoons are better',
      createdAt: '2026-12-17T08:00:00.000Z',
    });
    expect(first?.id).toMatch(/^feedback:/);

    const second = await service.addFeedback({
      id: 'f2',
      kind: 'weird' as never,
      target: 'weird' as never,
      rating: 0,
      message: 'Note',
    });
    expect(second).toMatchObject({ id: 'f2', kind: 'note', target: 'routine', rating: 1 });
    expect(service.feedback().map((entry) => entry.id)).toEqual(['f2', first!.id]);

    await service.removeFeedback('missing');
    await service.removeFeedback('f2');
    expect(service.feedback().map((entry) => entry.id)).toEqual([first!.id]);
  });

  it('records applied reschedules and trigger history', async () => {
    const record = await service.recordAppliedReschedule({
      disruptionIds: ['d1'],
      goalAdjustments: [
        {
          goalId: 'g1',
          goalName: 'Launch',
          previousEndDate: '2026-12-18',
          newEndDate: '2026-12-20',
          slipDays: 2,
        },
      ],
      taskAdjustments: [],
      summary: '1 goal rescheduled',
    });
    expect(record.id).toMatch(/^applied:/);
    expect(record.appliedAt).toBeTruthy();
    expect(service.appliedReschedules()).toHaveLength(1);

    expect(service.isTriggerSent(trigger.key)).toBe(false);
    const firedAt = '2026-12-17T09:00:00.000Z';
    const log = await service.recordTriggerFired(trigger, firedAt);
    expect(log).toMatchObject({
      triggerKey: trigger.key,
      kind: 'deadline-risk',
      title: trigger.title,
      body: trigger.body,
      entityId: 'g1',
      entityName: 'Launch',
      firedAt,
    });
    expect(service.isTriggerSent(trigger.key)).toBe(true);
    expect(db.setAppState).toHaveBeenLastCalledWith(
      PROGRESS_STATE_KEY,
      expect.objectContaining({ sentTriggerKeys: [trigger.key] }),
    );

    const other = {
      ...trigger,
      key: 'session-start:plan:2026-12-17:09:00',
      kind: 'session-start' as const,
    };
    await service.recordTriggerFired(other, firedAt);
    expect([...service.sentTriggerKeys()]).toEqual([trigger.key, other.key].toSorted());
    expect(service.checkInLog()).toHaveLength(2);

    await service.clearTriggerHistory();
    expect(service.sentTriggerKeys().size).toBe(0);
    expect(service.checkInLog()).toEqual([]);
    expect(service.isTriggerSent(trigger.key)).toBe(false);
  });
});
