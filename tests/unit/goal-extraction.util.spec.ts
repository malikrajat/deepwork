import { describe, it, expect } from 'vitest';
import {
  ExtractionBlock,
  ExtractionHabit,
  ExtractionNote,
  ExtractionSession,
  ExtractionTask,
  GOAL_THEMES,
  buildSampleLog,
  classifyGoalTheme,
  extractGoals,
  parsePastedLog,
} from '../../src/app/core/utils/goal-extraction.util';
import { addDaysToKey, localDateKey } from '../../src/app/core/utils/goal.util';

const NOW = new Date(2026, 11, 16, 10, 0, 0);
const TODAY = '2026-12-16';

function iso(dayKey: string, hour = 9, minute = 0): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function task(overrides: Partial<ExtractionTask> = {}): ExtractionTask {
  return {
    id: 't1',
    title: 'Design the sync engine',
    description: '',
    tags: [],
    status: 'todo',
    priority: 3,
    quadrant: null,
    deadline: null,
    recurrence: null,
    createdAt: iso(TODAY),
    completedAt: null,
    ...overrides,
  };
}

function session(overrides: Partial<ExtractionSession> = {}): ExtractionSession {
  return {
    taskId: null,
    taskTitle: 'deep work on architecture',
    type: 'work',
    durationActual: 1500,
    startedAt: iso(TODAY),
    interrupted: false,
    ...overrides,
  };
}

function note(content: string, date = TODAY): ExtractionNote {
  return { date, content };
}

function habit(name: string): ExtractionHabit {
  return { name };
}

function block(
  taskIds: string[],
  date = TODAY,
  overrides: Partial<ExtractionBlock> = {},
): ExtractionBlock {
  return {
    id: `b-${date}-${taskIds.join('-')}`,
    date,
    startMin: 540,
    endMin: 565,
    taskIds,
    ...overrides,
  };
}

function baseInput(overrides: Partial<Parameters<typeof extractGoals>[0]> = {}) {
  return {
    tasks: [],
    sessions: [],
    notes: [],
    habits: [],
    blocks: [],
    now: NOW,
    ...overrides,
  };
}

describe('goal theme classification', () => {
  it('maps representative text to each theme', () => {
    const cases: Array<[string, string]> = [
      ['Refactor the sync engine and fix the bug', 'ship'],
      ['Publish the launch essay and edit the draft', 'craft'],
      ['Study for the exam and review course notes', 'learn'],
      ['Prepare the client proposal and presentation', 'client'],
      ['Plan the quarterly roadmap and review metrics', 'strategy'],
      ['Update portfolio and prepare for interviews', 'career'],
      ['Clear inbox emails and reply to meeting invites', 'contain'],
      ['Book a dentist checkup and walk daily', 'health'],
      ['Evening meditation and gratitude journal', 'mind'],
      ['Sunday dinner with family and friends', 'relationships'],
      ['Move savings into an index fund and cancel subscriptions', 'finance'],
      ['Declutter the garage and clean the kitchen', 'home'],
      ['Practice guitar and sketch in the studio', 'creative'],
    ];
    for (const [text, theme] of cases) expect(classifyGoalTheme(text), text).toBe(theme);
  });

  it('returns null for unmatched text and breaks ties by theme order', () => {
    expect(classifyGoalTheme('random colorless errand')).toBeNull();
    expect(classifyGoalTheme('')).toBeNull();
    // "ship" and "report" are one hit each: ship is defined before craft.
    expect(classifyGoalTheme('Ship the report')).toBe('ship');
    // Whole-word matching keeps a keyword inside another word from matching.
    expect(classifyGoalTheme('shipping container')).toBe('ship');
    expect(classifyGoalTheme('unshipped')).toBeNull();
    expect(GOAL_THEMES[GOAL_THEMES.length - 1].fallback).toBe(true);
  });
});

describe('parsePastedLog', () => {
  it('parses task lines, flags, tags, due dates and completion', () => {
    const parsed = parsePastedLog(
      [
        '[ ] Ship beta #deepwork #focus !important due 2026-12-24',
        '[x] Draft outline !urgent !important',
        'TODO: Email client !urgent',
        'DONE: Clear inbox #admin',
        '- Plan family dinner !low',
        '* Review roadmap !p1',
        'Task: Buy groceries !p2',
        '  [ ] Fix bug !urgent-important due 2026-02-30',
        '[ ] Call mom !high !p1',
        '!important',
      ].join('\n'),
      NOW,
    );

    expect(parsed.tasks).toHaveLength(9);
    expect(parsed.tasks[0]).toMatchObject({
      title: 'Ship beta',
      tags: ['deepwork', 'focus'],
      priority: 2,
      quadrant: 'important',
      deadline: '2026-12-24',
      status: 'todo',
      completedAt: null,
    });
    expect(parsed.tasks[1]).toMatchObject({
      title: 'Draft outline',
      priority: 1,
      quadrant: 'urgent-important',
      status: 'done',
    });
    expect(parsed.tasks[1].completedAt).toBe(NOW.toISOString());
    expect(parsed.tasks[2]).toMatchObject({
      title: 'Email client',
      priority: 3,
      quadrant: 'urgent',
    });
    expect(parsed.tasks[3]).toMatchObject({
      title: 'Clear inbox',
      tags: ['admin'],
      status: 'done',
    });
    expect(parsed.tasks[4]).toMatchObject({
      title: 'Plan family dinner',
      priority: 4,
      quadrant: 'neither',
    });
    expect(parsed.tasks[5]).toMatchObject({
      title: 'Review roadmap',
      priority: 1,
      quadrant: 'important',
    });
    expect(parsed.tasks[6]).toMatchObject({
      title: 'Buy groceries',
      priority: 2,
      quadrant: 'important',
    });
    // An impossible due date is dropped rather than stored.
    expect(parsed.tasks[7]).toMatchObject({ title: 'Fix bug', deadline: null, priority: 1 });
    expect(parsed.tasks[8]).toMatchObject({
      title: 'Call mom',
      priority: 1,
      quadrant: 'important',
    });
    expect(parsed.notes).toHaveLength(1);
  });

  it('parses activity lines in minutes, hours, pomodoros and with day prefixes', () => {
    const parsed = parsePastedLog(
      [
        '45m deep work: architecture notes',
        '1.5h writing launch essay',
        '2 pomodoros coding validation interrupted',
        'Yesterday: 25m reading research',
        'Today: Focus: 20m planning on roadmap',
        '- 30 mins - on client proposal',
        'Activity: 15 minutes for inbox email',
        'Worked on: 1hr design review',
        '0m zero activity',
      ].join('\n'),
      NOW,
    );

    expect(parsed.tasks).toHaveLength(0);
    expect(parsed.sessions).toHaveLength(8);
    expect(parsed.sessions[0]).toMatchObject({
      taskTitle: 'architecture notes',
      durationActual: 2700,
      interrupted: false,
      type: 'work',
    });
    expect(parsed.sessions[1]).toMatchObject({
      taskTitle: 'writing launch essay',
      durationActual: 5400,
    });
    expect(parsed.sessions[2]).toMatchObject({
      taskTitle: 'coding validation interrupted',
      durationActual: 3000,
      interrupted: true,
    });
    expect(localDateKey(new Date(parsed.sessions[3].startedAt))).toBe('2026-12-15');
    expect(parsed.sessions[4]).toMatchObject({
      taskTitle: 'planning on roadmap',
      durationActual: 1200,
    });
    expect(parsed.sessions[5]).toMatchObject({
      taskTitle: 'client proposal',
      durationActual: 1800,
    });
    expect(parsed.sessions[6]).toMatchObject({ taskTitle: 'inbox email', durationActual: 900 });
    expect(parsed.sessions[7]).toMatchObject({ taskTitle: 'design review', durationActual: 3600 });
    // Zero minutes is not an activity; it falls through as a note.
    expect(parsed.notes.map((entry) => entry.content)).toEqual(['0m zero activity']);
  });

  it('uses a fallback title when an activity has no description', () => {
    const parsed = parsePastedLog('25m', NOW);
    expect(parsed.sessions[0].taskTitle).toBe('Focused work');
  });

  it('reads notes with optional labels and date prefixes, and ignores blank lines', () => {
    const parsed = parsePastedLog(
      [
        '',
        'Journal: I want to publish the essay before 2026-12-30.',
        '2026-12-10: Note - Weekly reflection on family',
        '2026-02-30: Invalid date prefix stays in the text',
        'plain note about random things',
      ].join('\r\n'),
      NOW,
    );
    expect(parsed.notes).toEqual([
      { date: TODAY, content: 'I want to publish the essay before 2026-12-30.' },
      { date: '2026-12-10', content: 'Weekly reflection on family' },
      { date: TODAY, content: 'Invalid date prefix stays in the text' },
      { date: TODAY, content: 'plain note about random things' },
    ]);
    expect(parsePastedLog('   ', NOW)).toEqual({ tasks: [], sessions: [], notes: [] });
    expect(parsePastedLog('', NOW)).toEqual({ tasks: [], sessions: [], notes: [] });
  });

  it('builds a worked example dated relative to now', () => {
    const log = buildSampleLog(NOW);
    expect(log).toContain(`due ${addDaysToKey(TODAY, 6)}`);
    expect(log).toContain('45m deep work:');
    const parsed = parsePastedLog(log, NOW);
    expect(parsed.tasks.length).toBe(8);
    expect(parsed.sessions.length).toBe(4);
    expect(parsed.notes.length).toBe(1);
  });
});

describe('extractGoals on the worked example', () => {
  it('synthesises professional and personal focus goals with structured fields', () => {
    const parsed = parsePastedLog(buildSampleLog(NOW), NOW);
    const result = extractGoals(baseInput({ ...parsed }));

    expect(result.candidates.map((goal) => goal.id)).toEqual([
      'extracted-ship',
      'extracted-craft',
      'extracted-learn',
      'extracted-finance',
      'extracted-health',
      'extracted-relationships',
    ]);
    expect(result.candidates.every((goal) => goal.origin === 'extracted')).toBe(true);
    expect(result.candidates.every((goal) => goal.startDate === TODAY)).toBe(true);
    expect(result.candidates.every((goal) => goal.parentId === null)).toBe(true);
    expect(result.candidates.every((goal) => goal.linkedTaskIds.length === 0)).toBe(true);
    expect(result.candidates.every((goal) => goal.milestones.length >= 3)).toBe(true);
    expect(result.candidates.every((goal) => goal.why.length > 0)).toBe(true);
    expect(new Set(result.candidates.map((goal) => goal.domain))).toEqual(
      new Set(['professional', 'personal']),
    );

    const ship = result.candidates.find((goal) => goal.id === 'extracted-ship');
    expect(ship).toMatchObject({
      name: 'Ship the next product milestone',
      domain: 'professional',
      endDate: addDaysToKey(TODAY, 9),
      breakdownMethod: 'focus-blocks',
      focusAlignment: 89,
      frequency: { cadence: 'weekly', interval: 1, days: [3], sessionsPerWeek: 1, note: '' },
    });
    expect(ship?.breakdownNote).toContain('DeepWork block');
    expect(ship?.milestones.map((milestone) => milestone.title)).toEqual([
      'Ship goal extraction beta',
      'Review architecture notes for the sync engine',
      'Review the outcome and close the loop',
    ]);
    expect(ship?.milestones.map((milestone) => milestone.targetDate)).toEqual([
      addDaysToKey(TODAY, 3),
      addDaysToKey(TODAY, 6),
      addDaysToKey(TODAY, 9),
    ]);

    const craft = result.candidates.find((goal) => goal.id === 'extracted-craft');
    expect(craft).toMatchObject({
      domain: 'professional',
      endDate: addDaysToKey(TODAY, 12),
      breakdownMethod: 'focus-blocks',
      focusAlignment: 74,
    });
    expect(craft?.why).toContain('Your notes name it:');

    const learn = result.candidates.find((goal) => goal.id === 'extracted-learn');
    expect(learn).toMatchObject({
      domain: 'professional',
      endDate: addDaysToKey(TODAY, 28),
      breakdownMethod: 'weekly-sprints',
      focusAlignment: 75,
      frequency: { cadence: 'weekly', days: [2], sessionsPerWeek: 1 },
    });
    expect(learn?.milestones[0].title).toBe('Set the weekly outcome and success signal');

    const health = result.candidates.find((goal) => goal.id === 'extracted-health');
    expect(health).toMatchObject({
      domain: 'personal',
      endDate: addDaysToKey(TODAY, 21),
      breakdownMethod: 'weekly-sprints',
      focusAlignment: 60,
      frequency: {
        cadence: 'custom',
        interval: 1,
        days: [],
        sessionsPerWeek: 2,
        note: '2 deep-work blocks per week',
      },
    });

    expect(result.sourceSummary).toEqual({
      tasks: 8,
      openTasks: 7,
      sessions: 4,
      focusMinutes: 150,
      notes: 1,
      habits: 0,
      focusBlocks: 0,
    });
    expect(result.focusAlignment).toBe(74);
    expect(result.alignmentGrade).toBe('Steady');
    expect(result.alignmentReading).toContain('Steady focus alignment');
    expect(result.windowDays).toBe(30);
    expect(result.immediatePriorities.map((priority) => priority.goalId)).toEqual([
      'extracted-ship',
      'extracted-craft',
      'extracted-learn',
    ]);
    expect(result.immediatePriorities[0]).toMatchObject({
      rank: 1,
      domain: 'professional',
      score: 59,
      reason: 'Due in 9 days · 2 high-leverage tasks linked',
    });
    expect(result.immediatePriorities[1].score).toBe(38);
    expect(result.immediatePriorities[2].score).toBe(32);

    // Deterministic: the same inputs and clock produce the same result.
    expect(extractGoals(baseInput({ ...parsed }))).toEqual(result);
  });
});

describe('extractGoals from DeepWork records', () => {
  const tasks: ExtractionTask[] = [
    task({
      id: 't1',
      title: 'Design the sync engine',
      quadrant: 'important',
      priority: 2,
      deadline: addDaysToKey(TODAY, 70),
    }),
    task({
      id: 't2',
      title: 'Write the launch report',
      quadrant: 'urgent-important',
      priority: 1,
      deadline: addDaysToKey(TODAY, 12),
    }),
    task({ id: 't3', title: 'Something random', quadrant: null, priority: 3 }),
    task({
      id: 't4',
      title: 'Finish old article',
      status: 'done',
      completedAt: iso('2026-12-10', 17),
    }),
    task({
      id: 't5',
      title: 'Old essay',
      status: 'done',
      completedAt: iso('2026-10-01', 17),
    }),
    task({ id: 't6', title: 'Clear email inbox', priority: 3 }),
  ];
  const sessions: ExtractionSession[] = [
    session({
      taskId: 't1',
      taskTitle: 'ignored snapshot',
      durationActual: 1800,
      startedAt: iso(TODAY),
    }),
    session({
      taskId: 't1',
      taskTitle: null,
      durationActual: 1500,
      startedAt: iso('2026-12-15'),
      interrupted: true,
    }),
    session({ taskId: 't2', durationActual: 1200, startedAt: iso(TODAY) }),
    session({ taskId: null, taskTitle: 'whatever', type: 'short-break', durationActual: 300 }),
    session({
      taskId: null,
      taskTitle: 'research notes reading',
      durationActual: 1500,
      startedAt: iso(TODAY),
    }),
    session({
      taskId: null,
      taskTitle: 'writing essay draft',
      durationActual: 1500,
      startedAt: 'not-a-date',
    }),
    session({
      taskId: null,
      taskTitle: 'writing essay draft',
      durationActual: 1500,
      startedAt: iso('2026-10-01'),
    }),
    session({
      taskId: null,
      taskTitle: 'writing essay draft',
      durationActual: 0,
      startedAt: iso(TODAY),
    }),
    session({ taskId: null, taskTitle: '   ', durationActual: 1500, startedAt: iso(TODAY) }),
  ];
  const notes: ExtractionNote[] = [
    note(
      '<p>I want to write and publish the launch report by 2026-12-20.</p><p>I want to meditate and journal every evening.</p>',
    ),
    note('A sentence with no theme words at all.'),
  ];
  const habits: ExtractionHabit[] = [
    habit('Meditate daily'),
    habit('Stretch every morning'),
    habit('Read 20 pages'),
    habit('Call family on Sundays'),
    habit('Practice guitar'),
    habit('Collect stamps'),
  ];
  const blocks: ExtractionBlock[] = [
    block(['t1']),
    block(['t1', 't1'], addDaysToKey(TODAY, 1), { id: 'b2' }),
    block(['t3', 't6'], TODAY, { id: 'b3' }),
    block(['t1'], addDaysToKey(TODAY, -1), { id: 'b-past' }),
    block(['t1'], addDaysToKey(TODAY, 31), { id: 'b-late' }),
    block(['t1'], 'bad-date', { id: 'b-bad' }),
    block(['missing'], TODAY, { id: 'b-missing' }),
  ];

  it('collects evidence from tasks, sessions, notes, habits and planned blocks', () => {
    const result = extractGoals(
      baseInput({ tasks, sessions, notes, habits, blocks, maxGoals: 12 }),
    );
    const ids = result.candidates.map((candidate) => candidate.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'extracted-ship',
        'extracted-craft',
        'extracted-execution',
        'extracted-contain',
        'extracted-learn',
        'extracted-mind',
        'extracted-health',
        'extracted-relationships',
        'extracted-creative',
      ]),
    );

    const ship = result.candidates.find((candidate) => candidate.id === 'extracted-ship')!;
    expect(ship.endDate).toBe(addDaysToKey(TODAY, 70));
    expect(ship.breakdownMethod).toBe('milestones');
    expect(ship.linkedTaskIds).toEqual(['t1']);
    expect(ship.why).toContain('2 focus sessions (55 min)');
    expect(ship.why).toContain('2 planned blocks');
    expect(ship.focusAlignment).toBeLessThan(90);

    const craft = result.candidates.find((candidate) => candidate.id === 'extracted-craft')!;
    expect(craft.breakdownMethod).toBe('focus-blocks');
    expect(craft.linkedTaskIds).toEqual(['t2']);
    expect(craft.why).toContain('1 recently completed task');
    expect(craft.why).toContain('Your notes name it:');
    expect(craft.milestones.map((milestone) => milestone.title)).toEqual([
      'Write the launch report',
      'Review progress and clear the next blocker',
      'Close the loop and capture what worked',
    ]);

    const execution = result.candidates.find(
      (candidate) => candidate.id === 'extracted-execution',
    )!;
    expect(execution.name).toBe('Finish the most important open commitments');
    expect(execution.linkedTaskIds).toEqual(['t3']);
    expect(execution.why).toContain('do not fit a named theme yet');
    expect(execution.milestones[0].title).toBe('Something random');

    const contain = result.candidates.find((candidate) => candidate.id === 'extracted-contain')!;
    expect(contain.breakdownMethod).toBe('checklist');
    expect(contain.breakdownNote).toContain('Batch the shallow items');
    expect(contain.why).toContain('Batching it protects deep-work hours');
    expect(contain.focusAlignment).toBeLessThan(50);
    expect(contain.milestones.map((milestone) => milestone.title)).toEqual([
      'Clear email inbox',
      'Review progress and clear the next blocker',
      'Close the loop and capture what worked',
    ]);

    const learn = result.candidates.find((candidate) => candidate.id === 'extracted-learn')!;
    expect(learn.why).toContain('1 habit');
    expect(learn.milestones[0].title).toBe('Set the weekly outcome and success signal');

    const mind = result.candidates.find((candidate) => candidate.id === 'extracted-mind')!;
    expect(mind.why).toContain('Your notes name it');

    const health = result.candidates.find((candidate) => candidate.id === 'extracted-health')!;
    expect(health.why).toContain('Protecting time for it keeps personal priorities');

    const relationships = result.candidates.find(
      (candidate) => candidate.id === 'extracted-relationships',
    )!;
    expect(relationships.linkedTaskIds).toEqual([]);
    expect(relationships.why).toContain('1 habit');

    const creative = result.candidates.find((candidate) => candidate.id === 'extracted-creative')!;
    expect(creative.why).toContain('1 habit');

    expect(result.sourceSummary.tasks).toBe(6);
    expect(result.sourceSummary.openTasks).toBe(4);
    expect(result.sourceSummary.sessions).toBe(5);
    expect(result.sourceSummary.focusMinutes).toBe(125);
    expect(result.sourceSummary.notes).toBe(2);
    expect(result.sourceSummary.habits).toBe(6);
    expect(result.sourceSummary.focusBlocks).toBe(3);
    expect(result.immediatePriorities).toHaveLength(3);
    expect(result.candidates[0].id).toBe('extracted-craft');
  });

  it('applies maxGoals and keeps both domains when records support them', () => {
    const parsed = parsePastedLog(buildSampleLog(NOW), NOW);
    const balanced = extractGoals(baseInput({ ...parsed, maxGoals: 3 }));
    expect(balanced.candidates).toHaveLength(3);
    expect(balanced.candidates.some((candidate) => candidate.domain === 'personal')).toBe(true);
    expect(balanced.candidates.some((candidate) => candidate.domain === 'professional')).toBe(true);

    const single = extractGoals(baseInput({ ...parsed, maxGoals: 1 }));
    expect(single.candidates).toHaveLength(1);
    expect(single.candidates[0].id).toBe('extracted-ship');

    // Clamping: zero becomes one, and a huge number cannot exceed 12.
    expect(extractGoals(baseInput({ ...parsed, maxGoals: 0 })).candidates).toHaveLength(1);
    expect(
      extractGoals(baseInput({ ...parsed, maxGoals: 999 })).candidates.length,
    ).toBeLessThanOrEqual(12);
  });

  it('does not fabricate a second domain when the records only hold one', () => {
    const result = extractGoals(
      baseInput({
        tasks: [task({ id: 'a', title: 'Write the launch report' })],
        maxGoals: 4,
      }),
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].domain).toBe('professional');

    const personalOnly = extractGoals(
      baseInput({
        tasks: [task({ id: 'a', title: 'Plan Sunday dinner with family' })],
        maxGoals: 4,
      }),
    );
    expect(personalOnly.candidates).toHaveLength(1);
    expect(personalOnly.candidates[0].domain).toBe('personal');
  });

  it('returns a clear no-signal result when nothing meaningful is provided', () => {
    const empty = extractGoals(baseInput());
    expect(empty.candidates).toEqual([]);
    expect(empty.immediatePriorities).toEqual([]);
    expect(empty.focusAlignment).toBe(0);
    expect(empty.alignmentGrade).toBe('No signal');
    expect(empty.alignmentReading).toContain('Not enough signals yet');

    // A single recently completed task is below the evidence threshold.
    const weak = extractGoals(
      baseInput({
        tasks: [
          task({ id: 'done', title: 'Write the essay', status: 'done', completedAt: iso(TODAY) }),
        ],
      }),
    );
    expect(weak.candidates).toEqual([]);
  });

  it('derives cadence from recurring tasks, focus weekdays, or a sensible custom default', () => {
    const daily = extractGoals(
      baseInput({
        tasks: [
          task({
            id: 'd1',
            title: 'Write morning pages',
            recurrence: { frequency: 'daily', interval: 3 },
          }),
          task({
            id: 'd2',
            title: 'Write launch draft',
            recurrence: { frequency: 'daily', interval: 2 },
          }),
        ],
      }),
    );
    expect(daily.candidates[0].frequency).toEqual({
      cadence: 'daily',
      interval: 2,
      days: [],
      sessionsPerWeek: null,
      note: '',
    });

    const dailyOne = extractGoals(
      baseInput({
        tasks: [
          task({
            id: 'd1',
            title: 'Write morning pages',
            recurrence: { frequency: 'daily', interval: 1 },
          }),
        ],
      }),
    );
    expect(dailyOne.candidates[0].frequency.note).toBe('Daily touchpoint');

    const weekly = extractGoals(
      baseInput({
        tasks: [
          task({
            id: 'w1',
            title: 'Write weekly essay',
            recurrence: { frequency: 'weekly', interval: 2, days: [5, 1] },
          }),
          task({
            id: 'w2',
            title: 'Write draft chapter',
            recurrence: { frequency: 'weekly', interval: 1 },
          }),
        ],
      }),
    );
    expect(weekly.candidates[0].frequency.cadence).toBe('weekly');
    expect(weekly.candidates[0].frequency.interval).toBe(1);
    expect(weekly.candidates[0].frequency.days).toContain(1);
    expect(weekly.candidates[0].frequency.days).toContain(5);
    expect(weekly.candidates[0].frequency.days).toContain(3); // defaulted to today, Wednesday

    const monthly = extractGoals(
      baseInput({
        tasks: [
          task({
            id: 'm1',
            title: 'Review the budget',
            recurrence: { frequency: 'monthly', interval: 1 },
          }),
        ],
      }),
    );
    expect(monthly.candidates[0].frequency).toMatchObject({
      cadence: 'custom',
      note: 'Monthly checkpoint',
    });

    const fromSessions = extractGoals(
      baseInput({
        sessions: [
          session({ taskTitle: 'coding engine work', startedAt: iso(TODAY) }),
          session({ taskTitle: 'coding engine work', startedAt: iso(addDaysToKey(TODAY, -1)) }),
          session({ taskTitle: 'coding engine work', startedAt: iso(addDaysToKey(TODAY, -2)) }),
          session({ taskTitle: 'coding engine work', startedAt: iso(addDaysToKey(TODAY, -3)) }),
        ],
      }),
    );
    expect(fromSessions.candidates[0].frequency.cadence).toBe('weekly');
    expect(fromSessions.candidates[0].frequency.days?.length).toBe(3);
    expect(fromSessions.candidates[0].frequency.sessionsPerWeek).toBe(3);

    const customDefault = extractGoals(
      baseInput({ tasks: [task({ id: 'x', title: 'Practice guitar' })] }),
    );
    expect(customDefault.candidates[0].frequency).toEqual({
      cadence: 'custom',
      interval: 1,
      days: [],
      sessionsPerWeek: 2,
      note: '2 deep-work blocks per week',
    });
  });

  it('chooses deadlines, breakdown methods and milestone counts from the span', () => {
    const short = extractGoals(
      baseInput({
        tasks: [
          task({ id: 'a', title: 'Write draft one', deadline: addDaysToKey(TODAY, 5) }),
          task({ id: 'b', title: 'Write draft two', deadline: addDaysToKey(TODAY, 9) }),
          task({ id: 'c', title: 'Write draft three', deadline: iso(TODAY).slice(0, 10) }),
          task({ id: 'd', title: 'Write draft four', deadline: addDaysToKey(TODAY, 10) }),
          task({ id: 'e', title: 'Write draft five', deadline: addDaysToKey(TODAY, 11) }),
          task({ id: 'old', title: 'Write old draft', deadline: addDaysToKey(TODAY, -3) }),
          task({ id: 'bad', title: 'Write bad draft', deadline: 'not-a-date' }),
        ],
      }),
    );
    const goal = short.candidates[0];
    expect(goal.endDate).toBe(addDaysToKey(TODAY, 11));
    expect(goal.breakdownMethod).toBe('focus-blocks');
    expect(goal.milestones).toHaveLength(4);
    expect(goal.milestones.every((milestone) => milestone.targetDate !== null)).toBe(true);

    // Deadlines further than 180 days are capped at the planning horizon.
    const far = extractGoals(
      baseInput({
        tasks: [task({ id: 'far', title: 'Write the book', deadline: addDaysToKey(TODAY, 400) })],
      }),
    );
    expect(far.candidates[0].endDate).toBe(addDaysToKey(TODAY, 180));
    expect(far.candidates[0].breakdownMethod).toBe('milestones');

    // Duplicate titles collapse; exactly two tasks gains one closing milestone.
    const dedupe = extractGoals(
      baseInput({
        tasks: [
          task({ id: 'a', title: 'Write the report' }),
          task({ id: 'b', title: 'Write the report' }),
          task({ id: 'c', title: 'Write the outline' }),
        ],
      }),
    );
    expect(dedupe.candidates[0].milestones.map((milestone) => milestone.title)).toEqual([
      'Write the outline',
      'Write the report',
      'Review the outcome and close the loop',
    ]);
  });

  it('classifies sessions by linked task when the snapshot title is missing, and ignores empty titles', () => {
    const result = extractGoals(
      baseInput({
        tasks: [task({ id: 't1', title: 'Practice guitar', quadrant: 'important', priority: 2 })],
        sessions: [
          session({ taskId: 't1', taskTitle: null, durationActual: 1500, startedAt: iso(TODAY) }),
          session({ taskId: null, taskTitle: '', durationActual: 1500, startedAt: iso(TODAY) }),
        ],
      }),
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].id).toBe('extracted-creative');
    expect(result.candidates[0].focusAlignment).toBeGreaterThanOrEqual(80);
  });

  it('uses recent completed tasks for evidence when a theme has no open tasks', () => {
    const result = extractGoals(
      baseInput({
        tasks: [
          task({
            id: 'done',
            title: 'Write the launch essay',
            status: 'done',
            completedAt: iso(TODAY),
            quadrant: 'important',
            priority: 2,
          }),
        ],
        sessions: [
          session({
            taskTitle: 'writing essay draft',
            durationActual: 1500,
            startedAt: iso(TODAY),
          }),
        ],
      }),
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].linkedTaskIds).toEqual(['done']);
    expect(result.candidates[0].milestones[0].title).toBe('Write the launch essay');
    expect(result.candidates[0].why).toContain('1 recently completed task');
  });

  it('does not count a notes-only theme when the note has no matching sentence', () => {
    const result = extractGoals(
      baseInput({ notes: [note('Just an ordinary Tuesday.'), note('   ')] }),
    );
    expect(result.candidates).toEqual([]);
  });
});
