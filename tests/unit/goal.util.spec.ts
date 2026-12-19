import { describe, it, expect } from 'vitest';
import {
  GOAL_BREAKDOWN_LABELS,
  GOAL_STATUS_LEGEND,
  FocusBlockLike,
  addDaysToKey,
  alignmentGrade,
  alignmentReading,
  buildGoalViews,
  clamp,
  daysBetweenKeys,
  defaultMilestonesFor,
  descendantIds,
  estimateGoalAlignment,
  expectedProgress,
  formatBlockRange,
  formatFrequency,
  goalChip,
  goalProgress,
  isHighLeverageTask,
  isShallowTitle,
  isValidDayKey,
  localDateKey,
  milestoneTargetDate,
  orderGoalTree,
  parseDayKey,
  priorityReason,
  priorityScore,
  shortGoalId,
  sortWeekdays,
  taskLeverage,
  validateGoalTimeline,
  weekdayLabel,
  weekdayOfKey,
} from '../../src/app/core/utils/goal.util';
import {
  Goal,
  GoalBreakdownMethod,
  GoalFrequency,
  normalizeGoalName,
} from '../../src/app/core/models/goal.model';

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
    name: 'Ship the next milestone',
    why: 'Because it matters.',
    domain: 'professional',
    startDate: '2026-12-16',
    endDate: '2026-12-30',
    frequency: frequency(),
    breakdownMethod: 'weekly-sprints',
    breakdownNote: 'Three weekly checkpoints.',
    milestones: [
      { id: 'ms-1', title: 'Define the finish line', targetDate: '2026-12-21', done: false },
      { id: 'ms-2', title: 'Reach the midpoint', targetDate: '2026-12-25', done: false },
      { id: 'ms-3', title: 'Close the loop', targetDate: '2026-12-30', done: false },
    ],
    parentId: null,
    linkedTaskIds: [],
    focusAlignment: 70,
    origin: 'manual',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

describe('goal date helpers', () => {
  it('formats local dates and clamps numbers', () => {
    expect(localDateKey(new Date(2026, 11, 16, 23, 30))).toBe('2026-12-16');
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-2, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });

  it('parses only real calendar days', () => {
    expect(parseDayKey('2026-12-16')?.getDate()).toBe(16);
    expect(parseDayKey('2026-02-30')).toBeNull();
    expect(parseDayKey('not-a-day')).toBeNull();
    expect(isValidDayKey('2024-02-29')).toBe(true);
    expect(isValidDayKey('2025-02-29')).toBe(false);
  });

  it('adds days across month and year boundaries', () => {
    expect(addDaysToKey('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDaysToKey('2026-12-16', -16)).toBe('2026-11-30');
    expect(addDaysToKey('bogus', 2)).toBe('bogus');
  });

  it('counts whole calendar days both ways', () => {
    expect(daysBetweenKeys('2026-12-16', '2026-12-30')).toBe(14);
    expect(daysBetweenKeys('2026-12-30', '2026-12-16')).toBe(-14);
    expect(daysBetweenKeys('bad', '2026-12-16')).toBe(0);
    expect(daysBetweenKeys('2026-12-16', 'bad')).toBe(0);
  });

  it('reads weekdays and orders them Monday-first', () => {
    expect(weekdayOfKey('2026-12-16')).toBe(3); // Wednesday
    expect(weekdayOfKey('bogus')).toBe(0);
    expect(sortWeekdays([0, 5, 1, 5, 3, 9, -1, 2.5])).toEqual([1, 3, 5, 0]);
    expect(weekdayLabel(1)).toBe('Mon');
    expect(weekdayLabel(99)).toBe('');
  });
});

describe('goal formatting and milestones', () => {
  it('formats every frequency shape', () => {
    expect(formatFrequency(frequency({ cadence: 'daily', interval: 1, note: '' }))).toBe('Daily');
    expect(
      formatFrequency(frequency({ cadence: 'daily', interval: 2, note: 'Before inbox' })),
    ).toBe('Daily · every 2 days · Before inbox');
    expect(formatFrequency(frequency({ cadence: 'weekly', days: [5, 1, 3] }))).toBe(
      'Weekly · Mon, Wed, Fri',
    );
    expect(formatFrequency(frequency({ cadence: 'weekly', interval: 2, days: [] }))).toBe(
      'Every 2 weeks',
    );
    expect(
      formatFrequency(
        frequency({ cadence: 'custom', interval: 3, days: [], note: 'Deep-work sprint' }),
      ),
    ).toBe('Custom · every 3 cycles · Deep-work sprint');
    expect(
      formatFrequency(
        frequency({ cadence: 'custom', interval: 1, days: [], sessionsPerWeek: 2, note: '' }),
      ),
    ).toBe('Custom · 2× per week');
    expect(
      formatFrequency(
        frequency({ cadence: 'custom', interval: 1, days: [], sessionsPerWeek: null }),
      ),
    ).toBe('Custom');
  });

  it('formats block ranges on a 24-hour clock', () => {
    expect(formatBlockRange({ startMin: 540, endMin: 565 })).toBe('09:00–09:25');
    expect(formatBlockRange({ startMin: -10, endMin: 2000 })).toBe('00:00–23:59');
  });

  it('grades and reads alignment in four bands', () => {
    expect(alignmentGrade(80)).toBe('Strong');
    expect(alignmentGrade(60)).toBe('Steady');
    expect(alignmentGrade(40)).toBe('Drifting');
    expect(alignmentGrade(12)).toBe('Scattered');
    expect(alignmentReading(85)).toContain('Strong focus alignment');
    expect(alignmentReading(65)).toContain('Steady focus alignment');
    expect(alignmentReading(45)).toContain('Drifting');
    expect(alignmentReading(20)).toContain('Scattered');
  });

  it('spreads milestone dates from start to end, including degenerate inputs', () => {
    expect(milestoneTargetDate('2026-12-16', '2026-12-30', 0, 3)).toBe('2026-12-21');
    expect(milestoneTargetDate('2026-12-16', '2026-12-30', 1, 3)).toBe('2026-12-25');
    expect(milestoneTargetDate('2026-12-16', '2026-12-30', 2, 3)).toBe('2026-12-30');
    expect(milestoneTargetDate('bad', '2026-12-30', 0, 3)).toBeNull();
    expect(milestoneTargetDate('2026-12-16', '2026-12-30', 0, 0)).toBeNull();
  });

  it('builds starter milestones for every breakdown method', () => {
    for (const method of [
      'focus-blocks',
      'weekly-sprints',
      'milestones',
      'checklist',
    ] as GoalBreakdownMethod[]) {
      const milestones = defaultMilestonesFor({
        name: 'Ship it',
        startDate: '2026-12-16',
        endDate: '2026-12-30',
        breakdownMethod: method,
      });
      expect(milestones).toHaveLength(3);
      expect(milestones[0].targetDate).toBe('2026-12-21');
      expect(milestones[2].targetDate).toBe('2026-12-30');
      expect(milestones.every((milestone) => !milestone.done)).toBe(true);
      expect(GOAL_BREAKDOWN_LABELS[method]).toBeTruthy();
      expect(GOAL_STATUS_LEGEND).toHaveLength(5);
    }
    const unnamed = defaultMilestonesFor({
      name: '   ',
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      breakdownMethod: 'focus-blocks',
    });
    expect(unnamed[0].title).toContain('this goal');
    expect(unnamed[0].targetDate).toBe('2026-12-16');
  });

  it('normalises goal names', () => {
    expect(normalizeGoalName('  Ship it  ')).toBe('Ship it');
    expect(normalizeGoalName('x'.repeat(200))).toHaveLength(120);
  });
});

describe('auto-validation: timeline overlaps and hierarchy', () => {
  it('accepts a clean timeline', () => {
    const goal = makeGoal();
    const validation = validateGoalTimeline(goal, [goal], [], TODAY);
    expect(validation.issues).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(validation.hasWarnings).toBe(false);
  });

  it('blocks non-real or reversed dates with a concrete suggestion', () => {
    const reversed = makeGoal({ startDate: '2026-12-30', endDate: '2026-12-16' });
    const validation = validateGoalTimeline(reversed, [reversed], [], TODAY);
    expect(validation.hasErrors).toBe(true);
    expect(validation.errors[0].code).toBe('invalid-range');
    expect(validation.errors[0].message).toContain('before Start Date');
    expect(validation.errors[0].suggestion).toContain('2026-12-30');

    const bogus = makeGoal({ startDate: 'soon', endDate: '2026-12-30' });
    const bogusValidation = validateGoalTimeline(bogus, [bogus], [], TODAY);
    expect(bogusValidation.errors[0].message).toContain('real calendar days');
    expect(bogusValidation.errors[0].suggestion).toContain('valid Start Date');
  });

  it('warns when a parent goal is missing or the parent chain loops', () => {
    const missing = makeGoal({ parentId: 'gone' });
    const missingValidation = validateGoalTimeline(missing, [missing], [], TODAY);
    expect(missingValidation.warnings[0].code).toBe('parent-missing');
    expect(missingValidation.warnings[0].suggestion).toContain('null');

    const self = makeGoal({ id: 'self', parentId: 'self' });
    expect(validateGoalTimeline(self, [self], [], TODAY).errors[0].code).toBe('parent-cycle');

    const a = makeGoal({ id: 'a', parentId: 'b' });
    const b = makeGoal({ id: 'b', parentId: 'a' });
    const cycle = validateGoalTimeline(a, [a, b], [], TODAY);
    expect(cycle.errors.some((issue) => issue.code === 'parent-cycle')).toBe(true);
  });

  it('warns about linked DeepWork blocks outside the goal window', () => {
    const goal = makeGoal({
      linkedTaskIds: ['t1'],
      startDate: '2026-12-20',
      endDate: '2026-12-30',
    });
    const before = validateGoalTimeline(
      goal,
      [goal],
      [{ id: 'b1', date: '2026-12-18', startMin: 540, endMin: 565, taskIds: ['t1'] }],
      TODAY,
    );
    expect(before.warnings[0].code).toBe('block-outside-range');
    expect(before.warnings[0].message).toContain('1 scheduled DeepWork block falls');
    expect(before.warnings[0].suggestion).toContain('start the goal on 2026-12-18');

    const after = validateGoalTimeline(
      goal,
      [goal],
      [
        { id: 'b2', date: '2027-01-02', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { id: 'b3', date: '2027-01-03', startMin: 540, endMin: 565, taskIds: ['t1'] },
      ],
      TODAY,
    );
    expect(after.warnings[0].message).toContain('2 scheduled DeepWork blocks fall');
    expect(after.warnings[0].suggestion).toContain('extend the End Date to 2027-01-03');

    const both = validateGoalTimeline(
      goal,
      [goal],
      [
        { id: 'b4', date: '2026-12-18', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { id: 'b5', date: '2027-01-03', startMin: 540, endMin: 565, taskIds: ['t1'] },
      ],
      TODAY,
    );
    expect(both.warnings[0].suggestion).toContain('widen the dates to 2026-12-18 to 2027-01-03');

    // Blocks before today, and blocks inside the window, do not warn.
    const quiet = validateGoalTimeline(
      goal,
      [goal],
      [
        { id: 'old', date: '2026-12-15', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { id: 'inside', date: '2026-12-25', startMin: 540, endMin: 565, taskIds: ['t1'] },
      ],
      TODAY,
    );
    expect(quiet.issues).toEqual([]);
  });

  it('warns when upcoming DeepWork blocks of two active goals overlap', () => {
    const goalA = makeGoal({ id: 'a', linkedTaskIds: ['ta'] });
    const goalB = makeGoal({ id: 'b', name: 'Goal B', linkedTaskIds: ['tb'] });
    const overlapping = validateGoalTimeline(
      goalA,
      [goalA, goalB],
      [
        { id: 'ba', date: '2026-12-20', startMin: 540, endMin: 565, taskIds: ['ta'] },
        { id: 'bb', date: '2026-12-20', startMin: 550, endMin: 580, taskIds: ['tb'] },
      ],
      TODAY,
    );
    const issue = overlapping.warnings.find((warning) => warning.code === 'block-overlap');
    expect(issue).toBeDefined();
    expect(issue?.message).toContain('09:00–09:25');
    expect(issue?.message).toContain('Goal B');
    expect(issue?.suggestion).toContain('only one goal owns the slot');

    // A shared block (same id) and back-to-back blocks are not conflicts.
    const shared = validateGoalTimeline(
      goalA,
      [goalA, goalB],
      [{ id: 'shared', date: '2026-12-20', startMin: 540, endMin: 565, taskIds: ['ta', 'tb'] }],
      TODAY,
    );
    expect(shared.issues).toEqual([]);
    const adjacent = validateGoalTimeline(
      goalA,
      [goalA, goalB],
      [
        { id: 'ba', date: '2026-12-20', startMin: 540, endMin: 565, taskIds: ['ta'] },
        { id: 'bb', date: '2026-12-20', startMin: 565, endMin: 590, taskIds: ['tb'] },
      ],
      TODAY,
    );
    expect(adjacent.issues).toEqual([]);

    // Completed goals and goals without linked tasks are skipped.
    const completedB = { ...goalB, completedAt: '2026-12-10T10:00:00.000Z' };
    const noTasksB = { ...goalB, linkedTaskIds: [] };
    const blocks = [
      { id: 'ba', date: '2026-12-20', startMin: 540, endMin: 565, taskIds: ['ta'] },
      { id: 'bb', date: '2026-12-20', startMin: 550, endMin: 580, taskIds: ['tb'] },
    ];
    expect(validateGoalTimeline(goalA, [goalA, completedB], blocks, TODAY).issues).toEqual([]);
    expect(validateGoalTimeline(goalA, [goalA, noTasksB], blocks, TODAY).issues).toEqual([]);
  });

  it('flags child timelines outside the parent window, and active sibling overlaps', () => {
    const parent = makeGoal({
      id: 'parent',
      name: 'Parent',
      startDate: '2026-12-16',
      endDate: '2026-12-31',
    });

    const before = makeGoal({
      id: 'child',
      parentId: 'parent',
      startDate: '2026-12-10',
      endDate: '2026-12-20',
    });
    const beforeIssue = validateGoalTimeline(before, [parent, before], [], TODAY).warnings.find(
      (issue) => issue.code === 'child-outside-parent',
    );
    expect(beforeIssue?.message).toContain('Starts before parent');
    expect(beforeIssue?.suggestion).toContain('widen “Parent”');

    const after = makeGoal({
      id: 'child',
      parentId: 'parent',
      startDate: '2026-12-20',
      endDate: '2027-01-10',
    });
    expect(
      validateGoalTimeline(after, [parent, after], [], TODAY).warnings.find(
        (issue) => issue.code === 'child-outside-parent',
      )?.message,
    ).toContain('Ends after parent');

    const both = makeGoal({
      id: 'child',
      parentId: 'parent',
      startDate: '2026-12-01',
      endDate: '2027-01-10',
    });
    expect(
      validateGoalTimeline(both, [parent, both], [], TODAY).warnings.find(
        (issue) => issue.code === 'child-outside-parent',
      )?.message,
    ).toContain('runs outside parent');

    // A parent with an invalid range is skipped rather than producing nonsense.
    const invalidParent = { ...parent, startDate: '2027-01-10', endDate: '2026-12-31' };
    expect(
      validateGoalTimeline(before, [invalidParent, before], [], TODAY).warnings.some(
        (issue) => issue.code === 'child-outside-parent',
      ),
    ).toBe(false);

    const child = makeGoal({
      id: 'c1',
      parentId: 'parent',
      startDate: '2026-12-18',
      endDate: '2026-12-24',
    });
    const sibling = makeGoal({
      id: 'c2',
      parentId: 'parent',
      name: 'Sibling',
      startDate: '2026-12-22',
      endDate: '2026-12-28',
    });
    const siblingIssue = validateGoalTimeline(
      child,
      [parent, child, sibling],
      [],
      TODAY,
    ).warnings.find((issue) => issue.code === 'sibling-overlap');
    expect(siblingIssue?.message).toContain('Overlaps sibling “Sibling”');
    expect(siblingIssue?.suggestion).toContain('2026-12-29');

    const doneSibling = { ...sibling, completedAt: '2026-12-19T10:00:00.000Z' };
    expect(
      validateGoalTimeline(child, [parent, child, doneSibling], [], TODAY).warnings.some(
        (issue) => issue.code === 'sibling-overlap',
      ),
    ).toBe(false);

    const badSibling = { ...sibling, startDate: 'bad' };
    expect(
      validateGoalTimeline(child, [parent, child, badSibling], [], TODAY).warnings.some(
        (issue) => issue.code === 'sibling-overlap',
      ),
    ).toBe(false);

    // Separate parents are not siblings, and completed goals skip active checks.
    const otherParent = makeGoal({ id: 'parent2', name: 'Other parent' });
    const unrelated = { ...sibling, parentId: 'parent2' };
    expect(
      validateGoalTimeline(child, [parent, otherParent, child, unrelated], [], TODAY).warnings,
    ).toEqual([]);
    const completed = { ...child, completedAt: '2026-12-19T10:00:00.000Z' };
    expect(
      validateGoalTimeline(completed, [parent, completed, sibling], [], TODAY).warnings,
    ).toEqual([]);
  });
});

describe('goal progress, status chips and priority', () => {
  it('measures milestone progress and expected timeline progress', () => {
    expect(goalProgress(makeGoal({ milestones: [] }))).toBe(0);
    expect(goalProgress(makeGoal())).toBe(0);
    expect(
      goalProgress(
        makeGoal({ milestones: [{ id: 'm', title: 'm', targetDate: null, done: true }] }),
      ),
    ).toBe(100);
    const half = makeGoal({
      milestones: [
        { id: 'm1', title: 'one', targetDate: null, done: true },
        { id: 'm2', title: 'two', targetDate: null, done: false },
      ],
    });
    expect(goalProgress(half)).toBe(50);

    expect(expectedProgress(makeGoal({ startDate: 'bad' }), TODAY)).toBe(0);
    expect(expectedProgress(makeGoal({ startDate: 'bad', endDate: 'bad' }), TODAY)).toBe(0);
    expect(
      expectedProgress(makeGoal({ startDate: '2026-12-20', endDate: '2026-12-30' }), TODAY),
    ).toBe(0);
    expect(
      expectedProgress(makeGoal({ startDate: '2026-12-16', endDate: '2026-12-30' }), TODAY),
    ).toBe(0);
    expect(
      expectedProgress(makeGoal({ startDate: '2026-12-16', endDate: '2026-12-30' }), '2026-12-23'),
    ).toBe(50);
    expect(
      expectedProgress(makeGoal({ startDate: '2026-12-16', endDate: '2026-12-30' }), '2027-01-10'),
    ).toBe(100);
    expect(
      expectedProgress(makeGoal({ startDate: '2026-12-30', endDate: '2026-12-16' }), TODAY),
    ).toBe(0);
  });

  it('assigns the five status chips and their labels', () => {
    const validationOf = (goal: Goal, goals: Goal[] = [goal], blocks: FocusBlockLike[] = []) =>
      validateGoalTimeline(goal, goals, blocks, TODAY);

    const done = makeGoal({ completedAt: '2026-12-16T10:00:00.000Z' });
    expect(goalChip(done, validationOf(done), TODAY)).toMatchObject({
      key: 'completed',
      label: 'Completed',
      color: 'gray',
    });

    const blocked = makeGoal({ startDate: '2026-12-30', endDate: '2026-12-16' });
    expect(goalChip(blocked, validationOf(blocked), TODAY)).toMatchObject({
      key: 'blocked',
      label: 'Blocked',
      color: 'red',
    });

    const overdue = makeGoal({ startDate: '2026-12-01', endDate: '2026-12-10' });
    expect(goalChip(overdue, validationOf(overdue), TODAY)).toMatchObject({
      key: 'blocked',
      label: 'Overdue',
      color: 'red',
    });

    const overlapGoal = makeGoal({ linkedTaskIds: ['t1'] });
    const overlapValidation = validationOf(
      overlapGoal,
      [overlapGoal],
      [{ id: 'b', date: '2027-01-04', startMin: 540, endMin: 565, taskIds: ['t1'] }],
    );
    expect(goalChip(overlapGoal, overlapValidation, TODAY)).toMatchObject({
      key: 'at-risk',
      label: 'Overlap Warning',
      color: 'amber',
    });

    const missingParent = makeGoal({ parentId: 'missing' });
    expect(goalChip(missingParent, validationOf(missingParent), TODAY)).toMatchObject({
      key: 'at-risk',
      label: 'At Risk',
      color: 'amber',
    });

    const future = makeGoal({ startDate: '2026-12-20', endDate: '2026-12-30' });
    expect(goalChip(future, validationOf(future), TODAY)).toMatchObject({
      key: 'planned',
      label: 'Planned',
      color: 'blue',
    });

    const startingNow = makeGoal();
    expect(goalChip(startingNow, validationOf(startingNow), TODAY)).toMatchObject({
      key: 'planned',
      label: 'Planned',
    });

    const startedNow = makeGoal({
      milestones: [
        { id: 'm1', title: 'one', targetDate: null, done: true },
        { id: 'm2', title: 'two', targetDate: null, done: false },
        { id: 'm3', title: 'three', targetDate: null, done: false },
      ],
    });
    expect(goalChip(startedNow, validationOf(startedNow), TODAY)).toMatchObject({
      key: 'on-track',
      label: 'On Track',
      color: 'green',
    });

    const behind = makeGoal({ startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(goalChip(behind, validationOf(behind), TODAY)).toMatchObject({
      key: 'at-risk',
      label: 'At Risk',
      description: expect.stringContaining('Behind schedule'),
    });

    const earlyOnTrack = makeGoal({
      startDate: '2026-12-15',
      endDate: '2027-02-28',
      milestones: [],
    });
    expect(goalChip(earlyOnTrack, validationOf(earlyOnTrack), TODAY).key).toBe('on-track');

    // A goal marked done keeps the gray chip even when an error exists.
    const completedWithError = makeGoal({
      completedAt: '2026-12-16T10:00:00.000Z',
      startDate: '2026-12-30',
      endDate: '2026-12-16',
    });
    expect(goalChip(completedWithError, validationOf(completedWithError), TODAY).key).toBe(
      'completed',
    );
  });

  it('classifies leverage and shallow work', () => {
    expect(isShallowTitle('Clear inbox and reply to email')).toBe(true);
    expect(isShallowTitle('Book meeting room')).toBe(true);
    expect(isShallowTitle('Design the sync engine')).toBe(false);
    expect(isShallowTitle('')).toBe(false);

    expect(isHighLeverageTask({ status: 'todo', quadrant: 'important', priority: 3 })).toBe(true);
    expect(isHighLeverageTask({ status: 'todo', quadrant: 'urgent-important', priority: 3 })).toBe(
      true,
    );
    expect(isHighLeverageTask({ status: 'todo', quadrant: null, priority: 1 })).toBe(true);
    expect(isHighLeverageTask({ status: 'todo', quadrant: 'neither', priority: 4 })).toBe(false);
    expect(isHighLeverageTask({ status: 'done', quadrant: 'urgent-important', priority: 1 })).toBe(
      false,
    );

    expect(taskLeverage({ quadrant: 'urgent-important', priority: 1 })).toBe(1);
    expect(taskLeverage({ quadrant: 'important', priority: 2 })).toBe(0.95);
    expect(taskLeverage({ quadrant: 'urgent', priority: 3 })).toBe(0.5);
    expect(taskLeverage({ quadrant: 'neither', priority: 4 })).toBe(0.15);
    expect(taskLeverage({ quadrant: null, priority: 3 })).toBe(0.45);
    expect(taskLeverage({ quadrant: null, priority: 4 })).toBe(0.35);
  });

  it('estimates alignment from linked tasks and scheduled blocks', () => {
    const base = { startDate: '2026-12-16', endDate: '2026-12-30', linkedTaskIds: ['t1'] };
    expect(estimateGoalAlignment(base)).toBe(50);
    const strong = estimateGoalAlignment(
      base,
      [
        {
          id: 't1',
          title: 'Ship engine',
          status: 'todo',
          quadrant: 'urgent-important',
          priority: 1,
        },
      ],
      [
        { date: '2026-12-17', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { date: '2026-12-18', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { date: '2026-12-19', startMin: 540, endMin: 565, taskIds: ['t1'] },
        { date: '2027-01-05', startMin: 540, endMin: 565, taskIds: ['t1'] },
      ],
    );
    expect(strong).toBe(88);
    const shallow = estimateGoalAlignment(base, [
      { id: 't1', title: 'Clear email inbox', status: 'todo', quadrant: 'neither', priority: 4 },
    ]);
    expect(shallow).toBeLessThan(40);
    const doneFallback = estimateGoalAlignment(base, [
      { id: 't1', title: 'Ship engine', status: 'done', quadrant: 'important', priority: 2 },
    ]);
    expect(doneFallback).toBeGreaterThan(60);
  });

  it('scores priority by urgency, leverage, progress gap and validation risk', () => {
    const opts = { today: TODAY };
    const done = makeGoal({ completedAt: '2026-12-16T10:00:00.000Z' });
    expect(priorityScore(done, opts)).toBe(0);
    expect(priorityReason(done, opts)).toBe('Completed');

    const future = makeGoal({
      startDate: '2027-02-01',
      endDate: '2027-03-01',
      milestones: [],
      focusAlignment: 50,
    });
    expect(priorityScore(future, opts)).toBe(Math.round(17.5 + 3));
    expect(priorityReason(future, opts)).toBe('Due in 75 days · 50% focus alignment');

    const dueToday = makeGoal({ endDate: TODAY, milestones: [] });
    const dueSoon = makeGoal({ endDate: '2026-12-19', milestones: [] });
    const dueWeek = makeGoal({ endDate: '2026-12-23', milestones: [] });
    const dueMonth = makeGoal({ endDate: '2027-01-10', milestones: [] });
    const dueQuarter = makeGoal({ endDate: '2027-02-20', milestones: [] });
    const overdue = makeGoal({ startDate: '2026-12-01', endDate: '2026-12-10', milestones: [] });
    expect(priorityScore(dueToday, opts)).toBe(Math.round(24.5 + 24));
    expect(priorityScore(dueSoon, opts)).toBe(Math.round(24.5 + 21));
    expect(priorityScore(dueWeek, opts)).toBe(Math.round(24.5 + 17));
    expect(priorityScore(dueMonth, opts)).toBe(Math.round(24.5 + 6));
    expect(priorityScore(dueQuarter, opts)).toBe(Math.round(24.5 + 3));
    expect(priorityScore(overdue, opts)).toBe(Math.round(24.5 + 25 + 8 + 14));

    expect(priorityReason(overdue, opts)).toContain('Overdue since 2026-12-10');
    expect(priorityReason(dueToday, opts)).toContain('Due today');
    expect(priorityReason(makeGoal({ endDate: '2026-12-17', milestones: [] }), opts)).toContain(
      'Due tomorrow',
    );

    const highLeverage = [
      { id: 't1', title: 'Deep work', status: 'todo', quadrant: 'important', priority: 2 },
      { id: 't2', title: 'Another one', status: 'todo', quadrant: 'important', priority: 1 },
      { id: 't3', title: 'Third', status: 'todo', quadrant: null, priority: 3 },
    ];
    const withTasks = makeGoal({ endDate: '2026-12-30', milestones: [] });
    expect(priorityScore(withTasks, { ...opts, linkedOpenTasks: highLeverage })).toBe(
      Math.round(24.5 + 12 + 16),
    );
    expect(priorityReason(withTasks, { ...opts, linkedOpenTasks: highLeverage })).toContain(
      '2 high-leverage tasks linked',
    );
    expect(
      priorityReason(withTasks, {
        ...opts,
        linkedOpenTasks: [
          { id: 't', title: 'Normal', status: 'todo', quadrant: null, priority: 3 },
        ],
      }),
    ).toContain('1 open task linked');

    const validation = validateGoalTimeline(makeGoal(), [makeGoal()], [], TODAY);
    const warningValidation = {
      ...validation,
      hasWarnings: true,
      warnings: [
        {
          code: 'block-overlap' as const,
          severity: 'warning' as const,
          message: 'overlap',
          suggestion: 'move',
        },
      ],
    };
    const errorValidation = {
      ...validation,
      hasErrors: true,
      errors: [
        {
          code: 'invalid-range' as const,
          severity: 'error' as const,
          message: 'bad',
          suggestion: 'fix',
        },
      ],
    };
    expect(priorityScore(makeGoal(), { ...opts, validation: warningValidation })).toBe(
      Math.round(24.5 + 12 + 8),
    );
    expect(priorityScore(makeGoal(), { ...opts, validation: errorValidation })).toBe(
      Math.round(24.5 + 12 + 14),
    );
    expect(priorityReason(makeGoal(), { ...opts, validation: warningValidation })).toContain(
      'overlap warning',
    );
    const siblingWarning = {
      ...warningValidation,
      warnings: [{ ...warningValidation.warnings[0], code: 'sibling-overlap' as const }],
    };
    expect(priorityReason(makeGoal(), { ...opts, validation: siblingWarning })).toContain(
      'overlap warning',
    );
    const otherWarning = {
      ...warningValidation,
      warnings: [{ ...warningValidation.warnings[0], code: 'child-outside-parent' as const }],
    };
    expect(priorityReason(makeGoal(), { ...opts, validation: otherWarning })).toContain(
      'schedule warning',
    );
    expect(priorityReason(makeGoal(), { ...opts, validation: errorValidation })).toContain(
      'timeline conflict to resolve',
    );
    expect(priorityScore(makeGoal({ endDate: 'bad', milestones: [] }), opts)).toBe(25);
  });
});

describe('goal views, hierarchy and tree ordering', () => {
  it('builds views with linked tasks, parent names, child counts and chips', () => {
    const parent = makeGoal({
      id: 'p',
      name: 'Parent',
      startDate: '2026-12-01',
      endDate: '2027-01-31',
    });
    const child = makeGoal({
      id: 'c',
      name: 'Child',
      parentId: 'p',
      startDate: '2026-12-16',
      endDate: '2026-12-20',
      linkedTaskIds: ['t1', 'missing'],
    });
    const views = buildGoalViews(
      [parent, child],
      [],
      [{ id: 't1', title: 'Deep task', status: 'todo', quadrant: 'important', priority: 2 }],
      TODAY,
    );
    expect(views).toHaveLength(2);
    expect(views[0].childCount).toBe(1);
    expect(views[0].parentName).toBeNull();
    expect(views[1].parentName).toBe('Parent');
    expect(views[1].linkedTasks.map((task) => task.id)).toEqual(['t1']);
    expect(views[1].alignmentGrade).toBe('Steady');
    expect(views[1].validation.issues).toEqual([]);

    const orphan = makeGoal({ id: 'o', parentId: 'nope' });
    expect(buildGoalViews([orphan], [], [], TODAY)[0].parentName).toBeNull();
  });

  it('orders goals as a priority-sorted tree and keeps cycles visible', () => {
    const goals = [
      makeGoal({
        id: 'low',
        name: 'Low',
        focusAlignment: 10,
        endDate: '2027-02-01',
        milestones: [],
      }),
      makeGoal({
        id: 'high',
        name: 'High',
        focusAlignment: 95,
        endDate: '2026-12-19',
        milestones: [],
      }),
      makeGoal({
        id: 'child-b',
        name: 'Child B',
        parentId: 'high',
        startDate: '2026-12-16',
        endDate: '2026-12-19',
        focusAlignment: 20,
        milestones: [],
      }),
      makeGoal({
        id: 'child-a',
        name: 'Child A',
        parentId: 'high',
        startDate: '2026-12-16',
        endDate: '2026-12-18',
        focusAlignment: 80,
        milestones: [],
      }),
      makeGoal({ id: 'self', name: 'Self cycle', parentId: 'self' }),
      makeGoal({ id: 'cyc-a', name: 'Cycle A', parentId: 'cyc-b' }),
      makeGoal({ id: 'cyc-b', name: 'Cycle B', parentId: 'cyc-a' }),
      makeGoal({ id: 'orphan', name: 'Orphan', parentId: 'missing-parent' }),
    ];
    const views = buildGoalViews(goals, [], [], TODAY);
    const rows = orderGoalTree(views);
    expect(rows).toHaveLength(goals.length);
    expect(rows[0].view.goal.id).toBe('high');
    expect(rows[0].depth).toBe(0);
    expect(rows.slice(1, 3).map((row) => row.view.goal.id)).toEqual(['child-a', 'child-b']);
    expect(rows.slice(1, 3).every((row) => row.depth === 1)).toBe(true);
    expect(rows.some((row) => row.view.goal.id === 'self')).toBe(true);
    expect(rows.some((row) => row.view.goal.id === 'cyc-a')).toBe(true);
    expect(rows.some((row) => row.view.goal.id === 'orphan')).toBe(true);

    // A self-parented row is treated as a root; children still sort by priority.
    const single = buildGoalViews([makeGoal({ id: 'self', parentId: 'self' })], [], [], TODAY);
    expect(orderGoalTree(single)[0].depth).toBe(0);

    // Two unvisited nodes in a cycle do not duplicate or vanish.
    const cycleIds = rows.map((row) => row.view.goal.id);
    expect(new Set(cycleIds).size).toBe(goals.length);
  });

  it('finds descendants, including none for a leaf, without looping on cycles', () => {
    const goals = [
      makeGoal({ id: 'root' }),
      makeGoal({ id: 'child', parentId: 'root' }),
      makeGoal({ id: 'grandchild', parentId: 'child' }),
      makeGoal({ id: 'other' }),
      makeGoal({ id: 'cyc-a', parentId: 'cyc-b' }),
      makeGoal({ id: 'cyc-b', parentId: 'cyc-a' }),
    ];
    expect([...descendantIds(goals, 'root')].sort()).toEqual(['child', 'grandchild']);
    expect(descendantIds(goals, 'other').size).toBe(0);
    expect(descendantIds(goals, 'cyc-a').has('cyc-b')).toBe(true);
    expect(descendantIds(goals, 'cyc-a').has('cyc-a')).toBe(false);
  });

  it('shortens long ids and leaves short ids and null alone', () => {
    expect(shortGoalId(null)).toBeNull();
    expect(shortGoalId('extracted-ship')).toBe('extracted-ship');
    expect(shortGoalId('12345678-1234-1234-1234-123456789012')).toBe('12345678…9012');
  });

  it('has a legend entry for every chip colour with a readable label', () => {
    expect(GOAL_STATUS_LEGEND.map((entry) => entry.key)).toEqual([
      'on-track',
      'at-risk',
      'blocked',
      'planned',
      'completed',
    ]);
    expect(GOAL_STATUS_LEGEND.map((entry) => entry.label)).toEqual([
      'On Track',
      'At Risk / Overlap Warning',
      'Blocked / Overdue',
      'Planned',
      'Completed',
    ]);
    expect(GOAL_STATUS_LEGEND.every((entry) => entry.description.length > 0)).toBe(true);
  });
});
