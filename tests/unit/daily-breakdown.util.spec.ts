import { describe, it, expect } from 'vitest';
import {
  DailyFocusSession,
  DailyObjective,
  DailySessionStatus,
} from '../../src/app/core/models/daily-breakdown.model';
import {
  DAILY_DEFAULT_DAY_END,
  DAILY_DEFAULT_DAY_START,
  DAILY_FOCUS_INCREMENT_MINUTES,
  DAILY_MANDATORY_BREAK_MINUTES,
  DAILY_MAX_CONTINUOUS_FOCUS_MINUTES,
  DAILY_QUADRANT_ORDER,
  DAILY_STATUS_CHIPS,
  activateDailySession,
  buildDailyBreakdown,
  buildDailySessionId,
  dailyQuadrantLabel,
  dailyStatusChip,
  dailyStatusLabel,
  decomposeIntoIncrements,
  defaultDailyTaskEstimate,
  deriveDailyQuadrant,
  formatDailyClock,
  isDailySessionStatus,
  normalizeDailyStatus,
  shouldExpandDailySprint,
  validateDailyBreakdown,
  validateSessionActivation,
} from '../../src/app/core/utils/daily-breakdown.util';

const TODAY = '2026-12-16';

function makeObjective(overrides: Partial<DailyObjective> = {}): DailyObjective {
  return {
    id: 'objective-1',
    title: 'Ship the daily breakdown',
    estimatedMinutes: 50,
    priority: 2,
    deadline: null,
    source: 'task',
    ...overrides,
  };
}

function makeSession(overrides: Partial<DailyFocusSession> = {}): DailyFocusSession {
  return {
    sessionId: 's1',
    parentId: 'parent-1',
    parentTitle: 'Parent objective',
    title: 'Micro task',
    stepNumber: 1,
    stepCount: 1,
    estimatedMinutes: 25,
    actualMinutes: 0,
    status: 'TODO',
    statusLabel: '[TODO]',
    quadrant: 'important',
    priority: 2,
    source: 'manual',
    scheduledDate: TODAY,
    startMin: 540,
    endMin: 565,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    bufferStartMin: 565,
    bufferEndMin: 565,
    mandatoryBreak: false,
    dependsOn: [],
    issues: [],
    ...overrides,
  };
}

describe('daily breakdown constants, chips and formatting', () => {
  it('defines the 25-minute increment, 50-minute cap and mandatory 5-minute break', () => {
    expect(DAILY_FOCUS_INCREMENT_MINUTES).toBe(25);
    expect(DAILY_MAX_CONTINUOUS_FOCUS_MINUTES).toBe(50);
    expect(DAILY_MANDATORY_BREAK_MINUTES).toBe(5);
    expect(DAILY_DEFAULT_DAY_START).toBe(540);
    expect(DAILY_DEFAULT_DAY_END).toBe(1080);
    expect(DAILY_QUADRANT_ORDER).toEqual(['urgent-important', 'important', 'urgent', 'neither']);
  });

  it('exposes exact bracketed status chips with colour and text', () => {
    expect(DAILY_STATUS_CHIPS.map((chip) => chip.label)).toEqual([
      '[TODO]',
      '[IN_PROGRESS]',
      '[COMPLETED]',
    ]);
    expect(DAILY_STATUS_CHIPS.map((chip) => chip.color)).toEqual(['gray', 'blue', 'green']);
    expect(DAILY_STATUS_CHIPS.every((chip) => chip.description.length > 5)).toBe(true);

    expect(dailyStatusLabel('TODO')).toBe('[TODO]');
    expect(dailyStatusLabel('IN_PROGRESS')).toBe('[IN_PROGRESS]');
    expect(dailyStatusLabel('COMPLETED')).toBe('[COMPLETED]');
    expect(dailyStatusLabel('bogus' as DailySessionStatus)).toBe('[TODO]');

    expect(dailyStatusChip('IN_PROGRESS')).toMatchObject({
      key: 'IN_PROGRESS',
      label: '[IN_PROGRESS]',
      color: 'blue',
    });
    expect(dailyStatusChip('unknown' as DailySessionStatus)).toMatchObject({
      key: 'TODO',
      label: '[TODO]',
      color: 'gray',
    });

    expect(isDailySessionStatus('TODO')).toBe(true);
    expect(isDailySessionStatus('COMPLETED')).toBe(true);
    expect(isDailySessionStatus('done')).toBe(false);
    expect(isDailySessionStatus(null)).toBe(false);
    expect(normalizeDailyStatus('COMPLETED')).toBe('COMPLETED');
    expect(normalizeDailyStatus('nope')).toBe('TODO');
    expect(normalizeDailyStatus('nope', 'IN_PROGRESS')).toBe('IN_PROGRESS');
  });

  it('formats explicit clock markers and priority-matrix labels', () => {
    expect(formatDailyClock(540)).toBe('09:00');
    expect(formatDailyClock(0)).toBe('00:00');
    expect(formatDailyClock(1445)).toBe('24:05');
    expect(formatDailyClock(-10)).toBe('00:00');
    expect(formatDailyClock(Number.NaN)).toBe('00:00');
    expect(dailyQuadrantLabel('urgent-important')).toBe('Q1 · Do First');
    expect(dailyQuadrantLabel('important')).toBe('Q2 · Schedule');
    expect(dailyQuadrantLabel('urgent')).toBe('Q3 · Delegate');
    expect(dailyQuadrantLabel('neither')).toBe('Q4 · Eliminate');
  });
});

describe('priority matrix formulation and dynamic 25-minute decomposition', () => {
  it('derives Eisenhower quadrants from explicit input, priority and urgency', () => {
    expect(deriveDailyQuadrant({ quadrant: 'neither', priority: 1, deadline: TODAY }, TODAY)).toBe(
      'neither',
    );
    expect(deriveDailyQuadrant({ priority: 1, deadline: TODAY }, TODAY)).toBe('urgent-important');
    expect(deriveDailyQuadrant({ priority: 2, deadline: '2026-12-17' }, TODAY)).toBe(
      'urgent-important',
    );
    expect(deriveDailyQuadrant({ priority: 1, deadline: '2026-12-15' }, TODAY)).toBe(
      'urgent-important',
    );
    expect(deriveDailyQuadrant({ priority: 2, deadline: null }, TODAY)).toBe('important');
    expect(deriveDailyQuadrant({ priority: 3, deadline: TODAY }, TODAY)).toBe('urgent');
    expect(deriveDailyQuadrant({ priority: 4, deadline: '2026-12-20' }, TODAY)).toBe('neither');
    expect(deriveDailyQuadrant({ priority: 3, deadline: 'not-a-day' }, TODAY)).toBe('neither');
    expect(deriveDailyQuadrant({ priority: Number.NaN, deadline: null }, 'bad-today')).toBe(
      'neither',
    );
    // Unknown quadrants fall through to the derived classification.
    expect(
      deriveDailyQuadrant({ quadrant: 'later' as never, priority: 5, deadline: TODAY }, TODAY),
    ).toBe('urgent');
  });

  it('uses deeper default estimates for high-leverage quadrants', () => {
    expect(defaultDailyTaskEstimate('urgent-important')).toBe(50);
    expect(defaultDailyTaskEstimate('important')).toBe(50);
    expect(defaultDailyTaskEstimate('urgent')).toBe(25);
    expect(defaultDailyTaskEstimate('neither')).toBe(25);
  });

  it('splits macro estimates into chunks no longer than 25 minutes', () => {
    expect(decomposeIntoIncrements(60)).toEqual([25, 25, 10]);
    expect(decomposeIntoIncrements(50)).toEqual([25, 25]);
    expect(decomposeIntoIncrements(25)).toEqual([25]);
    expect(decomposeIntoIncrements(10)).toEqual([10]);
    expect(decomposeIntoIncrements(30.4)).toEqual([25, 5]);
    expect(decomposeIntoIncrements(undefined)).toEqual([25]);
    expect(decomposeIntoIncrements(0)).toEqual([25]);
    expect(decomposeIntoIncrements(-40)).toEqual([25]);
    expect(decomposeIntoIncrements(Number.NaN)).toEqual([25]);
    expect(decomposeIntoIncrements(60, 10)).toEqual([10, 10, 10, 10, 10, 10]);
    expect(decomposeIntoIncrements(60, 90)).toEqual([25, 25, 10]);
    expect(decomposeIntoIncrements(12, 0)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(buildDailySessionId('task-1', 2)).toBe('daily:task-1:step:2');
  });
});

describe('buildDailyBreakdown rhythm, estimates, buffers and breaks', () => {
  it('orders by the priority matrix and lays out 25-minute steps with a mandatory break after 50 minutes', () => {
    const objectives: DailyObjective[] = [
      makeObjective({
        id: 'write',
        title: 'Write launch report',
        estimatedMinutes: 60,
        quadrant: 'important',
        priority: 2,
      }),
      makeObjective({
        id: 'outage',
        title: 'Fix outage',
        estimatedMinutes: 50,
        quadrant: 'urgent-important',
        priority: 1,
      }),
    ];
    const result = buildDailyBreakdown(objectives, { date: TODAY, dayStartMin: 540 });

    expect(result.date).toBe(TODAY);
    expect(result.incrementMinutes).toBe(25);
    expect(result.maxContinuousMinutes).toBe(50);
    expect(result.mandatoryBreakMinutes).toBe(5);
    expect(result.sprints.map((sprint) => sprint.parentId)).toEqual(['outage', 'write']);
    expect(result.sessions.map((session) => session.sessionId)).toEqual([
      'daily:outage:step:1',
      'daily:outage:step:2',
      'daily:write:step:1',
      'daily:write:step:2',
      'daily:write:step:3',
    ]);
    expect(result.sessions.map((session) => session.estimatedMinutes)).toEqual([
      25, 25, 25, 25, 10,
    ]);

    // Explicit start/end and buffer markers: 50 minutes of focus → 5-minute break.
    expect(
      result.sessions.map((session) => [
        session.startMin,
        session.endMin,
        session.bufferAfterMin,
        session.bufferEndMin,
        session.mandatoryBreak,
      ]),
    ).toEqual([
      [540, 565, 0, 565, false],
      [565, 590, 5, 595, true],
      [595, 620, 0, 620, false],
      [620, 645, 5, 650, true],
      [650, 660, 0, 660, false],
    ]);
    expect(result.sessions.map((session) => session.bufferBeforeMin)).toEqual([0, 0, 0, 0, 0]);
    expect(result.sessions.map((session) => session.bufferStartMin)).toEqual([
      565, 590, 620, 645, 660,
    ]);
    expect(result.bufferMinutes).toBe(10);
    expect(result.mandatoryBreaks).toBe(2);

    // Parent-child linking and per-step dependencies.
    const outage1 = result.sessions[0];
    const outage2 = result.sessions[1];
    const write1 = result.sessions[2];
    expect(outage1.sessionId).toBe('daily:outage:step:1');
    expect(outage1.parentId).toBe('outage');
    expect(outage1.parentTitle).toBe('Fix outage');
    expect(outage1.title).toBe('Fix outage — step 1/2');
    expect(outage1.stepNumber).toBe(1);
    expect(outage1.stepCount).toBe(2);
    expect(outage1.dependsOn).toEqual([]);
    expect(outage2.dependsOn).toEqual(['daily:outage:step:1']);
    expect(write1.title).toBe('Write launch report — step 1/3');
    expect(result.sessions[4].title).toBe('Write launch report — step 3/3');
    expect(write1.dependsOn).toEqual([]);

    // Matrix formulation keeps all four quadrants and rolls up estimates.
    expect(result.matrix.map((group) => group.quadrant)).toEqual(DAILY_QUADRANT_ORDER);
    expect(result.matrix[0]).toMatchObject({
      label: 'Q1 · Do First',
      description: 'Urgent & Important',
      order: 1,
      totalCount: 2,
      completedCount: 0,
      estimatedMinutes: 50,
      actualMinutes: 0,
    });
    expect(result.matrix[1]).toMatchObject({
      label: 'Q2 · Schedule',
      totalCount: 3,
      estimatedMinutes: 60,
    });
    expect(result.matrix[2]).toMatchObject({ totalCount: 0, estimatedMinutes: 0 });
    expect(result.matrix[3]).toMatchObject({ totalCount: 0, estimatedMinutes: 0 });

    expect(result.estimatedMinutes).toBe(110);
    expect(result.totalCount).toBe(5);
    expect(result.doneCount).toBe(0);
    expect(result.progressPercent).toBe(0);
    expect(result.activeSessionId).toBeNull();
    expect(result.sprints[0]).toMatchObject({
      parentId: 'outage',
      title: 'Fix outage',
      quadrant: 'urgent-important',
      priority: 1,
      source: 'task',
      status: 'TODO',
      statusLabel: '[TODO]',
      completed: false,
      doneCount: 0,
      totalCount: 2,
      estimatedMinutes: 50,
      actualMinutes: 0,
      bufferMinutes: 5,
      startMin: 540,
      endMin: 595,
    });
    expect(result.sprints[0].statusCounts).toEqual({ TODO: 2, IN_PROGRESS: 0, COMPLETED: 0 });
    expect(result.validation.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.sessions.every((session) => session.issues.length === 0)).toBe(true);
  });

  it('hydrates persisted statuses and actual minutes and rolls up sprint/matrix progress', () => {
    const objectives = [
      makeObjective({
        id: 'first',
        title: 'First',
        estimatedMinutes: 50,
        priority: 1,
        quadrant: 'urgent-important',
      }),
      makeObjective({
        id: 'second',
        title: 'Second',
        estimatedMinutes: 25,
        priority: 3,
        quadrant: 'urgent',
      }),
    ];
    const partial = buildDailyBreakdown(objectives, {
      date: TODAY,
      statusById: {
        'daily:first:step:1': 'COMPLETED',
        'daily:first:step:2': 'IN_PROGRESS',
        'daily:second:step:1': 'COMPLETED',
      },
      actualMinutesById: {
        'daily:first:step:1': 22.4,
        'daily:first:step:2': 15,
      },
    });
    expect(partial.sessions.map((session) => session.status)).toEqual([
      'COMPLETED',
      'IN_PROGRESS',
      'COMPLETED',
    ]);
    expect(partial.sessions.map((session) => session.statusLabel)).toEqual([
      '[COMPLETED]',
      '[IN_PROGRESS]',
      '[COMPLETED]',
    ]);
    // A completed session with no logged actual defaults to its estimate.
    expect(partial.sessions.map((session) => session.actualMinutes)).toEqual([22, 15, 25]);
    expect(partial.activeSessionId).toBe('daily:first:step:2');
    expect(partial.sprints[0]).toMatchObject({
      status: 'IN_PROGRESS',
      statusLabel: '[IN_PROGRESS]',
      completed: false,
      doneCount: 1,
      totalCount: 2,
      estimatedMinutes: 50,
      actualMinutes: 37,
    });
    expect(partial.sprints[0].statusCounts).toEqual({ TODO: 0, IN_PROGRESS: 1, COMPLETED: 1 });
    expect(partial.sprints[1]).toMatchObject({
      status: 'COMPLETED',
      statusLabel: '[COMPLETED]',
      completed: true,
      doneCount: 1,
      totalCount: 1,
      actualMinutes: 25,
    });
    expect(partial.matrix[0]).toMatchObject({ completedCount: 1, totalCount: 2 });
    expect(partial.matrix[2]).toMatchObject({ completedCount: 1, totalCount: 1 });
    expect(partial.doneCount).toBe(2);
    expect(partial.progressPercent).toBe(67);
    expect(partial.actualMinutes).toBe(62);

    const complete = buildDailyBreakdown(objectives, {
      date: TODAY,
      statusById: {
        'daily:first:step:1': 'COMPLETED',
        'daily:first:step:2': 'COMPLETED',
        'daily:second:step:1': 'COMPLETED',
      },
      actualMinutesById: {
        'daily:first:step:1': 20,
        'daily:first:step:2': 0,
        'daily:second:step:1': 18,
      },
    });
    expect(complete.doneCount).toBe(3);
    expect(complete.progressPercent).toBe(100);
    expect(complete.activeSessionId).toBeNull();
    expect(complete.sprints.every((sprint) => sprint.completed)).toBe(true);
    expect(complete.matrix[0].completedCount).toBe(2);
    expect(complete.matrix[2].completedCount).toBe(1);

    const empty = buildDailyBreakdown([], { date: TODAY });
    expect(empty.sprints).toEqual([]);
    expect(empty.totalCount).toBe(0);
    expect(empty.progressPercent).toBe(0);
    expect(empty.estimatedMinutes).toBe(0);
    expect(empty.matrix.every((group) => group.totalCount === 0)).toBe(true);
  });

  it('filters completed, duplicate and malformed objectives and normalises defaults', () => {
    const result = buildDailyBreakdown(
      [
        null as never,
        { id: '', title: 'Missing id' },
        makeObjective({ id: 'done', title: 'Already done', done: true }),
        makeObjective({
          id: 'keep',
          title: '  ',
          estimatedMinutes: Number.NaN,
          priority: Number.NaN,
          quadrant: 'important',
          deadline: 'not-a-day',
          source: undefined,
        }),
        makeObjective({ id: 'keep', title: 'Duplicate id', estimatedMinutes: 25 }),
        makeObjective({
          id: 'tie',
          title: 'Tie breaker',
          estimatedMinutes: 10,
          priority: 3,
          deadline: TODAY,
        }),
      ],
      { date: 'bad-date', dayStartMin: -100, dayEndMin: 100, incrementMinutes: 0 },
    );
    // Invalid options normalise deterministically: today, 00:00 start, 01:40 end
    // and 1-minute increments (clamped from 0).
    expect(result.date).not.toBe('bad-date');
    expect(result.dayStartMin).toBe(0);
    expect(result.dayEndMin).toBe(100);
    expect(result.incrementMinutes).toBe(1);
    expect(result.sprints.map((sprint) => sprint.parentId)).toEqual(['keep', 'tie']);
    expect(result.sprints[0].title).toBe('Untitled objective');
    expect(result.sprints[0].source).toBe('manual');
    expect(result.sprints[0].sessions).toHaveLength(25);
    expect(result.sprints[0].sessions.every((session) => session.estimatedMinutes === 1)).toBe(
      true,
    );
    expect(result.validation.valid).toBe(true);

    // A crowded day that runs past the planner window warns in amber rather than blocking.
    const crowded = buildDailyBreakdown(
      [
        makeObjective({ id: 'one', estimatedMinutes: 50, priority: 1 }),
        makeObjective({ id: 'two', estimatedMinutes: 50, priority: 2 }),
        makeObjective({ id: 'three', estimatedMinutes: 50, priority: 3 }),
      ],
      { date: TODAY, dayStartMin: 1020, dayEndMin: 1080 },
    );
    expect(crowded.validation.errors).toEqual([]);
    expect(crowded.validation.warnings.length).toBeGreaterThan(0);
    expect(crowded.validation.warnings.every((issue) => issue.code === 'outside-day-window')).toBe(
      true,
    );
    expect(crowded.validation.warnings.every((issue) => issue.severity === 'warning')).toBe(true);
  });

  it('applies custom day windows, regular buffers and max-continuous settings', () => {
    const objectives = [
      makeObjective({ id: 'a', title: 'Alpha', estimatedMinutes: 50, priority: 1 }),
    ];

    const withRegularBuffer = buildDailyBreakdown(objectives, {
      date: TODAY,
      dayStartMin: 600,
      dayEndMin: 720,
      bufferMinutes: 5,
    });
    // A regular 5-minute buffer already resets continuous focus, so no extra
    // mandatory break is needed and every step carries the regular buffer.
    expect(
      withRegularBuffer.sessions.map((session) => [
        session.startMin,
        session.endMin,
        session.bufferAfterMin,
        session.mandatoryBreak,
      ]),
    ).toEqual([
      [600, 625, 5, false],
      [630, 655, 5, false],
    ]);
    expect(withRegularBuffer.bufferMinutes).toBe(10);
    expect(withRegularBuffer.mandatoryBreaks).toBe(0);
    expect(withRegularBuffer.validation.valid).toBe(true);

    const shortBuffer = buildDailyBreakdown(objectives, {
      date: TODAY,
      bufferMinutes: 3,
    });
    // 3 minutes is too short to reset the run: step 2 hits 50 → 5-minute mandatory break.
    expect(
      shortBuffer.sessions.map((session) => [
        session.startMin,
        session.endMin,
        session.bufferAfterMin,
        session.mandatoryBreak,
      ]),
    ).toEqual([
      [540, 565, 3, false],
      [568, 593, 5, true],
    ]);
    expect(shortBuffer.bufferMinutes).toBe(8);

    const tightCap = buildDailyBreakdown(objectives, {
      date: TODAY,
      maxContinuousMinutes: 30,
    });
    expect(
      tightCap.sessions.map((session) => [
        session.startMin,
        session.endMin,
        session.bufferAfterMin,
        session.mandatoryBreak,
      ]),
    ).toEqual([
      [540, 565, 5, true],
      [570, 595, 0, false],
    ]);
    expect(tightCap.validation.valid).toBe(true);

    const singleCap = buildDailyBreakdown(objectives, {
      date: TODAY,
      maxContinuousMinutes: 20,
    });
    expect(singleCap.sessions.map((session) => session.mandatoryBreak)).toEqual([true, true]);
    expect(singleCap.sessions.map((session) => session.bufferAfterMin)).toEqual([5, 5]);

    const badNumbers = buildDailyBreakdown(objectives, {
      date: TODAY,
      bufferMinutes: Number.NaN,
      maxContinuousMinutes: Number.NaN,
      mandatoryBreakMinutes: Number.NaN,
    });
    expect(badNumbers.bufferMinutes).toBe(5);
    expect(badNumbers.maxContinuousMinutes).toBe(50);
    expect(badNumbers.mandatoryBreakMinutes).toBe(5);
  });

  it('honours macro dependencies and external completed ids', () => {
    const objectives = [
      makeObjective({
        id: 'later',
        title: 'Later objective',
        estimatedMinutes: 25,
        priority: 4,
        dependsOn: ['external-ready', 'external-ready', '', 'first'],
      }),
      makeObjective({ id: 'first', title: 'First objective', estimatedMinutes: 25, priority: 1 }),
    ];
    const rested = buildDailyBreakdown(objectives, {
      date: TODAY,
      knownDependencyIds: ['external-ready'],
    });
    const later = rested.sprints.find((sprint) => sprint.parentId === 'later')!;
    expect(later.sessions[0].dependsOn).toEqual(['external-ready', 'first']);
    // At rest, existing dependency ids are valid even before the work is done.
    expect(later.issues).toEqual([]);
    expect(rested.validation.valid).toBe(true);

    // Activation requires both dependencies to be completed.
    const blockedActivation = validateSessionActivation(rested.sessions, 'daily:later:step:1', {
      knownDependencyIds: ['external-ready'],
      completedDependencyIds: [],
    });
    expect(blockedActivation.allowed).toBe(false);
    expect(blockedActivation.issues.map((issue) => issue.code)).toEqual([
      'dependency-incomplete',
      'dependency-incomplete',
    ]);

    const externalDoneOnly = validateSessionActivation(rested.sessions, 'daily:later:step:1', {
      knownDependencyIds: ['external-ready'],
      completedDependencyIds: ['external-ready'],
    });
    expect(externalDoneOnly.allowed).toBe(false);
    expect(externalDoneOnly.issues.map((issue) => issue.code)).toEqual(['dependency-incomplete']);

    const unlocked = buildDailyBreakdown(objectives, {
      date: TODAY,
      knownDependencyIds: ['external-ready'],
      completedDependencyIds: ['external-ready'],
      statusById: { 'daily:first:step:1': 'COMPLETED' },
    });
    // Completing every step of the `first` parent satisfies a dependency on that parent id.
    expect(unlocked.sprints.find((sprint) => sprint.parentId === 'later')!.issues).toEqual([]);
    expect(unlocked.validation.valid).toBe(true);
    expect(
      validateSessionActivation(unlocked.sessions, 'daily:later:step:1', {
        knownDependencyIds: ['external-ready'],
        completedDependencyIds: ['external-ready'],
      }).allowed,
    ).toBe(true);
  });
});

describe('validateDailyBreakdown auto-validation rules', () => {
  it('blocks invalid durations, overlong micro-tasks and malformed session windows', () => {
    const invalidDuration = makeSession({ sessionId: 'bad-duration', estimatedMinutes: 0 });
    const tooLong = makeSession({
      sessionId: 'too-long',
      startMin: 600,
      endMin: 635,
      bufferStartMin: 635,
      bufferEndMin: 635,
      estimatedMinutes: 35,
    });
    const reversed = makeSession({
      sessionId: 'reversed',
      startMin: 700,
      endMin: 690,
    });
    const badDate = makeSession({
      sessionId: 'bad-date',
      scheduledDate: 'not-a-day',
      startMin: 720,
      endMin: 740,
    });
    const result = validateDailyBreakdown([invalidDuration, tooLong, reversed, badDate], {
      parentIds: ['parent-1'],
    });
    const bySession = (id: string) =>
      result.issues.filter((issue) => issue.sessionId === id).map((issue) => issue.code);
    expect(bySession('bad-duration')).toEqual(['invalid-duration']);
    expect(bySession('too-long')).toContain('micro-task-too-long');
    expect(bySession('reversed')).toContain('invalid-session-window');
    expect(bySession('bad-date')).toContain('invalid-session-window');
    expect(result.hasErrors).toBe(true);

    // A window longer than 25 minutes is flagged even when the estimate is small.
    const stretched = makeSession({
      sessionId: 'stretched',
      startMin: 540,
      endMin: 570,
      estimatedMinutes: 20,
    });
    const stretchedResult = validateDailyBreakdown([stretched], { parentIds: ['parent-1'] });
    expect(stretchedResult.errors.map((issue) => issue.code)).toContain('micro-task-too-long');
  });

  it('warns when a session sits outside the planner day window', () => {
    const early = makeSession({ sessionId: 'early', startMin: 480, endMin: 505 });
    const result = validateDailyBreakdown([early], {
      parentIds: ['parent-1'],
      dayStartMin: 540,
      dayEndMin: 1080,
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      code: 'outside-day-window',
      severity: 'warning',
      sessionId: 'early',
    });
    expect(result.valid).toBe(true);
    expect(result.hasWarnings).toBe(true);

    const late = makeSession({
      sessionId: 'late',
      startMin: 1070,
      endMin: 1095,
      bufferStartMin: 1095,
      bufferEndMin: 1095,
    });
    const lateResult = validateDailyBreakdown([late], {
      parentIds: ['parent-1'],
      dayStartMin: 540,
      dayEndMin: 1080,
    });
    expect(lateResult.warnings[0].message).toContain('outside the planner day window');
  });

  it('blocks overlapping sessions and sessions that start inside a reserved buffer', () => {
    const first = makeSession({
      sessionId: 'first',
      startMin: 540,
      endMin: 565,
      bufferStartMin: 565,
      bufferAfterMin: 5,
      bufferEndMin: 570,
    });
    const overlapping = makeSession({
      sessionId: 'overlap',
      startMin: 560,
      endMin: 585,
      bufferStartMin: 585,
      bufferEndMin: 585,
    });
    const bufferClash = makeSession({
      sessionId: 'buffer-clash',
      startMin: 567,
      endMin: 590,
      bufferStartMin: 590,
      bufferEndMin: 590,
    });
    const result = validateDailyBreakdown([first, overlapping], { parentIds: ['parent-1'] });
    expect(result.errors.some((issue) => issue.code === 'session-overlap')).toBe(true);
    expect(result.errors.find((issue) => issue.code === 'session-overlap')).toMatchObject({
      sessionId: 'overlap',
      relatedSessionId: 'first',
    });

    const clashResult = validateDailyBreakdown([first, bufferClash], { parentIds: ['parent-1'] });
    expect(clashResult.errors.map((issue) => issue.code)).toContain('buffer-overlap');
    expect(clashResult.errors.find((issue) => issue.code === 'buffer-overlap')).toMatchObject({
      sessionId: 'buffer-clash',
      relatedSessionId: 'first',
    });
  });

  it('enforces the mandatory 5-minute break once continuous focus would exceed 50 minutes', () => {
    const a = makeSession({ sessionId: 'a', startMin: 540, endMin: 565, bufferEndMin: 565 });
    const b = makeSession({ sessionId: 'b', startMin: 565, endMin: 590, bufferEndMin: 590 });
    const c = makeSession({ sessionId: 'c', startMin: 590, endMin: 615, bufferEndMin: 615 });

    const withoutBreak = validateDailyBreakdown([a, b, c], { parentIds: ['parent-1'] });
    expect(withoutBreak.errors.map((issue) => issue.code)).toContain('missing-break');
    expect(withoutBreak.errors.find((issue) => issue.code === 'missing-break')).toMatchObject({
      sessionId: 'c',
      severity: 'error',
    });
    expect(withoutBreak.errors.find((issue) => issue.code === 'missing-break')?.message).toContain(
      '75 minutes',
    );

    // 50 minutes exactly is allowed; the next step needs a 5-minute break first.
    const cAfterBreak = makeSession({
      sessionId: 'c',
      startMin: 595,
      endMin: 620,
      bufferEndMin: 620,
    });
    const withBreak = validateDailyBreakdown([a, b, cAfterBreak], { parentIds: ['parent-1'] });
    expect(withBreak.valid).toBe(true);

    // A single 55-minute task violates both the increment cap and the break cap.
    const monolith = makeSession({
      sessionId: 'monolith',
      startMin: 540,
      endMin: 595,
      bufferStartMin: 595,
      bufferEndMin: 595,
      estimatedMinutes: 55,
    });
    const monolithResult = validateDailyBreakdown([monolith], { parentIds: ['parent-1'] });
    expect(monolithResult.errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['micro-task-too-long', 'missing-break']),
    );
    expect(
      monolithResult.errors.find((issue) => issue.code === 'missing-break')?.message,
    ).toContain('55 minutes');

    // 20 + 25 = 45 minutes; a 10-minute step would reach 55 and needs the break first.
    const x = makeSession({ sessionId: 'x', startMin: 540, endMin: 560, bufferEndMin: 560 });
    const y = makeSession({ sessionId: 'y', startMin: 560, endMin: 585, bufferEndMin: 585 });
    const z = makeSession({ sessionId: 'z', startMin: 585, endMin: 595, bufferEndMin: 595 });
    const mixed = validateDailyBreakdown([x, y, z], { parentIds: ['parent-1'] });
    expect(mixed.errors.find((issue) => issue.code === 'missing-break')?.message).toContain(
      '55 minutes',
    );

    // Sessions on another day restart the continuous-focus run.
    const nextDay = makeSession({
      sessionId: 'next-day',
      scheduledDate: '2026-12-17',
      startMin: 540,
      endMin: 565,
      bufferEndMin: 565,
    });
    const crossDay = validateDailyBreakdown([a, b, nextDay], { parentIds: ['parent-1'] });
    expect(crossDay.valid).toBe(true);
  });

  it('verifies parent-child links and dependency IDs', () => {
    const orphan = makeSession({ sessionId: 'orphan', parentId: '' });
    const ghostParent = makeSession({ sessionId: 'ghost-parent', parentId: 'missing-parent' });
    const selfParent = makeSession({ sessionId: 'self-parent', parentId: 'self-parent' });
    const result = validateDailyBreakdown([orphan, ghostParent, selfParent], {
      parentIds: ['parent-1'],
    });
    expect(result.errors.filter((issue) => issue.code === 'parent-missing')).toHaveLength(3);
    expect(result.errors.find((issue) => issue.sessionId === 'orphan')?.message).toContain(
      'no Parent ID',
    );
    expect(result.errors.find((issue) => issue.sessionId === 'ghost-parent')?.message).toContain(
      'Parent missing-parent',
    );

    // Without explicit parent ids, blank/self parents still fail while a normal link passes.
    expect(validateDailyBreakdown([makeSession()]).valid).toBe(true);
    expect(validateDailyBreakdown([orphan]).errors[0].code).toBe('parent-missing');
    expect(validateDailyBreakdown([selfParent]).errors[0].code).toBe('parent-missing');
  });

  it('blocks missing, self-referencing and unfinished dependencies until they are completed', () => {
    const missing = makeSession({ sessionId: 'missing-dep', dependsOn: ['nowhere'] });
    const missingResult = validateDailyBreakdown([missing], {
      parentIds: ['parent-1'],
      knownDependencyIds: ['other-parent'],
    });
    expect(missingResult.errors[0]).toMatchObject({
      code: 'dependency-missing',
      sessionId: 'missing-dep',
      relatedId: 'nowhere',
    });

    const self = makeSession({ sessionId: 'self', dependsOn: ['self'] });
    const selfResult = validateDailyBreakdown([self], { parentIds: ['parent-1'] });
    expect(selfResult.errors[0]).toMatchObject({
      code: 'dependency-cycle',
      relatedId: 'self',
    });

    const predecessor = makeSession({
      sessionId: 'predecessor',
      parentId: 'parent-1',
      startMin: 540,
      endMin: 565,
      bufferEndMin: 565,
    });
    const dependant = makeSession({
      sessionId: 'dependant',
      parentId: 'parent-1',
      startMin: 565,
      endMin: 590,
      bufferEndMin: 590,
      dependsOn: ['predecessor'],
    });
    // At rest the plan checks that dependency ids exist, not that work is finished.
    const resting = validateDailyBreakdown([predecessor, dependant], {
      parentIds: ['parent-1'],
    });
    expect(resting.valid).toBe(true);

    const blocked = validateDailyBreakdown([predecessor, dependant], {
      parentIds: ['parent-1'],
      requireCompletedDependencies: true,
    });
    expect(blocked.errors).toHaveLength(1);
    expect(blocked.errors[0]).toMatchObject({
      code: 'dependency-incomplete',
      sessionId: 'dependant',
      relatedSessionId: 'predecessor',
    });
    expect(blocked.errors[0].message).toContain('“Micro task”');

    const donePredecessor = { ...predecessor, status: 'COMPLETED' as const };
    const unlocked = validateDailyBreakdown([donePredecessor, dependant], {
      parentIds: ['parent-1'],
      requireCompletedDependencies: true,
    });
    expect(unlocked.valid).toBe(true);

    // External dependency ids pass only when listed as known and completed.
    const external = makeSession({
      sessionId: 'external-dep',
      dependsOn: ['plan:item:1'],
    });
    const knownOnly = validateDailyBreakdown([external], {
      parentIds: ['parent-1'],
      knownDependencyIds: ['plan:item:1'],
      requireCompletedDependencies: true,
    });
    expect(knownOnly.errors[0].code).toBe('dependency-incomplete');
    expect(knownOnly.errors[0].message).toContain('plan:item:1');
    const completedExternal = validateDailyBreakdown([external], {
      parentIds: ['parent-1'],
      knownDependencyIds: ['plan:item:1'],
      completedDependencyIds: ['plan:item:1'],
      requireCompletedDependencies: true,
    });
    expect(completedExternal.valid).toBe(true);
    const completedOnly = validateDailyBreakdown([external], {
      parentIds: ['parent-1'],
      completedDependencyIds: ['plan:item:1'],
      requireCompletedDependencies: true,
    });
    expect(completedOnly.valid).toBe(true);
  });

  it('falls back safely for malformed validation options and ignores missing input', () => {
    const session = makeSession({ sessionId: 'a', parentId: 'p' });
    const result = validateDailyBreakdown(undefined as never, {
      incrementMinutes: Number.NaN,
      maxContinuousMinutes: 0,
      mandatoryBreakMinutes: -3,
      dayStartMin: Number.NaN,
      dayEndMin: Number.POSITIVE_INFINITY,
    });
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);

    const withNumbers = validateDailyBreakdown([session], {
      incrementMinutes: 90,
      maxContinuousMinutes: 0,
      mandatoryBreakMinutes: Number.NaN,
      dayStartMin: 600,
      dayEndMin: 500,
      parentIds: ['p', 'p', ''],
      knownDependencyIds: ['p'],
    });
    // increment clamps to 25; maxContinuous 0 clamps to 1 (so a 25-minute session
    // needs a break); mandatory break NaN falls back to 5.
    expect(withNumbers.errors.map((issue) => issue.code)).toContain('missing-break');
    expect(withNumbers.warnings.map((issue) => issue.code)).toContain('outside-day-window');
  });
});

describe('validateSessionActivation and progressive disclosure rules', () => {
  it('allows activation only when the parent exists and every dependency id is [COMPLETED]', () => {
    const objectives = [
      makeObjective({ id: 'first', title: 'First objective', estimatedMinutes: 50, priority: 1 }),
      makeObjective({
        id: 'second',
        title: 'Second objective',
        estimatedMinutes: 25,
        priority: 2,
        dependsOn: ['first'],
      }),
    ];
    const initial = buildDailyBreakdown(objectives, { date: TODAY, dayStartMin: 540 });
    const firstId = 'daily:first:step:1';
    const firstSecondId = 'daily:first:step:2';
    const secondId = 'daily:second:step:1';

    // First step has no dependencies → allowed; original array is untouched.
    const started = activateDailySession(initial.sessions, firstId);
    expect(started.allowed).toBe(true);
    expect(started.session).toMatchObject({
      sessionId: firstId,
      status: 'IN_PROGRESS',
      statusLabel: '[IN_PROGRESS]',
    });
    expect(started.sessions.find((session) => session.sessionId === firstId)?.status).toBe(
      'IN_PROGRESS',
    );
    expect(initial.sessions.find((session) => session.sessionId === firstId)?.status).toBe('TODO');

    // Step 2 waits on step 1.
    const blockedStep = validateSessionActivation(initial.sessions, firstSecondId);
    expect(blockedStep.allowed).toBe(false);
    expect(blockedStep.issues.map((issue) => issue.code)).toEqual(['dependency-incomplete']);
    expect(blockedStep.issues[0].suggestion).toContain('Finish');

    // The macro objective `second` waits on parent objective `first`.
    const blockedMacro = validateSessionActivation(initial.sessions, secondId);
    expect(blockedMacro.allowed).toBe(false);
    expect(blockedMacro.issues[0].code).toBe('dependency-incomplete');

    // Complete every step of `first`; both the next objective and a fresh second
    // objective's parent dependency are now satisfied.
    const completedFirst = initial.sessions.map((session) =>
      session.parentId === 'first'
        ? { ...session, status: 'COMPLETED' as const, statusLabel: '[COMPLETED]' }
        : session,
    );
    const allowedMacro = validateSessionActivation(completedFirst, secondId);
    expect(allowedMacro.allowed).toBe(true);
    expect(allowedMacro.session?.status).toBe('IN_PROGRESS');

    // Already in-progress sessions stay idempotently allowed.
    expect(validateSessionActivation(started.sessions, firstId).allowed).toBe(true);

    // Completed sessions must be reopened before activation.
    const completed = validateSessionActivation(completedFirst, firstId);
    expect(completed.allowed).toBe(false);
    expect(completed.issues.map((issue) => issue.code)).toEqual(['session-completed']);
    expect(completed.sessions.find((session) => session.sessionId === firstId)?.status).toBe(
      'COMPLETED',
    );
  });

  it('blocks activation for missing parents, missing dependencies and unknown session ids', () => {
    const missingParent = makeSession({ sessionId: 'missing-parent', parentId: 'ghost' });
    const missingParentResult = validateSessionActivation([missingParent], 'missing-parent', {
      parentIds: ['real-parent'],
    });
    expect(missingParentResult.allowed).toBe(false);
    expect(missingParentResult.issues[0].code).toBe('parent-missing');

    const missingDependency = makeSession({
      sessionId: 'missing-dep',
      parentId: 'real-parent',
      dependsOn: ['ghost-dep'],
    });
    const missingDepResult = validateSessionActivation([missingDependency], 'missing-dep', {
      parentIds: ['real-parent'],
    });
    expect(missingDepResult.allowed).toBe(false);
    expect(missingDepResult.issues[0].code).toBe('dependency-missing');

    const selfDependency = makeSession({
      sessionId: 'self-dep',
      parentId: 'real-parent',
      dependsOn: ['self-dep'],
    });
    const selfResult = validateSessionActivation([selfDependency], 'self-dep', {
      parentIds: ['real-parent'],
    });
    expect(selfResult.allowed).toBe(false);
    expect(selfResult.issues[0].code).toBe('dependency-cycle');

    const unknown = validateSessionActivation([makeSession()], 'nope', {
      parentIds: ['parent-1'],
    });
    expect(unknown.allowed).toBe(false);
    expect(unknown.session).toBeNull();
    expect(unknown.issues[0].code).toBe('session-missing');
    expect(unknown.sessions).toHaveLength(1);
  });

  it('expands the selected/active sprint and always collapses completed blocks', () => {
    const active = { parentId: 'sprint-a', completed: false };
    const completed = { parentId: 'sprint-b', completed: true };
    expect(shouldExpandDailySprint(active, null)).toBe(false);
    expect(shouldExpandDailySprint(active, 'sprint-a')).toBe(true);
    expect(shouldExpandDailySprint(active, 'other', new Set(['sprint-a']))).toBe(true);
    expect(shouldExpandDailySprint(active, null, new Set(['sprint-a']))).toBe(true);
    expect(shouldExpandDailySprint(active, 'other', new Set(['other-sprint']))).toBe(false);
    // Completed sprints stay collapsed on selection; only an explicit manual
    // expansion opens them so finished steps remain inspectable and reopenable.
    expect(shouldExpandDailySprint(completed, 'sprint-b')).toBe(false);
    expect(shouldExpandDailySprint(completed, 'other', new Set(['sprint-b']))).toBe(true);
    expect(shouldExpandDailySprint(null as never, 'sprint-a')).toBe(false);
  });
});
