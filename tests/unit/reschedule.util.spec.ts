import { describe, it, expect } from 'vitest';
import {
  averageSessionMinutes,
  buildAdaptedGoal,
  buildAppliedRescheduleRecord,
  buildRescheduleProposals,
  buildTaskDeadlineShifts,
  formatDayShort,
} from '../../src/app/core/utils/reschedule.util';
import { buildBreakdownPlans } from '../../src/app/core/utils/goal-plan.util';
import { buildVelocityProjection } from '../../src/app/core/utils/progress.util';
import { Goal } from '../../src/app/core/models/goal.model';
import { Task } from '../../src/app/core/models/task.model';
import { Disruption } from '../../src/app/core/models/progress.model';

const TODAY = '2026-12-17';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'ship',
    name: 'Ship release',
    why: 'Launch on time.',
    domain: 'professional',
    startDate: '2026-12-15',
    endDate: '2026-12-24',
    frequency: { cadence: 'daily', interval: 1, days: [], sessionsPerWeek: 5, note: '' },
    breakdownMethod: 'focus-blocks',
    breakdownNote: '',
    milestones: [
      { id: 'm1', title: 'Draft complete', targetDate: '2026-12-16', done: true },
      { id: 'm2', title: 'Release ready', targetDate: '2026-12-24', done: false },
    ],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 75,
    origin: 'manual',
    createdAt: new Date(2026, 11, 14, 10).toISOString(),
    updatedAt: new Date(2026, 11, 14, 10).toISOString(),
    completedAt: null,
    ...overrides,
  };
}

function planFor(goals: Goal[], doneIds: string[] = []) {
  return buildBreakdownPlans(goals, [], {
    today: TODAY,
    dayStartMin: 9 * 60,
    dayEndMin: 18 * 60,
    focusMinutes: 25,
    snapMinutes: 5,
    doneIds,
  });
}

const SICKNESS: Disruption = {
  id: 'flu',
  kind: 'sickness',
  label: 'Flu',
  startDate: TODAY,
  endDate: '2026-12-19',
  capacityPercent: 0,
  notes: '',
  createdAt: new Date(2026, 11, 17, 8).toISOString(),
};

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Task',
    description: '',
    priority: 3,
    status: 'todo',
    quadrant: null,
    deadline: '2026-12-20',
    tags: [],
    recurrence: null,
    todayOrder: null,
    createdAt: new Date(2026, 11, 14, 10).toISOString(),
    completedAt: null,
    ...overrides,
  };
}

describe('adaptive reschedule proposals for goals', () => {
  it('builds a disruption-driven proposal that preserves finished work and moves sessions off blackout days', () => {
    const goal = makeGoal();
    const base = planFor([goal]);
    const plan = planFor([goal], ['plan:ship:b:1']);
    // The two steps the user wrote are the two multi-day action blocks.
    expect(base.planByGoalId.get('ship')?.leaves).toHaveLength(2);

    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [SICKNESS],
      focusMinutes: 25,
      doneIds: ['plan:ship:b:1'],
    });
    expect(proposals).toHaveLength(1);
    const proposal = proposals[0];
    expect(proposal.id).toBe('reschedule:ship:2026-12-17:2026-12-27:3');
    expect(proposal.goalId).toBe('ship');
    expect(proposal.goalName).toBe('Ship release');
    expect(proposal.slipped).toBe(true);
    expect(proposal.slipDays).toBe(3);
    expect(proposal.originalEndDate).toBe('2026-12-24');
    expect(proposal.newEndDate).toBe('2026-12-27');
    expect(proposal.disruptionIds).toEqual(['flu']);
    expect(proposal.reasons[0]).toContain('Flu');
    expect(proposal.reasons[0]).toContain('3 focus days');
    expect(proposal.preservedDoneCount).toBe(1);
    expect(proposal.affectedItemCount).toBe(proposal.changes.length);
    // The unfinished step shifts into the extended window.
    expect(proposal.changes.length).toBeGreaterThanOrEqual(1);
    expect(proposal.displacedSessions).toBeGreaterThanOrEqual(1);
    expect(
      proposal.changes.some((change) => ['moved', 'extended'].includes(change.changeKind)),
    ).toBe(true);
    expect(proposal.summary).toContain('Move "Ship release" from 2026-12-24 to 2026-12-27');
    expect(proposal.summary).toContain('finished block kept untouched');

    // Completed milestone stays put; unfinished milestone follows the extension.
    expect(proposal.milestoneShifts).toEqual([
      {
        milestoneId: 'm1',
        title: 'Draft complete',
        done: true,
        oldTargetDate: '2026-12-16',
        newTargetDate: '2026-12-16',
      },
      {
        milestoneId: 'm2',
        title: 'Release ready',
        done: false,
        oldTargetDate: '2026-12-24',
        newTargetDate: '2026-12-27',
      },
    ]);

    // No adapted session for unfinished work lands on a full-capacity blackout day.
    for (const change of proposal.changes) {
      for (const session of change.newSessions) {
        expect(['2026-12-17', '2026-12-18', '2026-12-19']).not.toContain(session.date);
      }
    }
    // The completed block is never part of the changes.
    expect(proposal.changes.some((change) => change.itemId === 'plan:ship:b:1')).toBe(false);

    // Applying only changes the copy, never the original goal.
    const adapted = buildAdaptedGoal(goal, proposal);
    expect(adapted.endDate).toBe('2026-12-27');
    expect(adapted.milestones.find((milestone) => milestone.id === 'm2')?.targetDate).toBe(
      '2026-12-27',
    );
    expect(adapted.milestones.find((milestone) => milestone.id === 'm1')?.targetDate).toBe(
      '2026-12-16',
    );
    expect(goal.endDate).toBe('2026-12-24');

    // The adapted goal still produces a valid plan on its own.
    const replanned = planFor([adapted], ['plan:ship:b:1']);
    expect(replanned.plans).toHaveLength(1);
    expect(replanned.errorCount).toBe(0);
  });

  it('returns no proposals when there is no disruption, no slip and no late forecast', () => {
    const goal = makeGoal();
    const plan = planFor([goal], ['plan:ship:b:1']);
    expect(
      buildRescheduleProposals({ today: TODAY, goals: [goal], plan, disruptions: [] }),
    ).toEqual([]);
    // A disruption after the goal ends does not affect it.
    const later: Disruption = { ...SICKNESS, startDate: '2026-12-28', endDate: '2026-12-30' };
    expect(
      buildRescheduleProposals({ today: TODAY, goals: [goal], plan, disruptions: [later] }),
    ).toEqual([]);
    // A completed goal needs no reschedule.
    const completed = makeGoal({ completedAt: new Date(2026, 11, 16).toISOString() });
    expect(
      buildRescheduleProposals({
        today: TODAY,
        goals: [completed],
        plan: planFor([completed]),
        disruptions: [SICKNESS],
      }),
    ).toEqual([]);
  });

  it('moves overdue goals to a feasible target date and reports the overdue reason', () => {
    const overdue = makeGoal({
      id: 'overdue',
      name: 'Overdue launch',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      milestones: [
        { id: 'o1', title: 'Finish the draft', targetDate: '2026-12-06', done: false },
        { id: 'o2', title: 'Publish the result', targetDate: '2026-12-10', done: false },
      ],
    });
    const plan = planFor([overdue]);
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [overdue],
      plan,
      disruptions: [],
      focusMinutes: 25,
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0].goalId).toBe('overdue');
    // Remaining work needs a fresh 9-day window at the planned pace from today.
    expect(proposals[0].newEndDate).toBe('2026-12-26');
    expect(proposals[0].slipDays).toBe(16);
    expect(proposals[0].reasons.join(' ')).toContain('Target date passed 7 days ago');
    expect(proposals[0].reasons.join(' ')).toContain('current pace');
    expect(proposals[0].changes.length).toBeGreaterThan(0);
  });

  it('extends the target when the velocity forecast lands late', () => {
    const goal = makeGoal({
      id: 'late',
      name: 'Late by velocity',
      startDate: TODAY,
      endDate: '2026-12-22',
      milestones: [],
    });
    const plan = planFor([goal]);
    const forecast = buildVelocityProjection({
      totalUnits: 6,
      completedUnits: 1,
      plannedPerWeek: 7,
      actualPerWeek: 1,
      observed: true,
      elapsedDays: 2,
      targetDate: '2026-12-22',
      today: TODAY,
    });
    expect(forecast.willMiss).toBe(true);
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [],
      forecasts: { late: forecast },
      focusMinutes: 25,
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0].newEndDate).toBe(forecast.projectedDate);
    expect(proposals[0].slipDays).toBeGreaterThan(0);
    expect(proposals[0].reasons.join(' ')).toContain('current pace');
    expect(proposals[0].projectedEndDate).toBe(forecast.projectedDate);
  });

  it('takes the later of disruption extension and velocity extension and sorts proposals by slip', () => {
    const small = makeGoal({
      id: 'small',
      name: 'Small slip',
      startDate: TODAY,
      endDate: '2026-12-20',
      milestones: [],
    });
    const big = makeGoal({
      id: 'big',
      name: 'Big slip',
      startDate: TODAY,
      endDate: '2026-12-24',
      milestones: [],
    });
    const plan = planFor([small, big]);
    const shortAbsence: Disruption = {
      ...SICKNESS,
      id: 'short',
      label: 'One day off',
      startDate: TODAY,
      endDate: TODAY,
    };
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [small, big],
      plan,
      disruptions: [shortAbsence],
      focusMinutes: 25,
    });
    expect(proposals.map((proposal) => proposal.goalId)).toEqual(['big', 'small']);
    expect(proposals.every((proposal) => proposal.slipDays === 1)).toBe(true);
  });

  it('uses partial-capacity disruption days to extend deadlines without blacking out sessions', () => {
    const goal = makeGoal({
      id: 'partial',
      startDate: TODAY,
      endDate: '2026-12-22',
      milestones: [],
    });
    const plan = planFor([goal]);
    const half: Disruption = {
      ...SICKNESS,
      id: 'half',
      kind: 'workload',
      label: 'Half days',
      startDate: TODAY,
      endDate: '2026-12-18',
      capacityPercent: 50,
    };
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [half],
      focusMinutes: 25,
    });
    expect(proposals).toHaveLength(1);
    // Two half-capacity days = one lost focus day.
    expect(proposals[0].slipDays).toBe(1);
    expect(proposals[0].newEndDate).toBe('2026-12-23');
  });

  it('does not compensate for the same disruption twice once an adaptation is applied', () => {
    const goal = makeGoal();
    const plan = planFor([goal], ['plan:ship:b:1']);
    const proposal = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [SICKNESS],
      focusMinutes: 25,
    })[0];
    const record = buildAppliedRescheduleRecord([proposal], [], '2026-12-17T09:00:00.000Z');
    const adapted = buildAdaptedGoal(goal, proposal);
    const adaptedPlan = planFor([adapted], ['plan:ship:b:1']);

    expect(
      buildRescheduleProposals({
        today: TODAY,
        goals: [adapted],
        plan: adaptedPlan,
        disruptions: [SICKNESS],
        appliedReschedules: [record],
        focusMinutes: 25,
      }),
    ).toEqual([]);
    // Without the applied record the same disruption would be counted again.
    expect(
      buildRescheduleProposals({
        today: TODAY,
        goals: [adapted],
        plan: adaptedPlan,
        disruptions: [SICKNESS],
        focusMinutes: 25,
      }).length,
    ).toBeGreaterThan(0);

    const task = makeTask({ id: 't1', deadline: '2026-12-20' });
    const shift = buildTaskDeadlineShifts([task], [SICKNESS], TODAY)[0];
    const taskRecord = buildAppliedRescheduleRecord([], [shift], '2026-12-17T09:00:00.000Z');
    expect(
      buildTaskDeadlineShifts([{ ...task, deadline: shift.newDeadline }], [SICKNESS], TODAY, [
        taskRecord,
      ]),
    ).toEqual([]);
  });

  it('formats short day labels and applies no mutation of the inputs', () => {
    expect(formatDayShort('2026-12-17')).toBe('17 Dec');
    expect(formatDayShort('2026-12-17', 'de-DE')).toContain('Dez');
    expect(formatDayShort('2026-12-17', 'fr-FR')).toContain('déc');
    expect(formatDayShort('bad')).toBe('—');
    const goal = makeGoal();
    const snapshot = JSON.stringify(goal);
    const plan = planFor([goal]);
    const disruptions = [SICKNESS];
    buildRescheduleProposals({ today: TODAY, goals: [goal], plan, disruptions, focusMinutes: 25 });
    expect(JSON.stringify(goal)).toBe(snapshot);
    expect(disruptions).toEqual([SICKNESS]);
  });
});

describe('task deadline shifts and applied records', () => {
  it('moves overdue deadlines to the next available day and extends disrupted deadlines', () => {
    const tasks: Task[] = [
      makeTask({ id: 'overdue', title: 'Overdue report', deadline: '2026-12-15' }),
      makeTask({ id: 'during', title: 'During disruption', deadline: '2026-12-20' }),
      makeTask({ id: 'done', title: 'Already done', deadline: '2026-12-15', status: 'done' }),
      makeTask({ id: 'none', title: 'No deadline', deadline: null }),
      makeTask({ id: 'invalid', title: 'Bad deadline', deadline: 'soon' }),
      makeTask({ id: 'later', title: 'After disruption', deadline: '2026-12-28' }),
    ];
    const shifts = buildTaskDeadlineShifts(tasks, [SICKNESS], TODAY);
    // Any open task whose remaining window includes the lost days shifts; the
    // longest shifts sort first, then title.
    expect(shifts.map((shift) => shift.taskId)).toEqual(['overdue', 'later', 'during']);
    const later = shifts.find((shift) => shift.taskId === 'later')!;
    expect(later).toMatchObject({
      oldDeadline: '2026-12-28',
      newDeadline: '2026-12-31',
      shiftDays: 3,
    });
    const during = shifts.find((shift) => shift.taskId === 'during')!;
    expect(during).toMatchObject({
      oldDeadline: '2026-12-20',
      newDeadline: '2026-12-23',
      shiftDays: 3,
    });
    expect(during.reason).toContain('3 focus days lost');
    const overdue = shifts.find((shift) => shift.taskId === 'overdue')!;
    expect(overdue).toMatchObject({
      oldDeadline: '2026-12-15',
      newDeadline: '2026-12-20',
      shiftDays: 5,
    });
    expect(overdue.reason).toContain('passed 2 days ago');
    expect(overdue.reason).toContain('2026-12-20');
  });

  it('skips an overdue task forward past a blackout day', () => {
    const shifts = buildTaskDeadlineShifts(
      [makeTask({ id: 'overdue', deadline: '2026-12-15' })],
      [SICKNESS],
      TODAY,
    );
    expect(shifts).toHaveLength(1);
    expect(shifts[0].newDeadline).toBe('2026-12-20');
    expect(shifts[0].shiftDays).toBe(5);
  });

  it('applies zero shifts with no disruptions and no overdue work', () => {
    expect(buildTaskDeadlineShifts([makeTask({ deadline: '2026-12-25' })], [], TODAY)).toEqual([]);
    expect(buildTaskDeadlineShifts(undefined, [SICKNESS], TODAY)).toEqual([]);
  });

  it('builds the audit record and summary for applied proposals and shifts', () => {
    const goal = makeGoal();
    const plan = planFor([goal]);
    const proposal = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [SICKNESS],
      focusMinutes: 25,
    })[0];
    const shifts = buildTaskDeadlineShifts(
      [makeTask({ id: 'overdue', title: 'Overdue report', deadline: '2026-12-15' })],
      [],
      TODAY,
    );
    const record = buildAppliedRescheduleRecord(
      [proposal],
      shifts,
      '2026-12-17T09:00:00.000Z',
      'applied:1',
    );
    expect(record.id).toBe('applied:1');
    expect(record.appliedAt).toBe('2026-12-17T09:00:00.000Z');
    expect(record.disruptionIds).toEqual(['flu']);
    expect(record.goalAdjustments).toEqual([
      {
        goalId: 'ship',
        goalName: 'Ship release',
        previousEndDate: '2026-12-24',
        newEndDate: '2026-12-27',
        slipDays: 3,
      },
    ]);
    expect(record.taskAdjustments).toEqual([
      {
        taskId: 'overdue',
        title: 'Overdue report',
        previousDeadline: '2026-12-15',
        newDeadline: TODAY,
        shiftDays: 2,
      },
    ]);
    expect(record.summary).toBe('1 goal rescheduled · 1 task deadline moved');

    const empty = buildAppliedRescheduleRecord([], [], '2026-12-17T09:00:00.000Z');
    expect(empty.summary).toBe('No schedule changes were needed.');
    expect(empty.id).toContain('applied:');
  });

  it('averages reserved session minutes', () => {
    expect(averageSessionMinutes([])).toBe(0);
    expect(
      averageSessionMinutes([
        { id: '1', date: TODAY, startMin: 540, endMin: 565 },
        { id: '2', date: TODAY, startMin: 600, endMin: 650 },
      ]),
    ).toBe(38);
  });
});
