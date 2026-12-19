import { describe, it, expect } from 'vitest';
import {
  PRODUCTIVITY_TIPS,
  buildCheckInFeed,
  buildFeedbackRefinements,
  buildProactiveTriggers,
  buildTailoredRoutine,
  buildTailoredSuggestions,
  describeTriggerKind,
  formatClockMinutes,
  inQuietHours,
  isTriggerDue,
  parseClockMinutes,
  refineFromFeedback,
  selectProductivityTips,
} from '../../src/app/core/utils/progress-coach.util';
import { buildProgressDashboard } from '../../src/app/core/utils/progress.util';
import { buildBreakdownPlans } from '../../src/app/core/utils/goal-plan.util';
import {
  DEFAULT_PROGRESS_PREFERENCES,
  Disruption,
  ProgressFeedback,
  ProgressPreferences,
} from '../../src/app/core/models/progress.model';
import { Goal } from '../../src/app/core/models/goal.model';
import { Task } from '../../src/app/core/models/task.model';
import { PomodoroSession } from '../../src/app/core/models/session.model';

const TODAY = '2026-12-17';
const NOW = new Date(2026, 11, 17, 8, 55, 0);

function iso(year: number, month: number, day: number, hour = 10): string {
  return new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'risk-goal',
    name: 'Launch pricing page',
    why: 'Deadline this week.',
    domain: 'professional',
    startDate: '2026-12-14',
    endDate: '2026-12-18',
    frequency: { cadence: 'daily', interval: 1, days: [], sessionsPerWeek: 5, note: '' },
    breakdownMethod: 'focus-blocks',
    breakdownNote: '',
    milestones: [],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 80,
    origin: 'manual',
    createdAt: iso(2026, 12, 13),
    updatedAt: iso(2026, 12, 13),
    completedAt: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Task',
    description: '',
    priority: 3,
    status: 'todo',
    quadrant: null,
    deadline: null,
    tags: [],
    recurrence: null,
    todayOrder: null,
    createdAt: iso(2026, 12, 14),
    completedAt: null,
    ...overrides,
  };
}

function prefs(overrides: Partial<ProgressPreferences> = {}): ProgressPreferences {
  return { ...DEFAULT_PROGRESS_PREFERENCES, ...overrides };
}

const riskGoal = makeGoal();
const onTrackGoal = makeGoal({
  id: 'on-track-goal',
  name: 'Write onboarding docs',
  startDate: TODAY,
  endDate: '2026-12-22',
  focusAlignment: 60,
});

const tasks: Task[] = [
  makeTask({
    id: 'task-overdue',
    title: 'Overdue report',
    deadline: '2026-12-15',
    createdAt: iso(2026, 12, 10),
  }),
  makeTask({ id: 'task-soon', title: 'File tax form', deadline: '2026-12-18' }),
  makeTask({ id: 'task-far', title: 'Plan offsite', deadline: '2026-12-30' }),
  makeTask({
    id: 'task-done',
    title: 'Done thing',
    status: 'done',
    deadline: '2026-12-16',
    completedAt: iso(2026, 12, 16, 15),
  }),
];

function planFor(goals: Goal[]) {
  return buildBreakdownPlans(goals, [], {
    today: TODAY,
    dayStartMin: 9 * 60,
    dayEndMin: 18 * 60,
    focusMinutes: 25,
    snapMinutes: 5,
  });
}

const goals = [riskGoal, onTrackGoal];
const plan = planFor(goals);
const dashboard = buildProgressDashboard({
  today: TODAY,
  goals,
  plan,
  tasks,
  sessions: [],
  dailyRecords: {},
  taskEstimates: { 'task-overdue': 25, 'task-soon': 25, 'task-far': 25, 'task-done': 25 },
});

const coachInput = {
  today: TODAY,
  now: NOW,
  dashboard,
  plan,
  goals,
  tasks,
  disruptions: [] as Disruption[],
  preferences: prefs(),
  feedback: [] as ProgressFeedback[],
  sentTriggerKeys: [] as string[],
  appliedReschedules: [],
};

describe('evidence-based productivity tips', () => {
  it('covers time-boxing, environment, switching costs, energy and recovery', () => {
    const categories = new Set(PRODUCTIVITY_TIPS.map((tip) => tip.category));
    expect(categories).toEqual(
      new Set(['time-boxing', 'environment', 'switching-cost', 'energy', 'recovery']),
    );
    for (const tip of PRODUCTIVITY_TIPS) {
      expect(tip.summary.length).toBeGreaterThan(20);
      expect(tip.evidence.length).toBeGreaterThan(20);
      expect(tip.action.length).toBeGreaterThan(10);
    }
  });

  it('ranks tips for the current data and explains why each one matters now', () => {
    const tips = selectProductivityTips(dashboard, prefs());
    expect(tips.length).toBe(PRODUCTIVITY_TIPS.length);
    for (let i = 1; i < tips.length; i++) {
      expect(tips[i - 1].relevance).toBeGreaterThanOrEqual(tips[i].relevance);
    }
    const firstMove = tips.find((tip) => tip.id === 'timebox-first-move')!;
    expect(firstMove.reason).toContain('behind or at risk');
    expect(firstMove.reason).toContain('25-minute');
    const recovery = tips.find((tip) => tip.id === 'energy-recover-before-depletion')!;
    expect(recovery.reason).toContain('50 minutes');
  });

  it('uses interruption share and observed peak mismatch as signals', () => {
    const sessions: PomodoroSession[] = [
      {
        id: 's1',
        taskId: 'task-1',
        type: 'work',
        durationPlanned: 1500,
        durationActual: 1500,
        startedAt: new Date(2026, 11, 17, 19, 0).toISOString(),
        completedAt: new Date(2026, 11, 17, 19, 25).toISOString(),
        interrupted: true,
      },
      {
        id: 's2',
        taskId: 'task-1',
        type: 'work',
        durationPlanned: 1500,
        durationActual: 1500,
        startedAt: new Date(2026, 11, 16, 19, 30).toISOString(),
        completedAt: new Date(2026, 11, 16, 19, 55).toISOString(),
        interrupted: false,
      },
    ];
    const sessionDashboard = buildProgressDashboard({
      today: TODAY,
      goals: [],
      plan: buildBreakdownPlans([]),
      tasks: [makeTask({ id: 'task-1' })],
      sessions,
      dailyRecords: {},
    });
    expect(sessionDashboard.macro.interruptedShare).toBe(50);
    expect(sessionDashboard.macro.peakHour).toBe(19);
    const tips = selectProductivityTips(sessionDashboard, prefs({ energyPeak: 'morning' }));
    expect(tips.find((tip) => tip.id === 'energy-peak-matching')?.reason).toContain('19:00');
    expect(tips.find((tip) => tip.id === 'energy-peak-matching')?.relevance).toBe(78);
    expect(tips.find((tip) => tip.id === 'switch-batch-shallow')?.reason).toContain('50%');
  });

  it('filters by enabled tip categories and treats an empty list as all', () => {
    const only = selectProductivityTips(dashboard, prefs({ tipCategories: ['time-boxing'] }));
    expect(only.length).toBeGreaterThan(0);
    expect(only.every((tip) => tip.category === 'time-boxing')).toBe(true);
    const all = selectProductivityTips(dashboard, prefs({ tipCategories: [] }));
    expect(all.length).toBe(PRODUCTIVITY_TIPS.length);
    const none = selectProductivityTips(dashboard, prefs({ tipCategories: ['recovery'] }));
    expect(none.map((tip) => tip.category)).toContain('recovery');
    expect(none.some((tip) => tip.category === 'time-boxing')).toBe(false);
  });
});

describe('feedback loop and tailored suggestions', () => {
  const feedback = (overrides: Partial<ProgressFeedback> = {}): ProgressFeedback => ({
    id: 'f1',
    createdAt: '2026-12-17T08:00:00.000Z',
    kind: 'adjust',
    target: 'energy',
    rating: 4,
    message: '',
    ...overrides,
  });

  it('turns feedback keywords into concrete preference refinements', () => {
    const result = refineFromFeedback(
      feedback({ message: 'Mornings are best and I want longer blocks with breaks' }),
      prefs({ focusBlockMinutes: 25, breakEveryMinutes: 50 }),
    );
    expect(result.feedbackId).toBe('f1');
    expect(result.patch).toEqual({
      energyPeak: 'morning',
      focusBlockMinutes: 50,
      breakEveryMinutes: 45,
    });
    expect(result.applied).toBe(false);
    expect(result.title).toContain('morning');
    expect(result.rationale.length).toBeGreaterThan(10);

    const afternoon = refineFromFeedback(
      feedback({ message: 'I focus best in the afternoon and want to batch email' }),
      prefs(),
    );
    expect(afternoon.patch.energyPeak).toBe('afternoon');
    expect(afternoon.patch.batchShallowWork).toBe(true);
    expect(afternoon.patch.tipCategories).toContain('switching-cost');

    const quieter = refineFromFeedback(
      feedback({ message: 'Too many notifications, please show fewer reminders' }),
      prefs(),
    );
    expect(quieter.patch.notifySessionStart).toBe(false);

    const earlier = refineFromFeedback(
      feedback({ target: 'notifications', message: 'Warn me earlier about deadline risk' }),
      prefs({ reminderLeadDays: 2 }),
    );
    expect(earlier.patch.reminderLeadDays).toBe(5);

    const weekly = refineFromFeedback(
      feedback({ message: 'Weekly check-ins would suit me better than daily' }),
      prefs(),
    );
    expect(weekly.patch.checkInCadence).toBe('weekly');
  });

  it('keeps working-well feedback unchanged and falls back by target otherwise', () => {
    const kept = refineFromFeedback(
      feedback({ kind: 'worked-well', target: 'schedule', rating: 5, message: 'short blocks' }),
      prefs(),
    );
    expect(kept.patch).toEqual({});
    expect(kept.applied).toBe(true);
    expect(kept.title).toBe('Keep this routine');
    expect(kept.rationale).toContain('5/5');

    const fallback = refineFromFeedback(
      feedback({ target: 'notifications', message: 'Something feels off' }),
      prefs({ reminderLeadDays: 3 }),
    );
    expect(fallback.patch).toEqual({ reminderLeadDays: 5 });
    expect(fallback.title).toBe('Tune reminder lead time');
    expect(fallback.rationale).toContain('Something feels off');

    const routine = refineFromFeedback(
      feedback({ target: 'routine', message: 'Not sure what to change' }),
      prefs({ checkInCadence: 'daily' }),
    );
    expect(routine.patch).toEqual({ checkInCadence: 'weekly' });
  });

  it('marks refinements already reflected in preferences as applied', () => {
    const already = refineFromFeedback(
      feedback({ message: 'shorter blocks please' }),
      prefs({ focusBlockMinutes: 25 }),
    );
    expect(already.patch).toEqual({ focusBlockMinutes: 25 });
    expect(already.applied).toBe(true);
  });

  it('orders feedback refinements newest first and skips malformed entries', () => {
    const refinements = buildFeedbackRefinements(
      [
        feedback({ id: 'old', createdAt: '2026-12-10T08:00:00.000Z', message: 'shorter blocks' }),
        null as unknown as ProgressFeedback,
        feedback({ id: 'new', createdAt: '2026-12-16T08:00:00.000Z', message: 'afternoon focus' }),
      ],
      prefs({ focusBlockMinutes: 50 }),
    );
    expect(refinements.map((entry) => entry.feedbackId)).toEqual(['new', 'old']);
    expect(refinements[0].patch).toEqual({ energyPeak: 'afternoon' });
    expect(refinements[1].patch).toEqual({ focusBlockMinutes: 25 });
    expect(refinements[1].applied).toBe(false);
  });

  it('suggests analytics-driven refinements for risk, interruptions and peak mismatch', () => {
    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: prefs(),
      feedback: [],
      disruptions: [],
    });
    const risk = suggestions.find((entry) => entry.id === 'analytics:deadline-risk')!;
    expect(risk.source).toBe('analytics');
    expect(risk.patch).toEqual({ reminderLeadDays: 5 });
    expect(risk.rationale).toContain('behind or at risk');
    expect(risk.applied).toBe(false);

    const sessions: PomodoroSession[] = [
      {
        id: 's1',
        taskId: null,
        type: 'work',
        durationPlanned: 1500,
        durationActual: 1500,
        startedAt: new Date(2026, 11, 17, 20, 0).toISOString(),
        completedAt: new Date(2026, 11, 17, 20, 25).toISOString(),
        interrupted: true,
      },
    ];
    const eveningDashboard = buildProgressDashboard({
      today: TODAY,
      goals: [],
      plan: buildBreakdownPlans([]),
      tasks: [],
      sessions,
      dailyRecords: {},
    });
    const withPeak = buildTailoredSuggestions({
      today: TODAY,
      dashboard: eveningDashboard,
      preferences: prefs({ energyPeak: 'morning' }),
      feedback: [],
    });
    const peak = withPeak.find((entry) => entry.id === 'analytics:energy-peak')!;
    expect(peak.patch).toEqual({ energyPeak: 'evening' });
    expect(peak.rationale).toContain('20:00');
    const interruptions = withPeak.find((entry) => entry.id === 'analytics:interruptions')!;
    expect(interruptions.patch.batchShallowWork).toBe(true);
    expect(interruptions.patch.tipCategories).toContain('switching-cost');
  });

  it('right-sizes an ambitious plan with overdue work and turns workflow notes into suggestions', () => {
    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: prefs({
        planningIntensity: 'ambitious',
        workflowNotes: 'I do my best deep work in the afternoon',
      }),
      feedback: [],
    });
    const planLoad = suggestions.find((entry) => entry.id === 'analytics:plan-load')!;
    expect(planLoad.patch).toEqual({ planningIntensity: 'gentle' });
    expect(planLoad.rationale).toContain('overdue');

    const notes = suggestions.find((entry) => entry.id === 'preferences:workflow-notes')!;
    expect(notes.source).toBe('preferences');
    expect(notes.patch).toEqual({ energyPeak: 'afternoon' });
    expect(notes.rationale).toContain('Captured from your workflow notes');

    const alreadyMorning = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: prefs({ workflowNotes: 'mornings are best' }),
      feedback: [],
    });
    expect(alreadyMorning.some((entry) => entry.id === 'preferences:workflow-notes')).toBe(false);
  });

  it('includes feedback refinements, maps categories and deduplicates suggestions', () => {
    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: prefs({ focusBlockMinutes: 50, reminderLeadDays: 5 }),
      feedback: [
        feedback({ id: 'f1', message: 'shorter blocks please', target: 'schedule' }),
        feedback({ id: 'f2', message: 'afternoon focus', target: 'energy' }),
      ],
    });
    const shorter = suggestions.find((entry) => entry.id === 'feedback:f1')!;
    expect(shorter.source).toBe('feedback');
    expect(shorter.category).toBe('breakdown');
    expect(shorter.patch).toEqual({ focusBlockMinutes: 25 });
    expect(shorter.applied).toBe(false);
    const afternoon = suggestions.find((entry) => entry.id === 'feedback:f2')!;
    expect(afternoon.category).toBe('energy');
    expect(afternoon.patch).toEqual({ energyPeak: 'afternoon' });
    expect(new Set(suggestions.map((entry) => entry.id)).size).toBe(suggestions.length);
    // Already at 5-day lead, so the analytics suggestion is marked applied.
    expect(suggestions.find((entry) => entry.id === 'analytics:deadline-risk')?.applied).toBe(true);
  });

  it('suggests enabling risk alerts when an upcoming disruption is logged', () => {
    const disruptions: Disruption[] = [
      {
        id: 'd1',
        kind: 'travel',
        label: 'Conference',
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        capacityPercent: 25,
        notes: '',
        createdAt: iso(2026, 12, 17),
      },
    ];
    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: prefs({ notifyDeadlineRisk: false, reminderLeadDays: 5 }),
      feedback: [],
      disruptions,
    });
    const entry = suggestions.find((item) => item.id === 'analytics:disruption-risk')!;
    expect(entry.patch).toEqual({ notifyDeadlineRisk: true });
  });
});

describe('tailored routine and clock helpers', () => {
  it('parses and formats local clock values', () => {
    expect(parseClockMinutes('09:05')).toBe(545);
    expect(parseClockMinutes('22:30')).toBe(1350);
    expect(parseClockMinutes('bad', 42)).toBe(42);
    expect(parseClockMinutes('25:00', 7)).toBe(7);
    expect(parseClockMinutes(undefined, 9)).toBe(9);
    expect(formatClockMinutes(545)).toBe('09:05');
    expect(formatClockMinutes(1500)).toBe('01:00');
    expect(formatClockMinutes(-60)).toBe('23:00');
  });

  it('builds a tailored routine from preferences and planning intensity', () => {
    const routine = buildTailoredRoutine(prefs(), dashboard);
    expect(routine).toHaveLength(8);
    expect(routine[0]).toMatchObject({ kind: 'ritual', time: '09:00' });
    expect(routine[1]).toMatchObject({
      kind: 'focus',
      time: '09:10',
      title: 'Deep-work block 1 · 25m',
    });
    expect(routine[1].detail).toContain('morning peak');
    expect(routine[2]).toMatchObject({ kind: 'break', time: '09:35' });
    expect(routine.at(-1)).toMatchObject({ kind: 'ritual', time: '10:55' });

    const gentle = buildTailoredRoutine(
      prefs({
        planningIntensity: 'gentle',
        preferredStartTime: '08:30',
        focusBlockMinutes: 50,
        breakEveryMinutes: 30,
      }),
      dashboard,
    );
    expect(gentle).toHaveLength(6);
    expect(gentle[0].time).toBe('08:30');
    expect(gentle[1].time).toBe('08:40');
    expect(gentle[1].title).toContain('50m');
    expect(gentle[2].title).toContain('5m');

    const ambitious = buildTailoredRoutine(prefs({ planningIntensity: 'ambitious' }), dashboard);
    expect(ambitious).toHaveLength(10);
    expect(ambitious.some((step) => step.title.startsWith('Deep-work block 4'))).toBe(true);
  });
});

describe('proactive check-ins and smart notification triggers', () => {
  it('builds a check-in feed from today’s plan, milestones, risks and adaptations', () => {
    const feed = buildCheckInFeed({
      ...coachInput,
      appliedReschedules: [
        {
          id: 'applied:1',
          appliedAt: '2026-12-17T08:00:00.000Z',
          disruptionIds: [],
          goalAdjustments: [
            {
              goalId: 'risk-goal',
              goalName: 'Launch pricing page',
              previousEndDate: '2026-12-18',
              newEndDate: '2026-12-20',
              slipDays: 2,
            },
          ],
          taskAdjustments: [],
          summary: '1 goal rescheduled',
        },
      ],
    });
    const session = feed.find((message) => message.kind === 'session')!;
    expect(session.title).toContain("Today's focus plan");
    expect(session.body.length).toBeGreaterThan(10);
    expect(feed.some((message) => message.kind === 'milestone')).toBe(true);
    const risk = feed.find((message) => message.kind === 'deadline-risk')!;
    expect(risk.tone).toBe('warning');
    expect(risk.title).toContain('Launch pricing page');
    const reschedule = feed.find((message) => message.kind === 'reschedule')!;
    expect(reschedule.body).toContain('1 goal rescheduled');
    expect(feed.some((message) => message.kind === 'milestone' && message.tone === 'warning')).toBe(
      true,
    );
  });

  it('returns a friendly empty check-in when there is nothing to track', () => {
    const emptyDashboard = buildProgressDashboard({
      today: TODAY,
      goals: [],
      plan: buildBreakdownPlans([]),
      tasks: [],
      sessions: [],
      dailyRecords: {},
    });
    const feed = buildCheckInFeed({
      ...coachInput,
      dashboard: emptyDashboard,
      plan: buildBreakdownPlans([]),
      goals: [],
      tasks: [],
    });
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      kind: 'encouragement',
      tone: 'neutral',
      title: 'No check-ins yet',
    });
  });

  it('schedules session starts, daily check-ins and deadline risks with stable keys', () => {
    const triggers = buildProactiveTriggers(coachInput);
    const keys = triggers.map((trigger) => trigger.key);
    expect(new Set(keys).size).toBe(keys.length);

    const sessionTriggers = triggers.filter((trigger) => trigger.kind === 'session-start');
    expect(sessionTriggers).toHaveLength(2);
    // The risk goal claims 09:00 first; the collision-free second block starts at 09:25.
    expect(sessionTriggers.map((trigger) => trigger.dueTime)).toEqual(['09:00', '09:25']);
    expect(sessionTriggers.every((trigger) => trigger.dueDate === TODAY)).toBe(true);
    expect(sessionTriggers.some((trigger) => trigger.priority === 'high')).toBe(true);
    expect(sessionTriggers[0].tag).toContain('deepwork-progress-session');

    const checkIns = triggers.filter((trigger) => trigger.kind === 'milestone-checkin');
    expect(checkIns).toHaveLength(2);
    expect(checkIns.every((trigger) => trigger.dueTime === '09:00')).toBe(true);
    const riskCheckIn = checkIns.find((trigger) => trigger.entityId === 'risk-goal')!;
    expect(riskCheckIn.priority).toBe('high');
    expect(riskCheckIn.body).toContain('% complete');
    expect(riskCheckIn.reason).toContain('Daily check-in');

    const riskTriggers = triggers.filter((trigger) => trigger.kind === 'deadline-risk');
    expect(riskTriggers.map((trigger) => trigger.entityId).toSorted()).toEqual([
      'risk-goal',
      'task-overdue',
      'task-soon',
    ]);
    const goalRisk = riskTriggers.find((trigger) => trigger.entityId === 'risk-goal')!;
    expect(goalRisk.priority).toBe('high');
    expect(goalRisk.dueTime).toBe('00:00');
    expect(goalRisk.body).toContain('Due in 1 day');
    expect(goalRisk.tag).toBe('deepwork-progress-risk:risk-goal');
    expect(riskTriggers.find((trigger) => trigger.entityId === 'task-overdue')?.priority).toBe(
      'high',
    );
    expect(riskTriggers.find((trigger) => trigger.entityId === 'task-soon')?.priority).toBe(
      'normal',
    );

    // High-priority triggers sort first.
    const firstNormal = triggers.findIndex((trigger) => trigger.priority === 'normal');
    const lastHigh = triggers.map((trigger) => trigger.priority).lastIndexOf('high');
    expect(lastHigh).toBeLessThan(firstNormal);
    expect(describeTriggerKind('session-start')).toBe('Session start');
    expect(describeTriggerKind('milestone-checkin')).toBe('Milestone check-in');
    expect(describeTriggerKind('deadline-risk')).toBe('Deadline risk');
  });

  it('honours notification toggles and respects a now clock for session triggers', () => {
    const noSession = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({ notifySessionStart: false }),
    });
    expect(noSession.some((trigger) => trigger.kind === 'session-start')).toBe(false);
    const noCheckIns = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({ notifyMilestoneCheckIn: false }),
    });
    expect(noCheckIns.some((trigger) => trigger.kind === 'milestone-checkin')).toBe(false);
    const noRisk = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({ notifyDeadlineRisk: false }),
    });
    expect(noRisk.some((trigger) => trigger.kind === 'deadline-risk')).toBe(false);
    const allOff = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({
        notifySessionStart: false,
        notifyMilestoneCheckIn: false,
        notifyDeadlineRisk: false,
      }),
    });
    expect(allOff).toEqual([]);

    // After the session start time has passed, only remaining sessions appear.
    const later = buildProactiveTriggers({
      ...coachInput,
      now: new Date(2026, 11, 17, 10, 0, 0),
    });
    expect(later.some((trigger) => trigger.kind === 'session-start')).toBe(false);
  });

  it('uses weekly and milestone check-in cadences', () => {
    const weekly = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({ checkInCadence: 'weekly' }),
    });
    const weeklyTriggers = weekly.filter((trigger) => trigger.kind === 'milestone-checkin');
    expect(weeklyTriggers).toHaveLength(1);
    expect(weeklyTriggers[0]).toMatchObject({
      key: 'milestone-checkin:weekly:2026-12-21',
      dueDate: '2026-12-21',
      entityId: null,
    });

    const milestone = buildProactiveTriggers({
      ...coachInput,
      preferences: prefs({ checkInCadence: 'milestones', reminderLeadDays: 3 }),
    });
    const milestoneTriggers = milestone.filter((trigger) => trigger.kind === 'milestone-checkin');
    expect(milestoneTriggers).toHaveLength(2);
    expect(milestoneTriggers.every((trigger) => trigger.dueDate === TODAY)).toBe(true);
    expect(milestoneTriggers[0].key).toContain('milestone-checkin:milestone:');
  });

  it('falls back to a preferred-start session trigger when no block is scheduled today', () => {
    const triggers = buildProactiveTriggers({
      ...coachInput,
      plan: buildBreakdownPlans([]),
      preferences: prefs({ preferredStartTime: '08:30', focusBlockMinutes: 50 }),
    });
    const session = triggers.filter((trigger) => trigger.kind === 'session-start');
    expect(session).toHaveLength(1);
    expect(session[0]).toMatchObject({
      key: 'session-start:plan:2026-12-17:08:30',
      dueTime: '08:30',
      title: 'Start a 50-minute deep-work block',
    });
    expect(session[0].body).toContain('Launch pricing page');
  });

  it('evaluates due state, overdue triggers and quiet hours', () => {
    const trigger = {
      key: 'k',
      kind: 'session-start' as const,
      title: 'Start',
      body: 'Go',
      entityId: null,
      entityName: null,
      dueDate: TODAY,
      dueTime: '09:00',
      priority: 'normal' as const,
      reason: 'test',
      tag: 'tag',
    };
    expect(isTriggerDue(trigger, prefs(), new Date(2026, 11, 17, 8, 59))).toBe(false);
    expect(isTriggerDue(trigger, prefs(), new Date(2026, 11, 17, 9, 0))).toBe(true);
    expect(isTriggerDue({ ...trigger, dueDate: '2026-12-18' }, prefs(), NOW)).toBe(false);
    expect(isTriggerDue({ ...trigger, dueDate: '2026-12-16' }, prefs(), NOW)).toBe(true);
    expect(isTriggerDue({ ...trigger, dueDate: 'bad' }, prefs(), NOW)).toBe(false);
    expect(isTriggerDue(null as never, prefs(), NOW)).toBe(false);

    // Default quiet hours are 21:00–07:00.
    expect(inQuietHours(prefs(), new Date(2026, 11, 17, 22, 0))).toBe(true);
    expect(inQuietHours(prefs(), new Date(2026, 11, 17, 6, 30))).toBe(true);
    expect(inQuietHours(prefs(), new Date(2026, 11, 17, 7, 0))).toBe(false);
    expect(inQuietHours(prefs(), new Date(2026, 11, 17, 14, 0))).toBe(false);
    expect(inQuietHours(prefs({ quietHoursStart: '09:00', quietHoursEnd: '09:00' }), NOW)).toBe(
      false,
    );
    expect(
      isTriggerDue({ ...trigger, dueTime: '00:00' }, prefs(), new Date(2026, 11, 17, 23, 0)),
    ).toBe(false);
    const noQuiet = prefs({ quietHoursStart: '00:00', quietHoursEnd: '00:00' });
    expect(
      isTriggerDue({ ...trigger, dueTime: '00:00' }, noQuiet, new Date(2026, 11, 17, 23, 0)),
    ).toBe(true);
  });
});
