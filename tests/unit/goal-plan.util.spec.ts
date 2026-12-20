import { describe, it, expect } from 'vitest';
import { Goal, GoalFrequency } from '../../src/app/core/models/goal.model';
import { PlanFrequency, PlanItem } from '../../src/app/core/models/goal-plan.model';
import {
  PLAN_BREAKDOWN_LABELS,
  PLAN_STATUS_LEGEND,
  SHORT_GOAL_MAX_DAYS,
  buildBreakdownPlans,
  directBlockMode,
  formatPlanFrequency,
  inclusiveGoalDays,
  isShortGoal,
  planBreakdownLabel,
  planFrequencyMatchesDay,
  planLeafIds,
  sessionMinutes,
  shortPlanId,
  validatePlanTimeline,
} from '../../src/app/core/utils/goal-plan.util';
import { addDaysToKey, localDateKey } from '../../src/app/core/utils/goal.util';

const TODAY = '2026-12-16';

function frequency(overrides: Partial<GoalFrequency> = {}): GoalFrequency {
  return {
    cadence: 'weekly',
    interval: 1,
    days: [1, 3, 5],
    sessionsPerWeek: 3,
    note: '',
    ...overrides,
  };
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    name: 'Ship the DeepWork release',
    why: 'Because focused work matters.',
    domain: 'professional',
    startDate: '2026-12-16',
    endDate: '2027-01-14',
    frequency: frequency(),
    breakdownMethod: 'weekly-sprints',
    breakdownNote: 'Weekly checkpoints.',
    milestones: [
      { id: 'ms-1', title: 'Define finish line', targetDate: '2026-12-26', done: false },
      { id: 'ms-2', title: 'Build core deliverable', targetDate: '2027-01-05', done: false },
      { id: 'ms-3', title: 'Review and ship', targetDate: '2027-01-14', done: false },
    ],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 75,
    origin: 'manual',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function oneTime(overrides: Partial<PlanFrequency> = {}): PlanFrequency {
  return { cadence: 'one-time', interval: 1, days: [], note: '', ...overrides };
}

function makeItem(overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    id: 'item-1',
    name: 'Draft the outline',
    startDate: '2026-12-16',
    endDate: '2026-12-18',
    frequency: oneTime(),
    breakdownMethod: 'dependency-driven',
    parentId: 'goal-1',
    goalId: 'goal-1',
    kind: 'task',
    dependsOn: [],
    sessions: [{ id: 's1', date: '2026-12-16', startMin: 540, endMin: 565 }],
    childIds: [],
    order: 0,
    ...overrides,
  };
}

describe('plan labels, formatting and cadence helpers', () => {
  it('defines all five status chips with exact labels and colours', () => {
    expect(PLAN_STATUS_LEGEND.map((entry) => entry.key)).toEqual([
      'on-track',
      'at-risk',
      'blocked',
      'scheduled',
      'done',
    ]);
    expect(PLAN_STATUS_LEGEND.map((entry) => entry.color)).toEqual([
      'green',
      'amber',
      'red',
      'blue',
      'gray',
    ]);
    expect(PLAN_STATUS_LEGEND.map((entry) => entry.label)).toEqual([
      'On Track',
      'Overlap / At Risk',
      'Conflict / Blocked',
      'Scheduled',
      'Done',
    ]);
    for (const entry of PLAN_STATUS_LEGEND) {
      expect(entry.description.length).toBeGreaterThan(5);
    }
  });

  it('labels every breakdown method and falls back safely', () => {
    expect(planBreakdownLabel('time-boxed-sprints')).toBe('Time-boxed sprints');
    expect(planBreakdownLabel('milestone-based')).toBe('Milestone-based');
    expect(planBreakdownLabel('dependency-driven')).toBe('Dependency-driven');
    expect(planBreakdownLabel('checklist')).toBe('Sequential checklist');
    expect(planBreakdownLabel('direct-daily-blocks')).toBe('Direct daily action blocks');
    expect(planBreakdownLabel('direct-multiday-blocks')).toBe('Direct multi-day action blocks');
    expect(planBreakdownLabel('unknown' as never)).toBe(PLAN_BREAKDOWN_LABELS['milestone-based']);
  });

  it('formats every plan frequency shape', () => {
    expect(formatPlanFrequency(oneTime())).toBe('One-time');
    expect(formatPlanFrequency(oneTime({ note: 'Milestone checkpoint' }))).toBe(
      'One-time · Milestone checkpoint',
    );
    expect(formatPlanFrequency(oneTime({ cadence: 'daily' }))).toBe('Daily');
    expect(
      formatPlanFrequency(oneTime({ cadence: 'daily', interval: 2, note: 'Before inbox' })),
    ).toBe('Daily · every 2 days · Before inbox');
    expect(formatPlanFrequency(oneTime({ cadence: 'weekly', days: [5, 1, 3] }))).toBe(
      'Weekly · Mon, Wed, Fri',
    );
    expect(formatPlanFrequency(oneTime({ cadence: 'weekly', interval: 2 }))).toBe('Every 2 weeks');
    expect(
      formatPlanFrequency(oneTime({ cadence: 'weekly', interval: 2, days: [0], note: 'Review' })),
    ).toBe('Every 2 weeks · Sun · Review');
    expect(formatPlanFrequency(oneTime({ cadence: 'custom' }))).toBe('Custom');
    expect(formatPlanFrequency(oneTime({ cadence: 'custom', interval: 3 }))).toBe(
      'Custom · every 3 cycles',
    );
    expect(formatPlanFrequency(oneTime({ cadence: 'custom', days: [5, 1] }))).toBe(
      'Custom · Mon, Fri',
    );
    expect(
      formatPlanFrequency(
        oneTime({ cadence: 'custom', interval: 2, days: [3], note: 'Deep block' }),
      ),
    ).toBe('Custom · every 2 cycles · Wed · Deep block');
    // Malformed stored frequencies fall back instead of throwing.
    expect(formatPlanFrequency({} as PlanFrequency)).toBe('One-time');
  });

  it('measures sessions and short-goal windows', () => {
    expect(sessionMinutes({ id: 's', date: TODAY, startMin: 540, endMin: 565 })).toBe(25);
    expect(sessionMinutes({ id: 's', date: TODAY, startMin: 565, endMin: 540 })).toBe(0);

    expect(inclusiveGoalDays({ startDate: '2026-12-16', endDate: '2026-12-21' })).toBe(6);
    expect(inclusiveGoalDays({ startDate: '2026-12-16', endDate: '2026-12-30' })).toBe(15);
    expect(inclusiveGoalDays({ startDate: 'bad', endDate: '2026-12-30' })).toBe(0);
    expect(inclusiveGoalDays({ startDate: '2026-12-30', endDate: '2026-12-16' })).toBe(0);

    expect(SHORT_GOAL_MAX_DAYS).toBe(15);
    expect(isShortGoal({ startDate: '2026-12-16', endDate: '2026-12-30' })).toBe(true);
    expect(isShortGoal({ startDate: '2026-12-16', endDate: '2026-12-31' })).toBe(false);
    expect(isShortGoal({ startDate: 'bad', endDate: '2026-12-31' })).toBe(false);

    expect(directBlockMode({ startDate: '2026-12-16', endDate: '2026-12-22' })).toBe('daily'); // 7 days
    expect(directBlockMode({ startDate: '2026-12-16', endDate: '2026-12-23' })).toBe('multiday'); // 8 days
    expect(directBlockMode({ startDate: '2026-12-16', endDate: '2026-12-30' })).toBe('multiday'); // 15 days
    expect(directBlockMode({ startDate: '2026-12-16', endDate: '2026-12-31' })).toBeNull(); // 16 days
    expect(directBlockMode({ startDate: '2026-12-31', endDate: '2026-12-16' })).toBeNull();
  });

  it('matches daily, weekly (including multi-week) and custom cadences', () => {
    const start = '2026-12-16'; // Wednesday
    expect(planFrequencyMatchesDay(oneTime(), '2026-12-20', start)).toBe(true);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'daily', interval: 2 }), '2026-12-16', start),
    ).toBe(true);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'daily', interval: 2 }), '2026-12-17', start),
    ).toBe(false);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'weekly', days: [1, 3, 5] }), '2026-12-16', start),
    ).toBe(true);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'weekly', days: [1, 3, 5] }), '2026-12-17', start),
    ).toBe(false);
    expect(
      planFrequencyMatchesDay(
        oneTime({ cadence: 'weekly', interval: 2, days: [3] }),
        '2026-12-16',
        start,
      ),
    ).toBe(true);
    // Two weeks after the start Wednesday is in the next active week.
    expect(
      planFrequencyMatchesDay(
        oneTime({ cadence: 'weekly', interval: 2, days: [3] }),
        '2026-12-30',
        start,
      ),
    ).toBe(true);
    // One week after the start is the skipped week for an every-2-weeks cadence.
    expect(
      planFrequencyMatchesDay(
        oneTime({ cadence: 'weekly', interval: 2, days: [3] }),
        '2026-12-23',
        start,
      ),
    ).toBe(false);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'weekly', interval: 2 }), '2026-12-23', start),
    ).toBe(false);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'weekly', interval: 2 }), '2026-12-30', start),
    ).toBe(true);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'custom', days: [5] }), '2026-12-18', start),
    ).toBe(true);
    expect(
      planFrequencyMatchesDay(oneTime({ cadence: 'custom', days: [5] }), '2026-12-17', start),
    ).toBe(false);
    expect(planFrequencyMatchesDay(oneTime({ cadence: 'custom' }), '2026-12-17', start)).toBe(true);
  });

  it('shortens long relational ids for compact display', () => {
    expect(shortPlanId('plan:goal-1:m:1')).toBe('plan:goal-1:m:1');
    expect(shortPlanId('abcdefghijklmnopqrstuvwxyz')).toBe('abcdefghij…uvwxyz');
  });
});

describe('dynamic duration logic and short-goal direct blocks', () => {
  it('turns a 6-day goal into six daily action blocks and bypasses milestones', () => {
    const goal = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-21',
      milestones: [
        { id: 'm1', title: 'Draft the plan', targetDate: '2026-12-17', done: false },
        { id: 'm2', title: 'Build the prototype', targetDate: '2026-12-19', done: false },
        { id: 'm3', title: 'Review and ship', targetDate: '2026-12-21', done: false },
      ],
    });
    const result = buildBreakdownPlans([goal], [], { today: TODAY });
    const plan = result.planByGoalId.get(goal.id)!;

    expect(plan.direct).toBe(true);
    expect(plan.totalDays).toBe(6);
    expect(plan.strategy).toBe('direct-daily-blocks');
    expect(plan.roots).toHaveLength(6);
    expect(plan.roots.every((item) => item.kind === 'action-block')).toBe(true);
    expect(plan.items.some((item) => item.kind === 'milestone')).toBe(false);
    expect(plan.roots.every((item) => item.children.length === 0)).toBe(true);
    expect(plan.roots.every((item) => item.parentId === goal.id)).toBe(true);
    expect(plan.roots.every((item) => item.frequency.cadence === 'daily')).toBe(true);
    expect(plan.roots.every((item) => item.breakdownMethod === 'direct-daily-blocks')).toBe(true);
    expect(plan.leafCount).toBe(6);
    expect(plan.sessionCount).toBe(6);
    expect(plan.scheduledMinutes).toBe(150);
    expect(plan.progressPercent).toBe(0);
    expect(plan.validation.issues).toEqual([]);
    expect(plan.chip).toMatchObject({ key: 'scheduled', color: 'blue', label: 'Scheduled' });
    expect(plan.roots[0].chip.key).toBe('scheduled');

    // One block per day, covering the whole window without gaps or overlaps.
    plan.roots.forEach((item, index) => {
      const day = addDaysToKey('2026-12-16', index);
      expect(item.startDate).toBe(day);
      expect(item.endDate).toBe(day);
      expect(item.sessions).toHaveLength(1);
      expect(item.sessions[0]).toMatchObject({ date: day, startMin: 540, endMin: 565 });
      expect(item.dependsOn).toEqual(index === 0 ? [] : [plan.roots[index - 1].id]);
    });
    expect(plan.roots[0].name).toBe('Draft the plan');
    expect(plan.roots[2].name).toBe('Review and ship');
    expect(plan.roots[3].name).toContain('Deep-work block 4: advance');
    expect(plan.roots[5].name).toContain('Deep-work block 6: review and close');
    expect(plan.roots[5].dependencyNames).toEqual([plan.roots[4].name]);
    expect(plan.roots[0].parentName).toBe(goal.name);

    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.sessionCount).toBe(6);
    expect(result.scheduledMinutes).toBe(150);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].depth).toBe(0);
  });

  it('splits a 15-day goal into five multi-day action blocks of three days', () => {
    const goal = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-30',
      milestones: [],
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;

    expect(plan.direct).toBe(true);
    expect(plan.strategy).toBe('direct-multiday-blocks');
    expect(plan.roots).toHaveLength(5);
    expect(plan.roots.map((item) => [item.startDate, item.endDate])).toEqual([
      ['2026-12-16', '2026-12-18'],
      ['2026-12-19', '2026-12-21'],
      ['2026-12-22', '2026-12-24'],
      ['2026-12-25', '2026-12-27'],
      ['2026-12-28', '2026-12-30'],
    ]);
    expect(plan.roots.every((item) => item.frequency.cadence === 'custom')).toBe(true);
    expect(plan.roots.every((item) => item.frequency.note === 'Multi-day block · 3 days')).toBe(
      true,
    );
    expect(plan.roots.every((item) => item.breakdownMethod === 'direct-multiday-blocks')).toBe(
      true,
    );
    expect(plan.roots[0].name).toContain('scope and start');
    expect(plan.roots[1].name).toContain('advance');
    expect(plan.roots[4].name).toContain('review and close');
    expect(plan.sessionCount).toBe(5);
    expect(plan.validation.valid).toBe(true);
    expect(plan.validation.issues).toEqual([]);
  });

  it('splits uneven short windows, supports a one-day goal and deduplicates seed titles', () => {
    const eightDays = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-23',
      milestones: [],
      name: 'x'.repeat(180),
    });
    const eightPlan = buildBreakdownPlans([eightDays], [], { today: TODAY }).planByGoalId.get(
      eightDays.id,
    )!;
    expect(eightPlan.roots.map((item) => [item.startDate, item.endDate])).toEqual([
      ['2026-12-16', '2026-12-18'],
      ['2026-12-19', '2026-12-21'],
      ['2026-12-22', '2026-12-23'],
    ]);
    expect(eightPlan.roots.map((item) => item.frequency.note)).toEqual([
      'Multi-day block · 3 days',
      'Multi-day block · 3 days',
      'Multi-day block · 2 days',
    ]);

    const oneDay = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      milestones: [
        { id: 'dup1', title: 'Ship it', targetDate: null, done: false },
        { id: 'dup2', title: '  ship it  ', targetDate: null, done: false },
        { id: 'dup3', title: '', targetDate: null, done: false },
      ],
    });
    const onePlan = buildBreakdownPlans([oneDay], [], { today: TODAY }).planByGoalId.get(
      oneDay.id,
    )!;
    expect(onePlan.roots).toHaveLength(1);
    expect(onePlan.roots[0].name).toBe('Ship it');
    expect(onePlan.roots[0].sessions).toHaveLength(1);

    const noSeeds = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      name: '   ',
      milestones: [],
    });
    const noSeedPlan = buildBreakdownPlans([noSeeds], [], { today: TODAY }).planByGoalId.get(
      noSeeds.id,
    )!;
    expect(noSeedPlan.roots[0].name).toContain('Complete “this goal” in one DeepWork block');
  });

  it('switches to the milestone layer at 16 days', () => {
    const goal = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [
        { id: 'a', title: 'First checkpoint', targetDate: '2026-12-16', done: false },
        { id: 'b', title: 'Second checkpoint', targetDate: '2026-12-21', done: false },
        { id: 'c', title: 'Final checkpoint', targetDate: '2026-12-31', done: false },
      ],
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;

    expect(plan.direct).toBe(false);
    expect(plan.totalDays).toBe(16);
    expect(plan.strategy).toBe('time-boxed-sprints');
    expect(plan.roots).toHaveLength(3);
    expect(plan.roots.every((item) => item.kind === 'milestone')).toBe(true);
    // Windows of 1, 5 and 10 days produce 1, 2 and 3 child tasks.
    expect(plan.roots.map((item) => [item.startDate, item.endDate])).toEqual([
      ['2026-12-16', '2026-12-16'],
      ['2026-12-17', '2026-12-21'],
      ['2026-12-22', '2026-12-31'],
    ]);
    expect(plan.roots.map((item) => item.children.length)).toEqual([1, 2, 3]);
    expect(plan.roots[0].children[0].name).toContain('DeepWork block:');
    expect(plan.roots[1].children.map((child) => child.name)).toEqual([
      expect.stringContaining('DeepWork: produce'),
      expect.stringContaining('DeepWork: review & close'),
    ]);
    expect(plan.roots[2].children.map((child) => child.name)).toEqual([
      expect.stringContaining('DeepWork: scope'),
      expect.stringContaining('DeepWork: produce'),
      expect.stringContaining('DeepWork: review & close'),
    ]);
    expect(plan.leafCount).toBe(6);
    expect(plan.validation.issues).toEqual([]);

    // Every child sits inside its parent milestone and waits on the prior task.
    plan.roots.forEach((milestone) => {
      for (const child of milestone.children) {
        expect(child.parentId).toBe(milestone.id);
        expect(child.kind).toBe('task');
        expect(child.parentName).toBe(milestone.name);
        expect(child.startDate >= milestone.startDate).toBe(true);
        expect(child.endDate <= milestone.endDate).toBe(true);
        expect(child.frequency.cadence).toBe('one-time');
        expect(child.sessions).toHaveLength(1);
        expect(child.sessions[0].date >= child.startDate).toBe(true);
        expect(child.sessions[0].date <= child.endDate).toBe(true);
      }
    });
    const firstChild = plan.roots[0].children[0];
    const secondMilestoneFirst = plan.roots[1].children[0];
    expect(firstChild.dependsOn).toEqual([]);
    expect(secondMilestoneFirst.dependsOn).toEqual([firstChild.id]);
    expect(plan.roots[1].dependsOn).toEqual([plan.roots[0].id]);
    expect(plan.roots[2].dependsOn).toEqual([plan.roots[1].id]);
    expect(plan.roots[1].children[1].dependsOn).toEqual([plan.roots[1].children[0].id]);
    expect(plan.roots[0].frequency).toMatchObject({
      cadence: 'weekly',
      interval: 1,
      days: [1, 3, 5],
      note: 'Sprint checkpoint',
    });
    expect(plan.leafCount).toBe(plan.leaves.length);
    expect(plan.leaves.every((leaf) => leaf.kind !== 'milestone')).toBe(true);
    expect(planLeafIds(plan.roots[0])).toEqual(plan.roots[0].children.map((child) => child.id));
    expect(planLeafIds(firstChild)).toEqual([firstChild.id]);
  });
});

describe('long-goal breakdown, milestone normalisation and strategies', () => {
  it('maps every goal breakdown method to a plan strategy', () => {
    const cases = [
      ['weekly-sprints', 'time-boxed-sprints'],
      ['milestones', 'milestone-based'],
      ['focus-blocks', 'dependency-driven'],
      ['checklist', 'checklist'],
    ] as const;
    for (const [goalMethod, planMethod] of cases) {
      const goal = makeGoal({ id: `goal-${goalMethod}`, breakdownMethod: goalMethod });
      const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;
      expect(plan.strategy).toBe(planMethod);
      expect(plan.roots[0].breakdownMethod).toBe(planMethod);
      expect(plan.roots[0].children[0].breakdownMethod).toBe(planMethod);
      expect(plan.direct).toBe(false);
      expect(plan.validation.valid).toBe(true);
      expect(plan.roots).toHaveLength(3);
    }
  });

  it('synthesises milestones when a long goal has none and falls back to Friday sprints', () => {
    const goal = makeGoal({
      id: 'no-milestones',
      milestones: [],
      breakdownMethod: 'milestones',
      frequency: frequency({
        cadence: 'custom',
        interval: 1,
        days: [],
        sessionsPerWeek: 2,
        note: '',
      }),
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;
    expect(plan.strategy).toBe('milestone-based');
    expect(plan.roots).toHaveLength(3);
    expect(plan.roots.map((item) => item.name)).toEqual([
      'Define the finish line and success signal',
      'Reach the midpoint of “Ship the DeepWork release”',
      'Verify the outcome and close the loop',
    ]);
    expect(plan.roots[0].frequency).toMatchObject({
      cadence: 'one-time',
      note: 'Milestone checkpoint',
    });

    const sprint = makeGoal({
      id: 'friday-sprint',
      milestones: [],
      breakdownMethod: 'weekly-sprints',
      frequency: frequency({ cadence: 'custom', interval: 2, days: [], note: '' }),
    });
    const sprintPlan = buildBreakdownPlans([sprint], [], { today: TODAY }).planByGoalId.get(
      sprint.id,
    )!;
    expect(sprintPlan.roots[0].frequency).toEqual({
      cadence: 'weekly',
      interval: 2,
      days: [5],
      note: 'Sprint checkpoint',
    });
    expect(formatPlanFrequency(sprintPlan.roots[0].frequency)).toBe(
      'Every 2 weeks · Fri · Sprint checkpoint',
    );
  });

  it('normalises out-of-range, reversed and invalid milestone dates inside goal bounds', () => {
    const goal = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-31', // 16 days
      milestones: [
        { id: 'm1', title: 'Starts early', targetDate: '2020-01-01', done: false },
        { id: 'm2', title: '   ', targetDate: '2026-12-20', done: false },
        { id: 'm3', title: 'Too late', targetDate: '2099-01-01', done: false },
        { id: 'm4', title: 'Invalid date', targetDate: 'not-a-day', done: false },
      ],
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;
    expect(plan.roots.map((item) => [item.startDate, item.endDate])).toEqual([
      ['2026-12-16', '2026-12-16'],
      ['2026-12-17', '2026-12-30'],
      ['2026-12-31', '2026-12-31'],
    ]);
    expect(
      plan.roots.every((item) => item.startDate >= goal.startDate && item.endDate <= goal.endDate),
    ).toBe(true);
    expect(plan.validation.issues).toEqual([]);
    expect(plan.roots.map((item) => item.children.length)).toEqual([1, 3, 1]);
  });

  it('caps an over-specified milestone list at the goal length and supports zero-milestone clamping', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({
      id: `m${index}`,
      title: `Checkpoint ${index + 1}`,
      targetDate: '2026-12-20',
      done: false,
    }));
    const goal = makeGoal({
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: many,
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;
    expect(plan.roots).toHaveLength(16);
    expect(plan.roots.every((item) => item.startDate === item.endDate)).toBe(true);
    expect(plan.roots.every((item) => item.children.length === 1)).toBe(true);
    // Later milestones whose explicit date is before their cursor clamp to one day.
    expect(plan.roots[3].startDate).toBe(addDaysToKey('2026-12-16', 3));
    expect(plan.validation.issues).toEqual([]);
  });

  it('uses custom scheduler options and ignores invalid option dates', () => {
    const goal = makeGoal({
      id: 'custom-options',
      startDate: '2026-12-16',
      endDate: '2026-12-21',
      milestones: [],
    });
    const result = buildBreakdownPlans(
      [goal],
      [
        {
          id: 'block-1',
          date: '2026-12-16',
          startMin: 540,
          endMin: 565,
          taskIds: ['t1'],
        },
        { id: 'bad-block', date: 'bad', startMin: 540, endMin: 565, taskIds: [] },
        { id: 'backwards', date: '2026-12-17', startMin: 600, endMin: 600, taskIds: [] },
      ],
      {
        today: TODAY,
        focusMinutes: 50,
        dayStartMin: 9 * 60 + 3,
        dayEndMin: 17 * 60,
        snapMinutes: 15,
      },
    );
    const plan = result.planByGoalId.get(goal.id)!;
    // 09:03 snaps up to 09:15; the existing 09:00–09:25 block pushes the start to 09:25.
    expect(plan.roots[0].sessions[0]).toMatchObject({
      date: '2026-12-16',
      startMin: 565,
      endMin: 615,
    });
    expect(plan.roots[1].sessions[0]).toMatchObject({ startMin: 555, endMin: 605 });
    expect(plan.validation.valid).toBe(true);
    // An unreadable today option is ignored and still yields a deterministic plan.
    expect(buildBreakdownPlans([goal], [], { today: 'not-a-day' }).plans).toHaveLength(1);
  });
});

describe('deep-focus scheduling and collision prevention', () => {
  it('routes generated sessions around existing planned DeepWork blocks', () => {
    const goal = makeGoal({
      id: 'existing-block',
      startDate: '2026-12-16',
      endDate: '2026-12-21',
      milestones: [],
    });
    const existing = [
      { id: 'b1', date: '2026-12-16', startMin: 540, endMin: 565, taskIds: ['linked-task'] },
    ];
    const result = buildBreakdownPlans([goal], existing, { today: TODAY });
    const plan = result.planByGoalId.get(goal.id)!;
    expect(result.errorCount).toBe(0);
    expect(plan.validation.issues).toEqual([]);
    expect(plan.roots[0].sessions[0]).toMatchObject({
      date: '2026-12-16',
      startMin: 565,
      endMin: 590,
    });
    const overlapsExisting = plan.items.some((item) =>
      item.sessions.some(
        (session) =>
          session.date === existing[0].date &&
          session.startMin < existing[0].endMin &&
          existing[0].startMin < session.endMin,
      ),
    );
    expect(overlapsExisting).toBe(false);
  });

  it('never double-books sessions across goals', () => {
    const a = makeGoal({
      id: 'goal-a',
      name: 'Alpha deep work',
      startDate: '2026-12-16',
      endDate: '2026-12-18',
      milestones: [],
      focusAlignment: 90,
    });
    const b = makeGoal({
      id: 'goal-b',
      name: 'Beta deep work',
      startDate: '2026-12-16',
      endDate: '2026-12-18',
      milestones: [],
      focusAlignment: 60,
    });
    const existing = [
      { id: 'existing', date: '2026-12-16', startMin: 540, endMin: 565, taskIds: ['x'] },
    ];
    const result = buildBreakdownPlans([b, a], existing, { today: TODAY });
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.sessionCount).toBe(6);

    const sessions = result.allItems
      .flatMap((item) => item.sessions)
      .toSorted(
        (x, y) => x.date.localeCompare(y.date) || x.startMin - y.startMin || x.endMin - y.endMin,
      );
    expect(sessions).toHaveLength(6);
    for (let index = 1; index < sessions.length; index++) {
      const previous = sessions[index - 1];
      const current = sessions[index];
      if (previous.date === current.date) {
        expect(current.startMin >= previous.endMin).toBe(true);
      }
    }
    // The higher-alignment goal claims the first free slot after the existing block.
    const alpha = result.planByGoalId.get('goal-a')!;
    expect(alpha.roots[0].sessions[0]).toMatchObject({ startMin: 565, endMin: 590 });
    const beta = result.planByGoalId.get('goal-b')!;
    expect(beta.roots[0].sessions[0]).toMatchObject({ startMin: 590, endMin: 615 });
  });

  it('marks an item blocked when its whole window is occupied and leaves the rest scheduled', () => {
    const goal = makeGoal({
      id: 'full-day',
      startDate: '2026-12-16',
      endDate: '2026-12-18',
      milestones: [],
    });
    const existing = [
      { id: 'all-day', date: '2026-12-16', startMin: 540, endMin: 1080, taskIds: ['other'] },
    ];
    const result = buildBreakdownPlans([goal], existing, { today: TODAY });
    const plan = result.planByGoalId.get(goal.id)!;
    expect(plan.roots[0].sessions).toEqual([]);
    expect(plan.roots[0].chip).toMatchObject({
      key: 'blocked',
      color: 'red',
      label: 'Conflict / Blocked',
    });
    expect(plan.roots[0].chip.description).toContain('No DeepWork block is reserved');
    expect(plan.roots[0].issues.map((issue) => issue.code)).toContain('unscheduled');
    expect(plan.roots[0].issues[0].suggestion).toContain('Free a slot');
    expect(plan.roots[1].sessions).toHaveLength(1);
    expect(plan.roots[2].sessions).toHaveLength(1);
    expect(plan.chip.key).toBe('blocked');
    expect(plan.validation.hasErrors).toBe(true);
    expect(plan.validation.errors.map((issue) => issue.code)).toContain('unscheduled');
    expect(result.errorCount).toBe(1);
  });

  it('flags collisions with existing blocks when automatic avoidance is disabled', () => {
    const goal = makeGoal({
      id: 'collide',
      startDate: '2026-12-16',
      endDate: '2026-12-17',
      milestones: [],
    });
    const existing = [
      { id: 'b1', date: '2026-12-16', startMin: 540, endMin: 560, taskIds: ['other'] },
    ];
    const result = buildBreakdownPlans([goal], existing, {
      today: TODAY,
      avoidExistingBlocks: false,
    });
    const plan = result.planByGoalId.get(goal.id)!;
    const conflicts = plan.validation.issues.filter(
      (issue) => issue.code === 'session-block-overlap',
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].severity).toBe('error');
    expect(conflicts[0].message).toContain('overlaps an existing planned DeepWork block');
    expect(plan.roots[0].chip.key).toBe('blocked');
    expect(plan.roots[0].issues.some((issue) => issue.code === 'session-block-overlap')).toBe(true);
    expect(result.errorCount).toBe(1);
  });

  it('reports every past-window action block as unscheduled', () => {
    const goal = makeGoal({
      id: 'past',
      startDate: '2026-12-01',
      endDate: '2026-12-03',
      milestones: [],
    });
    const result = buildBreakdownPlans([goal], [], { today: TODAY });
    const plan = result.planByGoalId.get(goal.id)!;
    expect(plan.roots).toHaveLength(3);
    expect(plan.roots.every((item) => item.sessions.length === 0)).toBe(true);
    expect(plan.validation.errors.filter((issue) => issue.code === 'unscheduled')).toHaveLength(3);
    expect(plan.chip.key).toBe('blocked');
    expect(result.sessionCount).toBe(0);
  });
});

describe('auto-validation on generated plans and custom item sets', () => {
  it('rejects an invalid goal window with a blocking issue and no fabricated blocks', () => {
    const reversed = makeGoal({
      id: 'reversed',
      startDate: '2026-12-30',
      endDate: '2026-12-16',
      milestones: [],
    });
    const badKey = makeGoal({
      id: 'bad-key',
      startDate: 'not-a-day',
      endDate: '2026-12-16',
      milestones: [],
    });
    const result = buildBreakdownPlans([reversed, badKey], [], { today: TODAY });
    for (const id of ['reversed', 'bad-key']) {
      const plan = result.planByGoalId.get(id)!;
      expect(plan.roots).toEqual([]);
      expect(plan.items).toEqual([]);
      expect(plan.leafCount).toBe(0);
      expect(plan.totalDays).toBe(0);
      expect(plan.chip).toMatchObject({ key: 'blocked', color: 'red' });
      expect(plan.validation.errors.map((issue) => issue.code)).toContain('invalid-range');
    }
    expect(result.plans).toHaveLength(2);
    expect(result.errorCount).toBe(2);
  });

  it('warns in amber for child goals outside parent bounds and flags sibling overlap', () => {
    const parent = makeGoal({
      id: 'parent',
      name: 'Parent goal',
      startDate: '2026-12-16',
      endDate: '2027-02-28',
      milestones: [],
    });
    const outsideChild = makeGoal({
      id: 'child-outside',
      name: 'Child outside parent',
      parentId: 'parent',
      startDate: '2027-03-01',
      endDate: '2027-03-20',
      milestones: [
        { id: 'c1', title: 'One', targetDate: '2027-03-10', done: false },
        { id: 'c2', title: 'Two', targetDate: '2027-03-20', done: false },
      ],
      focusAlignment: 60,
    });
    const insideSibling = makeGoal({
      id: 'child-inside',
      name: 'Child inside parent',
      parentId: 'parent',
      startDate: '2027-03-05',
      endDate: '2027-03-25',
      milestones: [
        { id: 's1', title: 'One', targetDate: '2027-03-15', done: false },
        { id: 's2', title: 'Two', targetDate: '2027-03-25', done: false },
      ],
      focusAlignment: 55,
    });
    const result = buildBreakdownPlans([insideSibling, parent, outsideChild], [], {
      today: TODAY,
    });
    const childPlan = result.planByGoalId.get('child-outside')!;
    const siblingPlan = result.planByGoalId.get('child-inside')!;
    const parentPlan = result.planByGoalId.get('parent')!;

    expect(
      childPlan.validation.warnings.some((issue) => issue.code === 'goal-child-outside-parent'),
    ).toBe(true);
    expect(
      childPlan.validation.warnings.some((issue) => issue.code === 'goal-sibling-overlap'),
    ).toBe(true);
    expect(childPlan.chip).toMatchObject({
      key: 'at-risk',
      color: 'amber',
      label: 'Overlap / At Risk',
    });
    expect(childPlan.chip.description).toContain('Parent goal');
    expect(
      siblingPlan.validation.warnings.some((issue) => issue.code === 'goal-sibling-overlap'),
    ).toBe(true);
    expect(siblingPlan.chip.key).toBe('at-risk');
    expect(parentPlan.validation.issues).toEqual([]);
    expect(parentPlan.chip.key).toBe('scheduled');

    // Parent row comes first, children nested underneath.
    expect(result.rows.map((row) => [row.plan.goal.id, row.depth])).toEqual([
      ['parent', 0],
      ['child-outside', 1],
      ['child-inside', 1],
    ]);
    expect(childPlan.goalDepth).toBe(1);
    expect(childPlan.parentGoalName).toBe('Parent goal');
    expect(childPlan.roots[0].parentId).toBe('child-outside');
    // The parent's own plan stays green/blue and its sessions do not collide with the children.
    const allSessions = result.allItems.flatMap((item) => item.sessions);
    expect(allSessions.length).toBe(result.sessionCount);
  });

  it('blocks goal parent cycles, warns missing parents and handles a self-parent', () => {
    const a = makeGoal({
      id: 'cycle-a',
      name: 'Cycle A',
      parentId: 'cycle-b',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [],
    });
    const b = makeGoal({
      id: 'cycle-b',
      name: 'Cycle B',
      parentId: 'cycle-a',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [],
    });
    const orphan = makeGoal({
      id: 'orphan',
      name: 'Orphan',
      parentId: 'missing-goal',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [],
    });
    const self = makeGoal({
      id: 'self',
      name: 'Self parent',
      parentId: 'self',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [],
    });
    const result = buildBreakdownPlans([a, b, orphan, self], [], { today: TODAY });
    for (const id of ['cycle-a', 'cycle-b', 'self']) {
      const plan = result.planByGoalId.get(id)!;
      expect(plan.validation.errors.map((issue) => issue.code)).toContain('parent-cycle');
      expect(plan.chip.key).toBe('blocked');
    }
    const orphanPlan = result.planByGoalId.get('orphan')!;
    expect(orphanPlan.validation.warnings.map((issue) => issue.code)).toContain('parent-missing');
    expect(orphanPlan.chip.key).toBe('at-risk');
    expect(orphanPlan.goalDepth).toBe(0);
    // Every goal still appears exactly once in the rows, cycles included, and the
    // first visited node of a cycle is promoted to a root so rendering terminates.
    expect(result.rows).toHaveLength(4);
    expect(new Set(result.rows.map((row) => row.plan.goal.id)).size).toBe(4);
    expect(result.rows.find((row) => row.plan.goal.id === 'cycle-a')!.depth).toBe(0);
    expect(result.rows.find((row) => row.plan.goal.id === 'cycle-b')!.depth).toBe(1);
    expect(result.rows.find((row) => row.plan.goal.id === 'self')!.depth).toBe(0);
  });

  it('returns an empty result for no goals and deduplicates repeated goal ids', () => {
    const empty = buildBreakdownPlans([], [], { today: TODAY });
    expect(empty.plans).toEqual([]);
    expect(empty.rows).toEqual([]);
    expect(empty.allItems).toEqual([]);
    expect(empty.errorCount).toBe(0);
    expect(empty.warningCount).toBe(0);
    expect(empty.sessionCount).toBe(0);
    expect(empty.scheduledMinutes).toBe(0);

    const goal = makeGoal({
      id: 'dup',
      startDate: '2026-12-16',
      endDate: '2026-12-18',
      milestones: [],
    });
    const duped = buildBreakdownPlans([goal, { ...goal, name: 'Duplicate copy' }], [], {
      today: TODAY,
    });
    expect(duped.plans).toHaveLength(1);
    expect(duped.plans[0].goal.name).toBe(goal.name);
  });

  it('schedules active goals as On Track and future goals as Scheduled', () => {
    const active = makeGoal({
      id: 'active',
      startDate: '2026-12-15', // started yesterday
      endDate: '2027-01-25',
      milestones: [{ id: 'only', title: 'Whole stretch', targetDate: '2027-01-25', done: false }],
    });
    const future = makeGoal({
      id: 'future',
      startDate: '2026-12-20',
      endDate: '2026-12-24',
      milestones: [],
    });
    const result = buildBreakdownPlans([active, future], [], { today: TODAY });
    const activePlan = result.planByGoalId.get('active')!;
    expect(activePlan.validation.issues).toEqual([]);
    expect(activePlan.chip).toMatchObject({ key: 'on-track', color: 'green', label: 'On Track' });
    expect(activePlan.roots[0].chip.key).toBe('on-track');
    // Children split the single 42-day window into thirds; the first is active, later ones future.
    expect(activePlan.roots[0].children[0].chip.key).toBe('on-track');
    expect(activePlan.roots[0].children[2].chip.key).toBe('scheduled');
    // First session starts on today's first free slot, never in the past.
    expect(activePlan.leaves[0].sessions[0].date).toBe(TODAY);

    const futurePlan = result.planByGoalId.get('future')!;
    expect(futurePlan.chip).toMatchObject({
      key: 'scheduled',
      color: 'blue',
      label: 'Scheduled',
    });
    expect(futurePlan.roots.every((item) => item.chip.key === 'scheduled')).toBe(true);
    expect(futurePlan.roots[0].sessions[0].date).toBe('2026-12-20');
    // Future kickoff today/tomorrow edge: plan starting today is Scheduled with kickoff text.
    const todayGoal = makeGoal({
      id: 'today',
      startDate: TODAY,
      endDate: '2026-12-18',
      milestones: [],
    });
    const todayPlan = buildBreakdownPlans([todayGoal], [], { today: TODAY }).planByGoalId.get(
      'today',
    )!;
    expect(todayPlan.chip.key).toBe('scheduled');
    expect(todayPlan.chip.description).toContain('Kickoff is today');
  });

  it('rolls completion up from leaves to milestones and the goal plan', () => {
    const goal = makeGoal({ id: 'done-goal' });
    const initial = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(goal.id)!;
    const [firstLeaf, secondLeaf, ...rest] = initial.leaves;
    const partial = buildBreakdownPlans([goal], [], {
      today: TODAY,
      doneIds: [firstLeaf.id, secondLeaf.id],
    }).planByGoalId.get(goal.id)!;
    expect(partial.doneLeafCount).toBe(2);
    expect(partial.progressPercent).toBe(Math.round((2 / initial.leafCount) * 100));
    expect(partial.chip.key).toBe('scheduled');
    // First milestone still has one open child, later milestones none done.
    expect(partial.roots[0].done).toBe(false);
    expect(partial.roots[0].doneCount).toBe(2);
    expect(partial.roots[1].done).toBe(false);

    const allIds = initial.leaves.map((leaf) => leaf.id);
    const allDone = buildBreakdownPlans([goal], [], {
      today: TODAY,
      doneIds: allIds,
    }).planByGoalId.get(goal.id)!;
    expect(allDone.doneLeafCount).toBe(initial.leafCount);
    expect(allDone.progressPercent).toBe(100);
    expect(allDone.roots.every((root) => root.done && root.chip.key === 'done')).toBe(true);
    expect(
      allDone.roots.every((root) => root.chip.color === 'gray' && root.chip.label === 'Done'),
    ).toBe(true);
    expect(allDone.chip).toMatchObject({ key: 'done', color: 'gray', label: 'Done' });
    expect(allDone.leafCount).toBe(initial.leafCount);
    expect(rest.length).toBeGreaterThan(0);

    // A goal completed on the Goals page completes every leaf in its plan too.
    const completed = buildBreakdownPlans(
      [{ ...goal, completedAt: '2026-12-16T12:00:00.000Z' }],
      [],
      { today: TODAY },
    ).planByGoalId.get(goal.id)!;
    expect(completed.doneLeafCount).toBe(initial.leafCount);
    expect(completed.leaves.every((leaf) => leaf.done && leaf.chip.key === 'done')).toBe(true);
    expect(completed.chip.key).toBe('done');
    expect(completed.validation.issues).toEqual([]);
  });
});

describe('validatePlanTimeline rules on explicit item sets', () => {
  const goal = makeGoal({ id: 'goal-1' });

  it('blocks malformed item windows and skips further checks for that item', () => {
    const item = makeItem({ startDate: '2026-12-20', endDate: '2026-12-16', sessions: [] });
    const validation = validatePlanTimeline(goal, [item], { today: TODAY });
    expect(validation.hasErrors).toBe(true);
    expect(validation.errors).toHaveLength(1);
    expect(validation.errors[0]).toMatchObject({
      code: 'invalid-range',
      severity: 'error',
      itemId: item.id,
    });
    expect(validation.errors[0].suggestion).toContain('Start Date on or before End Date');
  });

  it('warns when an item runs before, after or across both bounds of a parent item', () => {
    const wideGoal = makeGoal({ id: 'goal-1', startDate: '2026-12-10', endDate: '2026-12-31' });
    const parent = makeItem({
      id: 'parent-item',
      name: 'Parent milestone',
      kind: 'milestone',
      startDate: '2026-12-16',
      endDate: '2026-12-18',
      sessions: [],
    });
    const before = makeItem({
      id: 'before',
      name: 'Before child',
      parentId: 'parent-item',
      startDate: '2026-12-15',
      endDate: '2026-12-16',
      sessions: [{ id: 's', date: '2026-12-15', startMin: 540, endMin: 565 }],
    });
    const after = makeItem({
      id: 'after',
      name: 'After child',
      parentId: 'parent-item',
      startDate: '2026-12-18',
      endDate: '2026-12-19',
      sessions: [{ id: 's', date: '2026-12-19', startMin: 540, endMin: 565 }],
    });
    const straddle = makeItem({
      id: 'straddle',
      name: 'Straddling child',
      parentId: 'parent-item',
      startDate: '2026-12-15',
      endDate: '2026-12-19',
      sessions: [{ id: 's', date: '2026-12-15', startMin: 600, endMin: 625 }],
    });

    const beforeResult = validatePlanTimeline(wideGoal, [parent, before], { today: TODAY });
    expect(beforeResult.warnings.map((issue) => issue.code)).toContain('item-outside-parent');
    expect(beforeResult.warnings[0].message).toContain('before parent “Parent milestone” opens');
    expect(beforeResult.valid).toBe(true);

    const afterResult = validatePlanTimeline(wideGoal, [parent, after], { today: TODAY });
    expect(afterResult.warnings[0].message).toContain('after parent “Parent milestone” closes');

    const bothResult = validatePlanTimeline(wideGoal, [parent, straddle], { today: TODAY });
    expect(bothResult.warnings[0].message).toContain('runs outside parent “Parent milestone”');
    expect(bothResult.warnings[0].suggestion).toContain('Fit it inside 2026-12-16 to 2026-12-18');
  });

  it('warns when a top-level item falls outside the goal window', () => {
    const early = makeItem({
      id: 'early',
      startDate: '2026-12-15',
      endDate: '2026-12-16',
      sessions: [{ id: 's', date: '2026-12-15', startMin: 540, endMin: 565 }],
    });
    const validation = validatePlanTimeline(goal, [early], {
      goals: [goal],
      today: TODAY,
    });
    expect(validation.warnings.map((issue) => issue.code)).toContain('item-outside-parent');
    expect(validation.warnings[0].message).toContain('runs outside goal');
    expect(validation.warnings[0].suggestion).toContain('widen the goal window');
  });

  it('warns on missing parents and blocks parent cycles', () => {
    const missing = makeItem({ parentId: 'ghost-parent' });
    const missingResult = validatePlanTimeline(goal, [missing], { today: TODAY });
    expect(missingResult.warnings[0]).toMatchObject({
      code: 'parent-missing',
      severity: 'warning',
      itemId: 'item-1',
    });
    expect(missingResult.warnings[0].message).toContain('Parent ghost-parent');

    const a = makeItem({
      id: 'a',
      name: 'A',
      parentId: 'b',
      sessions: [{ id: 'sa', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const b = makeItem({
      id: 'b',
      name: 'B',
      parentId: 'a',
      sessions: [{ id: 'sb', date: '2026-12-16', startMin: 600, endMin: 625 }],
    });
    const cycleResult = validatePlanTimeline(goal, [a, b], { today: TODAY });
    expect(cycleResult.errors.filter((issue) => issue.code === 'parent-cycle')).toHaveLength(2);
    expect(cycleResult.errors[0].suggestion).toContain('Choose a parent outside');
  });

  it('blocks missing, self-referencing and looping dependencies', () => {
    const missing = makeItem({ dependsOn: ['not-there'] });
    const missingResult = validatePlanTimeline(goal, [missing], { today: TODAY });
    expect(missingResult.errors[0]).toMatchObject({
      code: 'dependency-missing',
      severity: 'error',
    });
    expect(missingResult.errors[0].message).toContain('Dependency not-there');

    const self = makeItem({ dependsOn: ['item-1'] });
    const selfResult = validatePlanTimeline(goal, [self], { today: TODAY });
    expect(selfResult.errors[0].code).toBe('dependency-cycle');
    expect(selfResult.errors[0].message).toContain('depends on itself');

    const a = makeItem({
      id: 'a',
      name: 'Alpha',
      dependsOn: ['b'],
      sessions: [{ id: 'sa', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const b = makeItem({
      id: 'b',
      name: 'Beta',
      dependsOn: ['a'],
      sessions: [{ id: 'sb', date: '2026-12-16', startMin: 600, endMin: 625 }],
    });
    const cycleResult = validatePlanTimeline(goal, [a, b], { today: TODAY });
    const cycles = cycleResult.errors.filter((issue) => issue.code === 'dependency-cycle');
    expect(cycles).toHaveLength(2);
    expect(cycles[0].message).toContain('Dependency chain between');
    expect(cycles[0].suggestion).toContain('Break the cycle');
    expect(cycleResult.errors.some((issue) => issue.code === 'dependency-order')).toBe(false);

    // A longer loop Loop → A → B → C → Loop is still caught.
    const loopA = makeItem({
      id: 'loop-a',
      name: 'Loop A',
      dependsOn: ['loop-b'],
      sessions: [{ id: 'sla', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const loopB = makeItem({
      id: 'loop-b',
      name: 'Loop B',
      dependsOn: ['loop-c'],
      sessions: [{ id: 'slb', date: '2026-12-16', startMin: 565, endMin: 590 }],
    });
    const loopC = makeItem({
      id: 'loop-c',
      name: 'Loop C',
      dependsOn: ['loop'],
      sessions: [{ id: 'slc', date: '2026-12-16', startMin: 590, endMin: 615 }],
    });
    const loop = makeItem({
      id: 'loop',
      name: 'Loop entry',
      dependsOn: ['loop-a'],
      sessions: [{ id: 'sll', date: '2026-12-16', startMin: 615, endMin: 640 }],
    });
    const loopResult = validatePlanTimeline(goal, [loopA, loopB, loopC, loop], {
      today: TODAY,
    });
    expect(
      loopResult.errors.some(
        (issue) => issue.code === 'dependency-cycle' && issue.itemId === 'loop',
      ),
    ).toBe(true);
  });

  it('blocks dependency order violations until the dependency is done', () => {
    const first = makeItem({
      id: 'first',
      name: 'First task',
      startDate: '2026-12-16',
      endDate: '2026-12-17',
      sessions: [{ id: 's1', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const second = makeItem({
      id: 'second',
      name: 'Second task',
      startDate: '2026-12-17',
      endDate: '2026-12-18',
      dependsOn: ['first'],
      sessions: [{ id: 's2', date: '2026-12-18', startMin: 540, endMin: 565 }],
    });
    const violation = validatePlanTimeline(goal, [first, second], { today: TODAY });
    const order = violation.errors.find((issue) => issue.code === 'dependency-order');
    expect(order).toBeDefined();
    expect(order!.itemId).toBe('second');
    expect(order!.relatedItemId).toBe('first');
    expect(order!.message).toContain(
      'starts on 2026-12-17, before dependency “First task” finishes on 2026-12-17',
    );
    expect(order!.suggestion).toContain('Start it on 2026-12-18 or later');

    const resolved = validatePlanTimeline(goal, [first, second], {
      today: TODAY,
      doneIds: ['first'],
    });
    expect(resolved.errors.some((issue) => issue.code === 'dependency-order')).toBe(false);

    // A dependency with an invalid range cannot be used to order anything.
    const brokenDep = { ...first, startDate: 'bad', endDate: '2026-12-17' };
    const skipped = validatePlanTimeline(goal, [brokenDep, second], { today: TODAY });
    expect(skipped.errors.some((issue) => issue.code === 'dependency-order')).toBe(false);
  });

  it('validates session shape, item bounds, existing blocks and missing sessions', () => {
    const badSession = makeItem({
      sessions: [{ id: 'bad', date: 'not-a-day', startMin: 540, endMin: 565 }],
    });
    const badSessionResult = validatePlanTimeline(goal, [badSession], { today: TODAY });
    expect(badSessionResult.errors[0].code).toBe('session-outside-window');
    expect(badSessionResult.errors[0].message).toContain('invalid Deep-focus session time');

    const backwardsSession = makeItem({
      sessions: [{ id: 'bad', date: '2026-12-16', startMin: 600, endMin: 600 }],
    });
    expect(
      validatePlanTimeline(goal, [backwardsSession], { today: TODAY }).errors[0].message,
    ).toContain('invalid Deep-focus session time');

    const outside = makeItem({
      sessions: [{ id: 'out', date: '2026-12-25', startMin: 540, endMin: 565 }],
    });
    const outsideResult = validatePlanTimeline(goal, [outside], { today: TODAY });
    expect(outsideResult.errors[0].code).toBe('session-outside-window');
    expect(outsideResult.errors[0].message).toContain(
      'falls outside its 2026-12-16 to 2026-12-18 window',
    );
    expect(outsideResult.errors[0].suggestion).toContain('Keep the session between');

    const unscheduled = makeItem({ id: 'empty', name: 'Empty block', sessions: [] });
    const milestone = makeItem({ id: 'summary', kind: 'milestone', sessions: [] });
    const emptyResult = validatePlanTimeline(goal, [unscheduled, milestone], { today: TODAY });
    expect(emptyResult.errors).toHaveLength(1);
    expect(emptyResult.errors[0]).toMatchObject({ code: 'unscheduled', itemId: 'empty' });
    expect(emptyResult.errors[0].message).toContain('No DeepWork block is reserved');
    expect(emptyResult.errors[0].suggestion).toContain('Free a slot');

    const item = makeItem({
      sessions: [{ id: 's1', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const blocks = [
      { id: 'b1', date: '2026-12-16', startMin: 550, endMin: 580, taskIds: [] },
      { id: 'b2', date: '2026-12-16', startMin: 600, endMin: 625, taskIds: [] },
    ];
    const blockResult = validatePlanTimeline(goal, [item], { today: TODAY, blocks });
    expect(
      blockResult.errors.filter((issue) => issue.code === 'session-block-overlap'),
    ).toHaveLength(1);
    expect(blockResult.errors[0].message).toContain('09:00–09:25');
    expect(blockResult.errors[0].suggestion).toContain('Move the session to a free slot');
  });

  it('flags overlapping sessions between tasks in both perspectives with one symmetric message', () => {
    const first = makeItem({
      id: 'first',
      name: 'Draft architecture',
      sessions: [{ id: 's1', date: '2026-12-16', startMin: 540, endMin: 565 }],
    });
    const second = makeItem({
      id: 'second',
      name: 'Record walkthrough',
      sessions: [{ id: 's2', date: '2026-12-16', startMin: 550, endMin: 575 }],
    });
    const result = validatePlanTimeline(goal, [first, second], { today: TODAY });
    const overlaps = result.errors.filter((issue) => issue.code === 'session-overlap');
    expect(overlaps).toHaveLength(2);
    expect(overlaps.map((issue) => issue.itemId).toSorted()).toEqual(['first', 'second']);
    expect(overlaps[0].message).toBe(overlaps[1].message);
    expect(overlaps[0].message).toContain('between “Draft architecture” and “Record walkthrough”');
    expect(overlaps[0].message).toContain('2026-12-16');
    expect(overlaps[0].message).toContain('09:00–09:25 vs 09:10–09:35');
    expect(overlaps[0].suggestion).toContain('Move one of the sessions');

    // Back-to-back sessions and different days are not overlaps.
    const adjacent = makeItem({
      id: 'adjacent',
      name: 'Adjacent task',
      sessions: [{ id: 's3', date: '2026-12-16', startMin: 565, endMin: 590 }],
    });
    const otherDay = makeItem({
      id: 'other-day',
      name: 'Next day task',
      sessions: [{ id: 's4', date: '2026-12-17', startMin: 540, endMin: 565 }],
    });
    const clean = validatePlanTimeline(goal, [first, adjacent, otherDay], { today: TODAY });
    expect(clean.errors.some((issue) => issue.code === 'session-overlap')).toBe(false);

    // Cross-goal conflicts are reported from each goal's perspective with the same wording.
    const otherGoal = makeGoal({ id: 'goal-2', name: 'Other goal' });
    const third = makeItem({
      id: 'third',
      name: 'Other goal block',
      goalId: 'goal-2',
      parentId: 'goal-2',
      sessions: [{ id: 's5', date: '2026-12-16', startMin: 545, endMin: 570 }],
    });
    const crossA = validatePlanTimeline(goal, [first], {
      today: TODAY,
      goals: [goal, otherGoal],
      allItems: [first, third],
    });
    const crossB = validatePlanTimeline(otherGoal, [third], {
      today: TODAY,
      goals: [goal, otherGoal],
      allItems: [first, third],
    });
    const overlapA = crossA.errors.find((issue) => issue.code === 'session-overlap');
    const overlapB = crossB.errors.find((issue) => issue.code === 'session-overlap');
    expect(overlapA).toBeDefined();
    expect(overlapB).toBeDefined();
    expect(overlapA!.message).toBe(overlapB!.message);
    expect(overlapA!.itemId).toBe('first');
    expect(overlapB!.itemId).toBe('third');
  });

  it('uses the shared goal validation for goal-level conflicts and related goals', () => {
    const linkedGoal = makeGoal({
      id: 'linked-a',
      name: 'Linked A',
      linkedTaskIds: ['task-a'],
      startDate: '2026-12-16',
      endDate: '2027-01-14',
    });
    const linkedB = makeGoal({
      id: 'linked-b',
      name: 'Linked B',
      linkedTaskIds: ['task-b'],
      startDate: '2026-12-16',
      endDate: '2027-01-14',
    });
    const blocks = [
      { id: 'b1', date: '2026-12-18', startMin: 540, endMin: 565, taskIds: ['task-a'] },
      { id: 'b2', date: '2026-12-18', startMin: 550, endMin: 580, taskIds: ['task-b'] },
      { id: 'b3', date: '2027-01-20', startMin: 600, endMin: 625, taskIds: ['task-a'] },
    ];
    const combined = buildBreakdownPlans([linkedGoal, linkedB], blocks, { today: TODAY });
    const planA = combined.planByGoalId.get('linked-a')!;
    const planB = combined.planByGoalId.get('linked-b')!;
    expect(planA.validation.warnings.map((issue) => issue.code)).toContain('goal-block-overlap');
    expect(planA.validation.warnings.map((issue) => issue.code)).toContain(
      'goal-block-outside-range',
    );
    expect(planA.validation.warnings.some((issue) => issue.relatedGoalId === 'linked-b')).toBe(
      true,
    );
    expect(planB.validation.warnings.map((issue) => issue.code)).toContain('goal-block-overlap');
    // The plans still avoid every existing block while scheduling themselves.
    expect(planA.validation.errors).toEqual([]);

    // Invalid stored today falls back to the local day.
    const direct = validatePlanTimeline(goal, [makeItem()], { today: 'bad-date' });
    expect(direct.errors).toEqual([]);
    expect(localDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('deduplicates repeated issues and keeps validation summary flags in sync', () => {
    const item = makeItem({ dependsOn: ['missing', 'missing'] });
    const result = validatePlanTimeline(goal, [item], { today: TODAY });
    expect(result.errors.filter((issue) => issue.code === 'dependency-missing')).toHaveLength(1);
    expect(result.hasErrors).toBe(true);
    expect(result.hasWarnings).toBe(false);
    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(result.errors);
  });
});

describe('plan chips for warnings and status details', () => {
  it('surfaces a warning description on an at-risk child goal and its items when needed', () => {
    const goal = makeGoal({
      id: 'warning-goal',
      parentId: 'missing-parent',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
      milestones: [],
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(
      'warning-goal',
    )!;
    expect(plan.chip).toMatchObject({ key: 'at-risk', color: 'amber', label: 'Overlap / At Risk' });
    expect(plan.chip.description).toContain('Parent goal missing-parent');
    expect(plan.validation.hasWarnings).toBe(true);
    expect(plan.validation.hasErrors).toBe(false);
    expect(plan.validation.valid).toBe(true);
  });

  it('describes scheduled future kickoffs and session summaries on generated items', () => {
    const goal = makeGoal({
      id: 'future-detail',
      startDate: '2026-12-20',
      endDate: '2026-12-22',
      milestones: [],
    });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get(
      'future-detail',
    )!;
    expect(plan.chip.description).toContain('Scheduled to start 2026-12-20');
    expect(plan.roots[0].chip.description).toContain('Scheduled to start 2026-12-20');
    expect(plan.roots[0].sessions[0].id).toContain(':s1');
  });

  it('keeps milestone chip rollups consistent when only part of a milestone is done', () => {
    const goal = makeGoal({ id: 'rollup', startDate: '2026-12-16', endDate: '2027-01-14' });
    const initial = buildBreakdownPlans([goal], [], { today: TODAY }).planByGoalId.get('rollup')!;
    const milestone = initial.roots[0];
    const done = buildBreakdownPlans([goal], [], {
      today: TODAY,
      doneIds: [milestone.children[0].id],
    }).planByGoalId.get('rollup')!;
    expect(done.roots[0].done).toBe(false);
    expect(done.roots[0].doneCount).toBe(1);
    expect(done.roots[0].totalCount).toBe(milestone.children.length);
    expect(done.roots[0].chip.key).toBe('scheduled');
    expect(done.roots[0].progressPercent).toBe(Math.round((1 / milestone.children.length) * 100));
  });
});
