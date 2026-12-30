import { describe, it, expect } from 'vitest';
import {
  FOCUS_UNIT_MINUTES,
  activeDisruptionsOn,
  buildProgressDashboard,
  buildProgressStatusChip,
  buildVelocityProjection,
  collectDailyRecords,
  disruptionCapacityOn,
  disruptionLossDays,
  disruptionsOverlapping,
  expectedPercentForWindow,
  formatProgressDuration,
  formatSignedDays,
  formatUnitCount,
  monthLabel,
  parseDailySessionId,
  progressStatusChip,
  roundTo,
  trailingMonthKeys,
  trailingWeekKeys,
  weekLabel,
  weekStartKey,
} from '../../src/app/core/utils/progress.util';
import { buildBreakdownPlans } from '../../src/app/core/utils/goal-plan.util';
import { Goal } from '../../src/app/core/models/goal.model';
import { Task } from '../../src/app/core/models/task.model';
import { PomodoroSession } from '../../src/app/core/models/session.model';
import { Disruption } from '../../src/app/core/models/progress.model';
import { DailySessionRecord } from '../../src/app/core/models/daily-breakdown.model';

const TODAY = '2026-12-17';

function iso(year: number, month: number, day: number, hour = 10): string {
  return new Date(year, month - 1, day, hour, 0, 0, 0).toISOString();
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'long-goal',
    name: 'Ship the DeepWork release',
    why: 'Protect the launch.',
    domain: 'professional',
    startDate: TODAY,
    endDate: '2027-01-15',
    frequency: { cadence: 'weekly', interval: 1, days: [1, 3, 5], sessionsPerWeek: 3, note: '' },
    breakdownMethod: 'weekly-sprints',
    breakdownNote: '',
    milestones: [
      { id: 'm1', title: 'Define finish line', targetDate: '2026-12-26', done: false },
      { id: 'm2', title: 'Build core deliverable', targetDate: '2027-01-05', done: false },
      { id: 'm3', title: 'Review and ship', targetDate: '2027-01-15', done: false },
    ],
    parentId: null,
    linkedTaskIds: ['task-1'],
    focusAlignment: 80,
    origin: 'manual',
    createdAt: iso(2026, 12, 16),
    updatedAt: iso(2026, 12, 16),
    completedAt: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Write launch note',
    description: '',
    priority: 2,
    status: 'todo',
    quadrant: 'important',
    deadline: '2026-12-18',
    tags: [],
    recurrence: null,
    todayOrder: null,
    createdAt: iso(2026, 12, 14),
    completedAt: null,
    updatedAt: iso(2026, 12, 14),
    ...overrides,
  };
}

function makeSession(overrides: Partial<PomodoroSession> = {}): PomodoroSession {
  return {
    id: crypto.randomUUID(),
    taskId: 'task-1',
    type: 'work',
    durationPlanned: 1500,
    durationActual: 1500,
    startedAt: iso(2026, 12, 17, 10),
    completedAt: iso(2026, 12, 17, 10),
    interrupted: false,
    ...overrides,
  };
}

function buildPlan(goals: Goal[], doneIds: string[] = []) {
  return buildBreakdownPlans(goals, [], {
    today: TODAY,
    dayStartMin: 9 * 60,
    dayEndMin: 18 * 60,
    focusMinutes: 25,
    snapMinutes: 5,
    doneIds,
  });
}

const goals = [makeGoal()];
const basePlan = buildPlan(goals);
const leaf0 = basePlan.planByGoalId.get('long-goal')!.leaves[0];
const leaf1 = basePlan.planByGoalId.get('long-goal')!.leaves[1];

const tasks: Task[] = [
  makeTask(),
  makeTask({
    id: 'task-2',
    title: 'Ship release checklist',
    status: 'done',
    quadrant: 'urgent-important',
    priority: 1,
    deadline: '2026-12-15',
    completedAt: iso(2026, 12, 16, 12),
    createdAt: iso(2026, 12, 12),
  }),
  makeTask({
    id: 'task-3',
    title: 'Overdue report',
    priority: 3,
    quadrant: null,
    deadline: '2026-12-15',
    createdAt: iso(2026, 12, 10),
  }),
];

const sessions: PomodoroSession[] = [
  makeSession({
    id: 's1',
    taskId: 'task-1',
    durationActual: 1500,
    startedAt: iso(2026, 12, 17, 10),
  }),
  makeSession({
    id: 's2',
    taskId: 'task-1',
    durationActual: 3000,
    startedAt: iso(2026, 12, 17, 11),
  }),
  makeSession({
    id: 's3',
    taskId: 'task-2',
    durationActual: 1500,
    interrupted: true,
    startedAt: iso(2026, 12, 16, 9),
  }),
  makeSession({
    id: 's4',
    taskId: 'task-1',
    durationActual: 1500,
    startedAt: iso(2026, 11, 10, 9),
  }),
  // Breaks never count as deep work.
  makeSession({
    id: 's5',
    taskId: 'task-1',
    type: 'short-break',
    durationActual: 300,
    startedAt: iso(2026, 12, 17, 12),
  }),
];

const dailyRecords: Record<string, DailySessionRecord> = {
  [`daily:${leaf0.id}:step:1`]: { status: 'COMPLETED', actualMinutes: 25 },
  [`daily:${leaf1.id}:step:1`]: { status: 'COMPLETED', actualMinutes: 15 },
  [`daily:${leaf1.id}:step:2`]: { status: 'IN_PROGRESS', actualMinutes: 10 },
  'daily:task-1:step:1': { status: 'COMPLETED', actualMinutes: 20 },
  'unrelated-key': { status: 'COMPLETED', actualMinutes: 99 },
};

const planWithDone = buildPlan(goals, [leaf0.id]);
const dashboard = buildProgressDashboard({
  today: TODAY,
  goals,
  plan: planWithDone,
  tasks,
  sessions,
  dailyRecords,
  taskEstimates: { 'task-1': 50, 'task-2': 25, 'task-3': 25 },
});

describe('progress formatting and calendar helpers', () => {
  it('formats durations, units, signed days and status chips deterministically', () => {
    expect(FOCUS_UNIT_MINUTES).toBe(25);
    expect(formatProgressDuration(0)).toBe('0m');
    expect(formatProgressDuration(45)).toBe('45m');
    expect(formatProgressDuration(60)).toBe('1h');
    expect(formatProgressDuration(150)).toBe('2h 30m');
    expect(formatProgressDuration(150, 'de-DE')).toBe('2 Std. 30 Min.');
    expect(formatProgressDuration(Number.NaN)).toBe('0m');
    expect(formatUnitCount(1)).toBe('1 unit');
    expect(formatUnitCount(2.5)).toBe('2.5 units');
    expect(formatUnitCount(2, 'fr-FR')).toBe('2 unités');
    expect(formatSignedDays(null)).toBe('No target');
    expect(formatSignedDays(0)).toBe('On target');
    expect(formatSignedDays(3)).toBe('3d late');
    expect(formatSignedDays(3, 'fr-FR')).toBe('3 j de retard');
    expect(formatSignedDays(-2)).toBe('2d early');
    expect(formatSignedDays(-2, 'de-DE')).toBe('2 T. zu früh');
    expect(roundTo(1.236, 2)).toBe(1.24);
    expect(progressStatusChip('at-risk').label).toBe('At Risk');
    expect(progressStatusChip('on-track').label).toBe('On Track');
  });

  it('computes Monday week keys, labels and trailing windows', () => {
    expect(weekStartKey('2026-12-17')).toBe('2026-12-14');
    expect(weekStartKey('2026-12-14')).toBe('2026-12-14');
    expect(weekStartKey('2026-12-20')).toBe('2026-12-14');
    expect(weekStartKey('not-a-day')).toBe('not-a-day');
    expect(weekLabel('2026-12-14')).toBe('Dec 14');
    expect(weekLabel('2026-12-14', 'de-DE')).toContain('Dez');
    expect(monthLabel('2026-12')).toBe('Dec 26');
    expect(monthLabel('2026-12', 'fr-FR')).toContain('déc');
    const weeks = trailingWeekKeys(TODAY, 8);
    expect(weeks).toHaveLength(8);
    expect(weeks[0]).toBe('2026-10-26');
    expect(weeks[7]).toBe('2026-12-14');
    const months = trailingMonthKeys(TODAY, 6);
    expect(months).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  });

  it('handles disruption capacity, loss days and overlaps', () => {
    const flu: Disruption = {
      id: 'd1',
      kind: 'sickness',
      label: 'Flu',
      startDate: '2026-12-17',
      endDate: '2026-12-19',
      capacityPercent: 0,
      notes: '',
      createdAt: '',
    };
    const halfDay: Disruption = {
      ...flu,
      id: 'd2',
      kind: 'workload',
      label: 'Half day',
      startDate: '2026-12-20',
      endDate: '2026-12-20',
      capacityPercent: 50,
    };
    const reversed: Disruption = {
      ...flu,
      id: 'd3',
      label: 'Reversed range',
      startDate: '2026-12-22',
      endDate: '2026-12-21',
      capacityPercent: 25,
    };
    const list = [flu, halfDay, reversed];
    expect(disruptionCapacityOn([], '2026-12-17')).toBe(100);
    expect(disruptionCapacityOn(list, '2026-12-17')).toBe(0);
    expect(disruptionCapacityOn(list, '2026-12-15')).toBe(100);
    // Overlapping windows take the lowest capacity.
    expect(
      disruptionCapacityOn(
        [
          flu,
          {
            ...halfDay,
            id: 'd4',
            startDate: '2026-12-18',
            endDate: '2026-12-20',
            capacityPercent: 40,
          },
        ],
        '2026-12-18',
      ),
    ).toBe(0);
    expect(disruptionCapacityOn([reversed], '2026-12-21')).toBe(25);
    expect(disruptionLossDays(list, '2026-12-16', '2026-12-20')).toBe(3.5);
    expect(disruptionLossDays(list, '2026-12-20', '2026-12-16')).toBe(0);
    expect(disruptionLossDays([], '2026-12-16', '2026-12-20')).toBe(0);
    expect(disruptionLossDays(undefined, '2026-12-16', '2026-12-20')).toBe(0);
    expect(disruptionsOverlapping(list, '2026-12-18', '2026-12-21').map((d) => d.id)).toEqual([
      'd1',
      'd2',
      'd3',
    ]);
    expect(activeDisruptionsOn(list, '2026-12-17').map((d) => d.id)).toEqual(['d1']);
    expect(activeDisruptionsOn(list, '2026-12-15')).toEqual([]);
  });

  it('parses daily session ids and aggregates logged parent records', () => {
    expect(parseDailySessionId('daily:plan:goal-1:m:1:t:1:step:3')).toEqual({
      parentId: 'plan:goal-1:m:1:t:1',
      step: 3,
    });
    expect(parseDailySessionId('daily:task-1:step:1')).toEqual({ parentId: 'task-1', step: 1 });
    expect(parseDailySessionId('plan:goal-1')).toBeNull();
    expect(parseDailySessionId('')).toBeNull();

    const summary = collectDailyRecords(dailyRecords);
    expect(summary.get(leaf0.id)).toMatchObject({
      actualMinutes: 25,
      completedSteps: 1,
      activeSteps: 0,
      totalSteps: 1,
    });
    expect(summary.get(leaf1.id)).toMatchObject({
      actualMinutes: 25,
      completedSteps: 1,
      activeSteps: 1,
      totalSteps: 2,
    });
    expect(summary.get('task-1')?.actualMinutes).toBe(20);
    expect(summary.has('unrelated-key')).toBe(false);
    expect(collectDailyRecords(undefined).size).toBe(0);
  });

  it('computes elapsed-window expectation', () => {
    expect(expectedPercentForWindow('2026-12-17', '2026-12-22', TODAY)).toBe(0);
    expect(expectedPercentForWindow('2026-12-07', '2026-12-17', TODAY)).toBe(100);
    expect(expectedPercentForWindow('2026-12-07', '2026-12-27', TODAY)).toBe(50);
    expect(expectedPercentForWindow(null, '2026-12-27', TODAY)).toBe(0);
    expect(expectedPercentForWindow('2026-12-27', '2026-12-07', TODAY)).toBe(0);
  });
});

describe('velocity projections', () => {
  it('projects from planned pace when no real velocity exists yet', () => {
    const projection = buildVelocityProjection({
      totalUnits: 6,
      completedUnits: 0,
      plannedPerWeek: 7,
      actualPerWeek: 0,
      observed: true,
      elapsedDays: 1,
      targetDate: '2026-12-22',
      today: TODAY,
    });
    expect(projection.projectedDate).toBe('2026-12-22');
    expect(projection.varianceDays).toBe(0);
    expect(projection.willMiss).toBe(false);
    expect(projection.requiredPerWeek).toBe(7);
    expect(projection.projectedCompletionPercent).toBe(100);
    expect(projection.confidence).toBe('low');
    expect(projection.recommendation).toContain('planned pace');
  });

  it('projects ahead of target from observed velocity', () => {
    const projection = buildVelocityProjection({
      totalUnits: 5,
      completedUnits: 4,
      plannedPerWeek: 2.33,
      actualPerWeek: 2.8,
      observed: true,
      elapsedDays: 10,
      targetDate: '2026-12-22',
      today: TODAY,
    });
    expect(projection.varianceDays).toBeLessThan(0);
    expect(projection.willMiss).toBe(false);
    expect(projection.confidence).toBe('high');
    expect(projection.projectedCompletionPercent).toBe(100);
    expect(projection.recommendation).toContain('On pace');
  });

  it('flags a late projection and recommends a required pace', () => {
    const projection = buildVelocityProjection({
      totalUnits: 9,
      completedUnits: 1,
      plannedPerWeek: 2.1,
      actualPerWeek: 1,
      observed: true,
      elapsedDays: 1,
      targetDate: '2027-01-15',
      today: TODAY,
    });
    expect(projection.projectedDate).toBe('2027-02-10');
    expect(projection.varianceDays).toBe(26);
    expect(projection.willMiss).toBe(true);
    expect(projection.requiredPerWeek).toBeGreaterThan(1);
    expect(projection.projectedCompletionPercent).toBeLessThan(100);
    expect(projection.recommendation).toContain('Projected 26 days late');
  });

  it('handles overdue, completed and empty projections', () => {
    const overdue = buildVelocityProjection({
      totalUnits: 4,
      completedUnits: 1,
      plannedPerWeek: 2,
      actualPerWeek: 1,
      observed: true,
      elapsedDays: 21,
      targetDate: '2026-12-15',
      today: TODAY,
    });
    expect(overdue.willMiss).toBe(true);
    expect(overdue.projectedCompletionPercent).toBe(25);
    expect(overdue.recommendation).toContain('Target passed 2 days ago');
    expect(overdue.recommendation).toContain('needs');

    const complete = buildVelocityProjection({
      totalUnits: 4,
      completedUnits: 4,
      plannedPerWeek: 2,
      actualPerWeek: 2,
      observed: true,
      elapsedDays: 14,
      targetDate: '2026-12-20',
      today: TODAY,
    });
    expect(complete).toMatchObject({
      projectedDate: TODAY,
      varianceDays: -3,
      projectedCompletionPercent: 100,
      willMiss: false,
      confidence: 'high',
      recommendation: 'Complete — 4 units delivered.',
    });

    const empty = buildVelocityProjection({
      totalUnits: 0,
      completedUnits: 0,
      plannedPerWeek: 0,
      actualPerWeek: 0,
      observed: false,
      targetDate: null,
      today: TODAY,
    });
    expect(empty.projectedDate).toBeNull();
    expect(empty.recommendation).toContain('Add action blocks');
  });

  it('pushes the projection by focus days lost to disruptions', () => {
    const base = buildVelocityProjection({
      totalUnits: 6,
      completedUnits: 0,
      plannedPerWeek: 7,
      actualPerWeek: 0,
      observed: true,
      elapsedDays: 1,
      targetDate: '2026-12-22',
      today: TODAY,
    });
    const disrupted = buildVelocityProjection({
      totalUnits: 6,
      completedUnits: 0,
      plannedPerWeek: 7,
      actualPerWeek: 0,
      observed: true,
      elapsedDays: 1,
      targetDate: '2026-12-22',
      today: TODAY,
      lostDays: 3,
    });
    expect(disrupted.projectedDate).toBe('2026-12-25');
    expect(disrupted.varianceDays).toBe(3);
    expect(disrupted.willMiss).toBe(true);
    expect(disrupted.projectedCompletionPercent).toBe(50);
    expect(disrupted.requiredPerWeek).toBeGreaterThan(base.requiredPerWeek);
  });

  it('derives status chips from progress, elapsed time and forecast', () => {
    const forecast = buildVelocityProjection({
      totalUnits: 5,
      completedUnits: 4,
      plannedPerWeek: 2.33,
      actualPerWeek: 2.8,
      observed: true,
      elapsedDays: 10,
      targetDate: '2026-12-22',
      today: TODAY,
    });
    expect(
      buildProgressStatusChip({
        done: false,
        completionPercent: 80,
        expectedPercent: 64,
        forecast,
        targetDate: '2026-12-22',
        today: TODAY,
      }).key,
    ).toBe('ahead');
    expect(
      buildProgressStatusChip({
        done: true,
        completionPercent: 99,
        expectedPercent: 10,
        forecast,
        targetDate: '2026-12-22',
        today: TODAY,
      }).key,
    ).toBe('done');
    expect(
      buildProgressStatusChip({
        done: false,
        completionPercent: 60,
        expectedPercent: 55,
        forecast: { ...forecast, varianceDays: 2, willMiss: true },
        targetDate: '2026-12-22',
        today: TODAY,
      }).key,
    ).toBe('at-risk');
    expect(
      buildProgressStatusChip({
        done: false,
        completionPercent: 30,
        expectedPercent: 60,
        forecast,
        targetDate: '2026-12-22',
        today: TODAY,
      }).key,
    ).toBe('behind');
    expect(
      buildProgressStatusChip({
        done: false,
        completionPercent: 20,
        expectedPercent: 20,
        forecast: {
          ...forecast,
          varianceDays: 0,
          willMiss: false,
          projectedCompletionPercent: 100,
        },
        targetDate: '2026-12-22',
        today: TODAY,
      }).key,
    ).toBe('on-track');
  });
});

describe('buildProgressDashboard macro and micro analytics', () => {
  it('returns a stable empty dashboard with no records', () => {
    const emptyPlan = buildBreakdownPlans([], []);
    const empty = buildProgressDashboard({
      today: TODAY,
      goals: [],
      plan: emptyPlan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
      disruptions: [],
      appliedReschedules: [],
    });
    expect(empty.macro).toMatchObject({
      totalDeepWorkMinutes: 0,
      totalDeepWorkHours: 0,
      totalFocusSessions: 0,
      completionRate: 0,
      activeGoals: 0,
      totalGoals: 0,
      plannedMinutes: 0,
    });
    expect(empty.goals).toEqual([]);
    expect(empty.tasks).toEqual([]);
    expect(empty.charts.completionPie).toEqual([]);
    expect(empty.charts.statusPie).toEqual([]);
    expect(empty.charts.timeAllocationPie).toEqual([]);
    expect(empty.charts.weeklyDeepWorkBars).toHaveLength(8);
    expect(empty.charts.velocityBars).toHaveLength(8);
    expect(empty.macro.weeklyHours).toHaveLength(8);
    expect(empty.macro.monthlyHours).toHaveLength(6);
    expect(empty.goalAnalyticsById).toEqual({});
  });

  it('aggregates macro deep work, completion rates and momentum', () => {
    const { macro } = dashboard;
    expect(macro.totalDeepWorkMinutes).toBe(125);
    expect(macro.totalDeepWorkHours).toBe(2.1);
    expect(macro.totalFocusSessions).toBe(4);
    expect(macro.interruptedSessions).toBe(1);
    expect(macro.interruptedShare).toBe(25);
    expect(macro.averageSessionMinutes).toBe(31);
    expect(macro.streakDays).toBe(2);
    expect(macro.activeDaysLast30).toBe(2);
    expect(macro.deepWorkDeltaPercent).toBeNull();
    expect(macro.totalGoals).toBe(1);
    expect(macro.activeGoals).toBe(1);
    expect(macro.completedGoals).toBe(0);
    expect(macro.totalLeaves).toBe(9);
    expect(macro.completedLeaves).toBe(1);
    expect(macro.totalTasks).toBe(3);
    expect(macro.completedTasks).toBe(1);
    expect(macro.openTasks).toBe(2);
    // Combined completion is explicit: 1 done leaf + 1 done task of 12 units.
    expect(macro.completionRate).toBe(17);
    expect(macro.plannedMinutes).toBeGreaterThan(0);
    // Two sessions started at 09:00 (50 min) lead the histogram over 10:00 and 11:00.
    expect(macro.peakHour).toBe(9);
    expect(macro.workByHour[9]).toBe(50);
    expect(macro.workByHour[10]).toBe(25);
    expect(macro.weeklyHours).toHaveLength(8);
    expect(macro.monthlyHours.at(-1)?.minutes).toBe(100);
    expect(macro.monthlyHours.at(-2)?.minutes).toBe(25);
    expect(macro.appliedRescheduleCount).toBe(0);
    expect(macro.disruptionsActiveToday).toBe(0);
    expect(macro.statusCounts.behind).toBe(1);
  });

  it('rolls up goal, milestone and subtask analytics with their own projections', () => {
    const ga = dashboard.goals[0];
    expect(ga.goal.id).toBe('long-goal');
    expect(ga.entity.kind).toBe('goal');
    expect(ga.entity.totalUnits).toBe(9);
    expect(ga.entity.completedUnits).toBe(1);
    expect(ga.entity.completionPercent).toBeCloseTo(11, 0);
    expect(ga.entity.status.key).toBe('behind');
    expect(ga.entity.plannedMinutes).toBe(225);
    // 100 minutes of linked task focus sessions + 50 minutes of daily leaf steps.
    expect(ga.entity.actualMinutes).toBe(150);
    expect(ga.entity.breakdownEfficiency).toBe(150);
    expect(ga.entity.forecast.projectedDate).toBeTruthy();
    expect(ga.entity.forecast.varianceDays).toBeGreaterThan(7);
    expect(ga.entity.forecast.willMiss).toBe(true);
    expect(ga.entity.bottleneck).toContain('Projected');
    expect(ga.entity.weekly).toHaveLength(8);
    expect(ga.entity.monthly).toHaveLength(6);
    // This week: 75 minutes of linked task sessions + 50 minutes of daily leaf steps.
    expect(ga.entity.weekly.at(-1)?.minutes).toBe(125);

    expect(ga.items).toHaveLength(12); // 3 milestones + 9 child tasks
    const milestone = ga.items.find(
      (item) => item.kind === 'milestone' && item.name.includes('Define'),
    )!;
    expect(milestone).toBeTruthy();
    expect(milestone.totalUnits).toBe(3);
    // One done leaf (1) plus partial logged progress on a second (0.99).
    expect(milestone.completedUnits).toBe(1.99);
    expect(milestone.actualMinutes).toBe(50);
    expect(milestone.forecast.projectedDate).toBeTruthy();
    expect(milestone.weekly).toHaveLength(8);

    const doneLeaf = ga.items.find((item) => item.id === leaf0.id)!;
    expect(doneLeaf).toMatchObject({
      kind: 'subtask',
      done: true,
      totalUnits: 1,
      completedUnits: 1,
      completionPercent: 100,
      actualMinutes: 25,
      plannedMinutes: 25,
      breakdownEfficiency: 100,
    });
    expect(doneLeaf.status.key).toBe('done');
    expect(doneLeaf.forecast.willMiss).toBe(false);
    expect(doneLeaf.weekly).toHaveLength(8);
    expect(doneLeaf.monthly).toHaveLength(6);

    const partialLeaf = ga.items.find((item) => item.id === leaf1.id)!;
    expect(partialLeaf.done).toBe(false);
    expect(partialLeaf.actualMinutes).toBe(25);
    expect(partialLeaf.completionPercent).toBe(99);
    expect(partialLeaf.status.key).not.toBe('done');
    expect(partialLeaf.velocity.weekly).toHaveLength(8);
    expect(partialLeaf.forecast.projectedDate).toBeTruthy();
    expect(dashboard.goalAnalyticsById['long-goal']).toBe(ga.entity);
  });

  it('builds dedicated analytics and forecasts for tasks', () => {
    const byId = new Map(dashboard.tasks.map((ta) => [ta.task.id, ta]));
    expect(dashboard.tasks.map((ta) => ta.task.id)).toEqual(['task-3', 'task-1', 'task-2']);

    const task1 = byId.get('task-1')!;
    expect(task1.entity).toMatchObject({
      kind: 'task',
      goalId: 'long-goal',
      parentName: 'Ship the DeepWork release',
      totalUnits: 2,
      plannedMinutes: 50,
      actualMinutes: 120,
      breakdownEfficiency: 42,
    });
    expect(task1.entity.completionPercent).toBe(99);
    expect(task1.entity.velocity.weekly).toHaveLength(8);
    expect(task1.entity.weekly.at(-1)?.cumulativeMinutes).toBe(120);
    expect(task1.entity.monthly.at(-1)?.minutes).toBe(95);
    expect(task1.entity.monthly.at(-2)?.minutes).toBe(25);
    expect(task1.entity.forecast.projectedDate).toBeTruthy();
    expect(task1.entity.done).toBe(false);

    const task2 = byId.get('task-2')!;
    expect(task2.entity.done).toBe(true);
    expect(task2.entity.status.key).toBe('done');
    expect(task2.entity.actualMinutes).toBe(25);
    expect(task2.entity.breakdownEfficiency).toBe(100);

    const task3 = byId.get('task-3')!;
    expect(task3.entity.status.key).toBe('behind');
    expect(task3.entity.completionPercent).toBe(0);
    expect(task3.entity.bottleneck).toContain('passed 2 days ago');
    expect(task3.entity.forecast.willMiss).toBe(true);
  });

  it('reports bottlenecks for velocity, estimates and overdue tasks', () => {
    const kinds = dashboard.bottlenecks.map((entry) => entry.kind);
    expect(kinds).toContain('velocity');
    expect(kinds).toContain('estimate');
    expect(kinds).toContain('overdue');
    const overdue = dashboard.bottlenecks.find((entry) => entry.kind === 'overdue')!;
    expect(overdue.severity).toBe('error');
    expect(overdue.entityName).toBe('Overdue report');
    expect(overdue.suggestion).toBeTruthy();
    const estimate = dashboard.bottlenecks.find(
      (entry) => entry.kind === 'estimate' && entry.entityName === 'Write launch note',
    )!;
    expect(estimate).toBeTruthy();
    expect(estimate.message).toContain('longer than estimated');
  });

  it('builds pie and bar chart data that sums and normalises correctly', () => {
    const charts = dashboard.charts;
    expect(charts.completionPie.map((slice) => slice.key)).toEqual(['completed', 'remaining']);
    expect(charts.completionPie[0].offset).toBe(0);
    expect(charts.completionPie[0].percent + charts.completionPie[1].percent).toBeCloseTo(100, 1);
    expect(charts.completionPie[1].offset).toBeCloseTo(charts.completionPie[0].percent, 1);
    expect(charts.completionPie[0].color).toBe('#34d399');

    expect(charts.statusPie).toHaveLength(1);
    expect(charts.statusPie[0]).toMatchObject({ key: 'behind', value: 1, percent: 100 });

    expect(charts.timeAllocationPie.map((slice) => slice.label)).toEqual([
      'Ship the DeepWork release',
      'Standalone tasks',
    ]);
    expect(charts.timeAllocationPie.reduce((sum, slice) => sum + slice.value, 0)).toBe(275);
    expect(charts.timeAllocationPie.reduce((sum, slice) => sum + slice.percent, 0)).toBeCloseTo(
      100,
      1,
    );

    expect(charts.weeklyDeepWorkBars).toHaveLength(8);
    const current = charts.weeklyDeepWorkBars.at(-1)!;
    expect(current.highlight).toBe(true);
    expect(current.value).toBeCloseTo(1.67, 1);
    expect(current.percent).toBe(100);
    expect(charts.weeklyDeepWorkBars.filter((bar) => bar.highlight)).toHaveLength(1);

    expect(charts.velocityBars).toHaveLength(8);
    const currentVelocity = charts.velocityBars.at(-1)!;
    // Goal leaf (1) + task-1 partial units (2) + completed task-2 (1).
    expect(currentVelocity.value).toBe(4);
    // Goal leaf (1) + task-1 units (2) + half a unit each for task-2 and task-3.
    expect(currentVelocity.secondaryValue).toBe(4);
    expect(currentVelocity.secondaryDisplay).toContain('planned');
  });

  it('factors disruptions into projections, active counts and bottlenecks', () => {
    const disruption: Disruption = {
      id: 'flu',
      kind: 'sickness',
      label: 'Flu',
      startDate: TODAY,
      endDate: '2026-12-19',
      capacityPercent: 0,
      notes: '',
      createdAt: iso(2026, 12, 17),
    };
    const shortGoal = makeGoal({
      id: 'short-goal',
      name: 'Six day launch',
      startDate: TODAY,
      endDate: '2026-12-22',
      breakdownMethod: 'focus-blocks',
      milestones: [],
      linkedTaskIds: [],
    });
    const plan = buildPlan([shortGoal]);
    const before = buildProgressDashboard({
      today: TODAY,
      goals: [shortGoal],
      plan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
    });
    expect(before.goals[0].entity.status.key).toBe('on-track');
    expect(before.goals[0].entity.forecast.varianceDays).toBe(0);
    expect(before.macro.disruptionsActiveToday).toBe(0);

    const after = buildProgressDashboard({
      today: TODAY,
      goals: [shortGoal],
      plan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
      disruptions: [disruption],
    });
    expect(after.macro.disruptionsActiveToday).toBe(1);
    expect(after.goals[0].entity.forecast.varianceDays).toBe(3);
    expect(after.goals[0].entity.forecast.projectedCompletionPercent).toBe(50);
    expect(after.goals[0].entity.status.key).toBe('at-risk');
    expect(after.bottlenecks.some((entry) => entry.kind === 'disruption')).toBe(true);

    // Once the disruption has been compensated for by an applied adaptation,
    // it is not counted against the goal a second time.
    const compensated = buildProgressDashboard({
      today: TODAY,
      goals: [shortGoal],
      plan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
      disruptions: [disruption],
      appliedReschedules: [
        {
          id: 'applied:1',
          disruptionIds: ['flu'],
          goalAdjustments: [{ goalId: 'short-goal' }],
          taskAdjustments: [],
        },
      ],
    });
    expect(compensated.goals[0].entity.forecast.varianceDays).toBe(0);
    expect(compensated.goals[0].entity.status.key).toBe('on-track');
    expect(compensated.macro.disruptionsActiveToday).toBe(1);
  });

  it('marks rapidly progressing and completed goals ahead or done', () => {
    const aheadGoal = makeGoal({
      id: 'ahead-goal',
      name: 'Ahead sprint',
      startDate: '2026-12-08',
      endDate: '2026-12-22',
      milestones: [],
      linkedTaskIds: [],
      breakdownMethod: 'weekly-sprints',
    });
    const aheadBase = buildPlan([aheadGoal]);
    const aheadLeaves = aheadBase.planByGoalId.get('ahead-goal')!.leaves;
    const aheadPlan = buildPlan(
      [aheadGoal],
      aheadLeaves.slice(0, 4).map((leaf) => leaf.id),
    );
    const result = buildProgressDashboard({
      today: TODAY,
      goals: [aheadGoal],
      plan: aheadPlan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
    });
    const entity = result.goals[0].entity;
    expect(entity.completedUnits).toBe(4);
    expect(entity.totalUnits).toBe(5);
    expect(entity.status.key).toBe('ahead');
    expect(entity.forecast.varianceDays).toBeLessThan(0);
    expect(entity.bottleneck).toBeNull();

    const completedGoal = makeGoal({
      id: 'done-goal',
      name: 'Done goal',
      startDate: TODAY,
      endDate: '2026-12-22',
      milestones: [],
      linkedTaskIds: [],
      breakdownMethod: 'focus-blocks',
      completedAt: iso(2026, 12, 17),
    });
    const doneBase = buildPlan([completedGoal]);
    const doneLeaves = doneBase.planByGoalId.get('done-goal')!.leaves;
    const donePlan = buildPlan(
      [completedGoal],
      doneLeaves.map((leaf) => leaf.id),
    );
    const doneResult = buildProgressDashboard({
      today: TODAY,
      goals: [completedGoal],
      plan: donePlan,
      tasks: [],
      sessions: [],
      dailyRecords: {},
    });
    expect(doneResult.goals[0].entity.status.key).toBe('done');
    expect(doneResult.goals[0].entity.completionPercent).toBe(100);
    expect(doneResult.macro.completedGoals).toBe(1);
    expect(doneResult.macro.activeGoals).toBe(0);
  });
});
