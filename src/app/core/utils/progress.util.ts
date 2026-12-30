import {
  BarPoint,
  Bottleneck,
  Disruption,
  EntityVelocity,
  GoalProgressAnalytics,
  MacroProgress,
  PieSlice,
  ProgressCharts,
  ProgressDashboard,
  ProgressEntityAnalytics,
  ProgressEntityKind,
  ProgressStatusChip,
  ProgressStatusKey,
  PROGRESS_STATUS_LEGEND,
  TaskProgressAnalytics,
  TimeBucket,
  VelocityPeriod,
  VelocityProjection,
} from '../models/progress.model';
import { DailySessionRecord } from '../models/daily-breakdown.model';
import { BreakdownPlanResult, GoalPlan, GoalPlanItem } from '../models/goal-plan.model';
import { Goal } from '../models/goal.model';
import { PomodoroSession } from '../models/session.model';
import { Task } from '../models/task.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { localizeProgressDashboard, translateText } from './ai-localization.util';
import {
  addDaysToKey,
  clamp,
  daysBetweenKeys,
  isValidDayKey,
  localDateKey,
  weekdayOfKey,
} from './goal.util';
import { planLeafIds, sessionMinutes } from './goal-plan.util';

/**
 * Deterministic progress, velocity and analytics engine.
 *
 * Everything here is pure: the same goals, breakdown plan, tasks, focus
 * sessions, daily Pomodoro records, disruptions and day always produce the
 * same rollups, velocity series, projections, charts and bottleneck list. No
 * model is called and nothing leaves the machine.
 */

export const FOCUS_UNIT_MINUTES = 25;
export const PROGRESS_HISTORY_WEEKS = 8;
export const PROGRESS_HISTORY_MONTHS = 6;

export const PROGRESS_CHART_COLORS = [
  '#8b5cf6',
  '#06b6d4',
  '#34d399',
  '#fbbf24',
  '#f87171',
  '#f472b6',
  '#60a5fa',
  '#a78bfa',
  '#2dd4bf',
  '#94a3b8',
] as const;

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const STATUS_CHIP_BY_KEY = new Map<ProgressStatusKey, ProgressStatusChip>(
  PROGRESS_STATUS_LEGEND.map((chip) => [chip.key, chip]),
);

const STATUS_SLICE_COLORS: Record<ProgressStatusKey, string> = {
  ahead: '#34d399',
  'on-track': '#60a5fa',
  'at-risk': '#fbbf24',
  behind: '#f87171',
  done: '#94a3b8',
};

// ── Small shared helpers ────────────────────────────────────────────────────

export function roundTo(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** `45m` / `2h` / `2h 30m` — compact, deterministic duration text. */
export function formatProgressDuration(minutes: number, locale: SupportedLocale = 'en-US'): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return locale === 'en-US' ? '0m' : translateText('0m', locale);
  }
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  let text: string;
  if (hours === 0) text = `${rest}m`;
  else text = rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  return locale === 'en-US' ? text : translateText(text, locale);
}

export function formatUnitCount(value: number, locale: SupportedLocale = 'en-US'): string {
  const rounded = roundTo(value, 1);
  const text = `${rounded} unit${rounded === 1 ? '' : 's'}`;
  return locale === 'en-US' ? text : translateText(text, locale);
}

export function formatSignedDays(days: number | null, locale: SupportedLocale = 'en-US'): string {
  if (locale === 'en-US') {
    if (days === null || !Number.isFinite(days)) return 'No target';
    if (days === 0) return 'On target';
    return days > 0 ? `${days}d late` : `${Math.abs(days)}d early`;
  }
  if (days === null || !Number.isFinite(days)) return translateText('No target', locale);
  if (days === 0) return translateText('On target', locale);
  const magnitude = Math.abs(days);
  return translateText(days > 0 ? `${magnitude}d late` : `${magnitude}d early`, locale);
}

/** Monday-based week key for any local `YYYY-MM-DD`. */
export function weekStartKey(key: string): string {
  if (!isValidDayKey(key)) return key;
  const offset = (weekdayOfKey(key) + 6) % 7;
  return addDaysToKey(key, -offset);
}

export function weekLabel(key: string, locale: SupportedLocale = 'en-US'): string {
  if (locale !== 'en-US' && isValidDayKey(key)) {
    const date = new Date(
      Number(key.slice(0, 4)),
      Number(key.slice(5, 7)) - 1,
      Number(key.slice(8, 10)),
    );
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
  }
  const parts = key.split('-');
  const month = MONTH_SHORT[Number(parts[1]) - 1] ?? '';
  return `${month} ${Number(parts[2] ?? 0)}`.trim();
}

export function monthKeyOf(key: string): string {
  return key.slice(0, 7);
}

export function monthLabel(key: string, locale: SupportedLocale = 'en-US'): string {
  if (locale !== 'en-US' && /^\d{4}-\d{2}$/.test(key)) {
    const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
    return new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(date);
  }
  const [year, month] = key.split('-');
  const name = MONTH_SHORT[Number(month) - 1] ?? '';
  return `${name} ${year.slice(2)}`.trim();
}

export function trailingWeekKeys(today: string, count: number): string[] {
  const weeks = Math.max(1, Math.round(count));
  const current = weekStartKey(today);
  return Array.from({ length: weeks }, (_, index) =>
    addDaysToKey(current, -(weeks - 1 - index) * 7),
  );
}

export function trailingMonthKeys(today: string, count: number): string[] {
  const months = Math.max(1, Math.round(count));
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(year, month - 1 - (months - 1 - index), 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
}

function localDayFromIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return localDateKey(date);
}

function addToMap(map: Map<string, number>, key: string, amount: number): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function addToNestedMap(
  map: Map<string, Map<string, number>>,
  outerKey: string,
  innerKey: string,
  amount: number,
): void {
  let inner = map.get(outerKey);
  if (!inner) {
    inner = new Map<string, number>();
    map.set(outerKey, inner);
  }
  addToMap(inner, innerKey, amount);
}

function mergeNestedMaps(
  source: Map<string, Map<string, number>>,
  keys: readonly string[],
): Map<string, number> {
  const merged = new Map<string, number>();
  for (const outerKey of keys) {
    const inner = source.get(outerKey);
    if (!inner) continue;
    for (const [key, value] of inner) addToMap(merged, key, value);
  }
  return merged;
}

// ── Disruption helpers ──────────────────────────────────────────────────────

export function normalizeCapacityPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return clamp(Math.round(value), 0, 100);
}

/** Lowest available focus capacity on a day across every disruption window (0–100). */
export function disruptionCapacityOn(disruptions: readonly Disruption[], date: string): number {
  if (!isValidDayKey(date)) return 100;
  let capacity = 100;
  for (const disruption of disruptions ?? []) {
    if (!disruption || !isValidDayKey(disruption.startDate) || !isValidDayKey(disruption.endDate)) {
      continue;
    }
    const start =
      disruption.startDate <= disruption.endDate ? disruption.startDate : disruption.endDate;
    const end =
      disruption.startDate <= disruption.endDate ? disruption.endDate : disruption.startDate;
    if (date < start || date > end) continue;
    capacity = Math.min(capacity, normalizeCapacityPercent(disruption.capacityPercent));
  }
  return capacity;
}

/** Focus-day equivalents lost between `from` and `to` inclusive. */
export function disruptionLossDays(
  disruptions: readonly Disruption[] | undefined,
  from: string,
  to: string,
): number {
  if (!disruptions || disruptions.length === 0) return 0;
  if (!isValidDayKey(from) || !isValidDayKey(to) || to < from) return 0;
  let loss = 0;
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard++ < 3700) {
    const capacity = disruptionCapacityOn(disruptions, cursor);
    if (capacity < 100) loss += (100 - capacity) / 100;
    cursor = addDaysToKey(cursor, 1);
  }
  return roundTo(loss, 2);
}

export function disruptionsOverlapping(
  disruptions: readonly Disruption[] | undefined,
  from: string,
  to: string,
): Disruption[] {
  if (!disruptions || !isValidDayKey(from) || !isValidDayKey(to) || to < from) return [];
  return disruptions.filter((disruption) => {
    if (!disruption || !isValidDayKey(disruption.startDate) || !isValidDayKey(disruption.endDate)) {
      return false;
    }
    const start =
      disruption.startDate <= disruption.endDate ? disruption.startDate : disruption.endDate;
    const end =
      disruption.startDate <= disruption.endDate ? disruption.endDate : disruption.startDate;
    return start <= to && end >= from;
  });
}

export function activeDisruptionsOn(
  disruptions: readonly Disruption[] | undefined,
  date: string,
): Disruption[] {
  return disruptionsOverlapping(disruptions, date, date).filter(
    (disruption) => normalizeCapacityPercent(disruption.capacityPercent) < 100,
  );
}

// ── Session and daily-record aggregation ────────────────────────────────────

interface SessionSummary {
  totalWorkMinutes: number;
  workCount: number;
  interruptedCount: number;
  taskMinutes: Map<string, number>;
  taskWeekMinutes: Map<string, Map<string, number>>;
  taskMonthMinutes: Map<string, Map<string, number>>;
  weekMinutes: Map<string, number>;
  monthMinutes: Map<string, number>;
  dayMinutes: Map<string, number>;
  hourMinutes: number[];
}

function collectSessions(sessions: readonly PomodoroSession[] | undefined): SessionSummary {
  const summary: SessionSummary = {
    totalWorkMinutes: 0,
    workCount: 0,
    interruptedCount: 0,
    taskMinutes: new Map(),
    taskWeekMinutes: new Map(),
    taskMonthMinutes: new Map(),
    weekMinutes: new Map(),
    monthMinutes: new Map(),
    dayMinutes: new Map(),
    hourMinutes: new Array<number>(24).fill(0),
  };
  for (const session of sessions ?? []) {
    if (!session || session.type !== 'work') continue;
    const seconds = Number(session.durationActual);
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    const day = localDayFromIso(session.startedAt);
    if (!day) continue;
    const minutes = seconds / 60;
    const week = weekStartKey(day);
    const month = monthKeyOf(day);
    const date = new Date(session.startedAt);
    const hour = date.getHours();

    summary.totalWorkMinutes += minutes;
    summary.workCount += 1;
    if (session.interrupted) summary.interruptedCount += 1;
    addToMap(summary.weekMinutes, week, minutes);
    addToMap(summary.monthMinutes, month, minutes);
    addToMap(summary.dayMinutes, day, minutes);
    if (hour >= 0 && hour < 24) summary.hourMinutes[hour] += minutes;
    if (session.taskId) {
      addToMap(summary.taskMinutes, session.taskId, minutes);
      addToNestedMap(summary.taskWeekMinutes, session.taskId, week, minutes);
      addToNestedMap(summary.taskMonthMinutes, session.taskId, month, minutes);
    }
  }
  return summary;
}

export interface DailyParentSummary {
  parentId: string;
  actualMinutes: number;
  completedSteps: number;
  activeSteps: number;
  totalSteps: number;
}

const DAILY_SESSION_PATTERN = /^daily:(.+):step:(\d+)$/;

export function parseDailySessionId(sessionId: string): { parentId: string; step: number } | null {
  const match = DAILY_SESSION_PATTERN.exec(sessionId ?? '');
  if (!match) return null;
  const step = Number(match[2]);
  if (!Number.isFinite(step)) return null;
  return { parentId: match[1], step };
}

export function collectDailyRecords(
  records: Readonly<Record<string, DailySessionRecord>> | undefined,
): Map<string, DailyParentSummary> {
  const result = new Map<string, DailyParentSummary>();
  for (const [sessionId, record] of Object.entries(records ?? {})) {
    if (!record) continue;
    const parsed = parseDailySessionId(sessionId);
    if (!parsed) continue;
    let summary = result.get(parsed.parentId);
    if (!summary) {
      summary = {
        parentId: parsed.parentId,
        actualMinutes: 0,
        completedSteps: 0,
        activeSteps: 0,
        totalSteps: 0,
      };
      result.set(parsed.parentId, summary);
    }
    summary.totalSteps += 1;
    if (record.status === 'COMPLETED') summary.completedSteps += 1;
    else if (record.status === 'IN_PROGRESS') summary.activeSteps += 1;
    const actual = Number(record.actualMinutes);
    if (Number.isFinite(actual) && actual > 0) summary.actualMinutes += actual;
  }
  return result;
}

// ── Projection engine ───────────────────────────────────────────────────────

export interface VelocityProjectionInput {
  totalUnits: number;
  completedUnits: number;
  plannedPerWeek: number;
  actualPerWeek: number;
  /** True when actualPerWeek comes from elapsed time rather than a default. */
  observed: boolean;
  elapsedDays?: number;
  targetDate: string | null;
  today: string;
  /** Focus-day equivalents lost to disruptions in the remaining window. */
  lostDays?: number;
}

/**
 * Forward-looking projection: where the current pace lands, how far that is
 * from the target date, and what weekly pace the target actually requires.
 */
export function buildVelocityProjection(input: VelocityProjectionInput): VelocityProjection {
  const total = Math.max(0, Number.isFinite(input.totalUnits) ? input.totalUnits : 0);
  const completed = clamp(
    Number.isFinite(input.completedUnits) ? input.completedUnits : 0,
    0,
    total,
  );
  const remaining = Math.max(0, total - completed);
  const today = isValidDayKey(input.today) ? input.today : localDateKey();
  const targetDate = input.targetDate && isValidDayKey(input.targetDate) ? input.targetDate : null;
  const plannedPerWeek = Math.max(0, input.plannedPerWeek || 0);
  const actualPerWeek = Math.max(0, input.actualPerWeek || 0);
  const lostDays = Math.max(0, Number.isFinite(input.lostDays) ? (input.lostDays ?? 0) : 0);
  const daysUntilTarget = targetDate ? daysBetweenKeys(today, targetDate) : null;
  const daysLeftInclusive =
    targetDate && daysUntilTarget !== null ? Math.max(0, daysUntilTarget + 1) : null;

  if (total <= 0) {
    return {
      plannedPerWeek: 0,
      actualPerWeek: 0,
      requiredPerWeek: 0,
      projectedDate: null,
      projectedDaysFromNow: null,
      targetDate,
      varianceDays: null,
      projectedCompletionPercent: 0,
      confidence: 'low',
      willMiss: false,
      recommendation: 'Add action blocks to this goal to project a finish date.',
    };
  }

  if (remaining <= 0) {
    const varianceDays = targetDate ? daysBetweenKeys(targetDate, today) : null;
    return {
      plannedPerWeek: roundTo(plannedPerWeek, 2),
      actualPerWeek: roundTo(actualPerWeek, 2),
      requiredPerWeek: 0,
      projectedDate: today,
      projectedDaysFromNow: 0,
      targetDate,
      varianceDays,
      projectedCompletionPercent: 100,
      confidence: 'high',
      willMiss: false,
      recommendation: `Complete — ${formatUnitCount(total)} delivered.`,
    };
  }

  const useActual = input.observed && actualPerWeek > 0.0001;
  const pace = useActual ? actualPerWeek : plannedPerWeek > 0 ? plannedPerWeek : remaining;
  const elapsedDays = Math.max(0, input.elapsedDays ?? 0);
  let confidence: VelocityProjection['confidence'] = 'low';
  if (useActual) confidence = elapsedDays >= 7 && completed >= 1 ? 'high' : 'medium';

  const weeksNeeded = remaining / pace;
  const projectedDays = Math.max(0, Math.ceil(weeksNeeded * 7) - 1 + Math.round(lostDays));
  const projectedDate = addDaysToKey(today, projectedDays);
  const varianceDays = targetDate ? daysBetweenKeys(targetDate, projectedDate) : null;

  let requiredPerWeek = 0;
  let projectedCompletionPercent = 100;
  let willMiss = false;
  if (targetDate && daysLeftInclusive !== null && daysUntilTarget !== null) {
    if (daysUntilTarget < 0) {
      requiredPerWeek = remaining / 0.25;
      projectedCompletionPercent = roundTo((completed / total) * 100, 1);
      willMiss = true;
    } else {
      const availableDays = Math.max(0, daysLeftInclusive - lostDays);
      requiredPerWeek = remaining / Math.max(0.25, availableDays / 7);
      const byTarget = completed + pace * (availableDays / 7);
      projectedCompletionPercent = clamp(roundTo((byTarget / total) * 100, 1), 0, 100);
      willMiss = projectedDate > targetDate;
    }
  }

  let recommendation: string;
  if (targetDate && willMiss && varianceDays !== null) {
    if (daysUntilTarget !== null && daysUntilTarget < 0) {
      recommendation =
        `Target passed ${Math.abs(daysUntilTarget)} day${Math.abs(daysUntilTarget) === 1 ? '' : 's'} ago — ` +
        `needs ${formatUnitCount(requiredPerWeek)}/week. Reschedule the remaining work or narrow the scope.`;
    } else {
      recommendation =
        `Needs ${formatUnitCount(requiredPerWeek)}/week (${useActual ? 'current' : 'planned'} pace ` +
        `${formatUnitCount(useActual ? actualPerWeek : plannedPerWeek)}/week). Projected ` +
        `${varianceDays} day${varianceDays === 1 ? '' : 's'} late — trim scope or extend the target to ${projectedDate}.`;
    }
  } else if (!useActual) {
    recommendation =
      `Log focus sessions or complete a unit to replace the planned pace ` +
      `(${formatUnitCount(plannedPerWeek)}/week) with observed velocity.`;
  } else {
    recommendation =
      `On pace at ${formatUnitCount(actualPerWeek)}/week — keep ` +
      `${formatUnitCount(requiredPerWeek || actualPerWeek)}/week to finish by ${targetDate ?? projectedDate}.`;
  }

  return {
    plannedPerWeek: roundTo(plannedPerWeek, 2),
    actualPerWeek: roundTo(actualPerWeek, 2),
    requiredPerWeek: roundTo(requiredPerWeek, 2),
    projectedDate,
    projectedDaysFromNow: projectedDays,
    targetDate,
    varianceDays,
    projectedCompletionPercent,
    confidence,
    willMiss,
    recommendation,
  };
}

// ── Status chips ────────────────────────────────────────────────────────────

export function progressStatusChip(
  key: ProgressStatusKey,
  locale: SupportedLocale = getActiveLocale(),
): ProgressStatusChip {
  const base = STATUS_CHIP_BY_KEY.get(key) ?? PROGRESS_STATUS_LEGEND[1];
  return {
    ...base,
    label: translateText(base.label, locale),
    description: translateText(base.description, locale),
  };
}

export function expectedPercentForWindow(
  startDate: string | null,
  endDate: string | null,
  today: string,
): number {
  if (
    !startDate ||
    !endDate ||
    !isValidDayKey(startDate) ||
    !isValidDayKey(endDate) ||
    endDate < startDate
  ) {
    return 0;
  }
  if (today <= startDate) return 0;
  if (today >= endDate) return 100;
  const span = daysBetweenKeys(startDate, endDate);
  if (span <= 0) return 100;
  return clamp(Math.round((daysBetweenKeys(startDate, today) / span) * 100), 0, 100);
}

export function buildProgressStatusChip(input: {
  done: boolean;
  completionPercent: number;
  expectedPercent: number;
  forecast: VelocityProjection;
  targetDate: string | null;
  today: string;
}): ProgressStatusChip {
  if (input.done) return progressStatusChip('done');
  const overdue = input.targetDate !== null && input.targetDate < input.today;
  const variance = input.forecast.varianceDays;
  if (
    overdue ||
    (variance !== null && variance > 7) ||
    input.expectedPercent - input.completionPercent > 25
  ) {
    return progressStatusChip('behind');
  }
  if (
    input.forecast.willMiss ||
    (variance !== null && variance > 0) ||
    input.expectedPercent - input.completionPercent > 10 ||
    (input.targetDate !== null &&
      input.forecast.confidence !== 'low' &&
      input.forecast.projectedCompletionPercent < 90)
  ) {
    return progressStatusChip('at-risk');
  }
  if (
    (variance !== null && variance < -1) ||
    input.completionPercent - input.expectedPercent > 15
  ) {
    return progressStatusChip('ahead');
  }
  return progressStatusChip('on-track');
}

// ── Dashboard engine ────────────────────────────────────────────────────────

export interface ProgressInput {
  today: string;
  goals: Goal[];
  plan: BreakdownPlanResult;
  tasks: Task[];
  sessions: PomodoroSession[];
  dailyRecords: Readonly<Record<string, DailySessionRecord>>;
  disruptions?: readonly Disruption[];
  /** Estimated minutes per task id; defaults to 50 for Q1/Q2 and 25 otherwise. */
  taskEstimates?: Readonly<Record<string, number>>;
  appliedReschedules?: readonly {
    id: string;
    disruptionIds?: string[];
    goalAdjustments?: Array<{ goalId: string }>;
    taskAdjustments?: Array<{ taskId: string }>;
  }[];
  historyWeeks?: number;
  historyMonths?: number;
  unitMinutes?: number;
  /** Target locale for generated roll-up labels and notices; defaults to active locale. */
  locale?: SupportedLocale;
}

interface BuildContext {
  today: string;
  weekKeys: string[];
  monthKeys: string[];
  currentWeek: string;
  currentMonth: string;
  unitMinutes: number;
  sessions: SessionSummary;
  dailyByParent: Map<string, DailyParentSummary>;
  disruptions: Disruption[];
  /** Disruption ids already compensated for by an applied reschedule. */
  appliedDisruptionIdsByGoal: Map<string, Set<string>>;
  appliedDisruptionIdsByTask: Map<string, Set<string>>;
  goalIdByTaskId: Map<string, { goalId: string; goalName: string }>;
}

function indexAppliedForEntities(appliedReschedules: readonly { id: string }[] | undefined): {
  disruptionsByGoal: Map<string, Set<string>>;
  disruptionsByTask: Map<string, Set<string>>;
} {
  const disruptionsByGoal = new Map<string, Set<string>>();
  const disruptionsByTask = new Map<string, Set<string>>();
  for (const record of (appliedReschedules ?? []) as ReadonlyArray<{
    disruptionIds?: string[];
    goalAdjustments?: Array<{ goalId: string }>;
    taskAdjustments?: Array<{ taskId: string }>;
  }>) {
    const ids = (record?.disruptionIds ?? []).filter((id): id is string => Boolean(id));
    if (ids.length === 0) continue;
    for (const adjustment of record.goalAdjustments ?? []) {
      if (!adjustment?.goalId) continue;
      let set = disruptionsByGoal.get(adjustment.goalId);
      if (!set) {
        set = new Set<string>();
        disruptionsByGoal.set(adjustment.goalId, set);
      }
      for (const id of ids) set.add(id);
    }
    for (const adjustment of record.taskAdjustments ?? []) {
      if (!adjustment?.taskId) continue;
      let set = disruptionsByTask.get(adjustment.taskId);
      if (!set) {
        set = new Set<string>();
        disruptionsByTask.set(adjustment.taskId, set);
      }
      for (const id of ids) set.add(id);
    }
  }
  return { disruptionsByGoal, disruptionsByTask };
}

function effectiveDisruptionsFor(
  disruptions: readonly Disruption[],
  appliedIds: ReadonlySet<string> | undefined,
): Disruption[] {
  if (!appliedIds || appliedIds.size === 0) return [...disruptions];
  return disruptions.filter((disruption) => !disruption.id || !appliedIds.has(disruption.id));
}

interface TimeBucketInput {
  weekMap: Map<string, number>;
  monthMap: Map<string, number>;
  currentWeekExtra: number;
  currentMonthExtra: number;
  completedByWeek?: Map<string, number>;
  completedByMonth?: Map<string, number>;
}

function buildTimeBuckets(
  ctx: BuildContext,
  input: TimeBucketInput,
): {
  weekly: TimeBucket[];
  monthly: TimeBucket[];
} {
  let cumulativeWeek = 0;
  const weekly: TimeBucket[] = ctx.weekKeys.map((key) => {
    const minutes =
      (input.weekMap.get(key) ?? 0) + (key === ctx.currentWeek ? input.currentWeekExtra : 0);
    cumulativeWeek += minutes;
    return {
      key,
      label: weekLabel(key),
      minutes: roundTo(minutes, 1),
      cumulativeMinutes: roundTo(cumulativeWeek, 1),
      completedUnits: input.completedByWeek?.get(key) ?? 0,
    };
  });
  let cumulativeMonth = 0;
  const monthly: TimeBucket[] = ctx.monthKeys.map((key) => {
    const minutes =
      (input.monthMap.get(key) ?? 0) + (key === ctx.currentMonth ? input.currentMonthExtra : 0);
    cumulativeMonth += minutes;
    return {
      key,
      label: monthLabel(key),
      minutes: roundTo(minutes, 1),
      cumulativeMinutes: roundTo(cumulativeMonth, 1),
      completedUnits: input.completedByMonth?.get(key) ?? 0,
    };
  });
  return { weekly, monthly };
}

interface EntityBuildInput {
  id: string;
  name: string;
  kind: ProgressEntityKind;
  parentId: string | null;
  parentName: string | null;
  goalId: string | null;
  depth: number;
  done: boolean;
  totalUnits: number;
  completedUnits: number;
  startDate: string | null;
  endDate: string | null;
  targetDate: string | null;
  plannedMinutes: number;
  actualMinutes: number;
  weekly: VelocityPeriod[];
  weeklyMinutes: Map<string, number>;
  monthlyMinutes: Map<string, number>;
  currentWeekExtra: number;
  currentMonthExtra: number;
  completedByWeek?: Map<string, number>;
  completedByMonth?: Map<string, number>;
  lostDays: number;
  extraBottleneck?: string | null;
}

function velocityTrend(weekly: VelocityPeriod[]): EntityVelocity['trend'] {
  if (weekly.length < 2) return 'flat';
  const recent = weekly[weekly.length - 1]?.actualMinutes ?? 0;
  const previous = weekly[weekly.length - 2]?.actualMinutes ?? 0;
  if (recent > previous + 1) return 'up';
  if (recent < previous - 1) return 'down';
  return 'flat';
}

function buildEntityAnalytics(ctx: BuildContext, input: EntityBuildInput): ProgressEntityAnalytics {
  const totalUnits = Math.max(0, roundTo(input.totalUnits, 2));
  const done = input.done;
  // Partial progress from logged time never turns an open item into a finished
  // one; only the explicit done state does that.
  const completedUnits = done
    ? totalUnits
    : clamp(roundTo(input.completedUnits, 2), 0, Math.max(0, totalUnits - 0.01));
  const completionPercent = done
    ? 100
    : totalUnits > 0
      ? Math.min(99, clamp(Math.round((completedUnits / totalUnits) * 100), 0, 99))
      : 0;
  const startDate = input.startDate && isValidDayKey(input.startDate) ? input.startDate : null;
  const endDate = input.endDate && isValidDayKey(input.endDate) ? input.endDate : null;
  const targetDate =
    input.targetDate && isValidDayKey(input.targetDate) ? input.targetDate : endDate;
  const expectedPercent = expectedPercentForWindow(startDate, endDate, ctx.today);
  const durationDays =
    startDate && endDate && endDate >= startDate
      ? Math.max(1, daysBetweenKeys(startDate, endDate) + 1)
      : 1;
  const durationWeeks = Math.max(1 / 7, durationDays / 7);
  const plannedPerWeek = totalUnits > 0 ? totalUnits / durationWeeks : 0;
  let elapsedDays = 0;
  if (startDate && ctx.today >= startDate) {
    const until =
      endDate && endDate >= startDate ? (ctx.today <= endDate ? ctx.today : endDate) : ctx.today;
    elapsedDays = Math.max(0, daysBetweenKeys(startDate, until) + 1);
  }
  const observed = elapsedDays > 0;
  const elapsedWeeks = Math.max(1, elapsedDays / 7);
  const actualPerWeek = observed ? completedUnits / elapsedWeeks : 0;
  const forecast = buildVelocityProjection({
    totalUnits,
    completedUnits,
    plannedPerWeek,
    actualPerWeek,
    observed,
    elapsedDays,
    targetDate,
    today: ctx.today,
    lostDays: input.lostDays,
  });
  const status = buildProgressStatusChip({
    done,
    completionPercent,
    expectedPercent,
    forecast,
    targetDate,
    today: ctx.today,
  });
  const ratio = plannedPerWeek > 0 ? roundTo(actualPerWeek / plannedPerWeek, 2) : null;
  const variancePercent =
    plannedPerWeek > 0
      ? roundTo(((actualPerWeek - plannedPerWeek) / plannedPerWeek) * 100, 1)
      : null;
  const buckets = buildTimeBuckets(ctx, {
    weekMap: input.weeklyMinutes,
    monthMap: input.monthlyMinutes,
    currentWeekExtra: input.currentWeekExtra,
    currentMonthExtra: input.currentMonthExtra,
    completedByWeek: input.completedByWeek,
    completedByMonth: input.completedByMonth,
  });
  const actualMinutes = roundTo(Math.max(0, input.actualMinutes), 1);
  const plannedMinutes = roundTo(Math.max(0, input.plannedMinutes), 1);
  const breakdownEfficiency =
    actualMinutes > 0 && plannedMinutes > 0
      ? Math.round((plannedMinutes / actualMinutes) * 100)
      : null;

  let bottleneck: string | null = input.extraBottleneck ?? null;
  if (!bottleneck && !done && totalUnits > 0) {
    const remaining = totalUnits - completedUnits;
    if (status.key === 'behind') {
      if (targetDate && targetDate < ctx.today) {
        const daysLate = daysBetweenKeys(targetDate, ctx.today);
        bottleneck = `Target date passed ${daysLate} day${daysLate === 1 ? '' : 's'} ago with ${formatUnitCount(remaining)} remaining.`;
      } else {
        bottleneck = `Projected ${forecast.varianceDays ?? 0} day${forecast.varianceDays === 1 ? '' : 's'} late with ${formatUnitCount(remaining)} remaining.`;
      }
    } else if (status.key === 'at-risk') {
      bottleneck =
        forecast.willMiss && forecast.varianceDays !== null
          ? `Projected ${forecast.varianceDays} day${forecast.varianceDays === 1 ? '' : 's'} late at the current pace (${formatUnitCount(forecast.actualPerWeek || forecast.plannedPerWeek)}/week).`
          : `Progress is ${completionPercent}% against ${expectedPercent}% expected.`;
    }
  }

  return {
    id: input.id,
    name: input.name,
    kind: input.kind,
    parentId: input.parentId,
    parentName: input.parentName,
    goalId: input.goalId,
    depth: input.depth,
    done,
    completedUnits,
    totalUnits,
    completionPercent,
    expectedPercent,
    progressVariance: roundTo(completionPercent - expectedPercent, 1),
    plannedMinutes,
    actualMinutes,
    cumulativeMinutes: roundTo(actualMinutes, 1),
    breakdownEfficiency,
    startDate,
    endDate,
    targetDate,
    status,
    velocity: {
      plannedPerWeek: roundTo(plannedPerWeek, 2),
      actualPerWeek: roundTo(actualPerWeek, 2),
      ratio,
      variancePercent,
      trend: velocityTrend(input.weekly),
      weekly: input.weekly,
    },
    forecast,
    weekly: buckets.weekly,
    monthly: buckets.monthly,
    bottleneck,
  };
}

function emptyVelocityPeriod(
  key: string,
  plannedUnits = 0,
  completedUnits = 0,
  plannedMinutes = 0,
  actualMinutes = 0,
): VelocityPeriod {
  return {
    key,
    label: weekLabel(key),
    plannedUnits: roundTo(plannedUnits, 2),
    completedUnits: roundTo(completedUnits, 2),
    plannedMinutes: roundTo(plannedMinutes, 1),
    actualMinutes: roundTo(actualMinutes, 1),
  };
}

function goalVelocitySeries(
  plan: GoalPlan,
  ctx: BuildContext,
  weekMinutes: Map<string, number>,
  currentWeekExtra: number,
): VelocityPeriod[] {
  const sessionWeekMinutes = new Map<string, number>();
  for (const leaf of plan.leaves) {
    for (const session of leaf.sessions) {
      addToMap(sessionWeekMinutes, weekStartKey(session.date), sessionMinutes(session));
    }
  }
  return ctx.weekKeys.map((key) => {
    let plannedUnits = 0;
    let completedUnits = 0;
    for (const leaf of plan.leaves) {
      if (weekStartKey(leaf.endDate) !== key) continue;
      plannedUnits += 1;
      if (leaf.done) completedUnits += 1;
    }
    const actualMinutes =
      (weekMinutes.get(key) ?? 0) + (key === ctx.currentWeek ? currentWeekExtra : 0);
    return emptyVelocityPeriod(
      key,
      plannedUnits,
      completedUnits,
      sessionWeekMinutes.get(key) ?? 0,
      actualMinutes,
    );
  });
}

function leafVelocitySeries(
  leaf: GoalPlanItem,
  totalUnits: number,
  completedUnits: number,
  plannedMinutes: number,
  taskWeek: Map<string, number> | undefined,
  currentWeekExtra: number,
  ctx: BuildContext,
): VelocityPeriod[] {
  return ctx.weekKeys.map((key) => {
    const sessionsInWeek = leaf.sessions.filter((session) => weekStartKey(session.date) === key);
    let plannedUnits = sessionsInWeek.length;
    let plannedMins = sessionsInWeek.reduce((sum, session) => sum + sessionMinutes(session), 0);
    if (leaf.sessions.length === 0 && weekStartKey(leaf.endDate) === key) {
      plannedUnits = totalUnits;
      plannedMins = plannedMinutes;
    }
    let completed = 0;
    if (leaf.done) completed = weekStartKey(leaf.endDate) === key ? totalUnits : 0;
    else if (key === ctx.currentWeek) completed = completedUnits;
    const actualMins = (taskWeek?.get(key) ?? 0) + (key === ctx.currentWeek ? currentWeekExtra : 0);
    return emptyVelocityPeriod(key, plannedUnits, completed, plannedMins, actualMins);
  });
}

function combineWeeklySeries(sources: VelocityPeriod[][], weekKeys: string[]): VelocityPeriod[] {
  return weekKeys.map((key, index) => {
    let plannedUnits = 0;
    let completedUnits = 0;
    let plannedMinutes = 0;
    let actualMinutes = 0;
    for (const series of sources) {
      const point = series[index];
      if (!point) continue;
      plannedUnits += point.plannedUnits;
      completedUnits += point.completedUnits;
      plannedMinutes += point.plannedMinutes;
      actualMinutes += point.actualMinutes;
    }
    return emptyVelocityPeriod(key, plannedUnits, completedUnits, plannedMinutes, actualMinutes);
  });
}

function buildGoalAnalytics(plan: GoalPlan, ctx: BuildContext): GoalProgressAnalytics {
  const goal = plan.goal;
  const linkedTaskIds = [...new Set(goal.linkedTaskIds ?? [])];
  const linkedWeekMinutes = mergeNestedMaps(ctx.sessions.taskWeekMinutes, linkedTaskIds);
  const linkedMonthMinutes = mergeNestedMaps(ctx.sessions.taskMonthMinutes, linkedTaskIds);
  const linkedTotalMinutes = linkedTaskIds.reduce(
    (sum, taskId) => sum + (ctx.sessions.taskMinutes.get(taskId) ?? 0),
    0,
  );

  let dailyLeafMinutes = 0;
  const leafDaily = new Map<string, DailyParentSummary>();
  for (const leaf of plan.leaves) {
    const summary = ctx.dailyByParent.get(leaf.id) ?? {
      parentId: leaf.id,
      actualMinutes: 0,
      completedSteps: 0,
      activeSteps: 0,
      totalSteps: 0,
    };
    leafDaily.set(leaf.id, summary);
    dailyLeafMinutes += summary.actualMinutes;
  }

  const entityById = new Map<string, ProgressEntityAnalytics>();
  const leafIds = new Set(plan.leaves.map((leaf) => leaf.id));
  const weekMapByLeaf = new Map<string, Map<string, number>>();
  const monthMapByLeaf = new Map<string, Map<string, number>>();
  const dailyByLeaf = new Map<string, number>();

  // A disruption already compensated for through an applied adaptation must
  // not be counted against this goal's projection a second time.
  const effectiveDisruptions = effectiveDisruptionsFor(
    ctx.disruptions,
    ctx.appliedDisruptionIdsByGoal.get(goal.id),
  );
  const lossForWindow = (startDate: string, endDate: string): number => {
    const from = startDate > ctx.today ? startDate : ctx.today;
    const to = endDate >= from ? endDate : from;
    return disruptionLossDays(effectiveDisruptions, from, to);
  };

  // Leaves first, so milestones and the goal rollup can sum them.
  for (const leaf of plan.leaves) {
    const daily = leafDaily.get(leaf.id)!;
    dailyByLeaf.set(leaf.id, daily.actualMinutes);
    const leafPlanned =
      leaf.sessions.reduce((sum, session) => sum + sessionMinutes(session), 0) || ctx.unitMinutes;
    const taskTotal = ctx.sessions.taskMinutes.get(leaf.id) ?? 0;
    const taskWeek = ctx.sessions.taskWeekMinutes.get(leaf.id) ?? new Map<string, number>();
    const taskMonth = ctx.sessions.taskMonthMinutes.get(leaf.id) ?? new Map<string, number>();
    weekMapByLeaf.set(leaf.id, taskWeek);
    monthMapByLeaf.set(leaf.id, taskMonth);
    const actualMinutes = daily.actualMinutes + taskTotal;
    const totalUnits = Math.max(1, Math.ceil(leafPlanned / ctx.unitMinutes));
    const partialUnits = Math.min(
      totalUnits,
      Math.max(daily.completedSteps, Math.floor(actualMinutes / ctx.unitMinutes)),
    );
    const completedUnits = leaf.done ? totalUnits : partialUnits;
    const weekly = leafVelocitySeries(
      leaf,
      totalUnits,
      completedUnits,
      leafPlanned,
      taskWeek,
      daily.actualMinutes,
      ctx,
    );
    const kind: ProgressEntityKind = leaf.kind === 'task' ? 'subtask' : 'action-block';
    entityById.set(
      leaf.id,
      buildEntityAnalytics(ctx, {
        id: leaf.id,
        name: leaf.name,
        kind,
        parentId: leaf.parentId,
        parentName: leaf.parentName,
        goalId: goal.id,
        depth: leaf.depth,
        done: leaf.done,
        totalUnits,
        completedUnits,
        startDate: leaf.startDate,
        endDate: leaf.endDate,
        targetDate: leaf.endDate,
        plannedMinutes: leafPlanned,
        actualMinutes,
        weekly,
        weeklyMinutes: taskWeek,
        monthlyMinutes: taskMonth,
        currentWeekExtra: daily.actualMinutes,
        currentMonthExtra: daily.actualMinutes,
        lostDays: lossForWindow(leaf.startDate, leaf.endDate),
      }),
    );
  }

  // Milestones roll up their descendant leaves.
  for (const item of [...plan.items].reverse()) {
    if (leafIds.has(item.id)) continue;
    const descendants = planLeafIds(item)
      .map((id) => plan.leaves.find((leaf) => leaf.id === id))
      .filter((leaf): leaf is GoalPlanItem => Boolean(leaf));
    const leafEntities = descendants
      .map((leaf) => entityById.get(leaf.id))
      .filter((entity): entity is ProgressEntityAnalytics => Boolean(entity));
    if (leafEntities.length === 0) {
      entityById.set(
        item.id,
        buildEntityAnalytics(ctx, {
          id: item.id,
          name: item.name,
          kind: 'milestone',
          parentId: item.parentId,
          parentName: item.parentName,
          goalId: goal.id,
          depth: item.depth,
          done: item.done,
          totalUnits: 0,
          completedUnits: 0,
          startDate: item.startDate,
          endDate: item.endDate,
          targetDate: item.endDate,
          plannedMinutes: 0,
          actualMinutes: 0,
          weekly: ctx.weekKeys.map((key) => emptyVelocityPeriod(key)),
          weeklyMinutes: new Map(),
          monthlyMinutes: new Map(),
          currentWeekExtra: 0,
          currentMonthExtra: 0,
          lostDays: lossForWindow(item.startDate, item.endDate),
        }),
      );
      continue;
    }
    const weekly = combineWeeklySeries(
      leafEntities.map((entity) => entity.velocity.weekly),
      ctx.weekKeys,
    );
    const weekMap = new Map<string, number>();
    const monthMap = new Map<string, number>();
    let currentWeekExtra = 0;
    for (const leaf of descendants) {
      currentWeekExtra += dailyByLeaf.get(leaf.id) ?? 0;
      for (const [key, value] of weekMapByLeaf.get(leaf.id) ?? []) addToMap(weekMap, key, value);
      for (const [key, value] of monthMapByLeaf.get(leaf.id) ?? []) addToMap(monthMap, key, value);
    }
    const totalUnits = leafEntities.reduce((sum, entity) => sum + entity.totalUnits, 0);
    const completedUnits = leafEntities.reduce((sum, entity) => sum + entity.completedUnits, 0);
    const done = leafEntities.every((entity) => entity.done);
    const plannedMinutes = leafEntities.reduce((sum, entity) => sum + entity.plannedMinutes, 0);
    const actualMinutes = leafEntities.reduce((sum, entity) => sum + entity.actualMinutes, 0);
    entityById.set(
      item.id,
      buildEntityAnalytics(ctx, {
        id: item.id,
        name: item.name,
        kind: 'milestone',
        parentId: item.parentId,
        parentName: item.parentName,
        goalId: goal.id,
        depth: item.depth,
        done,
        totalUnits,
        completedUnits,
        startDate: item.startDate,
        endDate: item.endDate,
        targetDate: item.endDate,
        plannedMinutes,
        actualMinutes,
        weekly,
        weeklyMinutes: weekMap,
        monthlyMinutes: monthMap,
        currentWeekExtra,
        currentMonthExtra: currentWeekExtra,
        lostDays: lossForWindow(item.startDate, item.endDate),
      }),
    );
  }

  const items = plan.items
    .map((item) => entityById.get(item.id))
    .filter((entity): entity is ProgressEntityAnalytics => Boolean(entity));
  const leaves = plan.leaves
    .map((leaf) => entityById.get(leaf.id))
    .filter((entity): entity is ProgressEntityAnalytics => Boolean(entity));

  const goalWeekly = goalVelocitySeries(plan, ctx, linkedWeekMinutes, dailyLeafMinutes);
  const completedByWeek = new Map<string, number>();
  for (const leaf of plan.leaves) {
    if (leaf.done) addToMap(completedByWeek, weekStartKey(leaf.endDate), 1);
  }
  const goalPlannedMinutes = plan.scheduledMinutes;
  const goalActualMinutes = linkedTotalMinutes + dailyLeafMinutes;
  const totalUnits = Math.max(plan.leafCount, plan.leaves.length);
  const completedUnits = Math.min(totalUnits, plan.doneLeafCount);
  const entity = buildEntityAnalytics(ctx, {
    id: goal.id,
    name: goal.name,
    kind: 'goal',
    parentId: goal.parentId,
    parentName: plan.parentGoalName,
    goalId: goal.id,
    depth: 0,
    done: Boolean(goal.completedAt) || (totalUnits > 0 && completedUnits >= totalUnits),
    totalUnits,
    completedUnits,
    startDate: goal.startDate,
    endDate: goal.endDate,
    targetDate: goal.endDate,
    plannedMinutes: goalPlannedMinutes,
    actualMinutes: goalActualMinutes,
    weekly: goalWeekly,
    weeklyMinutes: linkedWeekMinutes,
    monthlyMinutes: linkedMonthMinutes,
    currentWeekExtra: dailyLeafMinutes,
    currentMonthExtra: dailyLeafMinutes,
    completedByWeek,
    lostDays: lossForWindow(goal.startDate, goal.endDate),
  });

  return { goal, entity, items, leaves };
}

function estimateForTask(
  task: Task,
  estimates: Readonly<Record<string, number>> | undefined,
): number {
  const provided = estimates?.[task.id];
  if (typeof provided === 'number' && Number.isFinite(provided) && provided > 0) return provided;
  if (task.quadrant === 'urgent-important' || task.quadrant === 'important') return 50;
  return 25;
}

function buildTaskAnalytics(
  task: Task,
  ctx: BuildContext,
  estimates: Readonly<Record<string, number>> | undefined,
): TaskProgressAnalytics {
  const done = task.status === 'done';
  const plannedMinutes = estimateForTask(task, estimates);
  const daily = ctx.dailyByParent.get(task.id);
  const dailyMinutes = daily?.actualMinutes ?? 0;
  const sessionTotal = ctx.sessions.taskMinutes.get(task.id) ?? 0;
  const actualMinutes = sessionTotal + dailyMinutes;
  const totalUnits = Math.max(1, Math.ceil(plannedMinutes / ctx.unitMinutes));
  const partialUnits = Math.min(
    totalUnits,
    Math.max(daily?.completedSteps ?? 0, Math.floor(actualMinutes / ctx.unitMinutes)),
  );
  const completedUnits = done ? totalUnits : partialUnits;
  const createdDay = localDayFromIso(task.createdAt) ?? ctx.today;
  const startDate = createdDay;
  const targetDate = task.deadline && isValidDayKey(task.deadline) ? task.deadline : null;
  const endDate = targetDate ?? addDaysToKey(startDate, 6);

  const completedDay = done ? (localDayFromIso(task.completedAt) ?? ctx.today) : null;
  const completionWeek = completedDay ? weekStartKey(completedDay) : null;
  const completionMonth = completedDay ? monthKeyOf(completedDay) : null;

  const startWeek = weekStartKey(startDate);
  const endWeek = weekStartKey(endDate >= startDate ? endDate : startDate);
  const activeWeeks = new Set<string>();
  let cursor = startWeek;
  let guard = 0;
  while (cursor <= endWeek && guard++ < 104) {
    activeWeeks.add(cursor);
    cursor = addDaysToKey(cursor, 7);
  }
  const activeCount = Math.max(1, activeWeeks.size);
  const taskWeek = ctx.sessions.taskWeekMinutes.get(task.id) ?? new Map<string, number>();
  const taskMonth = ctx.sessions.taskMonthMinutes.get(task.id) ?? new Map<string, number>();
  const weekly = ctx.weekKeys.map((key) => {
    const plannedUnits = activeWeeks.has(key) ? totalUnits / activeCount : 0;
    const plannedMins = activeWeeks.has(key) ? plannedMinutes / activeCount : 0;
    let completed = 0;
    if (done) completed = completionWeek === key ? totalUnits : 0;
    else if (key === ctx.currentWeek) completed = completedUnits;
    const actualMins = (taskWeek.get(key) ?? 0) + (key === ctx.currentWeek ? dailyMinutes : 0);
    return emptyVelocityPeriod(key, plannedUnits, completed, plannedMins, actualMins);
  });

  const completedByWeek = completionWeek ? new Map([[completionWeek, 1]]) : undefined;
  const completedByMonth = completionMonth ? new Map([[completionMonth, 1]]) : undefined;
  const from = startDate > ctx.today ? startDate : ctx.today;
  const to = endDate >= from ? endDate : from;
  const taskDisruptions = effectiveDisruptionsFor(
    ctx.disruptions,
    ctx.appliedDisruptionIdsByTask.get(task.id),
  );
  const linked = ctx.goalIdByTaskId.get(task.id);

  const entity = buildEntityAnalytics(ctx, {
    id: task.id,
    name: task.title,
    kind: 'task',
    parentId: linked?.goalId ?? null,
    parentName: linked?.goalName ?? null,
    goalId: linked?.goalId ?? null,
    depth: 0,
    done,
    totalUnits,
    completedUnits,
    startDate,
    endDate,
    targetDate,
    plannedMinutes,
    actualMinutes,
    weekly,
    weeklyMinutes: taskWeek,
    monthlyMinutes: taskMonth,
    currentWeekExtra: dailyMinutes,
    currentMonthExtra: dailyMinutes,
    completedByWeek,
    completedByMonth,
    lostDays: disruptionLossDays(taskDisruptions, from, to),
  });
  return { task, entity };
}

function emptyStatusCounts(): Record<ProgressStatusKey, number> {
  return { ahead: 0, 'on-track': 0, 'at-risk': 0, behind: 0, done: 0 };
}

function buildPie(
  slices: Array<{ key: string; label: string; value: number; display: string; color: string }>,
): PieSlice[] {
  const positive = slices.filter((slice) => slice.value > 0);
  const total = positive.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return [];
  let offset = 0;
  return positive.map((slice) => {
    const percent = (slice.value / total) * 100;
    const entry: PieSlice = {
      ...slice,
      percent: roundTo(percent, 2),
      offset: roundTo(offset, 2),
    };
    offset += percent;
    return entry;
  });
}

function compactNumber(value: number): string {
  const rounded = roundTo(value, 1);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function buildCharts(
  macro: MacroProgress,
  goalAnalytics: GoalProgressAnalytics[],
  taskAnalytics: TaskProgressAnalytics[],
): ProgressCharts {
  const remainingUnits = Math.max(0, macro.plannedUnits - macro.completedUnits);
  const completionPie = buildPie([
    {
      key: 'completed',
      label: 'Completed',
      value: macro.completedUnits,
      display: `${compactNumber(macro.completedUnits)} units`,
      color: '#34d399',
    },
    {
      key: 'remaining',
      label: 'Remaining',
      value: remainingUnits,
      display: `${compactNumber(remainingUnits)} units`,
      color: '#64748b',
    },
  ]);

  const statusPie = buildPie(
    PROGRESS_STATUS_LEGEND.map((chip) => ({
      key: chip.key,
      label: chip.label,
      value: macro.statusCounts[chip.key] ?? 0,
      display: `${macro.statusCounts[chip.key] ?? 0} goal${(macro.statusCounts[chip.key] ?? 0) === 1 ? '' : 's'}`,
      color: STATUS_SLICE_COLORS[chip.key],
    })),
  );

  const allocation: Array<{ key: string; label: string; value: number; color: string }> = [];
  let colorIndex = 0;
  for (const ga of goalAnalytics) {
    if (ga.entity.plannedMinutes <= 0) continue;
    allocation.push({
      key: `goal:${ga.goal.id}`,
      label: ga.goal.name,
      value: ga.entity.plannedMinutes,
      color: PROGRESS_CHART_COLORS[colorIndex % PROGRESS_CHART_COLORS.length],
    });
    colorIndex += 1;
  }
  const standaloneTaskMinutes = taskAnalytics
    .filter((ta) => ta.entity.goalId === null)
    .reduce((sum, ta) => sum + ta.entity.plannedMinutes, 0);
  if (standaloneTaskMinutes > 0) {
    allocation.push({
      key: 'tasks',
      label: 'Standalone tasks',
      value: standaloneTaskMinutes,
      color: PROGRESS_CHART_COLORS[colorIndex % PROGRESS_CHART_COLORS.length],
    });
  }
  allocation.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const top = allocation.slice(0, 7);
  const rest = allocation.slice(7);
  if (rest.length > 0) {
    top.push({
      key: 'other',
      label: `Other goals (${rest.length})`,
      value: rest.reduce((sum, entry) => sum + entry.value, 0),
      color: '#94a3b8',
    });
  }
  const timeAllocationPie = buildPie(
    top.map((entry) => ({
      ...entry,
      display: formatProgressDuration(entry.value),
    })),
  );

  const maxWeekMinutes = Math.max(1, ...macro.weeklyHours.map((bucket) => bucket.minutes));
  const weeklyDeepWorkBars: BarPoint[] = macro.weeklyHours.map((bucket, index) => {
    const hours = bucket.minutes / 60;
    return {
      key: bucket.key,
      label: bucket.label,
      value: roundTo(hours, 2),
      display: bucket.minutes >= 60 ? `${compactNumber(hours)}h` : `${Math.round(bucket.minutes)}m`,
      percent: roundTo((bucket.minutes / maxWeekMinutes) * 100, 1),
      secondaryValue: null,
      secondaryDisplay: null,
      secondaryPercent: null,
      highlight: index === macro.weeklyHours.length - 1,
    };
  });

  const velocityMax = Math.max(
    1,
    ...macro.weeklyVelocity.flatMap((period) => [period.plannedUnits, period.completedUnits]),
  );
  const velocityBars: BarPoint[] = macro.weeklyVelocity.map((period, index) => ({
    key: period.key,
    label: period.label,
    value: roundTo(period.completedUnits, 2),
    display: `${compactNumber(period.completedUnits)} done`,
    percent: roundTo((period.completedUnits / velocityMax) * 100, 1),
    secondaryValue: roundTo(period.plannedUnits, 2),
    secondaryDisplay: `${compactNumber(period.plannedUnits)} planned`,
    secondaryPercent: roundTo((period.plannedUnits / velocityMax) * 100, 1),
    highlight: index === macro.weeklyVelocity.length - 1,
  }));

  return {
    completionPie,
    statusPie,
    timeAllocationPie,
    weeklyDeepWorkBars,
    velocityBars,
  };
}

function buildBottlenecks(
  ctx: BuildContext,
  goalAnalytics: GoalProgressAnalytics[],
  taskAnalytics: TaskProgressAnalytics[],
): Bottleneck[] {
  const bottlenecks: Bottleneck[] = [];
  for (const ga of goalAnalytics) {
    const entity = ga.entity;
    if (entity.status.key === 'behind' || entity.status.key === 'at-risk') {
      const overlapping = disruptionsOverlapping(
        effectiveDisruptionsFor(ctx.disruptions, ctx.appliedDisruptionIdsByGoal.get(ga.goal.id)),
        entity.startDate && entity.startDate > ctx.today ? entity.startDate : ctx.today,
        entity.endDate && entity.endDate >= ctx.today ? entity.endDate : ctx.today,
      );
      const overdue = entity.targetDate !== null && entity.targetDate < ctx.today;
      const kind: Bottleneck['kind'] = overdue
        ? 'deadline'
        : overlapping.length > 0
          ? 'disruption'
          : 'velocity';
      const suggestion =
        kind === 'disruption'
          ? 'Review the adaptive reschedule below so remaining blocks shift around the disruption.'
          : kind === 'deadline'
            ? 'Apply an adaptive reschedule or narrow the scope to recover the deadline.'
            : `Protect ${formatUnitCount(entity.forecast.requiredPerWeek)}/week or trim scope so the projection returns to target.`;
      bottlenecks.push({
        id: `${entity.id}:status`,
        entityId: entity.id,
        entityName: entity.name,
        severity: entity.status.key === 'behind' ? 'error' : 'warning',
        kind,
        message:
          entity.bottleneck ??
          `Progress is ${entity.completionPercent}% against ${entity.expectedPercent}% expected.`,
        suggestion,
      });
    }
    for (const item of ga.items) {
      if (
        item.done ||
        item.breakdownEfficiency === null ||
        item.breakdownEfficiency >= 75 ||
        item.actualMinutes <= 0 ||
        item.kind === 'milestone'
      ) {
        continue;
      }
      const overrun = Math.round(10000 / Math.max(1, item.breakdownEfficiency) - 100);
      bottlenecks.push({
        id: `${item.id}:estimate`,
        entityId: item.id,
        entityName: item.name,
        severity: 'warning',
        kind: 'estimate',
        message: `${item.name} is taking ${overrun}% longer than estimated (${formatProgressDuration(item.plannedMinutes)} planned vs ${formatProgressDuration(item.actualMinutes)} actual).`,
        suggestion: 'Re-estimate the remaining work and split it into smaller 25-minute steps.',
      });
    }
  }
  for (const ta of taskAnalytics) {
    const entity = ta.entity;
    if (
      !entity.done &&
      entity.breakdownEfficiency !== null &&
      entity.breakdownEfficiency < 75 &&
      entity.actualMinutes > 0
    ) {
      const overrun = Math.round(10000 / Math.max(1, entity.breakdownEfficiency) - 100);
      bottlenecks.push({
        id: `${entity.id}:estimate`,
        entityId: entity.id,
        entityName: entity.name,
        severity: 'warning',
        kind: 'estimate',
        message: `${entity.name} is taking ${overrun}% longer than estimated (${formatProgressDuration(entity.plannedMinutes)} planned vs ${formatProgressDuration(entity.actualMinutes)} actual).`,
        suggestion: 'Re-estimate the remaining work and split it into smaller 25-minute steps.',
      });
    }
    if (entity.done || entity.status.key !== 'behind') continue;
    if (bottlenecks.some((entry) => entry.id === `${entity.id}:overdue`)) continue;
    bottlenecks.push({
      id: `${entity.id}:overdue`,
      entityId: entity.id,
      entityName: entity.name,
      severity: 'error',
      kind: 'overdue',
      message: entity.bottleneck ?? `${entity.name} is overdue.`,
      suggestion:
        'Move the deadline with adaptive rescheduling or shrink it to a single next action.',
    });
  }
  return bottlenecks.toSorted(
    (a, b) =>
      Number(b.severity === 'error') - Number(a.severity === 'error') ||
      a.kind.localeCompare(b.kind) ||
      a.entityName.localeCompare(b.entityName),
  );
}

/**
 * Builds the unified macro and micro progress dashboard: overall system
 * analytics, velocity versus planned targets, forward projections, per-goal
 * and per-task/subtask analytics, chart series and bottleneck callouts.
 */
export function buildProgressDashboard(input: ProgressInput): ProgressDashboard {
  const today = isValidDayKey(input.today) ? input.today : localDateKey();
  const weeks = Math.max(1, Math.round(input.historyWeeks ?? PROGRESS_HISTORY_WEEKS));
  const months = Math.max(1, Math.round(input.historyMonths ?? PROGRESS_HISTORY_MONTHS));
  const weekKeys = trailingWeekKeys(today, weeks);
  const monthKeys = trailingMonthKeys(today, months);
  const disruptions = (input.disruptions ?? []).filter(Boolean);
  const goalIdByTaskId = new Map<string, { goalId: string; goalName: string }>();
  for (const goal of input.goals ?? []) {
    for (const taskId of goal.linkedTaskIds ?? []) {
      if (!taskId || goalIdByTaskId.has(taskId)) continue;
      goalIdByTaskId.set(taskId, { goalId: goal.id, goalName: goal.name });
    }
  }
  const appliedIndex = indexAppliedForEntities(input.appliedReschedules);
  const ctx: BuildContext = {
    today,
    weekKeys,
    monthKeys,
    currentWeek: weekKeys[weekKeys.length - 1],
    currentMonth: monthKeys[monthKeys.length - 1],
    unitMinutes: Math.max(1, Math.round(input.unitMinutes ?? FOCUS_UNIT_MINUTES)),
    sessions: collectSessions(input.sessions),
    dailyByParent: collectDailyRecords(input.dailyRecords),
    disruptions,
    appliedDisruptionIdsByGoal: appliedIndex.disruptionsByGoal,
    appliedDisruptionIdsByTask: appliedIndex.disruptionsByTask,
    goalIdByTaskId,
  };

  const goalAnalytics = (input.plan?.plans ?? []).map((plan) => buildGoalAnalytics(plan, ctx));

  const tasks = (input.tasks ?? []).filter(Boolean);
  const taskAnalytics = tasks
    .map((task) => buildTaskAnalytics(task, ctx, input.taskEstimates))
    .toSorted((a, b) => {
      const doneDiff = Number(a.entity.done) - Number(b.entity.done);
      if (doneDiff !== 0) return doneDiff;
      const aDeadline = a.task.deadline ?? '9999-12-31';
      const bDeadline = b.task.deadline ?? '9999-12-31';
      return (
        aDeadline.localeCompare(bDeadline) ||
        a.task.priority - b.task.priority ||
        a.task.title.localeCompare(b.task.title)
      );
    });

  const goalAnalyticsById: Record<string, ProgressEntityAnalytics> = {};
  for (const ga of goalAnalytics) goalAnalyticsById[ga.goal.id] = ga.entity;

  // ── Macro aggregation ────────────────────────────────────────────────────
  const totalDailyActual = [...ctx.dailyByParent.values()].reduce(
    (sum, entry) => sum + entry.actualMinutes,
    0,
  );
  const totalDeepWorkMinutes = roundTo(ctx.sessions.totalWorkMinutes, 1);
  const workCount = ctx.sessions.workCount;
  const interruptedShare =
    workCount > 0 ? Math.round((ctx.sessions.interruptedCount / workCount) * 100) : 0;
  const todayKey = today;
  const dayKeys = [...ctx.sessions.dayMinutes.keys()].toSorted();
  const activeDaysLast30 = dayKeys.filter(
    (key) => key <= todayKey && key >= addDaysToKey(todayKey, -29),
  ).length;
  let streakDays = 0;
  let cursor = (ctx.sessions.dayMinutes.get(today) ?? 0) > 0 ? today : addDaysToKey(today, -1);
  let guard = 0;
  while ((ctx.sessions.dayMinutes.get(cursor) ?? 0) > 0 && guard++ < 3660) {
    streakDays += 1;
    cursor = addDaysToKey(cursor, -1);
  }

  const thisWeekMinutes = ctx.sessions.weekMinutes.get(ctx.currentWeek) ?? 0;
  const previousWeek = addDaysToKey(ctx.currentWeek, -7);
  const previousWeekMinutes = ctx.sessions.weekMinutes.get(previousWeek) ?? 0;
  const deepWorkDeltaPercent =
    previousWeekMinutes > 0
      ? Math.round(((thisWeekMinutes - previousWeekMinutes) / previousWeekMinutes) * 100)
      : null;

  const totalGoals = goalAnalytics.length;
  const activeGoals = goalAnalytics.filter((ga) => !ga.goal.completedAt).length;
  const completedGoals = goalAnalytics.filter((ga) => Boolean(ga.goal.completedAt)).length;
  const totalLeaves = goalAnalytics.reduce((sum, ga) => sum + ga.entity.totalUnits, 0);
  const completedLeaves = goalAnalytics.reduce((sum, ga) => sum + ga.entity.completedUnits, 0);
  const openTasks = taskAnalytics.filter((ta) => !ta.entity.done).length;
  const completedTasks = taskAnalytics.filter((ta) => ta.entity.done).length;
  const totalTasks = taskAnalytics.length;
  const leafCompletionRate =
    totalLeaves > 0 ? Math.round((completedLeaves / totalLeaves) * 100) : 0;
  const taskCompletionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  const combinedTotal = totalLeaves + totalTasks;
  const combinedDone = completedLeaves + completedTasks;
  const completionRate = combinedTotal > 0 ? Math.round((combinedDone / combinedTotal) * 100) : 0;

  const goalPlannedMinutes = goalAnalytics.reduce((sum, ga) => sum + ga.entity.plannedMinutes, 0);
  const taskPlannedMinutes = taskAnalytics.reduce((sum, ta) => sum + ta.entity.plannedMinutes, 0);
  const plannedMinutes = roundTo(goalPlannedMinutes + taskPlannedMinutes, 1);
  const plannedUnits =
    goalAnalytics.reduce((sum, ga) => sum + ga.entity.totalUnits, 0) +
    taskAnalytics.reduce((sum, ta) => sum + ta.entity.totalUnits, 0);
  const completedUnits =
    goalAnalytics.reduce((sum, ga) => sum + ga.entity.completedUnits, 0) +
    taskAnalytics.reduce((sum, ta) => sum + ta.entity.completedUnits, 0);

  const statusCounts = emptyStatusCounts();
  for (const ga of goalAnalytics) {
    statusCounts[ga.entity.status.key] += 1;
  }

  const completedTasksByWeek = new Map<string, number>();
  const completedTasksByMonth = new Map<string, number>();
  for (const ta of taskAnalytics) {
    if (!ta.entity.done) continue;
    const completedDay = localDayFromIso(ta.task.completedAt);
    if (!completedDay) continue;
    addToMap(completedTasksByWeek, weekStartKey(completedDay), 1);
    addToMap(completedTasksByMonth, monthKeyOf(completedDay), 1);
  }
  const hourBuckets = buildTimeBuckets(ctx, {
    weekMap: ctx.sessions.weekMinutes,
    monthMap: ctx.sessions.monthMinutes,
    currentWeekExtra: 0,
    currentMonthExtra: 0,
    completedByWeek: completedTasksByWeek,
    completedByMonth: completedTasksByMonth,
  });

  const weeklyVelocity: VelocityPeriod[] = weekKeys.map((key, index) => {
    let plannedUnitsWeek = 0;
    let completedUnitsWeek = 0;
    let plannedMinutesWeek = 0;
    for (const ga of goalAnalytics) {
      for (const leaf of planLeavesOf(input.plan, ga.goal.id)) {
        if (weekStartKey(leaf.endDate) === key) {
          plannedUnitsWeek += 1;
          if (leaf.done) completedUnitsWeek += 1;
        }
      }
      const series = ga.entity.velocity.weekly[index];
      if (series) plannedMinutesWeek += series.plannedMinutes;
    }
    for (const ta of taskAnalytics) {
      const series = ta.entity.velocity.weekly[index];
      if (!series) continue;
      plannedUnitsWeek += series.plannedUnits;
      completedUnitsWeek += series.completedUnits;
      plannedMinutesWeek += series.plannedMinutes;
    }
    const actualMinutes =
      (ctx.sessions.weekMinutes.get(key) ?? 0) + (key === ctx.currentWeek ? totalDailyActual : 0);
    return emptyVelocityPeriod(
      key,
      plannedUnitsWeek,
      completedUnitsWeek,
      plannedMinutesWeek,
      actualMinutes,
    );
  });

  const weeksCount = Math.max(1, weekKeys.length);
  const totalPlannedUnits = weeklyVelocity.reduce((sum, period) => sum + period.plannedUnits, 0);
  const totalCompletedUnits = weeklyVelocity.reduce(
    (sum, period) => sum + period.completedUnits,
    0,
  );
  const overallPlannedPerWeek = totalPlannedUnits / weeksCount;
  const overallActualPerWeek = totalCompletedUnits / weeksCount;
  const overallRatio =
    overallPlannedPerWeek > 0 ? roundTo(overallActualPerWeek / overallPlannedPerWeek, 2) : null;
  const overallVariance =
    overallPlannedPerWeek > 0
      ? roundTo(((overallActualPerWeek - overallPlannedPerWeek) / overallPlannedPerWeek) * 100, 1)
      : null;

  let peakHour: number | null = null;
  let peakMinutes = 0;
  for (let hour = 0; hour < 24; hour++) {
    const minutes = ctx.sessions.hourMinutes[hour] ?? 0;
    if (minutes > peakMinutes) {
      peakMinutes = minutes;
      peakHour = hour;
    }
  }

  const macro: MacroProgress = {
    totalDeepWorkMinutes,
    totalDeepWorkHours: roundTo(totalDeepWorkMinutes / 60, 1),
    totalFocusSessions: workCount,
    interruptedSessions: ctx.sessions.interruptedCount,
    interruptedShare,
    averageSessionMinutes: workCount > 0 ? Math.round(totalDeepWorkMinutes / workCount) : 0,
    activeDaysLast30,
    streakDays,
    deepWorkDeltaPercent,
    totalGoals,
    activeGoals,
    completedGoals,
    totalLeaves,
    completedLeaves,
    leafCompletionRate,
    openTasks,
    completedTasks,
    totalTasks,
    taskCompletionRate,
    completionRate,
    plannedMinutes,
    plannedUnits: roundTo(plannedUnits, 2),
    completedUnits: roundTo(completedUnits, 2),
    statusCounts,
    overallVelocity: {
      plannedPerWeek: roundTo(overallPlannedPerWeek, 2),
      actualPerWeek: roundTo(overallActualPerWeek, 2),
      ratio: overallRatio,
      variancePercent: overallVariance,
    },
    weeklyHours: hourBuckets.weekly,
    monthlyHours: hourBuckets.monthly,
    weeklyVelocity,
    workByHour: ctx.sessions.hourMinutes.map((value) => roundTo(value, 1)),
    peakHour,
    appliedRescheduleCount: input.appliedReschedules?.length ?? 0,
    disruptionsActiveToday: activeDisruptionsOn(disruptions, today).length,
  };

  const charts = buildCharts(macro, goalAnalytics, taskAnalytics);
  const bottlenecks = buildBottlenecks(ctx, goalAnalytics, taskAnalytics);

  const result: ProgressDashboard = {
    today,
    macro,
    goals: goalAnalytics,
    tasks: taskAnalytics,
    charts,
    bottlenecks,
    goalAnalyticsById,
  };
  const locale = input.locale ?? getActiveLocale();
  return locale === 'en-US' ? result : localizeProgressDashboard(result, locale);
}

function planLeavesOf(plan: BreakdownPlanResult | undefined, goalId: string): GoalPlanItem[] {
  const goalPlan = plan?.planByGoalId?.get(goalId);
  return goalPlan?.leaves ?? [];
}

/** Session time-of-day histogram helper for coach suggestions (minutes per clock hour). */
export function sessionMinutesByHour(sessions: readonly PomodoroSession[] | undefined): number[] {
  return collectSessions(sessions).hourMinutes.map((value) => roundTo(value, 1));
}
