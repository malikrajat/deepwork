import {
  AppliedReschedule,
  Disruption,
  MilestoneShift,
  RescheduleChange,
  RescheduleProposal,
  TaskDeadlineShift,
  VelocityProjection,
} from '../models/progress.model';
import { BreakdownPlanResult, GoalPlanItem, PlanSession } from '../models/goal-plan.model';
import { Goal } from '../models/goal.model';
import { Task } from '../models/task.model';
import {
  FocusBlockLike,
  addDaysToKey,
  daysBetweenKeys,
  isValidDayKey,
  localDateKey,
} from './goal.util';
import { buildBreakdownPlans, sessionMinutes } from './goal-plan.util';
import {
  buildVelocityProjection,
  disruptionCapacityOn,
  disruptionLossDays,
  disruptionsOverlapping,
  normalizeCapacityPercent,
  roundTo,
} from './progress.util';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import {
  localizeAppliedReschedule,
  localizeRescheduleProposal,
  localizeTaskDeadlineShift,
} from './ai-localization.util';

/**
 * Adaptive rescheduling for slipped deadlines.
 *
 * When sickness, a personal event or any other disruption takes focus capacity
 * out of the calendar — or when the velocity projection says the current pace
 * lands beyond the target date — this module computes a deterministic,
 * reviewable adaptation: how far the goal's end date and unfinished milestones
 * move, which remaining plan items and reserved sessions are re-placed, and
 * how much completed work is preserved untouched.
 *
 * Applying a proposal writes the new goal window through `GoalService`, so the
 * existing breakdown scheduler regenerates the plan around the adapted dates,
 * dependencies and existing focus blocks. Nothing is changed until the user
 * applies it.
 */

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

/** `17 Dec` — compact deterministic day label. */
export function formatDayShort(key: string, locale: SupportedLocale = 'en-US'): string {
  if (!isValidDayKey(key)) return '—';
  if (locale !== 'en-US') {
    const [year, month, day] = key.split('-').map(Number);
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(
      new Date(year, month - 1, day),
    );
  }
  const [, month, day] = key.split('-');
  return `${Number(day)} ${MONTH_SHORT[Number(month) - 1] ?? ''}`.trim();
}

export interface RescheduleInput {
  today: string;
  goals: Goal[];
  plan: BreakdownPlanResult;
  disruptions: Disruption[];
  existingBlocks?: FocusBlockLike[];
  /** Velocity projections keyed by goal id (from the progress dashboard). */
  forecasts?: Readonly<Record<string, VelocityProjection>>;
  /**
   * Previously applied adaptations. A disruption already compensated for a
   * goal or task is not counted a second time.
   */
  appliedReschedules?: readonly AppliedReschedule[];
  dayStartMin?: number;
  dayEndMin?: number;
  focusMinutes?: number;
  snapMinutes?: number;
  doneIds?: Iterable<string>;
  /** Target locale for generated notices; defaults to the active session locale. */
  locale?: SupportedLocale;
}

interface AppliedDisruptionIndex {
  byGoal: Map<string, Set<string>>;
  byTask: Map<string, Set<string>>;
}

function indexAppliedDisruptions(
  applied: readonly AppliedReschedule[] | undefined,
): AppliedDisruptionIndex {
  const byGoal = new Map<string, Set<string>>();
  const byTask = new Map<string, Set<string>>();
  for (const record of applied ?? []) {
    if (!record) continue;
    const ids = (record.disruptionIds ?? []).filter((id): id is string => Boolean(id));
    if (ids.length === 0) continue;
    for (const adjustment of record.goalAdjustments ?? []) {
      if (!adjustment?.goalId) continue;
      let set = byGoal.get(adjustment.goalId);
      if (!set) {
        set = new Set<string>();
        byGoal.set(adjustment.goalId, set);
      }
      for (const id of ids) set.add(id);
    }
    for (const adjustment of record.taskAdjustments ?? []) {
      if (!adjustment?.taskId) continue;
      let set = byTask.get(adjustment.taskId);
      if (!set) {
        set = new Set<string>();
        byTask.set(adjustment.taskId, set);
      }
      for (const id of ids) set.add(id);
    }
  }
  return { byGoal, byTask };
}

function disruptionsNotYetApplied(
  disruptions: readonly Disruption[],
  appliedIds: ReadonlySet<string> | undefined,
): Disruption[] {
  if (!appliedIds || appliedIds.size === 0) return [...disruptions];
  return disruptions.filter((disruption) => !disruption.id || !appliedIds.has(disruption.id));
}

function normalizedRange(startDate: string, endDate: string): [string, string] {
  return startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
}

function disruptionReason(disruption: Disruption, from: string, to: string): string | null {
  if (!isValidDayKey(disruption.startDate) || !isValidDayKey(disruption.endDate)) return null;
  const [start, end] = normalizedRange(disruption.startDate, disruption.endDate);
  const overlapStart = start > from ? start : from;
  const overlapEnd = end < to ? end : to;
  if (overlapEnd < overlapStart) return null;
  const loss = disruptionLossDays([disruption], overlapStart, overlapEnd);
  if (loss <= 0) return null;
  const label = (disruption.label || 'Disruption').trim();
  const capacity = normalizeCapacityPercent(disruption.capacityPercent);
  const capacityNote = capacity <= 0 ? 'removes' : `reduces capacity to ${capacity}% and removes`;
  return `${label} (${formatDayShort(overlapStart)} – ${formatDayShort(overlapEnd)}) ${capacityNote} ${roundTo(loss, 1)} focus day${loss === 1 ? '' : 's'} from the remaining window.`;
}

/**
 * Smallest extension beyond `baseEnd` that replaces every focus-day
 * equivalent lost to disruptions between `windowStart` and the new end date.
 */
function extensionForLostCapacity(
  disruptions: readonly Disruption[],
  windowStart: string,
  baseEnd: string,
): number {
  if (!isValidDayKey(windowStart) || !isValidDayKey(baseEnd)) return 0;
  let extension = 0;
  let guard = 0;
  while (guard++ < 3700) {
    const candidate = addDaysToKey(baseEnd, extension);
    const lost = disruptionLossDays(disruptions, windowStart, candidate);
    const needed = Math.ceil(lost - 0.001);
    if (extension >= needed) return extension;
    extension = needed;
  }
  return extension;
}

function milestoneShiftsFor(goal: Goal, newEndDate: string, slipDays: number): MilestoneShift[] {
  return (goal.milestones ?? []).map((milestone) => {
    const oldTargetDate = milestone.targetDate;
    let newTargetDate: string | null = oldTargetDate;
    if (!milestone.done && oldTargetDate && isValidDayKey(oldTargetDate)) {
      const shifted = addDaysToKey(oldTargetDate, Math.max(0, slipDays));
      newTargetDate =
        shifted > newEndDate ? newEndDate : shifted < goal.startDate ? goal.startDate : shifted;
    }
    return {
      milestoneId: milestone.id,
      title: milestone.title,
      done: milestone.done,
      oldTargetDate,
      newTargetDate,
    };
  });
}

function applyMilestoneShifts(goal: Goal, proposal: RescheduleProposal): Goal {
  const targetById = new Map(
    proposal.milestoneShifts.map((shift) => [shift.milestoneId, shift.newTargetDate]),
  );
  return {
    ...goal,
    endDate: proposal.newEndDate,
    milestones: (goal.milestones ?? []).map((milestone) =>
      targetById.has(milestone.id)
        ? { ...milestone, targetDate: targetById.get(milestone.id) ?? null }
        : milestone,
    ),
  };
}

/** Returns a copy of `goal` with the adapted end date and milestone targets. */
export function buildAdaptedGoal(goal: Goal, proposal: RescheduleProposal): Goal {
  return applyMilestoneShifts(goal, proposal);
}

function sessionKey(session: PlanSession): string {
  return `${session.date}:${session.startMin}-${session.endMin}`;
}

function sameSessions(a: PlanSession[], b: PlanSession[]): boolean {
  if (a.length !== b.length) return false;
  const left = a.map(sessionKey).toSorted();
  const right = b.map(sessionKey).toSorted();
  return left.every((value, index) => value === right[index]);
}

function describeChange(
  item: GoalPlanItem,
  adapted: GoalPlanItem,
  shiftDays: number,
): { changeKind: RescheduleChange['changeKind']; note: string } {
  const datesChanged = item.startDate !== adapted.startDate || item.endDate !== adapted.endDate;
  const movedSessions = item.sessions.filter(
    (session) =>
      !adapted.sessions.some((candidate) => sessionKey(candidate) === sessionKey(session)),
  ).length;
  let changeKind: RescheduleChange['changeKind'] = 'moved';
  if (datesChanged && adapted.endDate > item.endDate && adapted.startDate === item.startDate) {
    changeKind = 'extended';
  } else if (datesChanged && adapted.endDate < item.endDate) {
    changeKind = 'trimmed';
  }
  const parts: string[] = [];
  if (adapted.endDate !== item.endDate) {
    const delta = daysBetweenKeys(item.endDate, adapted.endDate);
    parts.push(
      delta > 0
        ? `Window extended by ${delta} day${delta === 1 ? '' : 's'}`
        : `Window shortened by ${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'}`,
    );
  }
  if (shiftDays !== 0) {
    parts.push(
      shiftDays > 0
        ? `starts ${shiftDays} day${shiftDays === 1 ? '' : 's'} later`
        : `starts ${Math.abs(shiftDays)} day${Math.abs(shiftDays) === 1 ? '' : 's'} earlier`,
    );
  }
  if (movedSessions > 0) {
    parts.push(
      `${movedSessions} session${movedSessions === 1 ? '' : 's'} re-placed around the disruption`,
    );
  }
  return {
    changeKind,
    note: parts.length > 0 ? `${parts.join('; ')}.` : 'Schedule refreshed for the adapted window.',
  };
}

function forecastForGoal(
  goal: Goal,
  plan: { leafCount: number; leaves: Array<{ done: boolean }> },
  today: string,
  disruptions: readonly Disruption[],
): VelocityProjection {
  const totalUnits = Math.max(plan.leafCount, plan.leaves.length);
  const completedUnits = Math.min(totalUnits, plan.leaves.filter((leaf) => leaf.done).length);
  const durationDays =
    isValidDayKey(goal.startDate) && isValidDayKey(goal.endDate) && goal.endDate >= goal.startDate
      ? Math.max(1, daysBetweenKeys(goal.startDate, goal.endDate) + 1)
      : 1;
  const durationWeeks = Math.max(1 / 7, durationDays / 7);
  const plannedPerWeek = totalUnits > 0 ? totalUnits / durationWeeks : 0;
  let elapsedDays = 0;
  if (isValidDayKey(goal.startDate) && today >= goal.startDate) {
    const until = goal.endDate >= goal.startDate && today > goal.endDate ? goal.endDate : today;
    elapsedDays = Math.max(0, daysBetweenKeys(goal.startDate, until) + 1);
  }
  const observed = elapsedDays > 0;
  const actualPerWeek = observed ? completedUnits / Math.max(1, elapsedDays / 7) : 0;
  const lostFrom = goal.startDate > today ? goal.startDate : today;
  const lostTo = goal.endDate >= lostFrom ? goal.endDate : lostFrom;
  return buildVelocityProjection({
    totalUnits,
    completedUnits,
    plannedPerWeek,
    actualPerWeek,
    observed,
    elapsedDays,
    targetDate: goal.endDate,
    today,
    lostDays: disruptionLossDays(disruptions, lostFrom, lostTo),
  });
}

function buildProposalForGoal(
  goal: Goal,
  input: RescheduleInput,
  today: string,
  disruptions: Disruption[],
): RescheduleProposal | null {
  const plan = input.plan.planByGoalId.get(goal.id);
  if (!plan || goal.completedAt) return null;
  const remainingLeaves = plan.leaves.filter((leaf) => !leaf.done);
  if (remainingLeaves.length === 0) return null;

  const windowStart = goal.startDate > today ? goal.startDate : today;
  const baseEnd = goal.endDate >= today ? goal.endDate : today;
  const overdueDays = goal.endDate < today ? daysBetweenKeys(goal.endDate, today) : 0;
  // Projections used here only count disruptions not yet compensated for this
  // goal, so applying a disruption adaptation cannot trigger another copy of it.
  // A goal with less than a week of history only adapts for disruptions and
  // overdue dates; velocity-driven extension waits for enough observed pace.
  const explicitForecast = input.forecasts?.[goal.id];
  const forecast = explicitForecast ?? forecastForGoal(goal, plan, today, disruptions);
  let elapsedDaysForGoal = 0;
  if (isValidDayKey(goal.startDate) && today >= goal.startDate) {
    const until =
      isValidDayKey(goal.endDate) && goal.endDate >= goal.startDate && today > goal.endDate
        ? goal.endDate
        : today;
    elapsedDaysForGoal = Math.max(0, daysBetweenKeys(goal.startDate, until) + 1);
  }
  const velocityIsObserved = Boolean(explicitForecast) || elapsedDaysForGoal >= 7;

  const reasons: string[] = [];
  const disruptionIds: string[] = [];
  const overlapping = disruptionsOverlapping(disruptions, windowStart, baseEnd);
  for (const disruption of overlapping) {
    const reason = disruptionReason(disruption, windowStart, baseEnd);
    if (reason) {
      reasons.push(reason);
      if (disruption.id) disruptionIds.push(disruption.id);
    }
  }
  // A disruption that starts after the target date does not affect this goal.
  const capacityExtension = extensionForLostCapacity(disruptions, windowStart, baseEnd);
  let newEndDate = addDaysToKey(baseEnd, capacityExtension);
  if (overdueDays > 0) {
    reasons.push(`Target date passed ${overdueDays} day${overdueDays === 1 ? '' : 's'} ago.`);
  }
  const velocityCandidate =
    velocityIsObserved &&
    forecast &&
    (forecast.willMiss || (forecast.varianceDays ?? 0) > 0) &&
    forecast.projectedDate
      ? forecast.projectedDate
      : null;
  if (velocityCandidate && velocityCandidate > newEndDate) {
    newEndDate = velocityCandidate;
    const lateDays = daysBetweenKeys(goal.endDate, velocityCandidate);
    reasons.push(
      `At the current pace, completion projects to ${velocityCandidate} (${lateDays} day${lateDays === 1 ? '' : 's'} after the original target).`,
    );
  }
  if (newEndDate < baseEnd) newEndDate = baseEnd;
  if (newEndDate < goal.endDate) newEndDate = goal.endDate;

  const slipDays = daysBetweenKeys(goal.endDate, newEndDate);
  if (slipDays <= 0) return null;

  if (reasons.length === 0) {
    reasons.push(
      `Remaining work needs ${slipDays} more day${slipDays === 1 ? '' : 's'} to stay realistic.`,
    );
  }

  const milestoneShifts = milestoneShiftsFor(goal, newEndDate, slipDays);
  const adaptedGoal: Goal = {
    ...goal,
    endDate: newEndDate,
    milestones: goal.milestones.map((milestone, index) => ({
      ...milestone,
      targetDate: milestoneShifts[index]?.newTargetDate ?? milestone.targetDate,
    })),
  };

  // Busy blocks: existing calendar blocks, other goals' future sessions and
  // days where a disruption removes all focus capacity.
  const busyBlocks: FocusBlockLike[] = [...(input.existingBlocks ?? [])];
  let blackoutCursor = today;
  let blackoutGuard = 0;
  while (blackoutCursor <= newEndDate && blackoutGuard++ < 3700) {
    if (disruptionCapacityOn(disruptions, blackoutCursor) <= 0) {
      busyBlocks.push({
        id: `disruption:${blackoutCursor}`,
        date: blackoutCursor,
        startMin: 0,
        endMin: 24 * 60,
        taskIds: [],
      });
    }
    blackoutCursor = addDaysToKey(blackoutCursor, 1);
  }
  for (const other of input.plan.plans) {
    if (other.goal.id === goal.id) continue;
    for (const item of other.leaves) {
      for (const session of item.sessions) {
        if (session.date < today) continue;
        busyBlocks.push({
          id: `${other.goal.id}:${item.id}:${session.id}`,
          date: session.date,
          startMin: session.startMin,
          endMin: session.endMin,
          taskIds: [],
        });
      }
    }
  }

  const doneIds = new Set<string>(input.doneIds ?? []);
  for (const leaf of plan.leaves) if (leaf.done) doneIds.add(leaf.id);

  const adaptedResult = buildBreakdownPlans([adaptedGoal], busyBlocks, {
    today,
    dayStartMin: input.dayStartMin,
    dayEndMin: input.dayEndMin,
    focusMinutes: input.focusMinutes,
    snapMinutes: input.snapMinutes,
    doneIds,
  });
  const adaptedPlan = adaptedResult.planByGoalId.get(goal.id);
  const adaptedItemsById = new Map<string, GoalPlanItem>(
    (adaptedPlan?.items ?? []).map((item) => [item.id, item]),
  );
  const originalIds = new Set(plan.items.map((item) => item.id));

  const changes: RescheduleChange[] = [];
  let displacedSessions = 0;

  for (const item of plan.items) {
    if (item.done) continue;
    const adapted = adaptedItemsById.get(item.id);
    if (!adapted) {
      displacedSessions += item.sessions.length;
      continue;
    }
    const movedSessions = item.sessions.filter(
      (session) =>
        !adapted.sessions.some((candidate) => sessionKey(candidate) === sessionKey(session)),
    ).length;
    displacedSessions += movedSessions;
    const datesChanged = item.startDate !== adapted.startDate || item.endDate !== adapted.endDate;
    const sessionsChanged = !sameSessions(item.sessions, adapted.sessions);
    if (!datesChanged && !sessionsChanged) continue;
    const shiftDays = daysBetweenKeys(item.startDate, adapted.startDate);
    const { changeKind, note } = describeChange(item, adapted, shiftDays);
    changes.push({
      itemId: item.id,
      itemName: item.name,
      itemKind: item.kind,
      changeKind,
      oldStartDate: item.startDate,
      oldEndDate: item.endDate,
      newStartDate: adapted.startDate,
      newEndDate: adapted.endDate,
      oldSessions: item.sessions,
      newSessions: adapted.sessions,
      shiftDays,
      note,
    });
  }

  // New leaves created when the extended window crosses a decomposition boundary.
  for (const adapted of adaptedPlan?.leaves ?? []) {
    if (adapted.done || originalIds.has(adapted.id)) continue;
    changes.push({
      itemId: adapted.id,
      itemName: adapted.name,
      itemKind: adapted.kind,
      changeKind: 'added',
      oldStartDate: null,
      oldEndDate: null,
      newStartDate: adapted.startDate,
      newEndDate: adapted.endDate,
      oldSessions: [],
      newSessions: adapted.sessions,
      shiftDays: 0,
      note: 'New action block added by the extended breakdown.',
    });
  }

  const preservedDoneCount = plan.leaves.filter((leaf) => leaf.done).length;
  const plannedMinutes = changes.reduce(
    (sum, change) =>
      sum + change.newSessions.reduce((inner, session) => inner + sessionMinutes(session), 0),
    0,
  );
  const oldMinutes = changes.reduce(
    (sum, change) =>
      sum + change.oldSessions.reduce((inner, session) => inner + sessionMinutes(session), 0),
    0,
  );
  const minutesNote =
    plannedMinutes > 0 && Math.abs(plannedMinutes - oldMinutes) >= 1
      ? ` Reserved focus time is now ${Math.round(plannedMinutes)} minutes.`
      : '';

  const summary =
    `Move "${goal.name}" from ${goal.endDate} to ${newEndDate} (+${slipDays} day${slipDays === 1 ? '' : 's'}); ` +
    `${changes.length} plan item${changes.length === 1 ? '' : 's'} updated, ` +
    `${displacedSessions} session${displacedSessions === 1 ? '' : 's'} moved, ` +
    `${preservedDoneCount} finished block${preservedDoneCount === 1 ? '' : 's'} kept untouched.${minutesNote}`;

  return {
    id: `reschedule:${goal.id}:${today}:${newEndDate}:${slipDays}`,
    goalId: goal.id,
    goalName: goal.name,
    generatedFor: today,
    disruptionIds: [...new Set(disruptionIds)].toSorted(),
    reasons,
    slipDays,
    slipped: true,
    originalStartDate: goal.startDate,
    originalEndDate: goal.endDate,
    newEndDate,
    milestoneShifts,
    changes,
    affectedItemCount: changes.length,
    displacedSessions,
    preservedDoneCount,
    projectedEndDate: velocityCandidate,
    summary,
  };
}

/**
 * Computes every adaptive reschedule proposal for the given goals and
 * disruptions. Proposals are ordered by largest slip first, then goal name.
 */
export function buildRescheduleProposals(input: RescheduleInput): RescheduleProposal[] {
  const today = isValidDayKey(input.today) ? input.today : localDateKey();
  const disruptions = (input.disruptions ?? []).filter(Boolean);
  const applied = indexAppliedDisruptions(input.appliedReschedules);
  const proposals: RescheduleProposal[] = [];
  for (const goal of input.goals ?? []) {
    if (!goal) continue;
    const relevant = disruptionsNotYetApplied(disruptions, applied.byGoal.get(goal.id));
    const proposal = buildProposalForGoal(goal, input, today, relevant);
    if (proposal) proposals.push(proposal);
  }
  const sorted = proposals.toSorted(
    (a, b) => b.slipDays - a.slipDays || a.goalName.localeCompare(b.goalName),
  );
  const locale = input.locale ?? getActiveLocale();
  return locale === 'en-US'
    ? sorted
    : sorted.map((proposal) => localizeRescheduleProposal(proposal, locale));
}

/**
 * Deadline moves for open tasks: overdue deadlines move to the next available
 * day, and future deadlines inside a disrupted window move by the focus days
 * the disruption takes away.
 */
export function buildTaskDeadlineShifts(
  tasks: readonly Task[] | undefined,
  disruptions: readonly Disruption[] | undefined,
  today: string,
  appliedReschedules?: readonly AppliedReschedule[],
  locale: SupportedLocale = getActiveLocale(),
): TaskDeadlineShift[] {
  const ref = isValidDayKey(today) ? today : localDateKey();
  const windows = (disruptions ?? []).filter(Boolean);
  const applied = indexAppliedDisruptions(appliedReschedules);
  const shifts: TaskDeadlineShift[] = [];
  for (const task of tasks ?? []) {
    if (!task || task.status === 'done' || !task.deadline || !isValidDayKey(task.deadline))
      continue;
    const taskWindows = disruptionsNotYetApplied(windows, applied.byTask.get(task.id));
    let newDeadline = task.deadline;
    let reason = '';
    if (task.deadline < ref) {
      const overdueDays = daysBetweenKeys(task.deadline, ref);
      let candidate = ref;
      let guard = 0;
      while (guard++ < 3700 && disruptionCapacityOn(taskWindows, candidate) < 100) {
        candidate = addDaysToKey(candidate, 1);
      }
      newDeadline = candidate;
      reason = `Deadline passed ${overdueDays} day${overdueDays === 1 ? '' : 's'} ago — moved to the next available day (${candidate}).`;
    } else {
      const extension = extensionForLostCapacity(taskWindows, ref, task.deadline);
      if (extension > 0) {
        newDeadline = addDaysToKey(task.deadline, extension);
        reason = `${extension} focus day${extension === 1 ? '' : 's'} lost to disruption — deadline moved from ${task.deadline} to ${newDeadline}.`;
      }
    }
    if (newDeadline === task.deadline) continue;
    const disruptionIds = [
      ...new Set(
        disruptionsOverlapping(taskWindows, ref, newDeadline)
          .filter((entry) => disruptionLossDays([entry], ref, newDeadline) > 0)
          .map((entry) => entry.id)
          .filter(Boolean),
      ),
    ].toSorted();
    shifts.push({
      taskId: task.id,
      title: task.title,
      oldDeadline: task.deadline,
      newDeadline,
      shiftDays: daysBetweenKeys(task.deadline, newDeadline),
      reason,
      disruptionIds,
    });
  }
  const sortedShifts = shifts.toSorted(
    (a, b) => b.shiftDays - a.shiftDays || a.title.localeCompare(b.title),
  );
  return locale === 'en-US'
    ? sortedShifts
    : sortedShifts.map((shift) => localizeTaskDeadlineShift(shift, locale));
}

/** Builds the audit record stored when one or more proposals are applied. */
export function buildAppliedRescheduleRecord(
  proposals: readonly RescheduleProposal[],
  taskShifts: readonly TaskDeadlineShift[],
  appliedAt: string,
  id?: string,
  locale: SupportedLocale = getActiveLocale(),
): AppliedReschedule {
  const goalAdjustments = proposals.map((proposal) => ({
    goalId: proposal.goalId,
    goalName: proposal.goalName,
    previousEndDate: proposal.originalEndDate,
    newEndDate: proposal.newEndDate,
    slipDays: proposal.slipDays,
  }));
  const taskAdjustments = taskShifts.map((shift) => ({
    taskId: shift.taskId,
    title: shift.title,
    previousDeadline: shift.oldDeadline,
    newDeadline: shift.newDeadline,
    shiftDays: shift.shiftDays,
  }));
  const parts: string[] = [];
  if (goalAdjustments.length > 0) {
    parts.push(
      `${goalAdjustments.length} goal${goalAdjustments.length === 1 ? '' : 's'} rescheduled`,
    );
  }
  if (taskAdjustments.length > 0) {
    parts.push(
      `${taskAdjustments.length} task deadline${taskAdjustments.length === 1 ? '' : 's'} moved`,
    );
  }
  const record: AppliedReschedule = {
    id: id ?? `applied:${appliedAt}:${goalAdjustments.length}:${taskAdjustments.length}`,
    appliedAt,
    disruptionIds: [
      ...new Set([
        ...proposals.flatMap((proposal) => proposal.disruptionIds),
        ...taskShifts.flatMap((shift) => shift.disruptionIds ?? []),
      ]),
    ].toSorted(),
    goalAdjustments,
    taskAdjustments,
    summary: parts.length > 0 ? parts.join(' · ') : 'No schedule changes were needed.',
  };
  return locale === 'en-US' ? record : localizeAppliedReschedule(record, locale);
}

/** Average reserved focus minutes across a set of plan sessions. */
export function averageSessionMinutes(sessions: readonly PlanSession[]): number {
  if (sessions.length === 0) return 0;
  return Math.round(
    sessions.reduce((sum, session) => sum + sessionMinutes(session), 0) / sessions.length,
  );
}
