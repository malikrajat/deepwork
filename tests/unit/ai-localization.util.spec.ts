import { describe, expect, it } from 'vitest';
import {
  buildLocalizedPromptInstruction,
  detectTextLocale,
  extractPreservedTerms,
  localizeAppliedReschedule,
  localizeBreakdownPlanResult,
  localizeCheckInMessage,
  localizeDailyBreakdown,
  localizeDailyStatusChip,
  localizeGlossaryTerm,
  localizeGoal,
  localizeGoalExtractionResult,
  localizeGoalPlan,
  localizeMetricPercent,
  localizeMetricValue,
  localizePlanChip,
  localizeProductivityTips,
  localizeProgressDashboard,
  localizeProgressTrigger,
  localizeRescheduleProposal,
  localizeSuggestion,
  localizeTaskDeadlineShift,
  localizeTaskDraft,
  normalizeAiPhraseKey,
  normalizeMixedLanguageInput,
  translateText,
  translateTextDetailed,
} from '../../src/app/core/utils/ai-localization.util';
import {
  AI_GLOSSARY,
  AI_PHRASES,
  AI_TIP_IDS,
  AI_TIP_TRANSLATIONS,
  allAiPhrases,
  glossaryTerms,
} from '../../src/app/core/i18n/ai-glossary.data';
import { SUPPORTED_LOCALES } from '../../src/app/core/models/i18n.model';
import { Goal } from '../../src/app/core/models/goal.model';
import { Task } from '../../src/app/core/models/task.model';
import { buildBreakdownPlans } from '../../src/app/core/utils/goal-plan.util';
import {
  buildDailyBreakdown,
  dailyStatusChip,
  dailyStatusLabel,
} from '../../src/app/core/utils/daily-breakdown.util';
import { buildProgressDashboard } from '../../src/app/core/utils/progress.util';
import {
  buildAppliedRescheduleRecord,
  buildRescheduleProposals,
  buildTaskDeadlineShifts,
} from '../../src/app/core/utils/reschedule.util';
import {
  buildCheckInFeed,
  buildProactiveTriggers,
  buildTailoredRoutine,
  buildTailoredSuggestions,
  describeTriggerKind,
  refineFromFeedback,
  selectProductivityTips,
} from '../../src/app/core/utils/progress-coach.util';
import {
  DEFAULT_PROGRESS_PREFERENCES,
  Disruption,
  ProgressFeedback,
} from '../../src/app/core/models/progress.model';
import { ProgressPreferences } from '../../src/app/core/models/progress.model';

const TODAY = '2026-12-17';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    name: 'Ship the next product milestone',
    why: 'Anchored by 2 open tasks and 1 focus session (50 min).',
    domain: 'professional',
    startDate: '2026-12-01',
    endDate: '2026-12-20',
    frequency: { cadence: 'weekly', interval: 1, days: [1, 3, 5], sessionsPerWeek: 3, note: '' },
    breakdownMethod: 'focus-blocks',
    breakdownNote: '3 milestones across 20 days — each sized to fit a protected DeepWork block.',
    milestones: [
      {
        id: 'ms-1',
        title: 'Define the finish line for “Launch pricing page”',
        targetDate: '2026-12-07',
        done: true,
      },
      {
        id: 'ms-2',
        title: 'Protect the first deep-work block',
        targetDate: '2026-12-13',
        done: false,
      },
      {
        id: 'ms-3',
        title: 'Review the result and close the loop',
        targetDate: '2026-12-20',
        done: false,
      },
    ],
    parentId: null,
    linkedTaskIds: ['task-1'],
    focusAlignment: 80,
    origin: 'extracted',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Ship the next product milestone',
    description: 'Work the plan.',
    priority: 1,
    status: 'todo',
    quadrant: 'urgent-important',
    deadline: '2026-12-18',
    tags: ['ship'],
    recurrence: null,
    todayOrder: null,
    createdAt: '2026-12-01T09:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

function makeDisruption(overrides: Partial<Disruption> = {}): Disruption {
  return {
    id: 'disruption:1',
    kind: 'sickness',
    label: 'Sickness',
    startDate: '2026-12-17',
    endDate: '2026-12-18',
    capacityPercent: 0,
    notes: '',
    createdAt: '2026-12-16T09:00:00.000Z',
    ...overrides,
  };
}

describe('offline AI glossary and phrase bank', () => {
  it('has complete en/de/fr phrase and glossary parity', () => {
    expect(glossaryTerms().length).toBe(AI_GLOSSARY.length);
    expect(allAiPhrases()).toBe(AI_PHRASES);
    expect(AI_PHRASES.length).toBeGreaterThan(100);
    for (const entry of AI_PHRASES) {
      expect(entry.en.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.de.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.fr.trim().length, entry.id).toBeGreaterThan(0);
    }
    for (const term of AI_GLOSSARY) {
      for (const locale of SUPPORTED_LOCALES) {
        expect(term.labels[locale].trim().length, `${term.id}:${locale}`).toBeGreaterThan(0);
      }
    }
    for (const locale of ['de-DE', 'fr-FR'] as const) {
      for (const id of AI_TIP_IDS) {
        const tip = AI_TIP_TRANSLATIONS[locale][id];
        expect(tip, `${locale}:${id}`).toBeDefined();
        expect(tip.title.length).toBeGreaterThan(5);
        expect(tip.summary.length).toBeGreaterThan(10);
        expect(tip.evidence.length).toBeGreaterThan(10);
        expect(tip.action.length).toBeGreaterThan(10);
      }
    }
  });

  it('exposes glossary lookups and preserves literal technical terms', () => {
    expect(localizeGlossaryTerm('parentId', 'de-DE')).toBe('Parent-ID');
    expect(localizeGlossaryTerm('parentId', 'fr-FR')).toBe('ID parent');
    expect(localizeGlossaryTerm('focusBlock', 'fr-FR')).toBe('bloc de concentration DeepWork');
    expect(localizeGlossaryTerm('deepwork', 'de-DE')).toBe('DeepWork');
    expect(localizeGlossaryTerm('deepwork', 'en-US')).toBe('DeepWork');
    expect(localizeGlossaryTerm('glossary.sessionId', 'de-DE')).toBe('Session-ID');
    expect(localizeGlossaryTerm('missing-term', 'de-DE')).toBe('missing-term');
    expect(normalizeAiPhraseKey('  New   TASK — today’s “plan” ')).toBe(
      'new task - today\'s "plan"',
    );
  });

  it('builds a context-aware local LLM instruction with glossary and guardrails', () => {
    const de = buildLocalizedPromptInstruction('de-DE');
    expect(de).toContain('Target locale: de-DE (Deutsch)');
    expect(de).toContain('DeepWork-Fokusblock');
    expect(de).toContain('ISO 8601');
    expect(de).toContain('Parent ID');
    expect(de).toContain('en-US');
    expect(de).toContain('Never call an online translation API');
    const fr = buildLocalizedPromptInstruction('fr-FR', 'goals');
    expect(fr).toContain('Target locale: fr-FR (Français)');
    expect(fr).toContain('bloc de concentration DeepWork');
    expect(fr).toContain('(goals)');
    expect(fr).toContain('Fallback guardrail');
    expect(buildLocalizedPromptInstruction('en-US')).toContain('Target locale: en-US (English)');
  });
});

describe('offline AI text translation', () => {
  it('translates exact phrases, glossary terms and same-language text safely', () => {
    expect(translateText('Ship the next product milestone', 'de-DE')).toBe(
      'Den nächsten Produktmeilenstein ausliefern',
    );
    expect(translateText('Ship the next product milestone', 'en-US')).toBe(
      'Ship the next product milestone',
    );
    expect(translateText('[TODO]', 'de-DE')).toBe('[OFFEN]');
    expect(translateText('[IN_PROGRESS]', 'fr-FR')).toBe('[EN_COURS]');
    expect(translateText('[COMPLETED]', 'de-DE')).toBe('[ERLEDIGT]');
    expect(translateText('DeepWork focus block', 'fr-FR')).toBe('bloc de concentration DeepWork');
    expect(translateText('', 'de-DE')).toBe('');
    expect(translateText(null as unknown as string, 'de-DE')).toBe('');
    // Untranslated text is preserved verbatim.
    expect(translateText('Custom user title XYZ', 'de-DE')).toBe('Custom user title XYZ');
  });

  it('translates placeholder templates in both directions', () => {
    expect(translateText('Define the finish line for “Launch plan”', 'de-DE')).toBe(
      'Die Ziellinie für „Launch plan“ definieren',
    );
    expect(translateText('Define the finish line for “Launch plan”', 'fr-FR')).toBe(
      'Définir la ligne d’arrivée de « Launch plan »',
    );
    expect(translateText('Define the finish line for “Launch plan”', 'en-US')).toBe(
      'Define the finish line for “Launch plan”',
    );
    expect(translateText('Die Ziellinie für „Launch plan“ definieren', 'en-US')).toBe(
      'Define the finish line for “Launch plan”',
    );
    expect(translateText('Reach the midpoint of “Phase two”', 'de-DE')).toContain('Phase two');
  });

  it('translates dynamic AI notices with locale-specific templates', () => {
    const samples = [
      'Launch plan — step 2/4',
      '3 milestones across 10 days — each sized to fit a protected DeepWork block.',
      '2 weekly checkpoints so the goal keeps moving without daily deadline pressure.',
      '4 milestones anchored to the End Date, with a checkpoint at each one.',
      '"Write docs" has an invalid estimate (30 min).',
      'Parent parent-1 for "Write docs" is missing or invalid.',
      '"Write docs" has no Parent ID linking it to a macro objective.',
      '"Write docs" depends on its own Session ID daily:g:step:2.',
      'Dependency ID dep-9 for "Write docs" does not exist.',
      '"Write docs" is waiting on "Plan" which is not [COMPLETED].',
      '"Write docs" is already [COMPLETED].',
      '"Write docs" runs 60 minutes without a mandatory 5-minute break.',
      '"Write docs" (09:00–10:00) sits outside the planner day window.',
      'Other goals (4)',
      '12 units',
      '1 unit',
      '3 goals',
      '1 goal',
      '2 done',
      '3 planned',
      'Progress is 40% against 65% expected.',
      'Draft is taking 20% longer than estimated (50 min planned vs 60 min actual).',
      'Report is overdue.',
      'Protect 3 units/week or trim scope so the projection returns to target.',
      'Complete — 4 units delivered.',
      'Target passed 3 days ago — needs 2 units/week. Reschedule the remaining work or narrow the scope.',
      'Needs 2 units/week (current pace 1 unit/week). Projected 5 days late — trim scope or extend the target to 2026-12-30.',
      'On pace at 2 units/week — keep 2 units/week to finish by 2026-12-30.',
      'Sickness (17 Dec - 18 Dec) removes 2 focus days from the remaining window.',
      'Travel (17 Dec - 18 Dec) reduces capacity to 25% and removes 0.5 focus days from the remaining window.',
      'Target date passed 4 days ago.',
      'At the current pace, completion projects to 2026-12-28 (8 days after the original target).',
      'Remaining work needs 4 more days to stay realistic.',
      'Deadline passed 2 days ago — moved to the next available day (2026-12-19).',
      '3 focus days lost to disruption — deadline moved from 2026-12-18 to 2026-12-21.',
      'Move "Launch plan" from 2026-12-20 to 2026-12-24 (+4 days); 3 plan items updated, 2 sessions moved, 1 finished block kept untouched. Reserved focus time is now 180 minutes.',
      'Reserved focus time is now 120 minutes.',
      "Today's focus plan: 1/2 blocks done",
      'Next up: Write docs. Start with one 25-minute box.',
      'Milestone check-in: Phase one',
      'Deadline risk: Launch plan',
      'Daily check-in: Launch plan',
      'Task deadline: File taxes',
      'Start: Write docs',
      'Start a 25-minute deep-work block',
      '2 goals rescheduled',
      '1 task deadline moved',
      // Goal, plan and validation notices.
      'Due today',
      'Start Date and End Date must be real calendar days.',
      'End Date (2026-12-20) is before Start Date (2026-12-25).',
      'Move End Date to 2026-12-20 or later, or move Start Date to 2026-12-25 or earlier.',
      'Choose valid Start Date and End Date values.',
      'The parent chain loops back to “Parent”.',
      'Choose a parent outside this goal’s own branch, or set Relational Parent ID to null.',
      'Parent goal missing no longer exists.',
      'Set Relational Parent ID to null or choose an existing goal.',
      '1 scheduled DeepWork block falls outside this timeline (2026-12-10).',
      '2 scheduled DeepWork blocks fall outside this timeline (2026-12-10 to 2026-12-12).',
      'Move the blocks inside the window, or widen the dates to 2026-12-10 to 2026-12-12.',
      'Move the block inside the window, or start the goal on 2026-12-10.',
      'Move the blocks inside the window, or start the goal on 2026-12-10.',
      'Move the block inside the window, or extend the End Date to 2026-12-12.',
      'Move the blocks inside the window, or extend the End Date to 2026-12-12.',
      'DeepWork block 09:00–09:25 on 2026-12-10 overlaps “Other” (09:15–09:40).',
      'Move one of the blocks so only one goal owns the slot.',
      'Timeline (2026-12-10 to 2026-12-20) runs outside parent “Parent” (2026-12-01 to 2026-12-15).',
      'Starts before parent “Parent” (2026-12-01).',
      'Ends after parent “Parent” (2026-12-15).',
      'Fit the goal inside 2026-12-01 to 2026-12-15, or widen “Parent” to cover 2026-12-10 to 2026-12-20.',
      'Overlaps sibling “Sibling” (2026-12-10 to 2026-12-12).',
      'Stagger this goal to start on 2026-12-13, or nest one under the other.',
      '“Item” has an invalid date range (2026-12-20 to 2026-12-10).',
      'Set real Start Date and End Date values with Start Date on or before End Date.',
      'Parent parent-1 for “Item” no longer exists.',
      'Link it to goal “Goal” or an existing parent task.',
      'Parent chain for “Item” loops back to itself.',
      'Choose a parent outside this item’s own branch.',
      'Starts on 2026-12-05, before parent “Parent” opens on 2026-12-10.',
      'Ends on 2026-12-20, after parent “Parent” closes on 2026-12-15.',
      'Fit it inside 2026-12-10 to 2026-12-15, or widen “Parent” to cover 2026-12-05 to 2026-12-20.',
      'Timeline (2026-12-05 to 2026-12-20) runs outside goal “Goal” (2026-12-10 to 2026-12-15).',
      'Fit the item inside 2026-12-10 to 2026-12-15, or widen the goal window.',
      '“Item” depends on itself.',
      'Remove the self-dependency and order the action blocks by date.',
      'Dependency dep-1 for “Item” is missing from the plan.',
      'Link it to an existing action block or remove the dependency.',
      'Dependency chain between “Item” and “Other” loops.',
      'Break the cycle so every action block waits on an earlier one.',
      '“Item” starts on 2026-12-05, before dependency “Other” finishes on 2026-12-10.',
      'Start it on 2026-12-11 or later, after “Other” is done.',
      '“Item” has an invalid Deep-focus session time on 2026-12-10.',
      'Choose a real day and a positive session duration.',
      'Session 2026-12-10 09:00–09:25 for “Item” falls outside its 2026-12-11 to 2026-12-15 window.',
      'Keep the session between 2026-12-11 and 2026-12-15, or widen the dates.',
      'Deep-focus session 09:00–09:25 on 2026-12-10 for “Item” overlaps an existing planned DeepWork block (09:15–09:40).',
      'Move the session to a free slot or free the existing block.',
      'Deep-focus sessions overlap between “Item” and “Other” on 2026-12-10: 09:00–09:25 vs 09:15–09:40.',
      'Move one of the sessions so only one task owns the slot.',
      'No DeepWork block is reserved for “Item” between 2026-12-10 and 2026-12-15.',
      'Free a slot in that window or widen the dates.',
      '“Step” has an invalid estimate (0 min).',
      'Set a positive estimated duration before activating this micro-task.',
      'Parent missing for “Step” is missing or invalid.',
      '“Step” has no Parent ID linking it to a macro objective.',
      'Link the session to an existing parent objective before activating it.',
      '“Step” depends on its own Session ID daily:g:step:1.',
      'Remove the self-dependency so the step waits on an earlier task.',
      'Dependency ID dep-1 for “Step” does not exist.',
      'Link it to an existing micro-task or remove the broken dependency.',
      '“Step” is waiting on “Other”, which is not [COMPLETED].',
      'Finish “Other” before activating this step.',
      '“Step” has an invalid session window (2026-12-10, 0–0).',
      'Set a real date and positive start/end markers inside the day.',
      '“Step” is 30 minutes long; a micro-task may not exceed 25 minutes.',
      'Split it into actionable increments of 25 minutes or less.',
      '“Step” (09:00–09:40) sits outside the planner day window.',
      'Shorten today’s objectives or widen the day window in the planner.',
      '“Step” (09:00–09:25) overlaps “Other” (09:15–09:40).',
      'Move one session so every micro-task owns its own start/end markers.',
      '“Step” starts inside the 5-minute buffer reserved after “Other”.',
      'Start it at 09:40 or later, once the buffer ends.',
      '“Step” runs 30 minutes without a mandatory 5-minute break.',
      'Continuous focus would reach 50 minutes at “Step” without a mandatory 5-minute break (limit 45 minutes).',
      'Insert a 5-minute break after at most 45 minutes of continuous focus.',
      'Session daily:x:step:1 does not exist in today’s breakdown.',
      'Rebuild the daily breakdown and select an existing step.',
      '“Step” is already [COMPLETED].',
      'Reopen the step before starting it again.',
      // Progress, forecast, bottleneck and reschedule notices.
      'Add action blocks to this goal to project a finish date.',
      'Complete — 4 units delivered.',
      'Needs 2 units/week (planned pace 3 units/week). Projected 5 days late — trim scope or extend the target to 2026-12-30.',
      'Log focus sessions or complete a unit to replace the planned pace (3 units/week) with observed velocity.',
      'Target date passed 7 days ago with 1 unit remaining.',
      'Projected 5 days late with 3 units remaining.',
      'Projected 5 days late at the current pace (2 units/week).',
      'Review the adaptive reschedule below so remaining blocks shift around the disruption.',
      'Apply an adaptive reschedule or narrow the scope to recover the deadline.',
      'Re-estimate the remaining work and split it into smaller 25-minute steps.',
      'Move the deadline with adaptive rescheduling or shrink it to a single next action.',
      'Item Alpha is taking 20% longer than estimated (50m planned vs 1h actual).',
      'Item Alpha is overdue.',
      'Sickness (17 Dec – 18 Dec) removes 2 focus days from the remaining window.',
      'Travel (17 Dec - 18 Dec) reduces capacity to 25% and removes 0.5 focus days from the remaining window.',
      'Target date passed 4 days ago.',
      'At the current pace, completion projects to 2026-12-28 (8 days after the original target).',
      'Remaining work needs 4 more days to stay realistic.',
      'Deadline passed 2 days ago — moved to the next available day (2026-12-19).',
      '3 focus days lost to disruption — deadline moved from 2026-12-18 to 2026-12-21.',
      'Move "Launch plan" from 2026-12-20 to 2026-12-24 (+4 days); 3 plan items updated, 2 sessions moved, 1 finished block kept untouched. Reserved focus time is now 180 minutes.',
      'Reserved focus time is now 120 minutes.',
      'Window extended by 3 days; starts 2 days later; 2 sessions re-placed around the disruption.',
      'Window shortened by 1 day; starts 1 day earlier.',
      'New action block added by the extended breakdown.',
      'Schedule refreshed for the adapted window.',
      'No schedule changes were needed.',
      '2 goals rescheduled · 2 task deadlines moved',
      // Tip reasons.
      '2 goals behind or at risk — 25-minute boxes make the next step startable.',
      'Your focus blocks are set to 45 minutes; bounded boxes keep the first move small.',
      'Several goals need attention at once — cap the day at the three blocks that matter most.',
      'Planning intensity is gentle; keeping the day to three key blocks protects follow-through.',
      'Planning intensity is ambitious; keeping the day to three key blocks protects follow-through.',
      '25% of focus sessions were interrupted — removing cues to distraction helps most.',
      'You work in a quiet room; a two-minute reset prepares it for one task.',
      'You work in a café; a two-minute reset prepares it for one task.',
      'You are on a 4-day focus streak — a stable cue protects the habit.',
      'A repeatable start ritual makes focus easier to enter in a shared office.',
      'Shallow-work batching is off — grouping messages and admin reduces context switches.',
      '22% of sessions were interrupted; batching shallow work cuts the biggest source of switches.',
      'Batching shallow work into two windows protects the blocks between them from context switching.',
      'Interruptions are showing up in your sessions — capturing stray thoughts keeps them from taking over.',
      'Writing down stray thoughts keeps open loops from pulling attention away mid-block.',
      'Most focus time lands around 14:00, outside your morning peak.',
      'Most focus time lands around 14:00, outside your afternoon peak.',
      'Most focus time lands around 14:00, outside your evening peak.',
      'Your energy peak is set to afternoon; put the hardest block inside it.',
      'Your energy peak is set to evening; put the hardest block inside it.',
      'Recovery is set every 50 minutes of focus; take the break before attention drains.',
      '5 consecutive focus days — protect recovery so the streak stays sustainable.',
      'A steady daily ceiling beats occasional marathon days for long-running goals.',
      '2 tasks overdue — a written shutdown plan reduces next-morning friction.',
      "A short shutdown ritual closes open loops and sets up tomorrow's first block.",
      'Evidence-based strategy for deep work.',
      // Suggestions and feedback.
      'Align energy peak with afternoon focus',
      'Align energy peak with evening focus',
      'Most of your focus time lands around 14:00, while your energy peak is set to morning.',
      'Batch shallow work to cut switching costs',
      '25% of focus sessions were interrupted. Batching messages and admin into two windows protects deep-work blocks.',
      'Start deadline-risk reminders earlier',
      '2 goals behind or at risk. Starting risk reminders 5 days before the target leaves room to adapt.',
      'Shrink the next blocks',
      'Some action blocks are taking noticeably longer than estimated; smaller boxes surface variance sooner and keep the breakdown honest.',
      'Right-size the daily plan',
      '2 overdue tasks and 2 at-risk goals suggest a gentler daily load is more sustainable right now.',
      'Turn deadline-risk notifications back on',
      '2 disruptions fall in the next 30 days; risk reminders help you spot slipped deadlines early.',
      'Captured from your workflow notes: Your note suggests the current load feels heavy.',
      'You marked energy as working well (5/5) - current settings stay unchanged.',
      'You marked routine as working well - current settings stay unchanged.',
      'Your note points to stronger focus early in the day. Based on: “my note”.',
      'Move the energy peak to the morning',
      'Your note points to stronger focus early in the day.',
      'Move the energy peak to the afternoon',
      'Your note points to stronger focus in the afternoon.',
      'Move the energy peak to the evening',
      'Your note points to stronger focus later in the day.',
      'Shorten focus blocks to 25 minutes',
      'You asked for smaller, easier-to-start blocks.',
      'Lengthen focus blocks to 50 minutes',
      'You asked for longer uninterrupted stretches.',
      'Bring recovery breaks forward',
      'Your note mentions needing recovery sooner.',
      'Reduce session-start notifications',
      'You asked for fewer interruptions from notifications.',
      'You want more warning before a deadline is at risk.',
      'Batch shallow work and protect against switching',
      'Your note mentions shallow work or context switching.',
      'Optimise the focus environment',
      'Your note mentions the workspace or distractions.',
      'Right-size the plan to a gentler load',
      'Your note suggests the current load feels heavy.',
      'Raise planning intensity',
      'You asked for a more ambitious routine.',
      'Switch check-ins to weekly',
      'You asked for less frequent check-ins.',
      'Keep daily check-ins on',
      'You mentioned wanting regular daily check-ins.',
      'Try a gentler schedule shape',
      'Shorter boxes and a gentler daily load make schedule feedback easy to act on.',
      'Adjust the recovery threshold',
      'Small changes to break timing make energy feedback measurable.',
      'Add environment strategies to your tips',
      'Enabling environment tips turns workspace feedback into concrete setup steps.',
      'Tune reminder lead time',
      'Adjusting reminder lead time changes how early deadline risk reaches you.',
      'Refine focus-block length',
      'Breakdown feedback is easiest to test with one block-length change.',
      'Adjust check-in cadence',
      'Routine feedback can be tested by changing how often check-ins arrive.',
      // Routine, check-in and trigger notices.
      'a home office reset, phone away, first block picked from Breakdown.',
      'Deep-work block 1 · 25m',
      'Hardest open step first — matches your evening peak.',
      'Hardest open step first — matches your afternoon peak.',
      'One task only; capture stray thoughts instead of switching.',
      'One task only; close extra tabs before starting.',
      'Recovery break · 10m',
      'Stand up, look away, water — shallow work waits for its window.',
      'Stand up, look away and reset attention before the next block.',
      "Note one thing that moved · 2-day streak protected; pick tomorrow's first block.",
      "Note one thing that moved; pick tomorrow's first block.",
      "Today's focus plan: 1/2 blocks done",
      'Every block scheduled for today is complete. Close the day with a short shutdown ritual.',
      'Next up: Write docs. Start with one 25-minute box.',
      'No focus block scheduled today',
      'Pick the next open action block on Breakdown or start one small step to keep momentum.',
      'Milestone check-in: Phase one',
      'Launch plan — 0% complete (0/1 units), no target date yet.',
      'Launch plan — 25% complete (1/4 units), target passed 3 days ago.',
      'Launch plan — 25% complete (1/4 units), due today.',
      'Launch plan — 25% complete (1/4 units), due in 5 days.',
      'Schedule adapted',
      '2 goals rescheduled · 2 task deadlines moved (2026-12-17).',
      'You are on a 3-day focus streak · 2 goals ahead of plan. 4.5h of deep work logged all-time.',
      'You are on a 3-day focus streak. 0.9h of deep work logged all-time.',
      '1 goal ahead of plan. 2h of deep work logged all-time.',
      'Momentum is building',
      'No check-ins yet',
      'Track a goal or finish a focus session and proactive check-ins will appear here as your plan takes shape.',
      'Deadline risk: Launch plan',
      'Start: Write docs',
      'Launch plan · 25m focus block at 09:00.',
      'Planned focus block on today’s breakdown.',
      'Start a 25-minute deep-work block',
      'Launch plan — next open step: Write docs.',
      'Open Breakdown and pick the next open action block.',
      'No focus block is scheduled for the rest of today.',
      'Weekly progress check-in',
      '2 active goals · 54% overall completion · 2 behind or at risk.',
      'Weekly check-in cadence.',
      'Launch plan — 50% done (1/2 units), target 2026-12-20.',
      'Milestone check-ins open 3 days before the target date.',
      'Daily check-in: Launch plan',
      '50% complete (1/2 units). Next: Write docs.',
      '50% complete (1/2 units). Keep the pace.',
      '50% complete (1/2 units). Needs 2 units/week (current pace 1 unit/week). Projected 5 days late — trim scope or extend the target to 2026-12-30.',
      'Daily check-in cadence.',
      'Target passed 3 days ago — needs 2 units/week. Reschedule the remaining work or narrow the scope. Target passed 3 days ago.',
      'Target passed 3 days ago — needs 2 units/week. Reschedule the remaining work or narrow the scope. Target is today.',
      'Target passed 3 days ago — needs 2 units/week. Reschedule the remaining work or narrow the scope. Due in 2 days.',
      'Status is Behind; deadline-risk reminders are on with a 3-day lead.',
      'Task deadline: Write docs',
      'Was due 2026-12-15 (2 days ago). Reschedule it or finish one small step.',
      'Due today (2026-12-17). Protect a focus block for it.',
      'Due in 2 days (2026-12-19). Needs 2 units/week (current pace 1 unit/week). Projected 5 days late — trim scope or extend the target to 2026-12-30.',
      'Deadline is within the 3-day reminder lead window.',
    ];
    for (const sample of samples) {
      const de = translateText(sample, 'de-DE');
      const fr = translateText(sample, 'fr-FR');
      expect(de, `de:${sample}`).not.toBe(sample);
      expect(fr, `fr:${sample}`).not.toBe(sample);
      expect(translateText(sample, 'en-US'), `en:${sample}`).toBe(sample);
    }
    expect(translateText('Other goals (4)', 'de-DE')).toBe('Weitere Ziele (4)');
    expect(translateText('Progress is 40% against 65% expected.', 'fr-FR')).toContain('40 %');
    expect(
      translateText(
        'Travel (17 Dec - 18 Dec) reduces capacity to 25% and removes 0.5 focus days from the remaining window.',
        'fr-FR',
      ),
    ).toContain('25 %');
  });

  it('translates embedded phrases while masking IDs, dates, URLs and tags', () => {
    const source =
      'Review the report for goal:abc-123 on 2026-12-20 #deepwork https://example.com/a';
    const terms = extractPreservedTerms(source);
    expect(terms).toContain('goal:abc-123');
    expect(terms).toContain('2026-12-20');
    expect(terms).toContain('#deepwork');
    expect(terms).toContain('https://example.com/a');
    const de = translateText(source, 'de-DE');
    expect(de).toContain('goal:abc-123');
    expect(de).toContain('2026-12-20');
    expect(de).toContain('#deepwork');
    expect(de).toContain('https://example.com/a');
    expect(de).not.toBe(source);
    // Em-dash separated composite sentences fall back to per-part translation.
    expect(translateText('Something unknown — Other goals (2)', 'de-DE')).toContain(
      'Weitere Ziele (2)',
    );
    expect(translateText('Completely unknown text', 'de-DE')).toBe('Completely unknown text');
    expect(translateTextDetailed('', 'de-DE')).toEqual({ text: '', confidence: 0, matched: false });
    const known = translateTextDetailed('Ship the next product milestone', 'de-DE');
    expect(known.matched).toBe(true);
    expect(known.confidence).toBeGreaterThan(0.2);
    expect(translateTextDetailed('Unrecognised phrase', 'de-DE').matched).toBe(false);
    expect(translateTextDetailed('[TODO]', 'en-US').confidence).toBe(1);
  });

  it('detects languages and normalises mixed-language input offline', () => {
    expect(detectTextLocale('Review the report tomorrow with my team')).toBe('en-US');
    expect(detectTextLocale('Neue Aufgabe morgen bitte')).toBe('de-DE');
    expect(detectTextLocale('Nouvelle tâche demain pour le client')).toBe('fr-FR');
    expect(detectTextLocale('12345 !!!')).toBe('en-US');

    const same = normalizeMixedLanguageInput('  Neue Aufgabe morgen  ', 'de-DE');
    expect(same.sourceLocale).toBe('de-DE');
    expect(same.normalized).toBe('Neue Aufgabe morgen');
    expect(same.translated).toBe(false);
    expect(same.confidence).toBe(1);
    expect(same.mixed).toBe(false);

    const toEnglish = normalizeMixedLanguageInput('Neue Aufgabe morgen bitte', 'en-US');
    expect(toEnglish.original).toBe('Neue Aufgabe morgen bitte');
    expect(toEnglish.sourceLocale).toBe('de-DE');
    expect(toEnglish.translated).toBe(true);
    expect(toEnglish.normalized.toLowerCase()).toContain('new task');
    expect(toEnglish.confidence).toBeGreaterThan(0);
    expect(toEnglish.preservedTerms).toEqual([]);

    const aiTranslated = normalizeMixedLanguageInput('DeepWork focus block tomorrow', 'de-DE');
    expect(aiTranslated.translated).toBe(true);
    expect(aiTranslated.normalized).toContain('DeepWork-Fokusblock');

    const mixed = normalizeMixedLanguageInput('Review report demain', 'en-US');
    expect(mixed.mixed).toBe(true);

    const unknown = normalizeMixedLanguageInput('zzzz qqqq', 'de-DE');
    expect(unknown.normalized).toBe('zzzz qqqq');
    expect(unknown.translated).toBe(false);
    expect(unknown.confidence).toBe(0);

    const empty = normalizeMixedLanguageInput('   ', 'fr-FR');
    expect(empty.normalized).toBe('');
    expect(empty.translated).toBe(false);
    expect(empty.confidence).toBe(0);
    expect(normalizeMixedLanguageInput(null as unknown as string, 'de-DE').normalized).toBe('');
  });

  it('localises task drafts without touching tags or ids', () => {
    const draft = localizeTaskDraft(
      {
        id: 'task-1',
        title: 'DeepWork focus block',
        description: 'Review the report',
        tags: ['a'],
      },
      'de-DE',
    );
    expect(draft.id).toBe('task-1');
    expect(draft.title).toBe('DeepWork-Fokusblock');
    expect(draft.tags).toEqual(['a']);
    expect(draft.description).toBeTruthy();
  });
});

describe('structured AI output localisers', () => {
  const goal = makeGoal();

  it('localises goals while preserving schema keys, IDs and timestamps', () => {
    const de = localizeGoal(goal, 'de-DE');
    expect(de.name).toBe('Den nächsten Produktmeilenstein ausliefern');
    expect(de.breakdownNote).toContain('Meilensteine');
    expect(de.milestones[0].title).toBe('Die Ziellinie für „Launch pricing page“ definieren');
    expect(de.id).toBe(goal.id);
    expect(de.parentId).toBeNull();
    expect(de.startDate).toBe(goal.startDate);
    expect(de.createdAt).toBe(goal.createdAt);
    expect(de.domain).toBe('professional');
    expect(de.milestones[0].id).toBe('ms-1');
    expect(de.milestones[0].targetDate).toBe('2026-12-07');
    expect(de.milestones[0].done).toBe(true);
    expect(localizeGoal(goal, 'en-US')).toBe(goal);
    expect(
      localizeGoal({ ...goal, name: 'x', why: '', breakdownNote: '', milestones: [] }, 'en-US'),
    ).toBeTruthy();
    const already = localizeGoal(de, 'de-DE');
    expect(already.name).toBe(de.name);
    expect(localizeGoal(null as unknown as Goal, 'de-DE')).toBeNull();
  });

  it('localises goal extraction results, chips and daily status helpers', () => {
    const result = {
      candidates: [goal],
      focusAlignment: 80,
      alignmentGrade: 'Strong',
      alignmentReading:
        'Strong focus alignment. Your goals are anchored in high-leverage work, uninterrupted blocks and a visible rhythm.',
      immediatePriorities: [
        {
          rank: 1,
          goalId: goal.id,
          name: goal.name,
          domain: 'professional',
          score: 90,
          reason: 'Due in 3 days',
        },
      ],
      sourceSummary: { tasks: 1 },
      windowDays: 30,
    };
    const de = localizeGoalExtractionResult(result, 'de-DE');
    expect(de.alignmentGrade).toBe('Stark');
    expect(de.alignmentReading).toContain('Fokus-Ausrichtung');
    expect(de.immediatePriorities[0].goalId).toBe(goal.id);
    expect(de.sourceSummary).toEqual({ tasks: 1 });
    expect(de.candidates[0].name).toContain('Produktmeilenstein');
    expect(localizeGoalExtractionResult(null as never, 'de-DE')).toBeNull();

    expect(
      localizePlanChip(
        {
          key: 'on-track',
          label: 'On Track',
          color: 'green',
          description: 'On pace and free of timeline conflicts.',
        },
        'fr-FR',
      ).label,
    ).toBe('Dans les temps');
    expect(localizePlanChip(null as never, 'fr-FR')).toBeNull();
    expect(
      localizePlanChip(
        { key: 'done', label: 'Done', color: 'gray', description: 'Unchanged custom' },
        'de-DE',
      ).label,
    ).toBe('Erledigt');

    expect(dailyStatusLabel('TODO', 'de-DE')).toBe('[OFFEN]');
    expect(dailyStatusLabel('IN_PROGRESS', 'fr-FR')).toBe('[EN_COURS]');
    const chip = dailyStatusChip('COMPLETED', 'de-DE');
    expect(chip.label).toBe('[ERLEDIGT]');
    expect(chip.description).toContain('Abgeschlossen');
    expect(chip.color).toBe('green');
    expect(localizeDailyStatusChip(dailyStatusChip('TODO'), 'fr-FR').label).toBe('[À_FAIRE]');
  });

  it('localises breakdown plans, daily breakdowns and Pomodoro labels', () => {
    const plan = buildBreakdownPlans([goal], [], { today: TODAY });
    const dePlan = localizeBreakdownPlanResult(plan, 'de-DE');
    expect(dePlan.planByGoalId.get(goal.id)?.goal.name).toContain('Produktmeilenstein');
    expect(dePlan.rows[0].plan.goal.id).toBe(goal.id);
    expect(dePlan.plans[0].chip.label).toBeTruthy();
    expect(localizeGoalPlan(plan.plans[0], 'fr-FR').goal.id).toBe(goal.id);
    expect(localizeGoalPlan(null as never, 'fr-FR')).toBeNull();
    expect(localizeBreakdownPlanResult(null as never, 'fr-FR')).toBeNull();

    const daily = buildDailyBreakdown(
      [
        {
          id: 'g1',
          title: 'Ship the next product milestone',
          estimatedMinutes: 50,
          quadrant: 'urgent-important',
          priority: 1,
        },
      ],
      { date: TODAY },
    );
    expect(daily.sessions).toHaveLength(2);
    const deDaily = localizeDailyBreakdown(daily, 'de-DE');
    expect(deDaily.sessions[0].statusLabel).toBe('[OFFEN]');
    expect(deDaily.sessions[0].status).toBe('TODO');
    expect(deDaily.sessions[0].sessionId).toBe('daily:g1:step:1');
    expect(deDaily.sessions[0].title).toContain('Schritt 1/2');
    expect(deDaily.sessions[0].title).toContain('Produktmeilenstein');
    expect(deDaily.matrix[0].label).toContain('Q1');
    expect(deDaily.matrix[0].label).not.toContain('Do First');
    expect(deDaily.date).toBe(TODAY);
    expect(deDaily.sprints[0].statusLabel).toBe('[OFFEN]');
    expect(localizeDailyBreakdown(null as never, 'de-DE')).toBeNull();

    const frDaily = buildDailyBreakdown(
      [
        {
          id: 'g1',
          title: 'Ship the next product milestone',
          estimatedMinutes: 50,
          quadrant: 'urgent-important',
          priority: 1,
        },
      ],
      { date: TODAY, locale: 'fr-FR' },
    );
    expect(frDaily.sessions[0].statusLabel).toBe('[À_FAIRE]');
    expect(frDaily.sessions[0].title).toContain('étape 1/2');
    // Validation issues are localised too.
    const localisedIssue = localizeDailyBreakdown(
      {
        ...daily,
        issues: [
          {
            code: 'invalid-duration',
            severity: 'error',
            message: '"Write docs" has an invalid estimate (30 min).',
            suggestion: 'Re-estimate the remaining work and split it into smaller 25-minute steps.',
          },
        ],
        validation: {
          ...daily.validation,
          issues: [
            {
              code: 'invalid-duration',
              severity: 'error',
              message: '"Write docs" has an invalid estimate (30 min).',
              suggestion:
                'Re-estimate the remaining work and split it into smaller 25-minute steps.',
            },
          ],
          errors: [
            {
              code: 'invalid-duration',
              severity: 'error',
              message: '"Write docs" has an invalid estimate (30 min).',
              suggestion:
                'Re-estimate the remaining work and split it into smaller 25-minute steps.',
            },
          ],
          warnings: [],
        },
      },
      'de-DE',
    );
    expect(localisedIssue.issues[0].message).toContain('ungültige Schätzung');
    expect(localisedIssue.validation.errors[0].message).toContain('ungültige Schätzung');
  });

  it('localises progress dashboards, charts, bottlenecks and tips', () => {
    const plan = buildBreakdownPlans([goal], [], { today: TODAY });
    const task = makeTask();
    const dashboard = buildProgressDashboard({
      today: TODAY,
      goals: [goal],
      plan,
      tasks: [task],
      sessions: [
        {
          id: 's1',
          taskId: 'task-1',
          type: 'work',
          durationPlanned: 1500,
          durationActual: 1500,
          startedAt: '2026-12-16T09:00:00.000Z',
          completedAt: '2026-12-16T09:25:00.000Z',
          interrupted: false,
        },
      ],
      dailyRecords: {},
      disruptions: [makeDisruption()],
      appliedReschedules: [],
    });
    const de = localizeProgressDashboard(dashboard, 'de-DE');
    expect(de.today).toBe(TODAY);
    expect(de.macro.totalFocusSessions).toBe(dashboard.macro.totalFocusSessions);
    expect(de.charts.completionPie[0].label).toBe('Abgeschlossen');
    expect(de.goals[0].goal.id).toBe(goal.id);
    expect(de.goalAnalyticsById[goal.id].id).toBe(goal.id);
    expect(de.goals[0].entity.forecast.recommendation.length).toBeGreaterThan(0);
    expect(de.tasks[0].task.id).toBe(task.id);
    expect(de.charts.weeklyDeepWorkBars.length).toBe(dashboard.charts.weeklyDeepWorkBars.length);
    expect(de.charts.velocityBars.length).toBe(dashboard.charts.velocityBars.length);
    expect(de.charts.timeAllocationPie.length).toBe(dashboard.charts.timeAllocationPie.length);
    expect(de.charts.statusPie.length).toBe(dashboard.charts.statusPie.length);
    expect(localizeProgressDashboard(null as never, 'de-DE')).toBeNull();

    // Directly exercise entity/forecast/status branches via the dashboard objects.
    const fr = localizeProgressDashboard(dashboard, 'fr-FR');
    expect(fr.goals[0].entity.status.label).toMatch(/avance|temps|risque|retard|Terminé/);
    expect(fr.tasks[0].entity.weekly.length).toBeGreaterThan(0);

    const preferences: ProgressPreferences = { ...DEFAULT_PROGRESS_PREFERENCES };
    const tips = selectProductivityTips(dashboard, preferences, 'de-DE');
    expect(tips.length).toBeGreaterThan(0);
    expect(tips[0].title.length).toBeGreaterThan(5);
    const frTips = selectProductivityTips(dashboard, preferences, 'fr-FR');
    expect(frTips.length).toBe(tips.length);
    const enTips = selectProductivityTips(dashboard, preferences, 'en-US');
    expect(enTips.length).toBe(tips.length);

    const customTips = localizeProductivityTips(
      [
        {
          id: 'unknown-tip',
          category: 'energy',
          title: 'Ship the next product milestone',
          summary: 'Other goals (2)',
          evidence: 'Evidence-based strategy for deep work.',
          action: 'DeepWork focus block',
          relevance: 50,
          reason: 'Evidence-based strategy for deep work.',
        },
      ],
      'de-DE',
    );
    expect(customTips[0].id).toBe('unknown-tip');
    expect(customTips[0].title).toContain('Produktmeilenstein');
    expect(customTips[0].reason).toContain('Evidenzbasierte');
    expect(
      localizeProductivityTips(
        [{ ...customTips[0], id: 'timebox-first-move', title: 'Time-box the first move' }],
        'en-US',
      )[0].title,
    ).toBe('Time-box the first move');
    expect(
      localizeProductivityTips(
        [{ ...customTips[0], id: 'timebox-big-three', title: 'Custom title' }],
        'en-US',
      )[0].title,
    ).toBe('Custom title');
    expect(
      localizeProductivityTips(
        [{ ...customTips[0], id: 'x', title: 'Other goals (1)' }],
        'en-US',
      )[0].title,
    ).toBe('Other goals (1)');
  });

  it('localises adaptive rescheduling proposals, deadline shifts and applied records', () => {
    const goal = makeGoal({ endDate: '2026-12-18', startDate: '2026-12-01' });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY });
    const disruption = makeDisruption();
    const proposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [disruption],
    });
    expect(proposals.length).toBeGreaterThan(0);
    const deProposals = buildRescheduleProposals({
      today: TODAY,
      goals: [goal],
      plan,
      disruptions: [disruption],
      locale: 'de-DE',
    });
    expect(deProposals[0].goalId).toBe(goal.id);
    expect(deProposals[0].reasons[0]).toContain('Krankheit');
    expect(deProposals[0].reasons[0]).toContain('Fokustage');
    expect(deProposals[0].summary).toContain('verschieben');
    expect(deProposals[0].originalEndDate).toBe(goal.endDate);
    expect(deProposals[0].changes.length).toBe(proposals[0].changes.length);
    if (deProposals[0].changes[0]) {
      expect(deProposals[0].changes[0].itemId).toBe(proposals[0].changes[0].itemId);
      expect(deProposals[0].changes[0].note.length).toBeGreaterThan(0);
    }

    const frProposal = localizeRescheduleProposal(proposals[0], 'fr-FR');
    expect(frProposal.goalId).toBe(proposals[0].goalId);
    expect(frProposal.reasons.length).toBe(proposals[0].reasons.length);
    expect(frProposal.summary.length).toBeGreaterThan(0);
    expect(localizeRescheduleProposal(null as never, 'fr-FR')).toBeNull();
    // Exercise every describeChange note branch.
    const baseChange = proposals[0].changes[0] ?? {
      itemId: 'i',
      itemName: 'Item',
      itemKind: 'action-block',
      changeKind: 'moved',
      oldStartDate: null,
      oldEndDate: null,
      newStartDate: TODAY,
      newEndDate: TODAY,
      oldSessions: [],
      newSessions: [],
      shiftDays: 0,
      note: '',
    };
    for (const note of [
      'Window extended by 3 days; starts 2 days later; 2 sessions re-placed around the disruption.',
      'Window shortened by 1 day; starts 1 day earlier.',
      'Schedule refreshed for the adapted window.',
    ]) {
      const localised = localizeRescheduleProposal(
        { ...proposals[0], changes: [{ ...baseChange, note }] },
        'de-DE',
      );
      expect(localised.changes[0].note).not.toBe(note);
      expect(
        localizeRescheduleProposal({ ...proposals[0], changes: [{ ...baseChange, note }] }, 'fr-FR')
          .changes[0].note,
      ).not.toBe(note);
    }

    const shifts = buildTaskDeadlineShifts(
      [
        makeTask({ deadline: '2026-12-10' }),
        makeTask({ id: 'task-2', title: 'Future task', deadline: '2026-12-18' }),
      ],
      [disruption],
      TODAY,
    );
    expect(shifts.length).toBeGreaterThan(0);
    const deShifts = buildTaskDeadlineShifts(
      [
        makeTask({ deadline: '2026-12-10' }),
        makeTask({ id: 'task-2', title: 'Future task', deadline: '2026-12-18' }),
      ],
      [disruption],
      TODAY,
      undefined,
      'de-DE',
    );
    expect(deShifts[0].taskId).toBe(shifts[0].taskId);
    expect(deShifts[0].reason).not.toBe(shifts[0].reason);
    expect(localizeTaskDeadlineShift(shifts[0], 'fr-FR').oldDeadline).toBe(shifts[0].oldDeadline);

    const record = buildAppliedRescheduleRecord(proposals, shifts, '2026-12-17T10:00:00.000Z');
    const deRecord = buildAppliedRescheduleRecord(
      proposals,
      shifts,
      '2026-12-17T10:00:00.000Z',
      undefined,
      'de-DE',
    );
    expect(deRecord.summary).toContain('neu geplant');
    expect(deRecord.appliedAt).toBe(record.appliedAt);
    const frRecord = localizeAppliedReschedule(record, 'fr-FR');
    expect(frRecord.summary).not.toBe(record.summary);
    expect(frRecord.goalAdjustments[0].goalId).toBe(record.goalAdjustments[0].goalId);
    expect(localizeAppliedReschedule(null as never, 'fr-FR')).toBeNull();
    const emptyRecord = buildAppliedRescheduleRecord(
      [],
      [],
      '2026-12-17T10:00:00.000Z',
      'id',
      'de-DE',
    );
    expect(emptyRecord.summary).toContain('keine Zeitplanänderungen');
  });

  it('localises coach check-ins, triggers, routines, suggestions and metrics', () => {
    const goal = makeGoal({ endDate: '2026-12-18', startDate: '2026-11-20' });
    const plan = buildBreakdownPlans([goal], [], { today: TODAY });
    const task = makeTask({ deadline: '2026-12-18' });
    const dashboard = buildProgressDashboard({
      today: TODAY,
      goals: [goal],
      plan,
      tasks: [task],
      sessions: [],
      dailyRecords: {},
      disruptions: [makeDisruption()],
      appliedReschedules: [],
    });
    const preferences: ProgressPreferences = { ...DEFAULT_PROGRESS_PREFERENCES };
    const feedback: ProgressFeedback[] = [
      {
        id: 'f1',
        createdAt: '2026-12-16T10:00:00.000Z',
        kind: 'worked-well',
        target: 'energy',
        rating: 5,
        message: 'Morning focus works well.',
      },
      {
        id: 'f2',
        createdAt: '2026-12-15T10:00:00.000Z',
        kind: 'adjust',
        target: 'routine',
        rating: 3,
        message: 'I need shorter blocks in the afternoon',
      },
    ];
    const baseCoach = {
      today: TODAY,
      now: new Date(2026, 11, 17, 8, 30, 0),
      dashboard,
      plan,
      goals: [goal],
      tasks: [task],
      disruptions: [makeDisruption()],
      preferences,
      feedback,
      sentTriggerKeys: [],
      appliedReschedules: [],
    };
    const feed = buildCheckInFeed(baseCoach);
    expect(feed.length).toBeGreaterThan(0);
    const deFeed = buildCheckInFeed({ ...baseCoach, locale: 'de-DE' });
    expect(deFeed.length).toBe(feed.length);
    expect(deFeed[0].title).not.toBe(feed[0].title);
    const frFeed = buildCheckInFeed({ ...baseCoach, locale: 'fr-FR' });
    expect(frFeed.length).toBe(feed.length);

    const triggers = buildProactiveTriggers(baseCoach);
    expect(triggers.length).toBeGreaterThan(0);
    const deTriggers = buildProactiveTriggers({ ...baseCoach, locale: 'de-DE' });
    expect(deTriggers[0].key).toBe(triggers[0].key);
    expect(deTriggers[0].title).not.toBe(triggers[0].title);
    expect(deTriggers[0].reason).not.toBe(triggers[0].reason);
    expect(buildProactiveTriggers({ ...baseCoach, locale: 'fr-FR' }).length).toBe(triggers.length);

    const suggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences,
      feedback,
    });
    const deSuggestions = buildTailoredSuggestions({
      today: TODAY,
      dashboard,
      preferences,
      feedback,
      locale: 'de-DE',
    });
    expect(deSuggestions.length).toBe(suggestions.length);
    if (deSuggestions[0]) expect(deSuggestions[0].id).toBe(suggestions[0].id);
    expect(
      buildTailoredSuggestions({ today: TODAY, dashboard, preferences, feedback, locale: 'fr-FR' })
        .length,
    ).toBe(suggestions.length);

    const routine = buildTailoredRoutine(preferences, dashboard);
    const frRoutine = buildTailoredRoutine(preferences, dashboard, 'fr-FR');
    expect(frRoutine.length).toBe(routine.length);
    expect(frRoutine[0].key).toBe(routine[0].key);
    expect(frRoutine[0].title).not.toBe(routine[0].title);
    expect(buildTailoredRoutine(preferences, dashboard, 'en-US').length).toBe(routine.length);

    const refinement = refineFromFeedback(feedback[0], preferences);
    expect(refineFromFeedback(feedback[0], preferences, 'de-DE').title).not.toBe(refinement.title);
    expect(refineFromFeedback(feedback[1], preferences, 'fr-FR').title.length).toBeGreaterThan(0);
    expect(
      refineFromFeedback(
        { ...feedback[1], kind: 'adjust', target: 'schedule' },
        preferences,
        'en-US',
      ).title.length,
    ).toBeGreaterThan(0);
    expect(
      localizeSuggestion(
        {
          ...refinement,
          title: 'Keep this routine',
          rationale: 'Evidence-based strategy for deep work.',
        },
        'de-DE',
      ).title,
    ).toBe('Diese Routine beibehalten');

    expect(localizeCheckInMessage(feed[0], 'de-DE').title).not.toBe(feed[0].title);
    expect(localizeCheckInMessage({ ...feed[0], entityName: null }, 'de-DE').entityName).toBeNull();
    expect(
      localizeCheckInMessage({ ...feed[0], entityName: 'Ship the next product milestone' }, 'fr-FR')
        .entityName,
    ).toContain('produit');
    expect(localizeProgressTrigger(triggers[0], 'de-DE').title).not.toBe(triggers[0].title);
    expect(
      localizeProgressTrigger({ ...triggers[0], entityName: null }, 'de-DE').entityName,
    ).toBeNull();
    expect(
      localizeProgressTrigger(
        { ...triggers[0], entityName: 'Ship the next product milestone' },
        'fr-FR',
      ).entityName,
    ).toContain('produit');

    expect(describeTriggerKind('session-start', 'de-DE')).toBe('Sitzungsstart');
    expect(describeTriggerKind('milestone-checkin', 'fr-FR')).toBe('Point sur le jalon');
    expect(describeTriggerKind('deadline-risk', 'de-DE')).toBe('Fristrisiko');
    expect(describeTriggerKind('deadline-risk', 'en-US')).toBe('Deadline risk');

    expect(localizeMetricValue(12.5, 'de-DE')).toBe('12,5');
    expect(localizeMetricPercent(42.4, 'en-US')).toBe('42 %');
    expect(localizeMetricPercent(42.4, 'fr-FR')).toBe('42 %');
  });
});
