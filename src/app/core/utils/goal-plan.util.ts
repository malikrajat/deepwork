import { Goal, GoalBreakdownMethod, normalizeGoalName } from '../models/goal.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { localizeBreakdownPlanResult } from './ai-localization.util';
import {
  BreakdownPlanResult,
  GoalPlan,
  GoalPlanItem,
  GoalPlanRow,
  PlanBreakdownMethod,
  PlanChipColor,
  PlanChipInfo,
  PlanFrequency,
  PlanIssue,
  PlanIssueCode,
  PlanItem,
  PlanSession,
  PlanStatusKey,
  PlanValidation,
} from '../models/goal-plan.model';
import {
  FocusBlockLike,
  GoalIssue,
  WEEKDAY_LABELS,
  addDaysToKey,
  clamp,
  daysBetweenKeys,
  formatBlockRange,
  isValidDayKey,
  localDateKey,
  milestoneTargetDate,
  priorityScore,
  sortWeekdays,
  validateGoalTimeline,
  weekdayOfKey,
} from './goal.util';

/**
 * Pure task-breakdown, deep-work scheduling and timeline-validation logic.
 *
 * Everything here is deterministic: the same goals, existing focus blocks,
 * clock and completion set always produce the same plan. No model is called.
 */

export const SHORT_GOAL_MAX_DAYS = 15;
export const DAILY_BLOCK_MAX_DAYS = 7;
export const MULTI_DAY_BLOCK_MAX_COUNT = 5;

export const PLAN_DEFAULT_DAY_START = 9 * 60;
export const PLAN_DEFAULT_DAY_END = 18 * 60;
export const PLAN_DEFAULT_FOCUS_MINUTES = 25;
export const PLAN_DEFAULT_SNAP_MINUTES = 5;

export const PLAN_BREAKDOWN_LABELS: Record<PlanBreakdownMethod, string> = {
  'time-boxed-sprints': 'Time-boxed sprints',
  'milestone-based': 'Milestone-based',
  'dependency-driven': 'Dependency-driven',
  checklist: 'Sequential checklist',
  'direct-daily-blocks': 'Direct daily action blocks',
  'direct-multiday-blocks': 'Direct multi-day action blocks',
};

export interface PlanStatusLegendEntry {
  key: PlanStatusKey;
  label: string;
  color: PlanChipColor;
  description: string;
}

/** The five colour-coded status chips, in legend order. */
export const PLAN_STATUS_LEGEND: ReadonlyArray<PlanStatusLegendEntry> = [
  {
    key: 'on-track',
    label: 'On Track',
    color: 'green',
    description: 'Active inside its dates and free of timeline conflicts.',
  },
  {
    key: 'at-risk',
    label: 'Overlap / At Risk',
    color: 'amber',
    description: 'A child date sits outside parent bounds or an overlap needs a decision.',
  },
  {
    key: 'blocked',
    label: 'Conflict / Blocked',
    color: 'red',
    description:
      'A session collision, broken dependency, invalid range or passed target date blocks progress.',
  },
  {
    key: 'scheduled',
    label: 'Scheduled',
    color: 'blue',
    description: 'Dated and time-blocked, starting today or later.',
  },
  {
    key: 'done',
    label: 'Done',
    color: 'gray',
    description: 'Completed action block or milestone.',
  },
];

const CHIP_DEFINITIONS: Record<PlanStatusKey, PlanChipInfo> = {
  'on-track': {
    key: 'on-track',
    label: 'On Track',
    color: 'green',
    description: 'Active and on pace.',
  },
  'at-risk': {
    key: 'at-risk',
    label: 'Overlap / At Risk',
    color: 'amber',
    description: 'Timeline overlap needs review.',
  },
  blocked: {
    key: 'blocked',
    label: 'Conflict / Blocked',
    color: 'red',
    description: 'Timeline conflict needs attention.',
  },
  scheduled: {
    key: 'scheduled',
    label: 'Scheduled',
    color: 'blue',
    description: 'Dated and time-blocked.',
  },
  done: {
    key: 'done',
    label: 'Done',
    color: 'gray',
    description: 'Completed.',
  },
};

function chip(key: PlanStatusKey, description?: string): PlanChipInfo {
  const base = CHIP_DEFINITIONS[key];
  return description ? { ...base, description } : base;
}

// ── Formatting ───────────────────────────────────────────────────────────────

export function planBreakdownLabel(method: PlanBreakdownMethod): string {
  return PLAN_BREAKDOWN_LABELS[method] ?? PLAN_BREAKDOWN_LABELS['milestone-based'];
}

/** Human label for a plan item's execution cadence. */
export function formatPlanFrequency(frequency: PlanFrequency): string {
  const every = Math.max(1, Math.round(frequency?.interval || 1));
  const cadence = frequency?.cadence ?? 'one-time';
  let base: string;

  if (cadence === 'one-time') {
    base = 'One-time';
  } else if (cadence === 'daily') {
    base = every > 1 ? `Daily · every ${every} days` : 'Daily';
  } else if (cadence === 'weekly') {
    const days = sortWeekdays(frequency.days ?? []);
    const prefix = every > 1 ? `Every ${every} weeks` : 'Weekly';
    base = days.length
      ? `${prefix} · ${days.map((day) => WEEKDAY_LABELS[day]).join(', ')}`
      : prefix;
  } else {
    base = every > 1 ? `Custom · every ${every} cycles` : 'Custom';
    const days = sortWeekdays(frequency?.days ?? []);
    if (days.length > 0) base += ` · ${days.map((day) => WEEKDAY_LABELS[day]).join(', ')}`;
  }

  const note = frequency?.note?.trim();
  return note ? `${base} · ${note}` : base;
}

export function sessionMinutes(session: PlanSession): number {
  return Math.max(0, session.endMin - session.startMin);
}

// ── Duration logic ───────────────────────────────────────────────────────────

/** Inclusive calendar days in a valid goal window, or 0 for an invalid range. */
export function inclusiveGoalDays(goal: Pick<Goal, 'startDate' | 'endDate'>): number {
  if (!isValidDayKey(goal.startDate) || !isValidDayKey(goal.endDate)) return 0;
  if (goal.startDate > goal.endDate) return 0;
  return daysBetweenKeys(goal.startDate, goal.endDate) + 1;
}

/** Goals of 15 inclusive days or fewer skip the intermediate milestone layer. */
export function isShortGoal(goal: Pick<Goal, 'startDate' | 'endDate'>): boolean {
  const days = inclusiveGoalDays(goal);
  return days > 0 && days <= SHORT_GOAL_MAX_DAYS;
}

/** `daily` for 1–7 days, `multiday` for 8–15 days, `null` for longer goals. */
export function directBlockMode(
  goal: Pick<Goal, 'startDate' | 'endDate'>,
): 'daily' | 'multiday' | null {
  const days = inclusiveGoalDays(goal);
  if (days === 0) return null;
  if (days <= DAILY_BLOCK_MAX_DAYS) return 'daily';
  if (days <= SHORT_GOAL_MAX_DAYS) return 'multiday';
  return null;
}

// ── Internal helpers: decomposition ──────────────────────────────────────────

interface RawPlan {
  goal: Goal;
  direct: boolean;
  strategy: PlanBreakdownMethod;
  totalDays: number;
  roots: PlanItem[];
  items: PlanItem[];
}

interface NormalizedOptions {
  today: string;
  dayStartMin: number;
  dayEndMin: number;
  focusMinutes: number;
  snapMinutes: number;
  avoidExistingBlocks: boolean;
}

export interface BreakdownPlanOptions {
  /** Local day key used as the deterministic "today". */
  today?: string;
  dayStartMin?: number;
  dayEndMin?: number;
  focusMinutes?: number;
  snapMinutes?: number;
  /** Ids of completed action blocks and child tasks. */
  doneIds?: Iterable<string>;
  /**
   * When true (the default), auto-scheduling routes around every existing
   * planned DeepWork block. Turn it off only to inspect collisions in tests.
   */
  avoidExistingBlocks?: boolean;
  /** Target locale for generated plan labels and notices; defaults to active locale. */
  locale?: SupportedLocale;
}

function normalizeOptions(options: BreakdownPlanOptions = {}): NormalizedOptions {
  const focusMinutes = clamp(
    Math.round(options.focusMinutes ?? PLAN_DEFAULT_FOCUS_MINUTES),
    1,
    24 * 60,
  );
  const dayStartMin = clamp(
    Math.round(options.dayStartMin ?? PLAN_DEFAULT_DAY_START),
    0,
    24 * 60 - focusMinutes,
  );
  const dayEndMin = clamp(
    Math.round(options.dayEndMin ?? PLAN_DEFAULT_DAY_END),
    dayStartMin + focusMinutes,
    24 * 60,
  );
  return {
    today: options.today && isValidDayKey(options.today) ? options.today : localDateKey(),
    dayStartMin,
    dayEndMin,
    focusMinutes,
    snapMinutes: clamp(Math.round(options.snapMinutes ?? PLAN_DEFAULT_SNAP_MINUTES), 1, 60),
    avoidExistingBlocks: options.avoidExistingBlocks !== false,
  };
}

function shorten(text: string, max: number): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Splits `total` into `parts` contiguous positive chunks; earlier chunks get the remainder. */
function splitSpan(total: number, parts: number): number[] {
  if (parts <= 0 || total <= 0) return [];
  const count = Math.min(total, parts);
  const base = Math.floor(total / count);
  const extra = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < extra ? 1 : 0));
}

function planPrefix(goalId: string): string {
  return `plan:${goalId}`;
}

function strategyFor(goal: Goal): PlanBreakdownMethod {
  const method: GoalBreakdownMethod = goal.breakdownMethod;
  if (method === 'weekly-sprints') return 'time-boxed-sprints';
  if (method === 'focus-blocks') return 'dependency-driven';
  if (method === 'checklist') return 'checklist';
  return 'milestone-based';
}

function uniqueMilestoneTitles(goal: Goal): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const milestone of goal.milestones ?? []) {
    const title = normalizeGoalName(milestone.title ?? '');
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    titles.push(title);
  }
  return titles;
}

function directBlockNames(goal: Goal, count: number): string[] {
  const seeds = uniqueMilestoneTitles(goal);
  const subject = shorten((goal.name ?? '').trim() || 'this goal', 64);
  return Array.from({ length: count }, (_, index) => {
    if (index < seeds.length) return normalizeGoalName(seeds[index]);
    if (count === 1) return normalizeGoalName(`Complete “${subject}” in one DeepWork block`);
    if (index === 0) return normalizeGoalName(`Deep-work block 1: scope and start “${subject}”`);
    if (index === count - 1) {
      return normalizeGoalName(`Deep-work block ${index + 1}: review and close “${subject}”`);
    }
    return normalizeGoalName(`Deep-work block ${index + 1}: advance “${subject}”`);
  });
}

function makeDirectItems(goal: Goal, mode: 'daily' | 'multiday', totalDays: number): RawPlan {
  const prefix = planPrefix(goal.id);
  const direct = true;
  const seeds = uniqueMilestoneTitles(goal);
  const autoCount =
    mode === 'daily'
      ? totalDays
      : Math.min(MULTI_DAY_BLOCK_MAX_COUNT, Math.max(2, Math.ceil(totalDays / 3)));
  const count = seeds.length > 0 ? Math.min(seeds.length, totalDays) : autoCount;
  const sizes =
    seeds.length === 0 && mode === 'daily'
      ? Array.from({ length: count }, () => 1)
      : splitSpan(totalDays, count);
  const strategy: PlanBreakdownMethod =
    mode === 'daily' && (seeds.length === 0 || count === totalDays)
      ? 'direct-daily-blocks'
      : 'direct-multiday-blocks';
  const names = directBlockNames(goal, count);
  const items: PlanItem[] = [];
  let cursor = goal.startDate;

  for (let index = 0; index < count; index++) {
    const size = sizes[index];
    const startDate = cursor;
    const endDate = addDaysToKey(startDate, size - 1);
    cursor = addDaysToKey(endDate, 1);
    items.push({
      id: `${prefix}:b:${index + 1}`,
      name: names[index],
      startDate,
      endDate,
      frequency:
        size === 1
          ? { cadence: 'daily', interval: 1, days: [], note: '' }
          : {
              cadence: 'custom',
              interval: 1,
              days: [],
              note: `Multi-day block · ${size} day${size === 1 ? '' : 's'}`,
            },
      breakdownMethod: strategy,
      parentId: goal.id,
      goalId: goal.id,
      kind: 'action-block',
      dependsOn: index > 0 ? [`${prefix}:b:${index}`] : [],
      sessions: [],
      childIds: [],
      order: index,
    });
  }

  return { goal, direct, strategy, totalDays, roots: items, items };
}

interface MilestoneSeed {
  title: string;
  targetDate: string | null;
}

function milestoneSeedsFor(goal: Goal): MilestoneSeed[] {
  const provided = (goal.milestones ?? [])
    .map((milestone) => ({
      title: normalizeGoalName(milestone.title ?? ''),
      targetDate: milestone.targetDate ?? null,
    }))
    .filter((milestone) => milestone.title.length > 0);
  // Never invent milestones. If the user has not written smaller steps yet,
  // Breakdown shows an empty plan with a link back to Goals instead of fake
  // "sprint one / sprint two" text that looks like real work.
  return provided;
}

/**
 * Normalises milestone target dates into contiguous, non-overlapping windows
 * inside the goal. Explicit dates are honoured when they leave room for every
 * later milestone; otherwise they are clamped to the nearest legal day.
 */
function resolveMilestoneWindows(
  goal: Goal,
  milestones: MilestoneSeed[],
  totalDays: number,
): Array<{ startDate: string; endDate: string }> {
  const list = milestones.slice(0, Math.max(1, totalDays));
  const windows: Array<{ startDate: string; endDate: string }> = [];
  let cursor = goal.startDate;

  for (let index = 0; index < list.length; index++) {
    const remaining = list.length - index - 1;
    const latestEnd = addDaysToKey(goal.endDate, -remaining);
    const fallback =
      milestoneTargetDate(goal.startDate, goal.endDate, index, list.length) ?? goal.endDate;
    const explicit = list[index].targetDate;
    const desired = explicit && isValidDayKey(explicit) ? explicit : fallback;
    let windowEnd = desired < cursor ? cursor : desired > latestEnd ? latestEnd : desired;
    if (index === list.length - 1) windowEnd = goal.endDate;
    windows.push({ startDate: cursor, endDate: windowEnd });
    cursor = addDaysToKey(windowEnd, 1);
  }
  return windows;
}

function milestoneFrequencyFor(goal: Goal, strategy: PlanBreakdownMethod): PlanFrequency {
  if (strategy === 'time-boxed-sprints') {
    const days =
      goal.frequency.cadence === 'weekly' && goal.frequency.days.length > 0
        ? sortWeekdays(goal.frequency.days)
        : [5];
    return {
      cadence: 'weekly',
      interval: clamp(Math.round(goal.frequency.interval || 1), 1, 52),
      days,
      note: 'Sprint checkpoint',
    };
  }
  return { cadence: 'one-time', interval: 1, days: [], note: 'Milestone checkpoint' };
}

function childTaskTitles(milestoneName: string, count: number): string[] {
  const subject = shorten(milestoneName || 'this milestone', 76);
  if (count >= 3) {
    return [
      normalizeGoalName(`DeepWork: scope “${subject}”`),
      normalizeGoalName(`DeepWork: produce “${subject}”`),
      normalizeGoalName(`DeepWork: review & close “${subject}”`),
    ];
  }
  if (count === 2) {
    return [
      normalizeGoalName(`DeepWork: produce “${subject}”`),
      normalizeGoalName(`DeepWork: review & close “${subject}”`),
    ];
  }
  return [normalizeGoalName(`DeepWork block: ${subject}`)];
}

function makeLongItems(goal: Goal, totalDays: number): RawPlan {
  const prefix = planPrefix(goal.id);
  const strategy = strategyFor(goal);
  const seeds = milestoneSeedsFor(goal).slice(0, Math.max(1, totalDays));
  const windows = resolveMilestoneWindows(goal, seeds, totalDays);
  const items: PlanItem[] = [];
  const roots: PlanItem[] = [];
  let lastChildId: string | null = null;
  let previousMilestoneId: string | null = null;

  for (let index = 0; index < seeds.length; index++) {
    const { startDate, endDate } = windows[index];
    const windowDays = Math.max(1, daysBetweenKeys(startDate, endDate) + 1);
    const childCount = windowDays >= 6 ? 3 : windowDays >= 2 ? 2 : 1;
    const childSizes = splitSpan(windowDays, childCount);
    const milestoneId = `${prefix}:m:${index + 1}`;
    const milestoneName = normalizeGoalName(seeds[index].title || `Milestone ${index + 1}`);
    const titles = childTaskTitles(milestoneName, childSizes.length);
    const milestone: PlanItem = {
      id: milestoneId,
      name: milestoneName,
      startDate,
      endDate,
      frequency: milestoneFrequencyFor(goal, strategy),
      breakdownMethod: strategy,
      parentId: goal.id,
      goalId: goal.id,
      kind: 'milestone',
      dependsOn: previousMilestoneId ? [previousMilestoneId] : [],
      sessions: [],
      childIds: [],
      order: index,
    };

    items.push(milestone);
    roots.push(milestone);

    let childCursor = startDate;
    for (let childIndex = 0; childIndex < childSizes.length; childIndex++) {
      const size = childSizes[childIndex];
      const childStart = childCursor;
      const childEnd = addDaysToKey(childStart, size - 1);
      childCursor = addDaysToKey(childEnd, 1);
      const childId = `${milestoneId}:t:${childIndex + 1}`;
      const dependencyId = childIndex > 0 ? `${milestoneId}:t:${childIndex}` : lastChildId;
      milestone.childIds.push(childId);
      items.push({
        id: childId,
        name: titles[childIndex] ?? normalizeGoalName(`DeepWork block: ${milestoneName}`),
        startDate: childStart,
        endDate: childEnd,
        frequency: { cadence: 'one-time', interval: 1, days: [], note: 'Deep-focus deliverable' },
        breakdownMethod: strategy,
        parentId: milestoneId,
        goalId: goal.id,
        kind: 'task',
        dependsOn: dependencyId ? [dependencyId] : [],
        sessions: [],
        childIds: [],
        order: childIndex,
      });
      lastChildId = childId;
    }

    previousMilestoneId = milestoneId;
  }

  return { goal, direct: false, strategy, totalDays, roots, items };
}

function makeRawPlan(goal: Goal): RawPlan {
  const totalDays = inclusiveGoalDays(goal);
  if (totalDays === 0) {
    return {
      goal,
      direct: false,
      strategy: strategyFor(goal),
      totalDays: 0,
      roots: [],
      items: [],
    };
  }
  const mode = directBlockMode(goal);
  return mode ? makeDirectItems(goal, mode, totalDays) : makeLongItems(goal, totalDays);
}

// ── Internal helpers: scheduling ─────────────────────────────────────────────

interface OccupiedRange {
  startMin: number;
  endMin: number;
}

function mondayKey(key: string): string {
  return addDaysToKey(key, -((weekdayOfKey(key) + 6) % 7));
}

/** Whether a calendar day matches an item's execution cadence. */
export function planFrequencyMatchesDay(
  frequency: PlanFrequency,
  date: string,
  startDate: string,
): boolean {
  const interval = Math.max(1, Math.round(frequency.interval || 1));
  if (frequency.cadence === 'daily') {
    return daysBetweenKeys(startDate, date) % interval === 0;
  }
  if (frequency.cadence === 'weekly') {
    const days = frequency.days ?? [];
    if (days.length > 0 && !days.includes(weekdayOfKey(date))) return false;
    if (interval <= 1) return true;
    const weeks = daysBetweenKeys(mondayKey(startDate), mondayKey(date)) / 7;
    return weeks % interval === 0;
  }
  if (frequency.cadence === 'custom') {
    const days = frequency.days ?? [];
    return days.length === 0 || days.includes(weekdayOfKey(date));
  }
  return true;
}

function addOccupied(
  occupied: Map<string, OccupiedRange[]>,
  date: string,
  range: OccupiedRange,
): void {
  const list = occupied.get(date) ?? [];
  list.push({ ...range });
  occupied.set(date, list);
}

function findSessionSlot(
  item: PlanItem,
  occupied: Map<string, OccupiedRange[]>,
  options: NormalizedOptions,
): PlanSession | null {
  if (!isValidDayKey(item.startDate) || !isValidDayKey(item.endDate)) return null;
  if (item.startDate > item.endDate) return null;

  const alignedStart = Math.min(
    24 * 60,
    Math.ceil(options.dayStartMin / options.snapMinutes) * options.snapMinutes,
  );
  let date = item.startDate < options.today ? options.today : item.startDate;

  for (; date <= item.endDate; date = addDaysToKey(date, 1)) {
    if (!planFrequencyMatchesDay(item.frequency, date, item.startDate)) continue;
    const blocks = (occupied.get(date) ?? []).toSorted(
      (a, b) => a.startMin - b.startMin || a.endMin - b.endMin,
    );
    let cursor = alignedStart;
    for (const block of blocks) {
      if (cursor + options.focusMinutes <= block.startMin) break;
      if (block.endMin > cursor) cursor = block.endMin;
    }
    if (cursor + options.focusMinutes <= options.dayEndMin) {
      return {
        id: `${item.id}:s1`,
        date,
        startMin: cursor,
        endMin: cursor + options.focusMinutes,
      };
    }
  }
  return null;
}

/** Reserves one free DeepWork session for every actionable item, in global order. */
function scheduleRawPlans(
  rawPlans: RawPlan[],
  existingBlocks: FocusBlockLike[],
  options: NormalizedOptions,
): void {
  const occupied = new Map<string, OccupiedRange[]>();
  if (options.avoidExistingBlocks) {
    for (const block of existingBlocks) {
      if (!isValidDayKey(block.date) || block.endMin <= block.startMin) continue;
      addOccupied(occupied, block.date, { startMin: block.startMin, endMin: block.endMin });
    }
  }

  const ordered = rawPlans.toSorted(
    (a, b) =>
      priorityScore(b.goal, { today: options.today }) -
        priorityScore(a.goal, { today: options.today }) ||
      a.goal.startDate.localeCompare(b.goal.startDate) ||
      a.goal.endDate.localeCompare(b.goal.endDate) ||
      a.goal.name.localeCompare(b.goal.name) ||
      a.goal.id.localeCompare(b.goal.id),
  );

  for (const plan of ordered) {
    for (const item of plan.items) {
      if (item.kind === 'milestone') continue;
      const slot = findSessionSlot(item, occupied, options);
      if (!slot) continue;
      item.sessions = [slot];
      addOccupied(occupied, slot.date, { startMin: slot.startMin, endMin: slot.endMin });
    }
  }
}

// ── Validation ───────────────────────────────────────────────────────────────

const GOAL_ISSUE_CODE_MAP: Record<GoalIssue['code'], PlanIssueCode> = {
  'invalid-range': 'invalid-range',
  'parent-cycle': 'parent-cycle',
  'parent-missing': 'parent-missing',
  'block-outside-range': 'goal-block-outside-range',
  'block-overlap': 'goal-block-overlap',
  'child-outside-parent': 'goal-child-outside-parent',
  'sibling-overlap': 'goal-sibling-overlap',
};

function validationOf(issues: PlanIssue[]): PlanValidation {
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

function dedupeIssues(issues: PlanIssue[], keys: Array<keyof PlanIssue>): PlanIssue[] {
  const seen = new Set<string>();
  const result: PlanIssue[] = [];
  for (const issue of issues) {
    const key = keys.map((field) => String(issue[field] ?? '')).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}

function itemRangeValid(item: Pick<PlanItem, 'startDate' | 'endDate'>): boolean {
  return (
    isValidDayKey(item.startDate) && isValidDayKey(item.endDate) && item.startDate <= item.endDate
  );
}

function hasParentCycle(itemId: string, itemById: Map<string, PlanItem>, goalId: string): boolean {
  const seen = new Set<string>([itemId]);
  let currentId = itemById.get(itemId)?.parentId;
  while (currentId && currentId !== goalId) {
    if (seen.has(currentId)) return true;
    seen.add(currentId);
    currentId = itemById.get(currentId)?.parentId;
  }
  return false;
}

function dependencyReaches(
  fromId: string,
  targetId: string,
  itemById: Map<string, PlanItem>,
): boolean {
  const stack = [fromId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const currentId = stack.pop() as string;
    if (currentId === targetId) return true;
    if (seen.has(currentId)) continue;
    seen.add(currentId);
    for (const next of itemById.get(currentId)?.dependsOn ?? []) stack.push(next);
  }
  return false;
}

export interface PlanValidationContext {
  /** All goals, so cross-goal hierarchy and sibling rules can run. */
  goals?: Goal[];
  /** Every plan item across every goal, so session collisions are caught globally. */
  allItems?: PlanItem[];
  /** Existing planned DeepWork blocks from the day planner. */
  blocks?: FocusBlockLike[];
  today?: string;
  doneIds?: Iterable<string>;
}

/**
 * Auto-Validation Rules (Timeline Overlaps and dependencies).
 *
 * - Every item needs a real, non-inverted Start/End range.
 * - A child item must sit inside its parent item or parent goal bounds.
 * - Parent links must exist and cannot loop; broken parents warn, cycles block.
 * - Dependencies must exist, cannot loop and must finish before dependants start.
 * - Every reserved session must sit inside its item window and may not overlap
 *   another task's session or an existing planned DeepWork block.
 * - Every actionable item must own a reserved session.
 * - Goal-level rules (linked blocks, sibling goals, child goals) are included
 *   in the same validation log with their messages and suggestions.
 */
export function validatePlanTimeline(
  goal: Goal,
  items: PlanItem[],
  context: PlanValidationContext = {},
): PlanValidation {
  const today = context.today && isValidDayKey(context.today) ? context.today : localDateKey();
  const goals = context.goals ?? [goal];
  const goalList = goals.some((entry) => entry.id === goal.id) ? goals : [goal, ...goals];
  const blocks = context.blocks ?? [];
  const doneSet = new Set(context.doneIds ?? []);
  const ownItems = items ?? [];
  const allItems = context.allItems ?? ownItems;
  const itemById = new Map<string, PlanItem>();
  for (const item of allItems) itemById.set(item.id, item);
  for (const item of ownItems) itemById.set(item.id, item);

  const goalStartOk = isValidDayKey(goal.startDate);
  const goalEndOk = isValidDayKey(goal.endDate);
  const goalRangeValid = goalStartOk && goalEndOk && goal.startDate <= goal.endDate;
  const issues: PlanIssue[] = [];

  // Goal-level rules share the same log and chip.
  for (const issue of validateGoalTimeline(goal, goalList, blocks, today).issues) {
    const mapped: PlanIssue = {
      code: GOAL_ISSUE_CODE_MAP[issue.code],
      severity: issue.severity,
      message: issue.message,
      suggestion: issue.suggestion,
    };
    if (issue.relatedGoalId) mapped.relatedGoalId = issue.relatedGoalId;
    issues.push(mapped);
  }

  const sessionPairs = new Set<string>();

  for (const item of ownItems) {
    const base = { itemId: item.id };

    if (!itemRangeValid(item)) {
      issues.push({
        ...base,
        code: 'invalid-range',
        severity: 'error',
        message: `“${item.name}” has an invalid date range (${item.startDate} to ${item.endDate}).`,
        suggestion:
          'Set real Start Date and End Date values with Start Date on or before End Date.',
      });
      continue;
    }

    // Hierarchy: parent existence, cycles and parent bounds.
    if (item.parentId !== goal.id) {
      const parent = itemById.get(item.parentId);
      if (!parent) {
        issues.push({
          ...base,
          code: 'parent-missing',
          severity: 'warning',
          message: `Parent ${item.parentId} for “${item.name}” no longer exists.`,
          suggestion: `Link it to goal “${goal.name}” or an existing parent task.`,
        });
      } else if (hasParentCycle(item.id, itemById, goal.id)) {
        issues.push({
          ...base,
          code: 'parent-cycle',
          severity: 'error',
          message: `Parent chain for “${item.name}” loops back to itself.`,
          suggestion: 'Choose a parent outside this item’s own branch.',
          relatedItemId: parent.id,
        });
      } else if (
        itemRangeValid(parent) &&
        (item.startDate < parent.startDate || item.endDate > parent.endDate)
      ) {
        const before = item.startDate < parent.startDate;
        const after = item.endDate > parent.endDate;
        const message =
          before && after
            ? `Timeline (${item.startDate} to ${item.endDate}) runs outside parent “${parent.name}” (${parent.startDate} to ${parent.endDate}).`
            : before
              ? `Starts on ${item.startDate}, before parent “${parent.name}” opens on ${parent.startDate}.`
              : `Ends on ${item.endDate}, after parent “${parent.name}” closes on ${parent.endDate}.`;
        issues.push({
          ...base,
          code: 'item-outside-parent',
          severity: 'warning',
          message,
          suggestion: `Fit it inside ${parent.startDate} to ${parent.endDate}, or widen “${parent.name}” to cover ${item.startDate} to ${item.endDate}.`,
          relatedItemId: parent.id,
        });
      }
    } else if (goalRangeValid && (item.startDate < goal.startDate || item.endDate > goal.endDate)) {
      issues.push({
        ...base,
        code: 'item-outside-parent',
        severity: 'warning',
        message: `Timeline (${item.startDate} to ${item.endDate}) runs outside goal “${goal.name}” (${goal.startDate} to ${goal.endDate}).`,
        suggestion: `Fit the item inside ${goal.startDate} to ${goal.endDate}, or widen the goal window.`,
      });
    }

    // Dependencies: existence, cycles and finish-to-start order.
    for (const dependencyId of item.dependsOn ?? []) {
      if (dependencyId === item.id) {
        issues.push({
          ...base,
          code: 'dependency-cycle',
          severity: 'error',
          message: `“${item.name}” depends on itself.`,
          suggestion: 'Remove the self-dependency and order the action blocks by date.',
          relatedItemId: item.id,
        });
        continue;
      }
      const dependency = itemById.get(dependencyId);
      if (!dependency) {
        issues.push({
          ...base,
          code: 'dependency-missing',
          severity: 'error',
          message: `Dependency ${dependencyId} for “${item.name}” is missing from the plan.`,
          suggestion: 'Link it to an existing action block or remove the dependency.',
        });
        continue;
      }
      if (dependencyReaches(dependencyId, item.id, itemById)) {
        issues.push({
          ...base,
          code: 'dependency-cycle',
          severity: 'error',
          message: `Dependency chain between “${item.name}” and “${dependency.name}” loops.`,
          suggestion: 'Break the cycle so every action block waits on an earlier one.',
          relatedItemId: dependency.id,
        });
      } else if (
        itemRangeValid(dependency) &&
        !doneSet.has(dependencyId) &&
        item.startDate <= dependency.endDate
      ) {
        issues.push({
          ...base,
          code: 'dependency-order',
          severity: 'error',
          message: `“${item.name}” starts on ${item.startDate}, before dependency “${dependency.name}” finishes on ${dependency.endDate}.`,
          suggestion: `Start it on ${addDaysToKey(dependency.endDate, 1)} or later, after “${dependency.name}” is done.`,
          relatedItemId: dependency.id,
        });
      }
    }

    // Sessions: bounds, existing blocks and cross-task collisions.
    for (const session of item.sessions ?? []) {
      const endOk = Number.isFinite(session.endMin) && session.endMin > session.startMin;
      if (!isValidDayKey(session.date) || !endOk) {
        issues.push({
          ...base,
          code: 'session-outside-window',
          severity: 'error',
          message: `“${item.name}” has an invalid Deep-focus session time on ${session.date}.`,
          suggestion: 'Choose a real day and a positive session duration.',
        });
        continue;
      }
      if (
        session.date < item.startDate ||
        session.date > item.endDate ||
        (goalRangeValid && (session.date < goal.startDate || session.date > goal.endDate))
      ) {
        issues.push({
          ...base,
          code: 'session-outside-window',
          severity: 'error',
          message: `Session ${session.date} ${formatBlockRange(session)} for “${item.name}” falls outside its ${item.startDate} to ${item.endDate} window.`,
          suggestion: `Keep the session between ${item.startDate} and ${item.endDate}, or widen the dates.`,
        });
      }
      for (const block of blocks) {
        if (
          block.date === session.date &&
          block.endMin > block.startMin &&
          session.startMin < block.endMin &&
          block.startMin < session.endMin
        ) {
          issues.push({
            ...base,
            code: 'session-block-overlap',
            severity: 'error',
            message: `Deep-focus session ${formatBlockRange(session)} on ${session.date} for “${item.name}” overlaps an existing planned DeepWork block (${formatBlockRange(block)}).`,
            suggestion: 'Move the session to a free slot or free the existing block.',
          });
        }
      }
      for (const other of allItems) {
        if (other.id === item.id) continue;
        for (const otherSession of other.sessions ?? []) {
          if (
            otherSession.date !== session.date ||
            session.startMin >= otherSession.endMin ||
            otherSession.startMin >= session.endMin
          ) {
            continue;
          }
          const pairKey = [
            item.id,
            ...[item.id, other.id].toSorted(),
            session.date,
            ...[session, otherSession]
              .map((entry) => `${entry.startMin}-${entry.endMin}`)
              .toSorted()
              .join(','),
          ].join('|');
          if (sessionPairs.has(pairKey)) continue;
          sessionPairs.add(pairKey);
          const firstIsItem =
            item.id.localeCompare(other.id) <= 0 ||
            (item.id === other.id && item.name.localeCompare(other.name) <= 0);
          const firstName = firstIsItem ? item.name : other.name;
          const secondName = firstIsItem ? other.name : item.name;
          const firstRange = formatBlockRange(firstIsItem ? session : otherSession);
          const secondRange = formatBlockRange(firstIsItem ? otherSession : session);
          issues.push({
            ...base,
            code: 'session-overlap',
            severity: 'error',
            message: `Deep-focus sessions overlap between “${firstName}” and “${secondName}” on ${session.date}: ${firstRange} vs ${secondRange}.`,
            suggestion: 'Move one of the sessions so only one task owns the slot.',
            relatedItemId: other.id,
          });
        }
      }
    }

    if (item.kind !== 'milestone' && (item.sessions ?? []).length === 0) {
      issues.push({
        ...base,
        code: 'unscheduled',
        severity: 'error',
        message: `No DeepWork block is reserved for “${item.name}” between ${item.startDate} and ${item.endDate}.`,
        suggestion: 'Free a slot in that window or widen the dates.',
      });
    }
  }

  const deduped = dedupeIssues(issues, ['code', 'severity', 'itemId', 'message']);
  return validationOf(deduped);
}

function planChipFor(input: {
  done: boolean;
  startDate: string;
  endDate: string;
  issues: PlanIssue[];
  today: string;
}): PlanChipInfo {
  if (input.done) return chip('done', 'Completed.');
  const errors = input.issues.filter((issue) => issue.severity === 'error');
  const warnings = input.issues.filter((issue) => issue.severity === 'warning');
  if (errors.length > 0) return chip('blocked', errors[0].message);
  if (isValidDayKey(input.endDate) && input.endDate < input.today) {
    return chip('blocked', `Target date passed on ${input.endDate}.`);
  }
  if (warnings.length > 0) return chip('at-risk', warnings[0].message);
  if (isValidDayKey(input.startDate) && input.startDate >= input.today) {
    return chip(
      'scheduled',
      input.startDate === input.today
        ? 'Kickoff is today.'
        : `Scheduled to start ${input.startDate}.`,
    );
  }
  return chip('on-track', `Active inside ${input.startDate} to ${input.endDate}.`);
}

// ── View building ────────────────────────────────────────────────────────────

function comparePlans(a: GoalPlan, b: GoalPlan, today: string): number {
  return (
    priorityScore(b.goal, { today }) - priorityScore(a.goal, { today }) ||
    a.goal.endDate.localeCompare(b.goal.endDate) ||
    a.goal.name.localeCompare(b.goal.name) ||
    a.goal.id.localeCompare(b.goal.id)
  );
}

function flattenPreorder(roots: GoalPlanItem[]): GoalPlanItem[] {
  const result: GoalPlanItem[] = [];
  const walk = (item: GoalPlanItem) => {
    result.push(item);
    for (const child of item.children) walk(child);
  };
  for (const root of roots) walk(root);
  return result;
}

function buildPlanForRaw(
  raw: RawPlan,
  goals: Goal[],
  allRawItems: PlanItem[],
  blocks: FocusBlockLike[],
  options: NormalizedOptions,
  doneIds: Set<string>,
): GoalPlan {
  const allItemNames = new Map<string, string>();
  for (const entry of allRawItems) allItemNames.set(entry.id, entry.name);
  const rawById = new Map(raw.items.map((item) => [item.id, item]));
  const parentById = new Map(goals.map((goal) => [goal.id, goal]));
  const validation = validatePlanTimeline(raw.goal, raw.items, {
    goals,
    allItems: allRawItems,
    blocks,
    today: options.today,
    doneIds,
  });

  const itemIssues = new Map<string, PlanIssue[]>();
  for (const issue of validation.issues) {
    if (!issue.itemId) continue;
    const list = itemIssues.get(issue.itemId) ?? [];
    list.push(issue);
    itemIssues.set(issue.itemId, list);
  }

  const goalCompleted = Boolean(raw.goal.completedAt);
  const buildItem = (item: PlanItem, depth: number): GoalPlanItem => {
    const ownIssues = itemIssues.get(item.id) ?? [];
    const parentRaw = rawById.get(item.parentId);
    const parentName =
      item.parentId === raw.goal.id ? raw.goal.name : (parentRaw?.name ?? item.parentId);
    let children: GoalPlanItem[] = [];
    let doneCount: number;
    let totalCount: number;

    if (item.kind === 'milestone') {
      children = (item.childIds ?? [])
        .map((childId) => rawById.get(childId))
        .filter((child): child is PlanItem => child !== undefined)
        .map((child) => buildItem(child, depth + 1));
      doneCount = children.reduce((sum, child) => sum + child.doneCount, 0);
      totalCount = children.reduce((sum, child) => sum + child.totalCount, 0);
    } else {
      const done = goalCompleted || doneIds.has(item.id);
      doneCount = done ? 1 : 0;
      totalCount = 1;
    }

    const done =
      item.kind === 'milestone'
        ? children.length > 0
          ? children.every((child) => child.done)
          : goalCompleted || doneIds.has(item.id)
        : doneCount === 1;
    const rollupIssues = dedupeIssues(
      [...ownIssues, ...children.flatMap((child) => child.rollupIssues)],
      ['code', 'severity', 'itemId', 'message'],
    );
    const itemChip = planChipFor({
      done,
      startDate: item.startDate,
      endDate: item.endDate,
      issues: rollupIssues,
      today: options.today,
    });

    return {
      ...item,
      children,
      depth,
      done,
      chip: itemChip,
      issues: ownIssues,
      rollupIssues,
      validation: validationOf(ownIssues),
      dependencyNames: (item.dependsOn ?? []).map((id) => allItemNames.get(id) ?? id),
      parentName,
      doneCount,
      totalCount,
      progressPercent: totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0,
    };
  };

  const roots = raw.roots.map((item) => buildItem(item, 0));
  const items = flattenPreorder(roots);
  const leaves = items.filter((item) => item.kind !== 'milestone');
  const doneLeafCount = leaves.filter((leaf) => leaf.done).length;
  const leafCount = leaves.length;
  const allDone = leafCount > 0 && doneLeafCount === leafCount;
  const sessionCount = leaves.reduce((sum, leaf) => sum + leaf.sessions.length, 0);
  const scheduledMinutes = leaves.reduce(
    (sum, leaf) =>
      sum + leaf.sessions.reduce((inner, session) => inner + sessionMinutes(session), 0),
    0,
  );
  const planIssues = dedupeIssues(validation.issues, ['code', 'severity', 'message']);
  const planValidation = validationOf(planIssues);
  const parentGoal = raw.goal.parentId ? parentById.get(raw.goal.parentId) : undefined;
  const progressPercent = leafCount > 0 ? Math.round((doneLeafCount / leafCount) * 100) : 0;

  let planChip: PlanChipInfo;
  if (goalCompleted || allDone) {
    planChip = chip('done', 'All action blocks are complete.');
  } else if (planValidation.hasErrors) {
    planChip = chip('blocked', planValidation.errors[0].message);
  } else if (isValidDayKey(raw.goal.endDate) && raw.goal.endDate < options.today) {
    planChip = chip('blocked', `Target date passed on ${raw.goal.endDate}.`);
  } else if (planValidation.hasWarnings) {
    planChip = chip('at-risk', planValidation.warnings[0].message);
  } else if (isValidDayKey(raw.goal.startDate) && raw.goal.startDate >= options.today) {
    planChip = chip(
      'scheduled',
      raw.goal.startDate === options.today
        ? 'Kickoff is today — every action block has a protected slot.'
        : `Scheduled to start ${raw.goal.startDate}.`,
    );
  } else {
    planChip = chip(
      'on-track',
      `${doneLeafCount} of ${leafCount} action blocks done; timeline is conflict-free.`,
    );
  }

  return {
    goal: raw.goal,
    goalDepth: 0,
    parentGoalName: parentGoal?.name ?? null,
    strategy: raw.strategy,
    direct: raw.direct,
    totalDays: raw.totalDays,
    roots,
    items,
    leaves,
    validation: planValidation,
    chip: planChip,
    leafCount,
    doneLeafCount,
    progressPercent,
    sessionCount,
    scheduledMinutes,
  };
}

/**
 * Decomposes goals into scheduled action blocks and milestones, validates the
 * complete hierarchy and every reserved session, then rolls the results up into
 * progressive-disclosure view models.
 */
export function buildBreakdownPlans(
  goals: Goal[],
  existingBlocks: FocusBlockLike[] = [],
  options: BreakdownPlanOptions = {},
): BreakdownPlanResult {
  const normalized = normalizeOptions(options);
  const uniqueGoals: Goal[] = [];
  const seenGoalIds = new Set<string>();
  for (const goal of goals ?? []) {
    if (!goal || seenGoalIds.has(goal.id)) continue;
    seenGoalIds.add(goal.id);
    uniqueGoals.push(goal);
  }

  const rawPlans = uniqueGoals.map((goal) => makeRawPlan(goal));
  scheduleRawPlans(rawPlans, existingBlocks ?? [], normalized);

  const allRawItems = rawPlans.flatMap((plan) => plan.items);
  const doneIds = new Set(options.doneIds ?? []);
  for (const raw of rawPlans) {
    if (!raw.goal.completedAt) continue;
    for (const item of raw.items) {
      if (item.kind !== 'milestone') doneIds.add(item.id);
    }
  }

  const initialPlans = rawPlans.map((raw) =>
    buildPlanForRaw(raw, uniqueGoals, allRawItems, existingBlocks ?? [], normalized, doneIds),
  );
  const planByGoalId = new Map(initialPlans.map((plan) => [plan.goal.id, plan]));

  // Goal hierarchy: roots first, child goals nested underneath, priority order.
  const roots: GoalPlan[] = [];
  const childPlans = new Map<string, GoalPlan[]>();
  for (const plan of initialPlans) {
    const parentId = plan.goal.parentId;
    if (parentId && parentId !== plan.goal.id && planByGoalId.has(parentId)) {
      const list = childPlans.get(parentId) ?? [];
      list.push(plan);
      childPlans.set(parentId, list);
    } else {
      roots.push(plan);
    }
  }
  roots.sort((a, b) => comparePlans(a, b, normalized.today));
  for (const list of childPlans.values()) {
    list.sort((a, b) => comparePlans(a, b, normalized.today));
  }

  const rows: GoalPlanRow[] = [];
  const visited = new Set<string>();
  const walk = (plan: GoalPlan, depth: number) => {
    if (visited.has(plan.goal.id)) return;
    visited.add(plan.goal.id);
    plan.goalDepth = depth;
    rows.push({ plan, depth });
    for (const child of childPlans.get(plan.goal.id) ?? []) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  const leftovers = initialPlans
    .filter((plan) => !visited.has(plan.goal.id))
    .sort((a, b) => comparePlans(a, b, normalized.today));
  for (const leftover of leftovers) walk(leftover, 0);

  const plans = rows.map((row) => row.plan);
  const allItems = plans.flatMap((plan) => plan.items);
  const uniqueIssues = new Map<string, PlanIssue>();
  for (const plan of plans) {
    for (const issue of plan.validation.issues) {
      uniqueIssues.set(`${issue.code}|${issue.severity}|${issue.message}`, issue);
    }
  }
  let errorCount = 0;
  let warningCount = 0;
  for (const issue of uniqueIssues.values()) {
    if (issue.severity === 'error') errorCount++;
    else warningCount++;
  }

  const result: BreakdownPlanResult = {
    plans,
    rows,
    planByGoalId,
    allItems,
    errorCount,
    warningCount,
    sessionCount: allItems.reduce((sum, item) => sum + item.sessions.length, 0),
    scheduledMinutes: allItems.reduce(
      (sum, item) =>
        sum + item.sessions.reduce((inner, session) => inner + sessionMinutes(session), 0),
      0,
    ),
  };
  const locale = options.locale ?? getActiveLocale();
  return locale === 'en-US' ? result : localizeBreakdownPlanResult(result, locale);
}

/** Ids of every actionable leaf under an item (the item itself for leaves). */
export function planLeafIds(item: GoalPlanItem): string[] {
  if (item.kind === 'milestone') return item.children.flatMap((child) => planLeafIds(child));
  return [item.id];
}

/** Short display id for compact relational-parent labels. */
export function shortPlanId(id: string): string {
  return id.length > 22 ? `${id.slice(0, 10)}…${id.slice(-6)}` : id;
}
