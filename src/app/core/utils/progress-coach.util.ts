import {
  AppliedReschedule,
  CheckInMessage,
  Disruption,
  EnergyPeak,
  FeedbackRefinement,
  FeedbackTarget,
  Goal,
  ProgressDashboard,
  ProgressEntityAnalytics,
  ProgressFeedback,
  ProgressPreferences,
  ProgressTrigger,
  ProductivityTip,
  RankedTip,
  TailoredSuggestion,
  TipCategory,
} from '../models/progress.model';
import { DEFAULT_PROGRESS_PREFERENCES, TIP_CATEGORIES } from '../models/progress.model';
import { BreakdownPlanResult, GoalPlanItem } from '../models/goal-plan.model';
import { Task } from '../models/task.model';
import { addDaysToKey, daysBetweenKeys, isValidDayKey, localDateKey } from './goal.util';
import { disruptionsOverlapping, formatProgressDuration, weekStartKey } from './progress.util';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import {
  localizeCheckInMessage,
  localizeProductivityTips,
  localizeProgressTrigger,
  localizeSuggestion,
  translateText,
} from './ai-localization.util';

/**
 * Evidence-based productivity tips, preference and feedback tailoring,
 * proactive check-ins and smart notification triggers.
 *
 * Every decision is deterministic and local: the same dashboard, preferences,
 * feedback and clock always produce the same tips, suggestions, check-in feed
 * and trigger schedule.
 */

// ── Productivity tips catalogue ─────────────────────────────────────────────

export const PRODUCTIVITY_TIPS: ReadonlyArray<ProductivityTip> = [
  {
    id: 'timebox-first-move',
    category: 'time-boxing',
    title: 'Time-box the first move',
    summary:
      'Give the next step one fixed 25–50 minute box and stop when the bell rings instead of waiting to feel ready.',
    evidence:
      'Parkinson’s law: work expands to fill the time allowed. Short, bounded boxes lower the cost of starting and make progress visible sooner.',
    action:
      'Start the next open step as a single focus block, then log the actual minutes so the breakdown efficiency stays honest.',
  },
  {
    id: 'timebox-big-three',
    category: 'time-boxing',
    title: 'Protect no more than three deep-work blocks a day',
    summary:
      'Choose the three blocks that move active goals most, schedule them first, and let shallow work fit around them.',
    evidence:
      'Implementation intentions (“when X, I will do Y at Z”) reliably raise follow-through, while over-loaded daily plans invite abandonment.',
    action: 'Pick the top three open blocks on Breakdown and keep their start markers fixed.',
  },
  {
    id: 'environment-single-task-setup',
    category: 'environment',
    title: 'Reset the workspace for one task',
    summary:
      'Phone out of reach, one tab or document open, water within reach — remove the easiest path to distraction before the block starts.',
    evidence:
      'Situation modification is more reliable than willpower: reducing friction for focus and adding friction for distraction changes behaviour without draining self-control.',
    action:
      'Spend two minutes before the next block closing extra tabs and putting notifications out of reach.',
  },
  {
    id: 'environment-focus-ritual',
    category: 'environment',
    title: 'Anchor focus with a repeatable ritual',
    summary:
      'Use the same short cue sequence each time — clear desk, headphones, start the timer — so focus becomes a conditioned response.',
    evidence:
      'Habit-loop research (cue → routine → reward) shows that stable contextual cues automate initiation and reduce reliance on motivation.',
    action:
      'Attach one cue (headphones, a glass of water, the DeepWork timer) to every deep-work block.',
  },
  {
    id: 'switch-batch-shallow',
    category: 'switching-cost',
    title: 'Batch shallow work into two windows',
    summary:
      'Handle messages, email and admin in two bounded windows instead of letting them fragment deep-work blocks.',
    evidence:
      'Task-switching research (Leroy, 2009): attention residue lingers after an interruption, and refocusing can take many minutes, so fewer switches preserve more real focus.',
    action:
      'Set two 15–25 minute shallow-work windows and keep the blocks between them switch-free.',
  },
  {
    id: 'switch-capture-open-loops',
    category: 'switching-cost',
    title: 'Capture open loops instead of chasing them',
    summary:
      'Keep a note beside you during focus; when an unrelated thought arrives, write it down and return to the block.',
    evidence:
      'The Zeigarnik effect: unfinished intentions stay active in memory. Externalising them frees attention without acting on each one immediately.',
    action:
      'Write down the next distracting thought instead of switching to it; handle it in the next shallow-work window.',
  },
  {
    id: 'energy-peak-matching',
    category: 'energy',
    title: 'Match the hardest work to your energy peak',
    summary:
      'Schedule the most demanding blocks inside your strongest hours and leave admin for lower-energy periods.',
    evidence:
      'Time-of-day and chronotype research shows alertness and executive control vary across the day; aligning demand with capacity improves output per hour.',
    action: 'Move the highest-priority open step into your selected energy peak window.',
  },
  {
    id: 'energy-recover-before-depletion',
    category: 'energy',
    title: 'Recover before depletion, not after',
    summary:
      'Take a short break before continuous focus exceeds your break threshold, even when the work feels like it is flowing.',
    evidence:
      'Attention-rest research (e.g. Attention Restoration Theory) and ultradian rhythm findings show brief recovery prevents the slow decline of focus quality.',
    action: 'Stand up, look away from the screen and move for a few minutes between blocks.',
  },
  {
    id: 'energy-sustainable-ceiling',
    category: 'energy',
    title: 'Keep a sustainable daily deep-work ceiling',
    summary:
      'Protect a repeatable number of focus hours instead of borrowing from tomorrow with an exhausting marathon day.',
    evidence:
      'Deliberate-practice research on experts finds that sustained improvement comes from limited, well-recovered daily practice rather than occasional extreme days.',
    action: 'If a day runs long, stop at the next break and move remaining blocks to tomorrow.',
  },
  {
    id: 'recovery-shutdown-ritual',
    category: 'recovery',
    title: 'Close the day with a shutdown ritual',
    summary:
      'Write tomorrow’s first block and a short done list so unfinished work stops competing for attention after hours.',
    evidence:
      'Unfinished goals remain mentally active until a concrete plan exists; a shutdown ritual reduces rumination and supports next-day re-entry.',
    action:
      'Before closing DeepWork, check the next day’s first open block and note one thing that moved.',
  },
];

const ENERGY_LABELS: Record<EnergyPeak, string> = {
  morning: 'morning',
  afternoon: 'afternoon',
  evening: 'evening',
};

const ENVIRONMENT_LABELS: Record<ProgressPreferences['workEnvironment'], string> = {
  'quiet-room': 'a quiet room',
  'home-office': 'a home office',
  'shared-office': 'a shared office',
  cafe: 'a café',
  other: 'your current workspace',
};

function energyPeakOfHour(hour: number): EnergyPeak {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  return 'evening';
}

function ensureCategory(preferences: ProgressPreferences, category: TipCategory): TipCategory[] {
  const current = preferences.tipCategories ?? [];
  if (current.includes(category)) return [...current];
  return [
    ...TIP_CATEGORIES.map((entry) => entry.key).filter(
      (key) => current.includes(key) || key === category,
    ),
  ];
}

export interface TipSignal {
  relevance: number;
  reason: string;
}

/**
 * Ranks the evidence-based tips for the current data and preferences. Only the
 * categories the user enabled are returned; each tip carries a plain-language
 * reason tied to an actual signal wherever one exists.
 */
export function selectProductivityTips(
  dashboard: ProgressDashboard,
  preferences: ProgressPreferences,
  locale: SupportedLocale = getActiveLocale(),
): RankedTip[] {
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const enabled = new Set(
    prefs.tipCategories.length > 0 ? prefs.tipCategories : TIP_CATEGORIES.map((t) => t.key),
  );
  const macro = dashboard.macro;
  const goalStatuses = dashboard.goals.map((ga) => ga.entity);
  const behindOrAtRisk = goalStatuses.filter(
    (entity) => entity.status.key === 'behind' || entity.status.key === 'at-risk',
  );
  const overdueTasks = dashboard.tasks.filter(
    (ta) => !ta.entity.done && ta.task.deadline !== null && ta.task.deadline < dashboard.today,
  );
  const estimateOverruns = dashboard.bottlenecks.filter((entry) => entry.kind === 'estimate');
  const observedPeak = macro.peakHour !== null ? energyPeakOfHour(macro.peakHour) : null;
  const peakMismatch = observedPeak !== null && observedPeak !== prefs.energyPeak;
  const signals = new Map<string, TipSignal>();

  const addSignal = (id: string, relevance: number, reason: string) => {
    const existing = signals.get(id);
    if (!existing || relevance > existing.relevance) {
      signals.set(id, { relevance, reason });
    }
  };

  // Time-boxing tips
  addSignal(
    'timebox-first-move',
    55 + (behindOrAtRisk.length > 0 ? 20 : 0) + (estimateOverruns.length > 0 ? 12 : 0),
    behindOrAtRisk.length > 0
      ? `${behindOrAtRisk.length} goal${behindOrAtRisk.length === 1 ? '' : 's'} behind or at risk — ${prefs.focusBlockMinutes}-minute boxes make the next step startable.`
      : `Your focus blocks are set to ${prefs.focusBlockMinutes} minutes; bounded boxes keep the first move small.`,
  );
  addSignal(
    'timebox-big-three',
    44 + (prefs.planningIntensity === 'ambitious' ? 12 : 0) + (behindOrAtRisk.length > 1 ? 10 : 0),
    behindOrAtRisk.length > 1
      ? `Several goals need attention at once — cap the day at the three blocks that matter most.`
      : `Planning intensity is ${prefs.planningIntensity}; keeping the day to three key blocks protects follow-through.`,
  );

  // Environment tips
  addSignal(
    'environment-single-task-setup',
    48 + (macro.interruptedShare > 15 ? 18 : 0),
    macro.interruptedShare > 15
      ? `${macro.interruptedShare}% of focus sessions were interrupted — removing cues to distraction helps most.`
      : `You work in ${ENVIRONMENT_LABELS[prefs.workEnvironment]}; a two-minute reset prepares it for one task.`,
  );
  addSignal(
    'environment-focus-ritual',
    42,
    macro.streakDays >= 3
      ? `You are on a ${macro.streakDays}-day focus streak — a stable cue protects the habit.`
      : `A repeatable start ritual makes focus easier to enter in ${ENVIRONMENT_LABELS[prefs.workEnvironment]}.`,
  );

  // Switching-cost tips
  addSignal(
    'switch-batch-shallow',
    46 + (macro.interruptedShare > 15 ? 24 : 0) + (prefs.batchShallowWork ? 0 : 14),
    !prefs.batchShallowWork
      ? `Shallow-work batching is off — grouping messages and admin reduces context switches.`
      : macro.interruptedShare > 15
        ? `${macro.interruptedShare}% of sessions were interrupted; batching shallow work cuts the biggest source of switches.`
        : `Batching shallow work into two windows protects the blocks between them from context switching.`,
  );
  addSignal(
    'switch-capture-open-loops',
    40 + (macro.interruptedShare > 10 ? 12 : 0),
    macro.interruptedShare > 10
      ? `Interruptions are showing up in your sessions — capturing stray thoughts keeps them from taking over.`
      : `Writing down stray thoughts keeps open loops from pulling attention away mid-block.`,
  );

  // Energy tips
  addSignal(
    'energy-peak-matching',
    52 + (peakMismatch ? 26 : 0),
    peakMismatch && macro.peakHour !== null
      ? `Most focus time lands around ${String(macro.peakHour).padStart(2, '0')}:00, outside your ${ENERGY_LABELS[prefs.energyPeak]} peak.`
      : `Your energy peak is set to ${ENERGY_LABELS[prefs.energyPeak]}; put the hardest block inside it.`,
  );
  addSignal(
    'energy-recover-before-depletion',
    46 + (macro.interruptedShare > 20 ? 10 : 0),
    `Recovery is set every ${prefs.breakEveryMinutes} minutes of focus; take the break before attention drains.`,
  );
  addSignal(
    'energy-sustainable-ceiling',
    38 + (macro.streakDays >= 5 ? 14 : 0),
    macro.streakDays >= 5
      ? `${macro.streakDays} consecutive focus days — protect recovery so the streak stays sustainable.`
      : `A steady daily ceiling beats occasional marathon days for long-running goals.`,
  );

  // Recovery tips
  addSignal(
    'recovery-shutdown-ritual',
    40 + (overdueTasks.length > 0 ? 10 : 0),
    overdueTasks.length > 0
      ? `${overdueTasks.length} task${overdueTasks.length === 1 ? '' : 's'} overdue — a written shutdown plan reduces next-morning friction.`
      : `A short shutdown ritual closes open loops and sets up tomorrow's first block.`,
  );

  const order = new Map(PRODUCTIVITY_TIPS.map((tip, index) => [tip.id, index]));
  const ranked = PRODUCTIVITY_TIPS.filter((tip) => enabled.has(tip.category))
    .map<RankedTip>((tip) => {
      const signal = signals.get(tip.id) ?? {
        relevance: 30,
        reason: 'Evidence-based strategy for deep work.',
      };
      return {
        ...tip,
        relevance: Math.min(100, signal.relevance),
        reason: signal.reason,
      };
    })
    .toSorted(
      (a, b) => b.relevance - a.relevance || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
    );
  return locale === 'en-US' ? ranked : localizeProductivityTips(ranked, locale);
}

// ── Feedback tailoring ──────────────────────────────────────────────────────

interface FeedbackRule {
  pattern: RegExp;
  /** When this also matches, the rule yields to a more specific one. */
  exclude?: RegExp;
  title: string;
  rationale: string;
  patch: (preferences: ProgressPreferences) => Partial<ProgressPreferences>;
}

const FEEDBACK_RULES: ReadonlyArray<FeedbackRule> = [
  {
    pattern: /(morning|early|before noon|dawn)/i,
    title: 'Move the energy peak to the morning',
    rationale: 'Your note points to stronger focus early in the day.',
    patch: () => ({ energyPeak: 'morning' }),
  },
  {
    pattern: /(afternoon|post-lunch|midday|mid-day)/i,
    title: 'Move the energy peak to the afternoon',
    rationale: 'Your note points to stronger focus in the afternoon.',
    patch: () => ({ energyPeak: 'afternoon' }),
  },
  {
    pattern: /(evening|night|late)/i,
    title: 'Move the energy peak to the evening',
    rationale: 'Your note points to stronger focus later in the day.',
    patch: () => ({ energyPeak: 'evening' }),
  },
  {
    pattern: /(shorter|too long|short block|25|tiny|smaller)/i,
    title: 'Shorten focus blocks to 25 minutes',
    rationale: 'You asked for smaller, easier-to-start blocks.',
    patch: () => ({ focusBlockMinutes: 25 }),
  },
  {
    pattern: /(longer|deep block|long block|90|extended)/i,
    title: 'Lengthen focus blocks to 50 minutes',
    rationale: 'You asked for longer uninterrupted stretches.',
    patch: () => ({ focusBlockMinutes: 50 }),
  },
  {
    pattern: /(break|rest|pause|recover|stretch)/i,
    title: 'Bring recovery breaks forward',
    rationale: 'Your note mentions needing recovery sooner.',
    patch: (prefs) => ({ breakEveryMinutes: prefs.breakEveryMinutes === 45 ? 30 : 45 }),
  },
  {
    pattern:
      /(fewer|less|quiet|mute|reduce|too many).*(notification|remind|alert)|(notification|remind|alert).*(fewer|less|quiet|too many)/i,
    title: 'Reduce session-start notifications',
    rationale: 'You asked for fewer interruptions from notifications.',
    patch: () => ({ notifySessionStart: false }),
  },
  {
    pattern:
      /(earlier|advance|ahead|lead|more time).*(remind|notification|alert|deadline|risk)|(remind|notification|alert).*(earlier|lead|ahead)/i,
    title: 'Start deadline-risk reminders earlier',
    rationale: 'You want more warning before a deadline is at risk.',
    patch: () => ({ reminderLeadDays: 5 }),
  },
  {
    pattern: /(batch|shallow|email|slack|context|switch)/i,
    title: 'Batch shallow work and protect against switching',
    rationale: 'Your note mentions shallow work or context switching.',
    patch: (prefs) => ({
      batchShallowWork: true,
      tipCategories: ensureCategory(prefs, 'switching-cost'),
    }),
  },
  {
    pattern: /(quiet|noise|headphone|environment|desk|phone|distract)/i,
    title: 'Optimise the focus environment',
    rationale: 'Your note mentions the workspace or distractions.',
    patch: (prefs) => ({ tipCategories: ensureCategory(prefs, 'environment') }),
  },
  {
    pattern: /(overwhelm|too much|pressure|busy|overload|gentle|lighter)/i,
    title: 'Right-size the plan to a gentler load',
    rationale: 'Your note suggests the current load feels heavy.',
    patch: () => ({ planningIntensity: 'gentle' }),
  },
  {
    pattern: /(ambitious|stretch|more challenge|push)/i,
    title: 'Raise planning intensity',
    rationale: 'You asked for a more ambitious routine.',
    patch: () => ({ planningIntensity: 'ambitious' }),
  },
  {
    pattern: /(weekly|once a week|less frequent)/i,
    title: 'Switch check-ins to weekly',
    rationale: 'You asked for less frequent check-ins.',
    patch: () => ({ checkInCadence: 'weekly' }),
  },
  {
    pattern: /(daily check|daily review|check.?in|every day|each day)/i,
    exclude: /(weekly|once a week|less frequent)/i,
    title: 'Keep daily check-ins on',
    rationale: 'You mentioned wanting regular daily check-ins.',
    patch: () => ({ checkInCadence: 'daily' }),
  },
];

function fallbackPatchFor(
  target: FeedbackTarget,
  preferences: ProgressPreferences,
): { title: string; rationale: string; patch: Partial<ProgressPreferences> } {
  switch (target) {
    case 'schedule':
      return {
        title: 'Try a gentler schedule shape',
        rationale: 'Shorter boxes and a gentler daily load make schedule feedback easy to act on.',
        patch:
          preferences.focusBlockMinutes !== 25
            ? { focusBlockMinutes: 25 }
            : { planningIntensity: 'gentle' },
      };
    case 'energy':
      return {
        title: 'Adjust the recovery threshold',
        rationale: 'Small changes to break timing make energy feedback measurable.',
        patch: { breakEveryMinutes: preferences.breakEveryMinutes === 45 ? 30 : 45 },
      };
    case 'environment':
      return {
        title: 'Add environment strategies to your tips',
        rationale: 'Enabling environment tips turns workspace feedback into concrete setup steps.',
        patch: { tipCategories: ensureCategory(preferences, 'environment') },
      };
    case 'notifications':
      return {
        title: 'Tune reminder lead time',
        rationale: 'Adjusting reminder lead time changes how early deadline risk reaches you.',
        patch: { reminderLeadDays: preferences.reminderLeadDays >= 5 ? 3 : 5 },
      };
    case 'breakdown':
      return {
        title: 'Refine focus-block length',
        rationale: 'Breakdown feedback is easiest to test with one block-length change.',
        patch: {
          focusBlockMinutes: preferences.focusBlockMinutes === 25 ? 50 : 25,
        },
      };
    case 'routine':
    default:
      return {
        title: 'Adjust check-in cadence',
        rationale: 'Routine feedback can be tested by changing how often check-ins arrive.',
        patch: {
          checkInCadence: preferences.checkInCadence === 'daily' ? 'weekly' : 'daily',
        },
      };
  }
}

function isPatchApplied(
  preferences: ProgressPreferences,
  patch: Partial<ProgressPreferences>,
): boolean {
  return Object.entries(patch).every(([key, value]) => {
    const current = preferences[key as keyof ProgressPreferences];
    if (Array.isArray(value) && Array.isArray(current)) {
      return (
        value.length === current.length &&
        value.every((entry) => (current as unknown[]).includes(entry))
      );
    }
    return current === value;
  });
}

function mergePatches(
  preferences: ProgressPreferences,
  patches: Array<Partial<ProgressPreferences>>,
): Partial<ProgressPreferences> {
  const merged: Partial<ProgressPreferences> = {};
  for (const patch of patches) {
    Object.assign(merged, patch);
    if (patch.tipCategories) {
      merged.tipCategories = [...patch.tipCategories];
    }
  }
  return merged;
}

/**
 * Turns one captured piece of feedback into a concrete, applicable preference
 * refinement. Keyword rules are deterministic; a target-specific fallback
 * ensures every piece of feedback produces a testable adjustment (unless it
 * was marked as working well, which is kept as-is).
 */
export function refineFromFeedback(
  feedback: ProgressFeedback,
  preferences: ProgressPreferences,
  locale: SupportedLocale = getActiveLocale(),
): FeedbackRefinement {
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const base = { id: `feedback:${feedback.id}`, feedbackId: feedback.id };
  if (feedback.kind === 'worked-well') {
    const result: FeedbackRefinement = {
      ...base,
      title: 'Keep this routine',
      rationale:
        `You marked ${feedback.target} as working well` +
        `${feedback.rating > 0 ? ` (${feedback.rating}/5)` : ''} - current settings stay unchanged.`,
      patch: {},
      applied: true,
    };
    return locale === 'en-US' ? result : localizeSuggestion(result, locale);
  }
  const message = (feedback.message ?? '').trim();
  const matched = message
    ? FEEDBACK_RULES.filter(
        (rule) => rule.pattern.test(message) && !(rule.exclude && rule.exclude.test(message)),
      )
    : [];
  let patch = mergePatches(
    prefs,
    matched.map((rule) => rule.patch(prefs)),
  );
  let title = matched[0]?.title ?? '';
  let rationale = matched.map((rule) => rule.rationale).join(' ');
  if (Object.keys(patch).length === 0) {
    const fallback = fallbackPatchFor(feedback.target, prefs);
    patch = fallback.patch;
    title = fallback.title;
    rationale = message
      ? `${fallback.rationale} Based on: “${message.slice(0, 90)}”.`
      : fallback.rationale;
  }
  const result: FeedbackRefinement = {
    ...base,
    title,
    rationale,
    patch,
    applied: isPatchApplied(prefs, patch),
  };
  return locale === 'en-US' ? result : localizeSuggestion(result, locale);
}

export function buildFeedbackRefinements(
  feedback: readonly ProgressFeedback[] | undefined,
  preferences: ProgressPreferences,
  locale: SupportedLocale = getActiveLocale(),
): FeedbackRefinement[] {
  return (feedback ?? [])
    .filter(Boolean)
    .toSorted(
      (a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.id.localeCompare(b.id),
    )
    .map((entry) => refineFromFeedback(entry, preferences, locale));
}

// ── Tailored suggestions ────────────────────────────────────────────────────

export interface TailoringInput {
  today: string;
  dashboard: ProgressDashboard;
  preferences: ProgressPreferences;
  feedback: readonly ProgressFeedback[];
  disruptions?: readonly Disruption[];
  sentTriggerKeys?: Iterable<string>;
  appliedReschedules?: readonly AppliedReschedule[];
  /** Target locale for generated suggestions; defaults to active session locale. */
  locale?: SupportedLocale;
}

function suggestion(
  id: string,
  title: string,
  rationale: string,
  category: TailoredSuggestion['category'],
  source: TailoredSuggestion['source'],
  patch: Partial<ProgressPreferences>,
  preferences: ProgressPreferences,
): TailoredSuggestion {
  return {
    id,
    title,
    rationale,
    category,
    source,
    patch,
    applied: isPatchApplied(preferences, patch),
  };
}

/** Preference, analytics and feedback-driven refinements for the deep-work routine. */
export function buildTailoredSuggestions(input: TailoringInput): TailoredSuggestion[] {
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...input.preferences };
  const macro = input.dashboard.macro;
  const today = isValidDayKey(input.today) ? input.today : input.dashboard.today;
  const result: TailoredSuggestion[] = [];

  // 1. Energy peak observed from real session times.
  if (macro.peakHour !== null) {
    const observed = energyPeakOfHour(macro.peakHour);
    if (observed !== prefs.energyPeak) {
      result.push(
        suggestion(
          'analytics:energy-peak',
          `Align energy peak with ${observed} focus`,
          `Most of your focus time lands around ${String(macro.peakHour).padStart(2, '0')}:00, while your energy peak is set to ${ENERGY_LABELS[prefs.energyPeak]}.`,
          'energy',
          'analytics',
          { energyPeak: observed },
          prefs,
        ),
      );
    }
  }

  // 2. Interrupted sessions → batch shallow work and enable switching-cost tips.
  if (macro.interruptedShare > 15) {
    result.push(
      suggestion(
        'analytics:interruptions',
        'Batch shallow work to cut switching costs',
        `${macro.interruptedShare}% of focus sessions were interrupted. Batching messages and admin into two windows protects deep-work blocks.`,
        'environment',
        'analytics',
        { batchShallowWork: true, tipCategories: ensureCategory(prefs, 'switching-cost') },
        prefs,
      ),
    );
  }

  // 3. Behind or at-risk goals → earlier deadline-risk reminders.
  const riskyGoals = input.dashboard.goals.filter(
    (ga) =>
      !ga.goal.completedAt &&
      (ga.entity.status.key === 'behind' || ga.entity.status.key === 'at-risk'),
  );
  if (riskyGoals.length > 0) {
    const lead = Math.max(prefs.reminderLeadDays, 5);
    result.push(
      suggestion(
        'analytics:deadline-risk',
        'Start deadline-risk reminders earlier',
        `${riskyGoals.length} goal${riskyGoals.length === 1 ? '' : 's'} behind or at risk. Starting risk reminders ${lead} days before the target leaves room to adapt.`,
        'notifications',
        'analytics',
        { reminderLeadDays: lead },
        prefs,
      ),
    );
  }

  // 4. Estimate overruns → shrink blocks / gentle load.
  if (input.dashboard.bottlenecks.some((entry) => entry.kind === 'estimate')) {
    const patch: Partial<ProgressPreferences> =
      prefs.focusBlockMinutes !== 25 ? { focusBlockMinutes: 25 } : { planningIntensity: 'gentle' };
    result.push(
      suggestion(
        'analytics:estimation',
        'Shrink the next blocks',
        'Some action blocks are taking noticeably longer than estimated; smaller boxes surface variance sooner and keep the breakdown honest.',
        'breakdown',
        'analytics',
        patch,
        prefs,
      ),
    );
  }

  // 5. Overdue tasks or several at-risk goals while planning ambitiously.
  const overdueTasks = input.dashboard.tasks.filter(
    (ta) => !ta.entity.done && ta.task.deadline !== null && ta.task.deadline < today,
  );
  if (
    prefs.planningIntensity === 'ambitious' &&
    (overdueTasks.length > 0 || riskyGoals.length > 1)
  ) {
    result.push(
      suggestion(
        'analytics:plan-load',
        'Right-size the daily plan',
        `${overdueTasks.length} overdue task${overdueTasks.length === 1 ? '' : 's'} and ${riskyGoals.length} at-risk goal${riskyGoals.length === 1 ? '' : 's'} suggest a gentler daily load is more sustainable right now.`,
        'schedule',
        'analytics',
        { planningIntensity: 'gentle' },
        prefs,
      ),
    );
  }

  // 6. Disruptions in the remaining window → make sure risk notifications are on.
  const upcomingDisruptions = disruptionsOverlapping(
    input.disruptions,
    today,
    addDaysToKey(today, 30),
  );
  if (upcomingDisruptions.length > 0 && !prefs.notifyDeadlineRisk) {
    result.push(
      suggestion(
        'analytics:disruption-risk',
        'Turn deadline-risk notifications back on',
        `${upcomingDisruptions.length} disruption${upcomingDisruptions.length === 1 ? '' : 's'} fall in the next 30 days; risk reminders help you spot slipped deadlines early.`,
        'notifications',
        'analytics',
        { notifyDeadlineRisk: true },
        prefs,
      ),
    );
  }

  // 7. Workflow notes captured in preferences feed the same deterministic rules.
  const notes = (prefs.workflowNotes ?? '').trim();
  if (notes) {
    const pseudoFeedback: ProgressFeedback = {
      id: 'workflow-notes',
      createdAt: '',
      kind: 'adjust',
      target: 'routine',
      rating: 3,
      message: notes,
    };
    const refinement = refineFromFeedback(pseudoFeedback, prefs);
    if (!refinement.applied && Object.keys(refinement.patch).length > 0) {
      result.push(
        suggestion(
          'preferences:workflow-notes',
          refinement.title,
          `Captured from your workflow notes: ${refinement.rationale}`,
          'routine',
          'preferences',
          refinement.patch,
          prefs,
        ),
      );
    }
  }

  // 8. Feedback loop refinements.
  for (const refinement of buildFeedbackRefinements(input.feedback, prefs)) {
    if (Object.keys(refinement.patch).length === 0) continue;
    const category: TailoredSuggestion['category'] =
      'focusBlockMinutes' in refinement.patch
        ? 'breakdown'
        : 'energyPeak' in refinement.patch
          ? 'energy'
          : 'breakEveryMinutes' in refinement.patch
            ? 'energy'
            : 'batchShallowWork' in refinement.patch || 'tipCategories' in refinement.patch
              ? 'environment'
              : 'reminderLeadDays' in refinement.patch ||
                  'notifySessionStart' in refinement.patch ||
                  'notifyMilestoneCheckIn' in refinement.patch
                ? 'notifications'
                : 'routine';
    result.push(
      suggestion(
        refinement.id,
        refinement.title,
        refinement.rationale,
        category,
        'feedback',
        refinement.patch,
        prefs,
      ),
    );
  }

  // Deduplicate by id while keeping the first (higher-priority) occurrence.
  const seen = new Set<string>();
  const deduped = result.filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
  const locale = input.locale ?? getActiveLocale();
  return locale === 'en-US' ? deduped : deduped.map((entry) => localizeSuggestion(entry, locale));
}

// ── Tailored routine ────────────────────────────────────────────────────────

export interface RoutineStep {
  key: string;
  time: string;
  title: string;
  detail: string;
  kind: 'ritual' | 'focus' | 'break';
}

export function parseClockMinutes(value: string | null | undefined, fallback = 0): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback;
  return hours * 60 + minutes;
}

export function formatClockMinutes(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

const INTENSITY_BLOCKS: Record<ProgressPreferences['planningIntensity'], number> = {
  gentle: 2,
  balanced: 3,
  ambitious: 4,
};

/** A deterministic day rhythm tailored to the user's preferences. */
export function buildTailoredRoutine(
  preferences: ProgressPreferences,
  dashboard: ProgressDashboard,
  locale: SupportedLocale = getActiveLocale(),
): RoutineStep[] {
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const start = parseClockMinutes(prefs.preferredStartTime, 9 * 60);
  const block = Math.max(5, Math.min(240, Math.round(prefs.focusBlockMinutes || 25)));
  const pause = Math.max(5, Math.min(180, Math.round(prefs.breakEveryMinutes || 50)));
  const count = INTENSITY_BLOCKS[prefs.planningIntensity] ?? 3;
  const steps: RoutineStep[] = [];
  let cursor = start;

  steps.push({
    key: 'setup',
    time: formatClockMinutes(cursor),
    title: 'Setup ritual & single-task workspace',
    detail: `${ENVIRONMENT_LABELS[prefs.workEnvironment]} reset, phone away, first block picked from Breakdown.`,
    kind: 'ritual',
  });
  cursor += 10;

  for (let index = 0; index < count; index++) {
    const isPeakBlock = index === 0;
    const label =
      prefs.energyPeak === 'morning'
        ? 'morning peak'
        : prefs.energyPeak === 'afternoon'
          ? 'afternoon peak'
          : 'evening peak';
    steps.push({
      key: `focus-${index + 1}`,
      time: formatClockMinutes(cursor),
      title: `Deep-work block ${index + 1} · ${formatProgressDuration(block)}`,
      detail: isPeakBlock
        ? `Hardest open step first — matches your ${label}.`
        : prefs.batchShallowWork
          ? 'One task only; capture stray thoughts instead of switching.'
          : 'One task only; close extra tabs before starting.',
      kind: 'focus',
    });
    cursor += block;
    steps.push({
      key: `break-${index + 1}`,
      time: formatClockMinutes(cursor),
      title: `Recovery break · ${formatProgressDuration(pause >= 50 ? 10 : pause >= 30 ? 5 : 5)}`,
      detail: prefs.batchShallowWork
        ? 'Stand up, look away, water — shallow work waits for its window.'
        : 'Stand up, look away and reset attention before the next block.',
      kind: 'break',
    });
    cursor += pause >= 50 ? 10 : 5;
  }

  steps.push({
    key: 'shutdown',
    time: formatClockMinutes(cursor),
    title: 'Shutdown ritual & done list',
    detail: `Note one thing that moved${dashboard.macro.streakDays > 0 ? ` · ${dashboard.macro.streakDays}-day streak protected` : ''}; pick tomorrow's first block.`,
    kind: 'ritual',
  });
  return locale === 'en-US'
    ? steps
    : steps.map((step) => ({
        ...step,
        title: translateText(step.title, locale),
        detail: translateText(step.detail, locale),
      }));
}

// ── Proactive check-ins and smart notification triggers ─────────────────────

export interface CoachInput {
  today: string;
  now: Date;
  dashboard: ProgressDashboard;
  plan: BreakdownPlanResult;
  goals: Goal[];
  tasks: Task[];
  disruptions: Disruption[];
  preferences: ProgressPreferences;
  feedback: ProgressFeedback[];
  sentTriggerKeys: Iterable<string>;
  appliedReschedules?: readonly AppliedReschedule[];
  /** Target locale for generated messages; defaults to the active session locale. */
  locale?: SupportedLocale;
}

function nextOpenMilestone(ga: ProgressDashboard['goals'][number]): ProgressEntityAnalytics | null {
  const candidates = ga.items.filter(
    (item) =>
      !item.done && item.endDate !== null && (item.kind === 'milestone' || item.depth === 0),
  );
  if (candidates.length > 0) {
    return candidates.toSorted(
      (a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? '') || a.depth - b.depth,
    )[0];
  }
  return ga.items.find((item) => !item.done) ?? null;
}

/** Deterministic proactive check-in feed shown on the progress page. */
export function buildCheckInFeed(input: CoachInput): CheckInMessage[] {
  const { dashboard, plan, preferences } = input;
  const today = isValidDayKey(input.today) ? input.today : dashboard.today;
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const messages: CheckInMessage[] = [];
  const activeGoals = dashboard.goals.filter((ga) => !ga.goal.completedAt);

  // Today's planned blocks and logged Pomodoro steps.
  const todayBlocks = (plan.plans ?? []).flatMap((goalPlan) =>
    goalPlan.leaves.flatMap((leaf) =>
      leaf.sessions
        .filter((session) => session.date === today)
        .map((session) => ({ leaf, session })),
    ),
  );
  const todayDone = todayBlocks.filter((entry) => entry.leaf.done).length;

  if (todayBlocks.length > 0) {
    messages.push({
      id: `session:${today}`,
      kind: 'session',
      tone: todayDone >= todayBlocks.length ? 'positive' : 'neutral',
      title: `Today's focus plan: ${todayDone}/${todayBlocks.length} block${todayBlocks.length === 1 ? '' : 's'} done`,
      body:
        todayDone >= todayBlocks.length
          ? 'Every block scheduled for today is complete. Close the day with a short shutdown ritual.'
          : `Next up: ${todayBlocks.find((entry) => !entry.leaf.done)?.leaf.name ?? 'review the plan'}. Start with one ${prefs.focusBlockMinutes}-minute box.`,
      entityId: null,
      entityName: null,
    });
  } else if (activeGoals.length > 0) {
    messages.push({
      id: `session:${today}`,
      kind: 'session',
      tone: 'neutral',
      title: 'No focus block scheduled today',
      body: 'Pick the next open action block on Breakdown or start one small step to keep momentum.',
      entityId: activeGoals[0].goal.id,
      entityName: activeGoals[0].goal.name,
    });
  }

  // Next milestone check-ins for active goals.
  const upcoming = activeGoals
    .map((ga) => ({ ga, item: nextOpenMilestone(ga) }))
    .filter(
      (entry): entry is { ga: ProgressDashboard['goals'][number]; item: ProgressEntityAnalytics } =>
        entry.item !== null,
    )
    .toSorted((a, b) => (a.item.endDate ?? '').localeCompare(b.item.endDate ?? ''))
    .slice(0, 3);
  for (const { ga, item } of upcoming) {
    const daysLeft = item.endDate ? daysBetweenKeys(today, item.endDate) : null;
    const tone: CheckInMessage['tone'] =
      item.status.key === 'behind' || item.status.key === 'at-risk' ? 'warning' : 'neutral';
    const dueText =
      daysLeft === null
        ? 'no target date yet'
        : daysLeft < 0
          ? `target passed ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago`
          : daysLeft === 0
            ? 'due today'
            : `due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
    messages.push({
      id: `milestone:${ga.goal.id}:${item.id}`,
      kind: 'milestone',
      tone,
      title: `Milestone check-in: ${item.name}`,
      body: `${ga.goal.name} — ${item.completionPercent}% complete (${item.completedUnits}/${item.totalUnits} units), ${dueText}.`,
      entityId: item.id,
      entityName: item.name,
    });
  }

  // Deadline / velocity risk callouts.
  for (const ga of activeGoals) {
    const entity = ga.entity;
    if (entity.status.key !== 'behind' && entity.status.key !== 'at-risk') continue;
    messages.push({
      id: `risk:${ga.goal.id}`,
      kind: 'deadline-risk',
      tone: 'warning',
      title: `Deadline risk: ${ga.goal.name}`,
      body: entity.bottleneck ?? entity.forecast.recommendation,
      entityId: ga.goal.id,
      entityName: ga.goal.name,
    });
  }

  // Recent adaptive reschedules.
  for (const applied of (input.appliedReschedules ?? []).slice(0, 2)) {
    messages.push({
      id: `reschedule:${applied.id}`,
      kind: 'reschedule',
      tone: 'neutral',
      title: 'Schedule adapted',
      body: `${applied.summary} (${applied.appliedAt.slice(0, 10)}).`,
      entityId: applied.goalAdjustments[0]?.goalId ?? null,
      entityName: applied.goalAdjustments[0]?.goalName ?? null,
    });
  }

  // Positive momentum.
  const aheadGoals = activeGoals.filter((ga) => ga.entity.status.key === 'ahead');
  if (dashboard.macro.streakDays >= 2 || aheadGoals.length > 0) {
    const parts: string[] = [];
    if (dashboard.macro.streakDays >= 2) {
      parts.push(`You are on a ${dashboard.macro.streakDays}-day focus streak`);
    }
    if (aheadGoals.length > 0) {
      parts.push(`${aheadGoals.length} goal${aheadGoals.length === 1 ? '' : 's'} ahead of plan`);
    }
    messages.push({
      id: 'encouragement',
      kind: 'encouragement',
      tone: 'positive',
      title: 'Momentum is building',
      body: `${parts.join(' · ')}. ${dashboard.macro.totalDeepWorkHours}h of deep work logged all-time.`,
      entityId: aheadGoals[0]?.goal.id ?? null,
      entityName: aheadGoals[0]?.goal.name ?? null,
    });
  }

  if (messages.length === 0) {
    messages.push({
      id: 'empty',
      kind: 'encouragement',
      tone: 'neutral',
      title: 'No check-ins yet',
      body: 'Track a goal or finish a focus session and proactive check-ins will appear here as your plan takes shape.',
      entityId: null,
      entityName: null,
    });
  }
  const limited = messages.slice(0, 10);
  const locale = input.locale ?? getActiveLocale();
  return locale === 'en-US'
    ? limited
    : limited.map((message) => localizeCheckInMessage(message, locale));
}

/**
 * Produces the smart notification schedule: session starts on today's rhythm,
 * milestone / cadence check-ins, and impending deadline risks for goals and
 * tasks. Triggers carry stable idempotency keys so each fires once.
 */
export function buildProactiveTriggers(input: CoachInput): ProgressTrigger[] {
  const { dashboard, plan, preferences } = input;
  const today = isValidDayKey(input.today) ? input.today : dashboard.today;
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const now =
    input.now instanceof Date && !Number.isNaN(input.now.getTime()) ? input.now : new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const checkInTime = formatClockMinutes(parseClockMinutes(prefs.checkInTime, 9 * 60));
  const triggers = new Map<string, ProgressTrigger>();
  const activeGoals = dashboard.goals.filter((ga) => !ga.goal.completedAt);
  const leadDays = Math.max(1, Math.round(prefs.reminderLeadDays || 3));

  const add = (trigger: ProgressTrigger) => {
    if (!triggers.has(trigger.key)) triggers.set(trigger.key, trigger);
  };

  // 1. Session starts.
  if (prefs.notifySessionStart) {
    const todaySessions: Array<{
      goal: ProgressDashboard['goals'][number];
      leaf: GoalPlanItem;
      startMin: number;
      endMin: number;
    }> = [];
    let anyScheduledToday = false;
    for (const ga of activeGoals) {
      const goalPlan = plan.planByGoalId.get(ga.goal.id);
      if (!goalPlan) continue;
      for (const leaf of goalPlan.leaves) {
        if (leaf.done) continue;
        for (const session of leaf.sessions) {
          if (session.date !== today) continue;
          anyScheduledToday = true;
          if (session.startMin < nowMinutes) continue;
          todaySessions.push({
            goal: ga,
            leaf,
            startMin: session.startMin,
            endMin: session.endMin,
          });
        }
      }
    }
    todaySessions.sort((a, b) => a.startMin - b.startMin || a.leaf.name.localeCompare(b.leaf.name));
    for (const entry of todaySessions.slice(0, 3)) {
      const risky =
        entry.goal.entity.status.key === 'behind' || entry.goal.entity.status.key === 'at-risk';
      add({
        key: `session-start:${entry.goal.goal.id}:${entry.leaf.id}:${today}:${entry.startMin}`,
        kind: 'session-start',
        title: `Start: ${entry.leaf.name}`,
        body: `${entry.goal.goal.name} · ${formatProgressDuration(entry.endMin - entry.startMin)} focus block at ${formatClockMinutes(entry.startMin)}.`,
        entityId: entry.leaf.id,
        entityName: entry.leaf.name,
        dueDate: today,
        dueTime: formatClockMinutes(entry.startMin),
        priority: risky ? 'high' : 'normal',
        reason: 'Planned focus block on today’s breakdown.',
        tag: `deepwork-progress-session:${entry.leaf.id}`,
      });
    }
    if (!anyScheduledToday && activeGoals.length > 0) {
      const top = activeGoals.toSorted(
        (a, b) =>
          Number(b.entity.status.key === 'behind' || b.entity.status.key === 'at-risk') -
            Number(a.entity.status.key === 'behind' || a.entity.status.key === 'at-risk') ||
          b.entity.completionPercent - a.entity.completionPercent,
      )[0];
      const nextLeaf = top ? nextOpenMilestone(top) : null;
      const preferredStart = formatClockMinutes(
        parseClockMinutes(prefs.preferredStartTime, 9 * 60),
      );
      add({
        key: `session-start:plan:${today}:${preferredStart}`,
        kind: 'session-start',
        title: `Start a ${prefs.focusBlockMinutes}-minute deep-work block`,
        body: nextLeaf
          ? `${top.goal.name} — next open step: ${nextLeaf.name}.`
          : 'Open Breakdown and pick the next open action block.',
        entityId: nextLeaf?.id ?? top?.goal.id ?? null,
        entityName: nextLeaf?.name ?? top?.goal.name ?? null,
        dueDate: today,
        dueTime: preferredStart,
        priority: 'normal',
        reason: 'No focus block is scheduled for the rest of today.',
        tag: 'deepwork-progress-session:plan',
      });
    }
  }

  // 2. Milestone and cadence check-ins.
  if (prefs.notifyMilestoneCheckIn) {
    if (prefs.checkInCadence === 'weekly') {
      const monday = weekStartKey(today);
      const dueDate = monday >= today ? monday : addDaysToKey(monday, 7);
      const lateGoals = activeGoals.filter(
        (ga) => ga.entity.status.key === 'behind' || ga.entity.status.key === 'at-risk',
      );
      add({
        key: `milestone-checkin:weekly:${dueDate}`,
        kind: 'milestone-checkin',
        title: 'Weekly progress check-in',
        body: `${activeGoals.length} active goal${activeGoals.length === 1 ? '' : 's'} · ${dashboard.macro.completionRate}% overall completion · ${lateGoals.length} behind or at risk.`,
        entityId: null,
        entityName: null,
        dueDate,
        dueTime: checkInTime,
        priority: 'normal',
        reason: 'Weekly check-in cadence.',
        tag: 'deepwork-progress-checkin:weekly',
      });
    } else if (prefs.checkInCadence === 'milestones') {
      for (const ga of activeGoals) {
        const item = nextOpenMilestone(ga);
        if (!item || !item.endDate) continue;
        const dueDate =
          addDaysToKey(item.endDate, -leadDays) > today
            ? addDaysToKey(item.endDate, -leadDays)
            : today;
        const risky = item.status.key === 'behind' || item.status.key === 'at-risk';
        add({
          key: `milestone-checkin:milestone:${ga.goal.id}:${item.id}:${dueDate}`,
          kind: 'milestone-checkin',
          title: `Milestone check-in: ${item.name}`,
          body: `${ga.goal.name} — ${item.completionPercent}% done (${item.completedUnits}/${item.totalUnits} units), target ${item.endDate}.`,
          entityId: item.id,
          entityName: item.name,
          dueDate,
          dueTime: checkInTime,
          priority: risky ? 'high' : 'normal',
          reason: `Milestone check-ins open ${leadDays} day${leadDays === 1 ? '' : 's'} before the target date.`,
          tag: `deepwork-progress-checkin:${item.id}`,
        });
      }
    } else {
      // Daily check-in per active goal (capped to the three most urgent).
      const ordered = [...activeGoals].toSorted((a, b) => {
        const rank = (ga: ProgressDashboard['goals'][number]) =>
          ga.entity.status.key === 'behind'
            ? 0
            : ga.entity.status.key === 'at-risk'
              ? 1
              : ga.entity.status.key === 'ahead'
                ? 3
                : 2;
        return rank(a) - rank(b) || a.goal.name.localeCompare(b.goal.name);
      });
      for (const ga of ordered.slice(0, 3)) {
        const next = nextOpenMilestone(ga);
        const risky = ga.entity.status.key === 'behind' || ga.entity.status.key === 'at-risk';
        add({
          key: `milestone-checkin:daily:${ga.goal.id}:${today}`,
          kind: 'milestone-checkin',
          title: `Daily check-in: ${ga.goal.name}`,
          body: `${ga.entity.completionPercent}% complete (${ga.entity.completedUnits}/${ga.entity.totalUnits} units). ${risky ? ga.entity.forecast.recommendation : next ? `Next: ${next.name}.` : 'Keep the pace.'}`,
          entityId: ga.goal.id,
          entityName: ga.goal.name,
          dueDate: today,
          dueTime: checkInTime,
          priority: risky ? 'high' : 'normal',
          reason: 'Daily check-in cadence.',
          tag: `deepwork-progress-checkin:${ga.goal.id}`,
        });
      }
    }
  }

  // 3. Impending deadline risks for goals and tasks.
  if (prefs.notifyDeadlineRisk) {
    for (const ga of activeGoals) {
      const entity = ga.entity;
      const statusRisk = entity.status.key === 'behind' || entity.status.key === 'at-risk';
      if (!statusRisk && !entity.forecast.willMiss) continue;
      const daysLeft = entity.targetDate ? daysBetweenKeys(today, entity.targetDate) : null;
      const dueText =
        daysLeft === null
          ? ''
          : daysLeft < 0
            ? ` Target passed ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago.`
            : daysLeft === 0
              ? ' Target is today.'
              : ` Due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`;
      add({
        key: `deadline-risk:goal:${ga.goal.id}:${today}`,
        kind: 'deadline-risk',
        title: `Deadline risk: ${ga.goal.name}`,
        body: `${entity.bottleneck ?? entity.forecast.recommendation}${dueText}`,
        entityId: ga.goal.id,
        entityName: ga.goal.name,
        dueDate: today,
        dueTime: '00:00',
        priority: 'high',
        reason: `Status is ${entity.status.label}; deadline-risk reminders are on with a ${leadDays}-day lead.`,
        tag: `deepwork-progress-risk:${ga.goal.id}`,
      });
    }
    const taskRisks = dashboard.tasks
      .filter(
        (ta) => !ta.entity.done && ta.task.deadline !== null && isValidDayKey(ta.task.deadline),
      )
      .map((ta) => ({ ta, daysLeft: daysBetweenKeys(today, ta.task.deadline!) }))
      .filter(({ daysLeft }) => daysLeft <= leadDays)
      .toSorted((a, b) => a.daysLeft - b.daysLeft || a.ta.task.title.localeCompare(b.ta.task.title))
      .slice(0, 5);
    for (const { ta, daysLeft } of taskRisks) {
      const overdue = daysLeft < 0;
      add({
        key: `deadline-risk:task:${ta.task.id}:${today}`,
        kind: 'deadline-risk',
        title: `Task deadline: ${ta.task.title}`,
        body: overdue
          ? `Was due ${ta.task.deadline} (${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago). Reschedule it or finish one small step.`
          : daysLeft === 0
            ? `Due today (${ta.task.deadline}). Protect a focus block for it.`
            : `Due in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${ta.task.deadline}). ${ta.entity.forecast.recommendation}`,
        entityId: ta.task.id,
        entityName: ta.task.title,
        dueDate: today,
        dueTime: '00:00',
        priority: overdue ? 'high' : 'normal',
        reason: `Deadline is within the ${leadDays}-day reminder lead window.`,
        tag: `deepwork-progress-risk:task:${ta.task.id}`,
      });
    }
  }

  const priorityRank: Record<ProgressTrigger['priority'], number> = { high: 0, normal: 1, low: 2 };
  const ordered = [...triggers.values()].toSorted(
    (a, b) =>
      priorityRank[a.priority] - priorityRank[b.priority] ||
      a.dueDate.localeCompare(b.dueDate) ||
      a.dueTime.localeCompare(b.dueTime) ||
      a.key.localeCompare(b.key),
  );
  const locale = input.locale ?? getActiveLocale();
  return locale === 'en-US'
    ? ordered
    : ordered.map((trigger) => localizeProgressTrigger(trigger, locale));
}

/** True while `now` is inside the user's quiet-hours window. */
export function inQuietHours(preferences: ProgressPreferences, now: Date): boolean {
  const prefs = { ...DEFAULT_PROGRESS_PREFERENCES, ...preferences };
  const start = parseClockMinutes(prefs.quietHoursStart, -1);
  const end = parseClockMinutes(prefs.quietHoursEnd, -1);
  if (start < 0 || end < 0 || start === end) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
}

/**
 * Whether a trigger should fire at `now`: due today at or after its time, or
 * overdue from an earlier day, and never inside quiet hours.
 */
export function isTriggerDue(
  trigger: ProgressTrigger,
  preferences: ProgressPreferences,
  now: Date = new Date(),
): boolean {
  if (!trigger) return false;
  if (inQuietHours(preferences, now)) return false;
  const today = localDateKey(now);
  if (!isValidDayKey(trigger.dueDate)) return false;
  if (trigger.dueDate > today) return false;
  if (trigger.dueDate < today) return true;
  const dueMinutes = parseClockMinutes(trigger.dueTime, 0);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return nowMinutes >= dueMinutes;
}

export function describeTriggerKind(
  kind: ProgressTrigger['kind'],
  locale: SupportedLocale = getActiveLocale(),
): string {
  switch (kind) {
    case 'session-start':
      return translateText('Session start', locale);
    case 'milestone-checkin':
      return translateText('Milestone check-in', locale);
    case 'deadline-risk':
      return translateText('Deadline risk', locale);
  }
}
