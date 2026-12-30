import {
  GOAL_NAME_MAX_LENGTH,
  Goal,
  GoalBreakdownMethod,
  GoalChipColor,
  GoalDomain,
  GoalFrequency,
  GoalMilestone,
  GoalStatusKey,
} from '../models/goal.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { translateText } from './ai-localization.util';

/**
 * Pure goal logic: dates, formatting, hierarchy, timeline-overlap validation,
 * progress, status chips and priority ordering.
 *
 * Everything here is deterministic and takes `today` where the answer depends
 * on the clock, so the page, the extraction engine and the unit suite all read
 * the same rules without a browser around them.
 */

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Monday-first display order, matching the rest of DeepWork's week views. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const GOAL_DOMAIN_LABELS: Record<GoalDomain, string> = {
  professional: 'Professional',
  personal: 'Personal',
};

export const GOAL_BREAKDOWN_LABELS: Record<GoalBreakdownMethod, string> = {
  'focus-blocks': 'Deep-work block plan',
  'weekly-sprints': 'Weekly sprints',
  milestones: 'Milestone ladder',
  checklist: 'Sequential checklist',
};

export const GOAL_BREAKDOWN_OPTIONS: ReadonlyArray<{
  value: GoalBreakdownMethod;
  label: string;
  hint: string;
}> = [
  {
    value: 'focus-blocks',
    label: GOAL_BREAKDOWN_LABELS['focus-blocks'],
    hint: 'Short milestones, each sized for one protected DeepWork block.',
  },
  {
    value: 'weekly-sprints',
    label: GOAL_BREAKDOWN_LABELS['weekly-sprints'],
    hint: 'A weekly outcome and review checkpoint for each sprint.',
  },
  {
    value: 'milestones',
    label: GOAL_BREAKDOWN_LABELS.milestones,
    hint: 'Milestones spread evenly from start to finish, reviewed as you go.',
  },
  {
    value: 'checklist',
    label: GOAL_BREAKDOWN_LABELS.checklist,
    hint: 'A batched checklist for shallow work, cleared in one slot.',
  },
];

export const GOAL_CADENCE_OPTIONS: ReadonlyArray<{
  value: GoalFrequency['cadence'];
  label: string;
}> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'custom', label: 'Custom' },
];

export interface GoalStatusLegendEntry {
  key: GoalStatusKey;
  label: string;
  color: GoalChipColor;
  description: string;
}

/** The colour-coded status chips, in legend order. */
export const GOAL_STATUS_LEGEND: ReadonlyArray<GoalStatusLegendEntry> = [
  {
    key: 'on-track',
    label: 'On Track',
    color: 'green',
    description: 'Active, on pace and free of timeline overlaps.',
  },
  {
    key: 'at-risk',
    label: 'At Risk / Overlap Warning',
    color: 'amber',
    description: 'Behind schedule, or colliding with a focus block, parent or sibling.',
  },
  {
    key: 'blocked',
    label: 'Blocked / Overdue',
    color: 'red',
    description: 'The timeline is invalid or the target date has already passed.',
  },
  {
    key: 'planned',
    label: 'Planned',
    color: 'blue',
    description: 'A future kickoff, or a goal starting today with no progress yet.',
  },
  {
    key: 'completed',
    label: 'Completed',
    color: 'gray',
    description: 'The goal is closed.',
  },
];

// ── Dates ───────────────────────────────────────────────────────────────────

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Local `YYYY-MM-DD`, the day the user is living in. */
export function localDateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Parses a real local calendar day, or null for anything else. */
export function parseDayKey(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

export function isValidDayKey(value: string): boolean {
  return parseDayKey(value) !== null;
}

/** Adds whole calendar days to a `YYYY-MM-DD` key without timezone drift. */
export function addDaysToKey(key: string, days: number): string {
  const date = parseDayKey(key);
  if (!date) return key;
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
export function daysBetweenKeys(from: string, to: string): number {
  const a = parseDayKey(from);
  const b = parseDayKey(to);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. Invalid keys fall back to Sunday. */
export function weekdayOfKey(key: string): number {
  return parseDayKey(key)?.getDay() ?? 0;
}

/** Unique weekday numbers in Monday-first order. */
export function sortWeekdays(days: number[]): number[] {
  const unique = new Set(
    (days ?? []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
  );
  return WEEK_ORDER.filter((day) => unique.has(day));
}

/** Human label for a single weekday number. */
export function weekdayLabel(day: number): string {
  return WEEKDAY_LABELS[day] ?? '';
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function formatFrequency(frequency: GoalFrequency): string {
  const every = Math.max(1, Math.round(frequency?.interval || 1));
  const cadence = frequency?.cadence ?? 'custom';
  let base: string;

  if (cadence === 'daily') {
    base = every > 1 ? `Daily · every ${every} days` : 'Daily';
  } else if (cadence === 'weekly') {
    const days = sortWeekdays(frequency.days ?? []);
    const prefix = every > 1 ? `Every ${every} weeks` : 'Weekly';
    base = days.length ? `${prefix} · ${days.map(weekdayLabel).join(', ')}` : prefix;
  } else {
    base = every > 1 ? `Custom · every ${every} cycles` : 'Custom';
    if (!frequency?.note?.trim() && frequency?.sessionsPerWeek) {
      base += ` · ${frequency.sessionsPerWeek}× per week`;
    }
  }

  const note = frequency?.note?.trim();
  return note ? `${base} · ${note}` : base;
}

/** `09:00–09:25` for a focus block's minute range. */
export function formatBlockRange(block: { startMin: number; endMin: number }): string {
  const time = (minutes: number) => {
    const clamped = clamp(Math.round(minutes), 0, 1439);
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
  };
  return `${time(block.startMin)}–${time(block.endMin)}`;
}

export function alignmentGrade(score: number, locale: SupportedLocale = getActiveLocale()): string {
  const value = clamp(Math.round(score), 0, 100);
  const grade =
    value >= 80 ? 'Strong' : value >= 60 ? 'Steady' : value >= 40 ? 'Drifting' : 'Scattered';
  return translateText(grade, locale);
}

export function alignmentReading(
  score: number,
  locale: SupportedLocale = getActiveLocale(),
): string {
  const value = clamp(Math.round(score), 0, 100);
  let reading: string;
  if (value >= 80) {
    reading =
      'Strong focus alignment. Your goals are anchored in high-leverage work, uninterrupted blocks and a visible rhythm.';
  } else if (value >= 60) {
    reading =
      'Steady focus alignment. The direction is clear; protect consistent DeepWork blocks and batch shallow work to raise it.';
  } else if (value >= 40) {
    reading =
      'Drifting. Too much of this work is low-leverage or interrupted — narrow the list and schedule one deep-work block first.';
  } else {
    reading =
      'Scattered. Shallow work and interrupted sessions dominate; contain it in one batch and choose a single high-leverage goal.';
  }
  return translateText(reading, locale);
}

// ── Milestones ──────────────────────────────────────────────────────────────

export function milestoneTargetDate(
  startDate: string,
  endDate: string,
  index: number,
  total: number,
): string | null {
  if (!isValidDayKey(startDate) || !isValidDayKey(endDate) || total <= 0) return null;
  const span = Math.max(0, daysBetweenKeys(startDate, endDate));
  const offset = Math.round((span * (index + 1)) / total);
  return addDaysToKey(startDate, offset);
}

/**
 * The starter milestones a hand-written goal gets until it is broken down
 * further. The wording follows the chosen Breakdown Method.
 */
export function defaultMilestonesFor(input: {
  name: string;
  startDate: string;
  endDate: string;
  breakdownMethod: GoalBreakdownMethod;
  locale?: SupportedLocale;
}): GoalMilestone[] {
  const subject = (input.name ?? '').trim() || 'this goal';
  const steps: Record<GoalBreakdownMethod, string[]> = {
    'focus-blocks': [
      `Define the finish line for “${subject}”`,
      'Protect the first deep-work block',
      'Review the result and close the loop',
    ],
    'weekly-sprints': [
      `Set the weekly outcome for “${subject}”`,
      'Complete and review sprint one',
      'Complete and review sprint two',
    ],
    milestones: [
      'Define the finish line and success signal',
      `Reach the midpoint of “${subject}”`,
      'Verify the outcome and close the loop',
    ],
    checklist: [
      `List the first concrete step for “${subject}”`,
      'Work through the checklist without switching',
      'Verify the outcome and close the loop',
    ],
  };
  const titles = steps[input.breakdownMethod] ?? steps.milestones;
  const total = titles.length;
  const locale = input.locale ?? getActiveLocale();
  return titles.map((title, index) => ({
    id: `ms-${index + 1}`,
    title: locale === 'en-US' ? title : translateText(title, locale),
    targetDate: milestoneTargetDate(input.startDate, input.endDate, index, total),
    done: false,
  }));
}

// ── Timeline overlap validation ──────────────────────────────────────────────

export interface FocusBlockLike {
  id?: string;
  /** Local `YYYY-MM-DD` the block is planned for. */
  date: string;
  startMin: number;
  endMin: number;
  taskIds: string[];
}

export type GoalIssueCode =
  | 'invalid-range'
  | 'parent-cycle'
  | 'parent-missing'
  | 'block-outside-range'
  | 'block-overlap'
  | 'child-outside-parent'
  | 'sibling-overlap';

export interface GoalIssue {
  code: GoalIssueCode;
  severity: 'error' | 'warning';
  message: string;
  suggestion: string;
  relatedGoalId?: string;
}

export interface GoalValidation {
  issues: GoalIssue[];
  errors: GoalIssue[];
  warnings: GoalIssue[];
  hasErrors: boolean;
  hasWarnings: boolean;
  valid: boolean;
}

const OVERLAP_WARNING_CODES: ReadonlySet<GoalIssueCode> = new Set([
  'block-outside-range',
  'block-overlap',
  'child-outside-parent',
  'sibling-overlap',
]);

function validationOf(issues: GoalIssue[]): GoalValidation {
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  return {
    issues,
    errors,
    warnings,
    hasErrors: errors.length > 0,
    hasWarnings: warnings.length > 0,
    valid: errors.length === 0,
  };
}

/**
 * Auto-Validation Rules (Timeline Overlaps).
 *
 * 1. Start Date and End Date must be real days, with Start Date <= End Date.
 * 2. Upcoming DeepWork blocks linked to this goal must fall inside its window.
 * 3. Upcoming blocks belonging to two active goals must not overlap in time.
 * 4. A child's window must sit inside its parent's window.
 * 5. Active siblings under the same parent must not share dates.
 *
 * Errors block the goal; warnings flag it in amber with a concrete suggestion.
 */
export function validateGoalTimeline(
  goal: Goal,
  goals: Goal[],
  blocks: FocusBlockLike[] = [],
  today: string = localDateKey(),
): GoalValidation {
  const issues: GoalIssue[] = [];
  const startOk = isValidDayKey(goal.startDate);
  const endOk = isValidDayKey(goal.endDate);
  const rangeValid = startOk && endOk && goal.startDate <= goal.endDate;

  if (!rangeValid) {
    const message =
      !startOk || !endOk
        ? 'Start Date and End Date must be real calendar days.'
        : `End Date (${goal.endDate}) is before Start Date (${goal.startDate}).`;
    const suggestion =
      startOk && endOk
        ? `Move End Date to ${goal.startDate} or later, or move Start Date to ${goal.endDate} or earlier.`
        : 'Choose valid Start Date and End Date values.';
    issues.push({ code: 'invalid-range', severity: 'error', message, suggestion });
  }

  const parentById = new Map(goals.map((item) => [item.id, item]));
  const parent: Goal | undefined = goal.parentId ? parentById.get(goal.parentId) : undefined;
  let cycle = false;

  if (goal.parentId) {
    const seen = new Set<string>([goal.id]);
    let cursor: Goal | undefined = goal;
    while (cursor?.parentId) {
      const nextId = cursor.parentId;
      if (seen.has(nextId)) {
        cycle = true;
        break;
      }
      seen.add(nextId);
      cursor = parentById.get(nextId);
    }

    if (cycle) {
      issues.push({
        code: 'parent-cycle',
        severity: 'error',
        message: `The parent chain loops back to “${goal.name}”.`,
        suggestion:
          'Choose a parent outside this goal’s own branch, or set Relational Parent ID to null.',
      });
    } else if (!parent) {
      issues.push({
        code: 'parent-missing',
        severity: 'warning',
        message: `Parent goal ${goal.parentId} no longer exists.`,
        suggestion: 'Set Relational Parent ID to null or choose an existing goal.',
      });
    }
  }

  if (!goal.completedAt && rangeValid) {
    const linkedTasks = new Set(goal.linkedTaskIds ?? []);
    const activeBlocks = blocks.filter((block) => block.date >= today);
    const myBlocks = linkedTasks.size
      ? activeBlocks.filter((block) => block.taskIds.some((id) => linkedTasks.has(id)))
      : [];

    // 2. Linked DeepWork blocks outside the goal window.
    const outside = myBlocks
      .filter((block) => block.date < goal.startDate || block.date > goal.endDate)
      .toSorted((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
    if (outside.length > 0) {
      const first = outside[0];
      const last = outside[outside.length - 1];
      const plural = outside.length === 1 ? 'block falls' : 'blocks fall';
      const message =
        outside.length === 1
          ? `1 scheduled DeepWork block falls outside this timeline (${first.date}).`
          : `${outside.length} scheduled DeepWork ${plural} outside this timeline (${first.date} to ${last.date}).`;
      let suggestion: string;
      if (first.date < goal.startDate && last.date > goal.endDate) {
        suggestion = `Move the blocks inside the window, or widen the dates to ${first.date} to ${last.date}.`;
      } else if (first.date < goal.startDate) {
        suggestion = `Move the ${outside.length === 1 ? 'block' : 'blocks'} inside the window, or start the goal on ${first.date}.`;
      } else {
        suggestion = `Move the ${outside.length === 1 ? 'block' : 'blocks'} inside the window, or extend the End Date to ${last.date}.`;
      }
      issues.push({
        code: 'block-outside-range',
        severity: 'warning',
        message,
        suggestion,
      });
    }

    // 3. Upcoming blocks of two active goals overlapping in time.
    if (myBlocks.length > 0) {
      for (const other of goals) {
        if (other.id === goal.id || other.completedAt) continue;
        const otherTasks = new Set(other.linkedTaskIds ?? []);
        if (otherTasks.size === 0) continue;
        const otherBlocks = activeBlocks.filter((block) =>
          block.taskIds.some((id) => otherTasks.has(id)),
        );
        let conflict: { mine: FocusBlockLike; theirs: FocusBlockLike } | null = null;
        for (const mine of myBlocks) {
          for (const theirs of otherBlocks) {
            if (mine === theirs) continue;
            if (mine.id && theirs.id && mine.id === theirs.id) continue;
            if (
              mine.date === theirs.date &&
              mine.startMin < theirs.endMin &&
              theirs.startMin < mine.endMin
            ) {
              conflict = { mine, theirs };
              break;
            }
          }
          if (conflict) break;
        }
        if (conflict) {
          issues.push({
            code: 'block-overlap',
            severity: 'warning',
            message: `DeepWork block ${formatBlockRange(conflict.mine)} on ${conflict.mine.date} overlaps “${other.name}” (${formatBlockRange(conflict.theirs)}).`,
            suggestion: 'Move one of the blocks so only one goal owns the slot.',
            relatedGoalId: other.id,
          });
        }
      }
    }

    // 4. Child outside its parent's window.
    if (
      parent &&
      !cycle &&
      isValidDayKey(parent.startDate) &&
      isValidDayKey(parent.endDate) &&
      parent.startDate <= parent.endDate
    ) {
      const before = goal.startDate < parent.startDate;
      const after = goal.endDate > parent.endDate;
      if (before || after) {
        const message =
          before && after
            ? `Timeline (${goal.startDate} to ${goal.endDate}) runs outside parent “${parent.name}” (${parent.startDate} to ${parent.endDate}).`
            : before
              ? `Starts before parent “${parent.name}” (${parent.startDate}).`
              : `Ends after parent “${parent.name}” (${parent.endDate}).`;
        issues.push({
          code: 'child-outside-parent',
          severity: 'warning',
          message,
          suggestion: `Fit the goal inside ${parent.startDate} to ${parent.endDate}, or widen “${parent.name}” to cover ${goal.startDate} to ${goal.endDate}.`,
          relatedGoalId: parent.id,
        });
      }
    }

    // 5. Siblings under the same parent sharing dates.
    if (goal.parentId) {
      for (const sibling of goals) {
        if (sibling.id === goal.id || sibling.parentId !== goal.parentId || sibling.completedAt) {
          continue;
        }
        if (
          !isValidDayKey(sibling.startDate) ||
          !isValidDayKey(sibling.endDate) ||
          sibling.startDate > sibling.endDate
        ) {
          continue;
        }
        if (goal.startDate <= sibling.endDate && sibling.startDate <= goal.endDate) {
          issues.push({
            code: 'sibling-overlap',
            severity: 'warning',
            message: `Overlaps sibling “${sibling.name}” (${sibling.startDate} to ${sibling.endDate}).`,
            suggestion: `Stagger this goal to start on ${addDaysToKey(sibling.endDate, 1)}, or nest one under the other.`,
            relatedGoalId: sibling.id,
          });
        }
      }
    }
  }

  return validationOf(issues);
}

// ── Progress and status ──────────────────────────────────────────────────────

export function goalProgress(goal: Goal): number {
  const milestones = goal.milestones ?? [];
  if (milestones.length === 0) return 0;
  const done = milestones.filter((milestone) => milestone.done).length;
  return Math.round((done / milestones.length) * 100);
}

/** Time-elapsed percentage, clamped to 0–100. */
export function expectedProgress(goal: Goal, today: string = localDateKey()): number {
  if (
    !isValidDayKey(goal.startDate) ||
    !isValidDayKey(goal.endDate) ||
    goal.startDate > goal.endDate
  ) {
    return 0;
  }
  if (today <= goal.startDate) return 0;
  if (today >= goal.endDate) return 100;
  const span = daysBetweenKeys(goal.startDate, goal.endDate);
  if (span <= 0) return 100;
  return clamp(Math.round((daysBetweenKeys(goal.startDate, today) / span) * 100), 0, 100);
}

export interface GoalChipInfo {
  key: GoalStatusKey;
  label: string;
  color: GoalChipColor;
  description: string;
}

/**
 * The colour-coded status chip.
 *
 * Green: On Track · Amber: At Risk / Overlap Warning · Red: Blocked / Overdue ·
 * Blue: Planned · Gray: Completed. The label always carries the meaning, so
 * the chip never relies on colour alone.
 */
export function goalChip(
  goal: Goal,
  validation: GoalValidation,
  today: string = localDateKey(),
  locale: SupportedLocale = getActiveLocale(),
): GoalChipInfo {
  const core = goalChipCore(goal, validation, today);
  if (locale === 'en-US') return core;
  return {
    ...core,
    label: translateText(core.label, locale),
    description: translateText(core.description, locale),
  };
}

function goalChipCore(
  goal: Goal,
  validation: GoalValidation,
  today: string = localDateKey(),
): GoalChipInfo {
  if (goal.completedAt) {
    return {
      key: 'completed',
      label: 'Completed',
      color: 'gray',
      description: 'Goal is complete.',
    };
  }
  if (validation.hasErrors) {
    return {
      key: 'blocked',
      label: 'Blocked',
      color: 'red',
      description: validation.errors[0]?.message ?? 'Timeline validation needs attention.',
    };
  }
  if (isValidDayKey(goal.endDate) && goal.endDate < today) {
    return {
      key: 'blocked',
      label: 'Overdue',
      color: 'red',
      description: `The target date passed on ${goal.endDate}.`,
    };
  }
  if (validation.hasWarnings) {
    const overlap = validation.warnings.some((issue) => OVERLAP_WARNING_CODES.has(issue.code));
    return {
      key: 'at-risk',
      label: overlap ? 'Overlap Warning' : 'At Risk',
      color: 'amber',
      description: validation.warnings[0].message,
    };
  }
  if (isValidDayKey(goal.startDate) && goal.startDate > today) {
    return {
      key: 'planned',
      label: 'Planned',
      color: 'blue',
      description: `Starts on ${goal.startDate}.`,
    };
  }
  const progress = goalProgress(goal);
  const expected = expectedProgress(goal, today);
  if (isValidDayKey(goal.startDate) && goal.startDate < today && progress + 10 < expected) {
    return {
      key: 'at-risk',
      label: 'At Risk',
      color: 'amber',
      description: `Behind schedule: ${progress}% done against ${expected}% expected by today.`,
    };
  }
  if (progress === 0 && goal.startDate === today) {
    return {
      key: 'planned',
      label: 'Planned',
      color: 'blue',
      description: 'Kickoff is today — protect the first block.',
    };
  }
  return {
    key: 'on-track',
    label: 'On Track',
    color: 'green',
    description: 'On pace and free of timeline conflicts.',
  };
}

// ── Tasks and focus alignment ────────────────────────────────────────────────

export interface GoalTaskRef {
  id: string;
  title: string;
  status: string;
  quadrant: string | null;
  priority: number;
  deadline?: string | null;
}

const SHALLOW_TASK_PATTERN =
  /\b(email|emails|inbox|slack|meeting|meetings|admin|invoice|invoices|expense|expenses|receipt|receipts|schedule|scheduling|reply|replies|bookkeeping|status update|standup|calendar|paperwork)\b/i;

export function isShallowTitle(title: string): boolean {
  return SHALLOW_TASK_PATTERN.test(title ?? '');
}

export function isHighLeverageTask(
  task: Pick<GoalTaskRef, 'status' | 'quadrant' | 'priority'>,
): boolean {
  if (task.status === 'done') return false;
  return (
    task.quadrant === 'urgent-important' || task.quadrant === 'important' || task.priority <= 2
  );
}

/** How much a task looks like high-leverage cognitive work, on a 0.1–1 scale. */
export function taskLeverage(task: Pick<GoalTaskRef, 'quadrant' | 'priority'>): number {
  const quadrant =
    task.quadrant === 'urgent-important'
      ? 1
      : task.quadrant === 'important'
        ? 0.9
        : task.quadrant === 'urgent'
          ? 0.55
          : task.quadrant === 'neither'
            ? 0.3
            : 0.5;
  const adjust =
    task.priority <= 1 ? 0.1 : task.priority === 2 ? 0.05 : task.priority === 3 ? -0.05 : -0.15;
  return Math.round(clamp(quadrant + adjust, 0.1, 1) * 100) / 100;
}

/**
 * Focus alignment for a hand-written goal, estimated from the leverage of its
 * linked tasks and how many linked DeepWork blocks sit inside its window.
 */
export function estimateGoalAlignment(
  goal: Pick<Goal, 'startDate' | 'endDate' | 'linkedTaskIds'>,
  linkedTasks: GoalTaskRef[] = [],
  blocks: FocusBlockLike[] = [],
): number {
  const open = linkedTasks.filter((task) => task.status !== 'done');
  const pool = open.length ? open : linkedTasks;
  const leverage = pool.length
    ? clamp(pool.reduce((sum, task) => sum + taskLeverage(task), 0) / pool.length, 0, 1)
    : 0.5;

  const linkedIds = new Set(goal.linkedTaskIds ?? []);
  const days = new Set<string>();
  if (isValidDayKey(goal.startDate) && isValidDayKey(goal.endDate)) {
    for (const block of blocks) {
      if (block.date < goal.startDate || block.date > goal.endDate) continue;
      if (block.taskIds.some((id) => linkedIds.has(id))) days.add(block.date);
    }
  }
  const consistency = days.size ? clamp(days.size / 5, 0, 1) : 0.25;
  const shallowRatio = pool.length
    ? pool.filter((task) => isShallowTitle(task.title)).length / pool.length
    : 0;
  const shallowLoad = clamp(shallowRatio * 0.75, 0, 1);
  return Math.round(
    100 * clamp(0.55 * leverage + 0.3 * consistency + 0.15 * (1 - shallowLoad), 0, 1),
  );
}

// ── Priority ─────────────────────────────────────────────────────────────────

export interface GoalPriorityOptions {
  validation?: GoalValidation;
  linkedOpenTasks?: GoalTaskRef[];
  today?: string;
}

/** A 0–120 score for ordering immediate priorities. Completed goals score 0. */
export function priorityScore(goal: Goal, options: GoalPriorityOptions = {}): number {
  if (goal.completedAt) return 0;
  const today = options.today ?? localDateKey();
  const linked = options.linkedOpenTasks ?? [];
  let score = clamp(goal.focusAlignment, 0, 100) * 0.35;

  if (isValidDayKey(goal.endDate)) {
    const daysLeft = daysBetweenKeys(today, goal.endDate);
    if (daysLeft < 0) score += 25;
    else if (daysLeft === 0) score += 24;
    else if (daysLeft <= 3) score += 21;
    else if (daysLeft <= 7) score += 17;
    else if (daysLeft <= 14) score += 12;
    else if (daysLeft <= 30) score += 6;
    else score += 3;
  }

  score += Math.min(16, linked.filter(isHighLeverageTask).length * 8);

  if (isValidDayKey(goal.startDate) && goal.startDate <= today) {
    if (goalProgress(goal) < expectedProgress(goal, today)) score += 8;
  }

  const overdue = isValidDayKey(goal.endDate) && goal.endDate < today;
  if (options.validation?.hasErrors || overdue) score += 14;
  else if (options.validation?.hasWarnings) score += 8;

  return Math.round(clamp(score, 0, 120));
}

export function priorityReason(
  goal: Goal,
  options: GoalPriorityOptions & { locale?: SupportedLocale } = {},
): string {
  const raw = priorityReasonRaw(goal, options);
  const locale = options.locale ?? getActiveLocale();
  if (locale === 'en-US') return raw;
  return raw
    .split(' · ')
    .map((part) => {
      const translated = translateText(part.trim(), locale);
      return translated ? translated.charAt(0).toUpperCase() + translated.slice(1) : translated;
    })
    .join(' · ');
}

function priorityReasonRaw(goal: Goal, options: GoalPriorityOptions = {}): string {
  if (goal.completedAt) return 'Completed';
  const today = options.today ?? localDateKey();
  const linked = options.linkedOpenTasks ?? [];
  const parts: string[] = [];

  if (isValidDayKey(goal.endDate)) {
    if (goal.endDate < today) {
      parts.push(`Overdue since ${goal.endDate}`);
    } else {
      const daysLeft = daysBetweenKeys(today, goal.endDate);
      parts.push(
        daysLeft <= 0 ? 'Due today' : daysLeft === 1 ? 'Due tomorrow' : `Due in ${daysLeft} days`,
      );
    }
  }

  const high = linked.filter(isHighLeverageTask).length;
  if (high > 0) parts.push(`${high} high-leverage task${high === 1 ? '' : 's'} linked`);
  else if (linked.length > 0)
    parts.push(`${linked.length} open task${linked.length === 1 ? '' : 's'} linked`);

  const warning = options.validation?.warnings[0];
  if (options.validation?.hasErrors) parts.push('timeline conflict to resolve');
  else if (warning) {
    parts.push(
      warning.code === 'block-overlap' || warning.code === 'sibling-overlap'
        ? 'overlap warning'
        : 'schedule warning',
    );
  }
  if (parts.length < 2)
    parts.push(`${clamp(Math.round(goal.focusAlignment), 0, 100)}% focus alignment`);
  return parts.join(' · ');
}

// ── View models and hierarchy ────────────────────────────────────────────────

function localizeGoalValidation(
  validation: GoalValidation,
  locale: SupportedLocale,
): GoalValidation {
  if (locale === 'en-US') return validation;
  const localizeIssue = (issue: GoalIssue): GoalIssue => ({
    ...issue,
    message: translateText(issue.message, locale),
    suggestion: translateText(issue.suggestion, locale),
  });
  const issues = validation.issues.map(localizeIssue);
  const errors = validation.errors.map(localizeIssue);
  const warnings = validation.warnings.map(localizeIssue);
  return {
    issues,
    errors,
    warnings,
    hasErrors: errors.length > 0,
    hasWarnings: warnings.length > 0,
    valid: errors.length === 0,
  };
}

export interface GoalCardView {
  goal: Goal;
  validation: GoalValidation;
  chip: GoalChipInfo;
  progressPercent: number;
  expectedPercent: number;
  priorityScore: number;
  priorityReason: string;
  parentName: string | null;
  childCount: number;
  linkedTasks: GoalTaskRef[];
  alignmentGrade: string;
}

export function buildGoalViews(
  goals: Goal[],
  blocks: FocusBlockLike[] = [],
  tasks: GoalTaskRef[] = [],
  today: string = localDateKey(),
  locale: SupportedLocale = getActiveLocale(),
): GoalCardView[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const validations = new Map(
    goals.map((goal) => [
      goal.id,
      localizeGoalValidation(validateGoalTimeline(goal, goals, blocks, today), locale),
    ]),
  );

  return goals.map((goal) => {
    const validation = validations.get(goal.id) ?? validationOf([]);
    const linkedTasks = (goal.linkedTaskIds ?? [])
      .map((id) => taskById.get(id))
      .filter((task): task is GoalTaskRef => task !== undefined);
    const linkedOpenTasks = linkedTasks.filter((task) => task.status !== 'done');
    const options: GoalPriorityOptions & { locale?: SupportedLocale } = {
      validation,
      linkedOpenTasks,
      today,
      locale,
    };
    const parent = goal.parentId ? goals.find((item) => item.id === goal.parentId) : undefined;
    return {
      goal,
      validation,
      chip: goalChip(goal, validation, today, locale),
      progressPercent: goalProgress(goal),
      expectedPercent: expectedProgress(goal, today),
      priorityScore: priorityScore(goal, options),
      priorityReason: priorityReason(goal, options),
      parentName: parent?.name ?? null,
      childCount: goals.filter((item) => item.parentId === goal.id && item.id !== goal.id).length,
      linkedTasks,
      alignmentGrade: alignmentGrade(goal.focusAlignment, locale),
    };
  });
}

export interface GoalTreeRow {
  view: GoalCardView;
  depth: number;
}

function compareGoalViews(a: GoalCardView, b: GoalCardView): number {
  return (
    b.priorityScore - a.priorityScore ||
    a.goal.endDate.localeCompare(b.goal.endDate) ||
    a.goal.name.localeCompare(b.goal.name)
  );
}

/** Top-level goals with their children nested underneath, by priority. */
export function orderGoalTree(views: GoalCardView[]): GoalTreeRow[] {
  const byId = new Map(views.map((view) => [view.goal.id, view]));
  const children = new Map<string, GoalCardView[]>();
  const roots: GoalCardView[] = [];

  for (const view of views) {
    const parentId = view.goal.parentId;
    if (parentId && parentId !== view.goal.id && byId.has(parentId)) {
      const list = children.get(parentId) ?? [];
      list.push(view);
      children.set(parentId, list);
    } else {
      roots.push(view);
    }
  }
  roots.sort(compareGoalViews);
  for (const list of children.values()) list.sort(compareGoalViews);

  const rows: GoalTreeRow[] = [];
  const visited = new Set<string>();
  const walk = (view: GoalCardView, depth: number) => {
    if (visited.has(view.goal.id)) return;
    visited.add(view.goal.id);
    rows.push({ view, depth });
    for (const child of children.get(view.goal.id) ?? []) walk(child, depth + 1);
  };

  for (const root of roots) walk(root, 0);
  // Cycles and orphaned branches still render, at the top level, rather than
  // disappearing from the page while the validation chip explains the problem.
  for (const leftover of views
    .filter((view) => !visited.has(view.goal.id))
    .sort(compareGoalViews)) {
    walk(leftover, 0);
  }
  return rows;
}

/** Ids of a goal's descendants, excluded from its own parent picker. */
export function descendantIds(goals: Goal[], rootId: string): Set<string> {
  const result = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const goal of goals) {
      if (goal.parentId !== current || goal.id === rootId || result.has(goal.id)) continue;
      result.add(goal.id);
      queue.push(goal.id);
    }
  }
  return result;
}

/** Truncated id for compact display; null stays null. */
export function shortGoalId(id: string | null): string | null {
  if (!id) return null;
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

export { GOAL_NAME_MAX_LENGTH };
