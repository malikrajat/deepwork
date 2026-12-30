import { describe, expect, it } from 'vitest';
import {
  buildRescheduleProposals,
  buildTaskDeadlineShifts,
  buildAppliedRescheduleRecord,
} from '../../src/app/core/utils/reschedule.util';
import { buildBreakdownPlans } from '../../src/app/core/utils/goal-plan.util';
import { buildDailyBreakdown } from '../../src/app/core/utils/daily-breakdown.util';
import {
  buildProgressDashboard,
  buildVelocityProjection,
} from '../../src/app/core/utils/progress.util';
import {
  buildCheckInFeed,
  buildProactiveTriggers,
  buildTailoredRoutine,
  buildTailoredSuggestions,
  selectProductivityTips,
} from '../../src/app/core/utils/progress-coach.util';
import { buildGoalViews, priorityReason } from '../../src/app/core/utils/goal.util';
import { translateText } from '../../src/app/core/utils/ai-localization.util';
import { DEFAULT_PROGRESS_PREFERENCES } from '../../src/app/core/models/progress.model';
import type { Goal } from '../../src/app/core/models/goal.model';
import type { Task } from '../../src/app/core/models/task.model';
import type { Disruption } from '../../src/app/core/models/progress.model';

const TODAY = '2026-12-17';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g1',
    name: 'Alpha',
    why: '',
    domain: 'professional',
    startDate: '2026-12-10',
    endDate: '2026-12-18',
    frequency: { cadence: 'weekly', interval: 1, days: [1, 3, 5], sessionsPerWeek: 3, note: '' },
    breakdownMethod: 'focus-blocks',
    breakdownNote: '',
    milestones: [
      { id: 'm1', title: 'Stage one', targetDate: '2026-12-15', done: false },
      { id: 'm2', title: 'Stage two', targetDate: '2026-12-18', done: false },
    ],
    parentId: null,
    linkedTaskIds: ['t1'],
    focusAlignment: 80,
    origin: 'manual',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Task Alpha',
    description: '',
    priority: 1,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: '2026-12-18',
    tags: [],
    recurrence: null,
    todayOrder: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function makeDisruption(overrides: Partial<Disruption> = {}): Disruption {
  return {
    id: 'd1',
    kind: 'sickness',
    label: 'Sickness',
    startDate: TODAY,
    endDate: '2026-12-18',
    capacityPercent: 0,
    notes: '',
    createdAt: '2026-12-16T09:00:00.000Z',
    ...overrides,
  };
}

describe('generated output localisation', () => {
  it('localises goal chips, priority reasons, plans and validation messages', () => {
    const goal = makeGoal();
    const views = buildGoalViews([goal], [], [makeTask()], TODAY, 'de-DE');
    expect(views[0].chip.label).toBe('Gefährdet');
    expect(views[0].chip.description).toContain('Im Rückstand');
    expect(views[0].validation.issues.every((issue) => !/ is | must /.test(issue.message))).toBe(
      true,
    );
    expect(views[0].priorityReason).toContain('Morgen fällig');
    expect(views[0].priorityReason).toContain('Aufgabe mit hohem Hebel');

    const lateReason = priorityReason(makeGoal({ endDate: '2026-12-22' }), {
      today: TODAY,
      locale: 'de-DE',
    });
    expect(lateReason).toContain('In 5 Tagen fällig');

    const warnings = buildGoalViews(
      [
        makeGoal({
          id: 'child',
          parentId: 'parent',
          startDate: '2026-12-20',
          endDate: '2026-12-28',
        }),
        makeGoal({ id: 'parent', startDate: '2026-12-10', endDate: '2026-12-20' }),
      ],
      [],
      [],
      TODAY,
      'fr-FR',
    );
    expect(warnings[0].validation.issues[0]?.message).toContain('Se termine après le parent');
    expect(warnings[0].validation.issues[0]?.suggestion).toContain('Insérez l’objectif');

    const plan = buildBreakdownPlans(
      [
        makeGoal({
          endDate: '2026-12-30',
          breakdownMethod: 'weekly-sprints',
          milestones: [
            { id: 'p1', title: 'Draft the launch plan', targetDate: '2026-12-20', done: false },
            { id: 'p2', title: 'Publish the launch', targetDate: '2026-12-30', done: false },
          ],
        }),
      ],
      [],
      { today: TODAY, locale: 'fr-FR' },
    );
    expect(plan.plans[0].roots[0].frequency.note).toContain('Point de contrôle');
    expect(
      plan.plans[0].validation.issues.some((issue) =>
        /No DeepWork|Free a slot/.test(issue.message + issue.suggestion),
      ),
    ).toBe(false);
    const issue = plan.plans[0].validation.issues[0];
    expect(issue?.message).toContain('Aucun bloc DeepWork');
    expect(issue?.suggestion).toContain('Libérez un créneau');
    expect(plan.plans[0].roots[0].children[0]?.name).toContain('DeepWork');
  }, 15_000);

  it('localises daily breakdown validation and progress dashboards', () => {
    const daily = buildDailyBreakdown(
      [
        {
          id: 'o1',
          title: 'Objective Alpha',
          estimatedMinutes: 50,
          quadrant: 'urgent-important',
          priority: 1,
        },
      ],
      { date: TODAY, locale: 'de-DE' },
    );
    expect(daily.sessions[0].title).toContain('Schritt 1/2');
    expect(daily.matrix[0].label).toContain('Sofort erledigen');
    expect(daily.sprints[0].statusLabel).toBe('[OFFEN]');

    const projections = buildVelocityProjection({
      totalUnits: 4,
      completedUnits: 1,
      plannedPerWeek: 2,
      actualPerWeek: 1,
      observed: true,
      elapsedDays: 14,
      targetDate: '2026-12-20',
      today: TODAY,
    });
    expect(projections.recommendation).toBeTruthy();
    const plan = buildBreakdownPlans([makeGoal({ endDate: '2026-12-20' })], [], {
      today: TODAY,
      locale: 'de-DE',
    });
    const deDashboard = buildProgressDashboard({
      today: TODAY,
      goals: [makeGoal({ endDate: '2026-12-20' })],
      plan,
      tasks: [makeTask(), makeTask({ id: 't2', title: 'Task Beta', deadline: '2026-12-15' })],
      sessions: [
        {
          id: 's1',
          taskId: 't1',
          taskTitle: 'Task Alpha',
          type: 'work',
          durationPlanned: 1500,
          durationActual: 1800,
          startedAt: '2026-12-16T09:00:00.000Z',
          completedAt: '2026-12-16T09:30:00.000Z',
          interrupted: true,
        },
      ],
      dailyRecords: {},
      disruptions: [makeDisruption()],
      locale: 'de-DE',
    });
    const goalEntity = deDashboard.goals[0].entity;
    expect(goalEntity.status.label).toBe('Zurück');
    expect(goalEntity.forecast.recommendation).toContain('Einheiten');
    expect(goalEntity.forecast.recommendation).not.toContain('units');
    expect(goalEntity.bottleneck).toContain('verbleibend');
    expect(deDashboard.charts.completionPie[0].display).toMatch(/Einheit/);
    expect(deDashboard.charts.velocityBars[0].secondaryDisplay).toContain('geplant');
    expect(deDashboard.charts.weeklyDeepWorkBars[0].label).toMatch(/Okt|Nov|Dez/);
    expect(deDashboard.bottlenecks.some((entry) => entry.message.includes('verbleibend'))).toBe(
      true,
    );
    expect(
      deDashboard.bottlenecks.every((entry) => !/Projected|remaining|overdue/.test(entry.message)),
    ).toBe(true);
  }, 15_000);

  it('localises adaptive rescheduling summaries, notes and deadline shifts', () => {
    const goal = makeGoal({ endDate: '2026-12-18' });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY, locale: 'de-DE' });
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [makeDisruption()],
      locale: 'de-DE',
    });
    expect(proposals[0].summary).toContain('verschieben');
    expect(proposals[0].reasons[0]).toContain('Fokustage');
    expect(proposals[0].changes.some((change) => change.note.includes('Neuer Aktionsblock'))).toBe(
      true,
    );
    expect(
      proposals[0].changes.every((change) => !/New action|extended breakdown/.test(change.note)),
    ).toBe(true);
    const shifts = buildTaskDeadlineShifts(
      [makeTask({ deadline: '2026-12-10' })],
      [makeDisruption()],
      TODAY,
      [],
      'de-DE',
    );
    expect(shifts[0].reason).toContain('Frist lag vor');
    const applied = buildAppliedRescheduleRecord(
      proposals,
      shifts,
      '2026-12-17T10:00:00.000Z',
      undefined,
      'de-DE',
    );
    expect(applied.summary).toContain('neu geplant');
    expect(applied.summary).toContain('Aufgabenfrist');
    expect(applied.summary).not.toContain('task deadlines');
  }, 15_000);

  it('localises productivity tips, suggestions, routines, check-ins and triggers', () => {
    const goal = makeGoal({ endDate: '2026-12-20' });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY, locale: 'de-DE' });
    const task = makeTask();
    const dashboard = buildProgressDashboard({
      today: TODAY,
      goals: [goal],
      plan,
      tasks: [task],
      sessions: [
        {
          id: 's1',
          taskId: 't1',
          taskTitle: 'Task Alpha',
          type: 'work',
          durationPlanned: 1500,
          durationActual: 1800,
          startedAt: '2026-12-16T09:00:00.000Z',
          completedAt: '2026-12-16T09:30:00.000Z',
          interrupted: true,
        },
        {
          id: 's2',
          taskId: 't1',
          taskTitle: 'Task Alpha',
          type: 'work',
          durationPlanned: 1500,
          durationActual: 1500,
          startedAt: '2026-12-17T14:00:00.000Z',
          completedAt: '2026-12-17T14:25:00.000Z',
          interrupted: false,
        },
      ],
      dailyRecords: {},
      disruptions: [makeDisruption()],
      locale: 'de-DE',
    });
    const tips = selectProductivityTips(dashboard, DEFAULT_PROGRESS_PREFERENCES, 'de-DE');
    expect(tips.length).toBeGreaterThan(0);
    expect(
      tips.every(
        (tip) => !/focus time lands|sessions were interrupted|goal behind/.test(tip.reason),
      ),
    ).toBe(true);
    expect(
      tips.some(
        (tip) =>
          tip.reason.includes('Minutenblöcke') ||
          tip.reason.includes('-Minuten-Blöcke') ||
          tip.reason.includes('Fokuszeit'),
      ),
    ).toBe(true);

    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences: {
        ...DEFAULT_PROGRESS_PREFERENCES,
        workflowNotes: 'shorter blocks; batch email',
        notifyDeadlineRisk: false,
        planningIntensity: 'ambitious',
      },
      feedback: [
        {
          id: 'f1',
          createdAt: '2026-12-16T10:00:00.000Z',
          kind: 'worked-well',
          target: 'energy',
          rating: 5,
          message: '',
        },
      ],
      disruptions: [
        makeDisruption({ startDate: '2026-12-20', endDate: '2026-12-22', capacityPercent: 50 }),
      ],
      locale: 'de-DE',
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(
      suggestions.every(
        (entry) => !/energy|focus|deadline risk|workflow notes/.test(entry.rationale),
      ),
    ).toBe(true);
    const routine = buildTailoredRoutine(
      { ...DEFAULT_PROGRESS_PREFERENCES, batchShallowWork: true },
      dashboard,
      'de-DE',
    );
    expect(routine[0].detail).toContain('Reset in');
    expect(routine[1].title).toContain('Deep-Work-Block');
    expect(routine[routine.length - 1].detail).toContain('ersten Block für morgen');

    const coach = {
      today: TODAY,
      now: new Date(2026, 11, 17, 8, 30),
      dashboard,
      plan,
      goals: [goal],
      tasks: [task],
      disruptions: [makeDisruption()],
      preferences: DEFAULT_PROGRESS_PREFERENCES,
      feedback: [],
      sentTriggerKeys: [],
      appliedReschedules: [],
      locale: 'fr-FR' as const,
    };
    const feed = buildCheckInFeed(coach);
    expect(feed.length).toBeGreaterThan(0);
    expect(
      feed.every(
        (message) =>
          !/Milestone check-in|focus plan|Deadline risk/.test(message.title + message.body),
      ),
    ).toBe(true);
    expect(feed.some((message) => message.body.includes('cible dépassée'))).toBe(true);
    const triggers = buildProactiveTriggers(coach);
    expect(triggers.length).toBeGreaterThan(0);
    expect(
      triggers.every(
        (trigger) =>
          !/Deadline risk|Task deadline|Status is|reminder lead/.test(
            trigger.title + trigger.body + trigger.reason,
          ),
      ),
    ).toBe(true);
    expect(triggers.some((trigger) => /échéance/i.test(trigger.reason))).toBe(true);
    expect(translateText('2 goals rescheduled · 2 task deadlines moved', 'de-DE')).toBe(
      '2 Ziele neu geplant - 2 Aufgabenfristen verschoben',
    );
  }, 15_000);
});
