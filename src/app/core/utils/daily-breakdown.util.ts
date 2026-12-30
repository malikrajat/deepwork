import { QUADRANT_CONFIG } from '../constants/theme.constants';
import {
  DailyActivationResult,
  DailyBreakdownResult,
  DailyChipColor,
  DailyFocusSession,
  DailyIssue,
  DailyIssueCode,
  DailyObjective,
  DailyObjectiveSource,
  DailyPriorityQuadrant,
  DailySessionStatus,
  DailySprint,
  DailyStatusChip,
  DailyValidation,
} from '../models/daily-breakdown.model';
import { TaskQuadrant } from '../models/task.model';
import type { SupportedLocale } from '../models/i18n.model';
import { getActiveLocale } from '../i18n/i18n-state';
import { localizeDailyBreakdown, translateText } from './ai-localization.util';
import { daysBetweenKeys, isValidDayKey, localDateKey } from './goal.util';

/**
 * Pure daily task-breakdown logic.
 *
 * Macro objectives are sorted by the Eisenhower priority matrix, split into
 * 25-minute actionable increments and laid on a daily rhythm with explicit
 * start/end and buffer markers. No continuous focus run may exceed 50 minutes
 * without a mandatory 5-minute break. Parent-child links and dependency ids are
 * verified before a session may be activated.
 */

export const DAILY_FOCUS_INCREMENT_MINUTES = 25;
export const DAILY_MAX_CONTINUOUS_FOCUS_MINUTES = 50;
export const DAILY_MANDATORY_BREAK_MINUTES = 5;
export const DAILY_DEFAULT_BUFFER_MINUTES = 0;
export const DAILY_DEFAULT_DAY_START = 9 * 60;
export const DAILY_DEFAULT_DAY_END = 18 * 60;
export const DAILY_DEFAULT_ESTIMATE_MINUTES = DAILY_FOCUS_INCREMENT_MINUTES;

/** Eisenhower execution order: Q1 → Q2 → Q3 → Q4. */
export const DAILY_QUADRANT_ORDER: readonly TaskQuadrant[] = [
  'urgent-important',
  'important',
  'urgent',
  'neither',
];

/** Status chips in workflow order. */
export const DAILY_STATUS_CHIPS: ReadonlyArray<DailyStatusChip> = [
  {
    key: 'TODO',
    label: '[TODO]',
    color: 'gray',
    description: 'Not started — waiting for selection.',
  },
  {
    key: 'IN_PROGRESS',
    label: '[IN_PROGRESS]',
    color: 'blue',
    description: 'Active focus session.',
  },
  {
    key: 'COMPLETED',
    label: '[COMPLETED]',
    color: 'green',
    description: 'Finished; actual duration logged.',
  },
];

const CHIP_COLOR: Record<DailySessionStatus, DailyChipColor> = {
  TODO: 'gray',
  IN_PROGRESS: 'blue',
  COMPLETED: 'green',
};

const EMPTY_SET: ReadonlySet<string> = new Set();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeIncrement(value: number | undefined): number {
  return clamp(Math.round(finiteOr(value, DAILY_FOCUS_INCREMENT_MINUTES)), 1, 25);
}

function normalizePriority(value: number | undefined, fallback = 3): number {
  return clamp(Math.round(finiteOr(value, fallback)), 1, 4);
}

function uniqueStrings(values: Iterable<string> | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values ?? []) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function validationOf(issues: DailyIssue[]): DailyValidation {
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

// ── Formatting and classification ────────────────────────────────────────────

export function isDailySessionStatus(value: unknown): value is DailySessionStatus {
  return value === 'TODO' || value === 'IN_PROGRESS' || value === 'COMPLETED';
}

export function normalizeDailyStatus(
  value: unknown,
  fallback: DailySessionStatus = 'TODO',
): DailySessionStatus {
  return isDailySessionStatus(value) ? value : fallback;
}

/** Exact bracketed chip label for a status (localised while the key stays canonical). */
export function dailyStatusLabel(
  status: DailySessionStatus,
  locale: SupportedLocale = getActiveLocale(),
): string {
  const key = normalizeDailyStatus(status);
  const label = translateText(`[${key}]`, locale);
  return label || `[${key}]`;
}

export function dailyStatusChip(
  status: DailySessionStatus,
  locale: SupportedLocale = getActiveLocale(),
): DailyStatusChip {
  const key = normalizeDailyStatus(status);
  const base = DAILY_STATUS_CHIPS.find((chip) => chip.key === key) ?? DAILY_STATUS_CHIPS[0];
  return {
    ...base,
    label: translateText(base.label, locale),
    description: translateText(base.description, locale),
    color: CHIP_COLOR[key],
  };
}

/** Clock marker such as `09:00`, `13:25`; preserves minutes beyond midnight as `24:05`. */
export function formatDailyClock(minutes: number): string {
  const safe = Math.max(0, Math.round(finiteOr(minutes, 0)));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function dailyQuadrantLabel(
  quadrant: TaskQuadrant,
  locale: SupportedLocale = getActiveLocale(),
): string {
  const label = QUADRANT_CONFIG[quadrant]?.fullLabel ?? 'Q4 · Eliminate';
  return translateText(label, locale);
}

/**
 * Formulates an objective's Eisenhower quadrant. An explicit quadrant always
 * wins; otherwise urgency comes from a deadline within a day (or overdue) and
 * importance from priority 1–2.
 */
export function deriveDailyQuadrant(
  input: Pick<DailyObjective, 'quadrant' | 'priority' | 'deadline'>,
  today: string = localDateKey(),
): TaskQuadrant {
  if (input.quadrant && DAILY_QUADRANT_ORDER.includes(input.quadrant)) return input.quadrant;
  const priority = normalizePriority(input.priority);
  const deadline = input.deadline?.slice(0, 10) ?? '';
  const urgent =
    isValidDayKey(deadline) && isValidDayKey(today) && daysBetweenKeys(today, deadline) <= 1;
  const important = priority <= 2;
  if (urgent && important) return 'urgent-important';
  if (important) return 'important';
  if (urgent) return 'urgent';
  return 'neither';
}

/** Default macro estimate when a source task carries no planned block length. */
export function defaultDailyTaskEstimate(quadrant: TaskQuadrant): number {
  return quadrant === 'urgent-important' || quadrant === 'important' ? 50 : 25;
}

/** Splits an estimate into actionable chunks, none longer than 25 minutes. */
export function decomposeIntoIncrements(
  estimatedMinutes: number | undefined,
  incrementMinutes: number = DAILY_FOCUS_INCREMENT_MINUTES,
): number[] {
  const increment = normalizeIncrement(incrementMinutes);
  const estimate = Math.round(finiteOr(estimatedMinutes, DAILY_DEFAULT_ESTIMATE_MINUTES));
  const total = estimate > 0 ? estimate : DAILY_DEFAULT_ESTIMATE_MINUTES;
  const count = Math.ceil(total / increment);
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? total - increment * (count - 1) : increment,
  );
}

/** Stable Session ID for a decomposed step; one parent objective owns every step. */
export function buildDailySessionId(parentId: string, stepNumber: number): string {
  return `daily:${parentId}:step:${stepNumber}`;
}

// ── Builder ──────────────────────────────────────────────────────────────────

export interface DailyBreakdownOptions {
  /** Local `YYYY-MM-DD`; defaults to today. */
  date?: string;
  dayStartMin?: number;
  dayEndMin?: number;
  /** Maximum focus-step length; capped at 25. */
  incrementMinutes?: number;
  /** Regular transition buffer after every step (default 0; mandatory break still applies). */
  bufferMinutes?: number;
  maxContinuousMinutes?: number;
  mandatoryBreakMinutes?: number;
  statusById?: Readonly<Record<string, DailySessionStatus>>;
  actualMinutesById?: Readonly<Record<string, number>>;
  /** Parent objective ids; derived from the objectives when omitted. */
  parentIds?: Iterable<string>;
  /** External ids that are valid activation dependencies (e.g. goal-plan items). */
  knownDependencyIds?: Iterable<string>;
  /** External ids already completed and therefore satisfied. */
  completedDependencyIds?: Iterable<string>;
  /** Target locale for generated labels/notices; defaults to the active locale. */
  locale?: SupportedLocale;
}

export interface DailyValidationContext {
  parentIds?: Iterable<string>;
  knownDependencyIds?: Iterable<string>;
  completedDependencyIds?: Iterable<string>;
  incrementMinutes?: number;
  maxContinuousMinutes?: number;
  mandatoryBreakMinutes?: number;
  dayStartMin?: number;
  dayEndMin?: number;
  /**
   * When true (used by the activation gate), a dependency that exists but is
   * not yet `[COMPLETED]` blocks the step. The resting plan only checks that
   * dependency ids exist, so tomorrow's steps do not look broken today.
   */
  requireCompletedDependencies?: boolean;
}

interface NormalizedDailyOptions {
  date: string;
  dayStartMin: number;
  dayEndMin: number;
  incrementMinutes: number;
  regularBufferMinutes: number;
  maxContinuousMinutes: number;
  mandatoryBreakMinutes: number;
  statusById: Readonly<Record<string, DailySessionStatus>>;
  actualMinutesById: Readonly<Record<string, number>>;
  parentIds: string[];
  knownDependencyIds: string[];
  completedDependencyIds: string[];
}

function normalizeOptions(options: DailyBreakdownOptions): NormalizedDailyOptions {
  const incrementMinutes = normalizeIncrement(options.incrementMinutes);
  const dayStartMin = clamp(
    Math.round(finiteOr(options.dayStartMin, DAILY_DEFAULT_DAY_START)),
    0,
    24 * 60 - incrementMinutes,
  );
  const rawEnd = Math.round(finiteOr(options.dayEndMin, DAILY_DEFAULT_DAY_END));
  const dayEndMin = Math.min(24 * 60, Math.max(dayStartMin + incrementMinutes, rawEnd));
  return {
    date: options.date && isValidDayKey(options.date) ? options.date : localDateKey(),
    dayStartMin,
    dayEndMin,
    incrementMinutes,
    regularBufferMinutes: Math.max(
      0,
      Math.round(finiteOr(options.bufferMinutes, DAILY_DEFAULT_BUFFER_MINUTES)),
    ),
    maxContinuousMinutes: Math.max(
      1,
      Math.round(finiteOr(options.maxContinuousMinutes, DAILY_MAX_CONTINUOUS_FOCUS_MINUTES)),
    ),
    mandatoryBreakMinutes: Math.max(
      1,
      Math.round(finiteOr(options.mandatoryBreakMinutes, DAILY_MANDATORY_BREAK_MINUTES)),
    ),
    statusById: options.statusById ?? {},
    actualMinutesById: options.actualMinutesById ?? {},
    parentIds: uniqueStrings(options.parentIds),
    knownDependencyIds: uniqueStrings(options.knownDependencyIds),
    completedDependencyIds: uniqueStrings(options.completedDependencyIds),
  };
}

interface PreparedObjective {
  objective: DailyObjective;
  id: string;
  title: string;
  source: DailyObjectiveSource;
  quadrant: TaskQuadrant;
  priority: number;
  deadline: string;
  order: number;
}

function prepareObjectives(
  objectives: readonly DailyObjective[],
  today: string,
): PreparedObjective[] {
  const seen = new Set<string>();
  const prepared: PreparedObjective[] = [];
  for (const [index, objective] of (objectives ?? []).entries()) {
    if (!objective || objective.done) continue;
    const id = String(objective.id ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const priority = normalizePriority(objective.priority);
    const quadrant = deriveDailyQuadrant(objective, today);
    prepared.push({
      objective,
      id,
      title: String(objective.title ?? '').trim() || 'Untitled objective',
      source: objective.source ?? 'manual',
      quadrant,
      priority,
      deadline:
        objective.deadline && isValidDayKey(objective.deadline) ? objective.deadline : '9999-99-99',
      order: index,
    });
  }

  return prepared.toSorted((a, b) => {
    const quadrantDelta =
      DAILY_QUADRANT_ORDER.indexOf(a.quadrant) - DAILY_QUADRANT_ORDER.indexOf(b.quadrant);
    if (quadrantDelta !== 0) return quadrantDelta;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
    return a.order - b.order;
  });
}

function actualFrom(
  stored: number | undefined,
  status: DailySessionStatus,
  estimate: number,
): number {
  if (typeof stored === 'number' && Number.isFinite(stored) && stored >= 0) {
    return Math.min(24 * 60, Math.round(stored));
  }
  return status === 'COMPLETED' ? estimate : 0;
}

function setSessionBuffer(session: DailyFocusSession, minutes: number, mandatory: boolean): void {
  session.bufferStartMin = session.endMin;
  session.bufferAfterMin = Math.max(0, Math.round(minutes));
  session.bufferEndMin = session.bufferStartMin + session.bufferAfterMin;
  session.mandatoryBreak = mandatory;
}

function scheduleSessions(sessions: DailyFocusSession[], options: NormalizedDailyOptions): void {
  let cursor = options.dayStartMin;
  let previous: DailyFocusSession | null = null;
  let continuousMinutes = 0;

  for (const session of sessions) {
    const duration = session.estimatedMinutes;

    // A step that would push continuous focus past the cap starts after a
    // mandatory break appended to the previous step's buffer.
    if (
      previous &&
      continuousMinutes > 0 &&
      continuousMinutes + duration > options.maxContinuousMinutes
    ) {
      setSessionBuffer(
        previous,
        Math.max(previous.bufferAfterMin, options.mandatoryBreakMinutes),
        true,
      );
      cursor = previous.bufferEndMin;
      continuousMinutes = 0;
    }

    session.startMin = cursor;
    session.endMin = cursor + duration;
    session.bufferBeforeMin = previous
      ? Math.max(0, session.startMin - previous.bufferEndMin)
      : Math.max(0, session.startMin - options.dayStartMin);
    setSessionBuffer(session, options.regularBufferMinutes, false);
    cursor = session.bufferEndMin;

    continuousMinutes += duration;
    if (continuousMinutes >= options.maxContinuousMinutes) {
      setSessionBuffer(
        session,
        Math.max(session.bufferAfterMin, options.mandatoryBreakMinutes),
        true,
      );
      continuousMinutes = 0;
      cursor = session.bufferEndMin;
    } else if (session.bufferAfterMin >= options.mandatoryBreakMinutes) {
      // Any break of at least the mandatory length resets the continuous run.
      continuousMinutes = 0;
    }

    previous = session;
  }
}

/**
 * Turns macro objectives into a validated daily rhythm:
 * priority matrix → 25-minute micro-tasks → start/end and buffer markers.
 */
export function buildDailyBreakdown(
  objectives: readonly DailyObjective[],
  options: DailyBreakdownOptions = {},
): DailyBreakdownResult {
  const normalized = normalizeOptions(options);
  const prepared = prepareObjectives(objectives ?? [], normalized.date);
  const sessions: DailyFocusSession[] = [];
  const parentIds = new Set<string>(normalized.parentIds);
  for (const entry of prepared) parentIds.add(entry.id);

  for (const entry of prepared) {
    const chunks = decomposeIntoIncrements(
      entry.objective.estimatedMinutes,
      normalized.incrementMinutes,
    );
    const total = chunks.length;
    const baseDependencies = uniqueStrings(entry.objective.dependsOn);

    chunks.forEach((chunk, index) => {
      const stepNumber = index + 1;
      const sessionId = buildDailySessionId(entry.id, stepNumber);
      const status = normalizeDailyStatus(normalized.statusById[sessionId], 'TODO');
      sessions.push({
        sessionId,
        parentId: entry.id,
        parentTitle: entry.title,
        title: total > 1 ? `${entry.title} — step ${stepNumber}/${total}` : entry.title,
        stepNumber,
        stepCount: total,
        estimatedMinutes: chunk,
        actualMinutes: actualFrom(normalized.actualMinutesById[sessionId], status, chunk),
        status,
        statusLabel: dailyStatusLabel(status),
        quadrant: entry.quadrant,
        priority: entry.priority,
        source: entry.source,
        scheduledDate: normalized.date,
        startMin: normalized.dayStartMin,
        endMin: normalized.dayStartMin + chunk,
        bufferBeforeMin: 0,
        bufferAfterMin: 0,
        bufferStartMin: normalized.dayStartMin + chunk,
        bufferEndMin: normalized.dayStartMin + chunk,
        mandatoryBreak: false,
        dependsOn:
          index === 0
            ? baseDependencies
            : [buildDailySessionId(entry.id, Math.max(1, stepNumber - 1))],
        issues: [],
      });
    });
  }

  scheduleSessions(sessions, normalized);

  const validation = validateDailyBreakdown(sessions, {
    parentIds: [...parentIds],
    knownDependencyIds: normalized.knownDependencyIds,
    completedDependencyIds: normalized.completedDependencyIds,
    incrementMinutes: normalized.incrementMinutes,
    maxContinuousMinutes: normalized.maxContinuousMinutes,
    mandatoryBreakMinutes: normalized.mandatoryBreakMinutes,
    dayStartMin: normalized.dayStartMin,
    dayEndMin: normalized.dayEndMin,
  });

  const finalSessions = sessions.map((session) => ({
    ...session,
    issues: validation.issues.filter((issue) => issue.sessionId === session.sessionId),
  }));

  const sprints: DailySprint[] = prepared.map((entry) => {
    const owned = finalSessions.filter((session) => session.parentId === entry.id);
    const doneCount = owned.filter((session) => session.status === 'COMPLETED').length;
    const totalCount = owned.length;
    const completed = totalCount > 0 && doneCount === totalCount;
    const active = owned.some((session) => session.status === 'IN_PROGRESS');
    const status: DailySessionStatus = completed
      ? 'COMPLETED'
      : owned.every((session) => session.status === 'TODO')
        ? 'TODO'
        : active || doneCount > 0
          ? 'IN_PROGRESS'
          : 'TODO';
    const issues = owned.flatMap((session) => session.issues);
    const statusCounts: Record<DailySessionStatus, number> = {
      TODO: owned.filter((session) => session.status === 'TODO').length,
      IN_PROGRESS: owned.filter((session) => session.status === 'IN_PROGRESS').length,
      COMPLETED: doneCount,
    };
    const starts = owned.map((session) => session.startMin);
    const ends = owned.map((session) => session.bufferEndMin);
    return {
      parentId: entry.id,
      title: entry.title,
      quadrant: entry.quadrant,
      priority: entry.priority,
      source: entry.source,
      sessions: owned,
      estimatedMinutes: owned.reduce((sum, session) => sum + session.estimatedMinutes, 0),
      actualMinutes: owned.reduce((sum, session) => sum + session.actualMinutes, 0),
      bufferMinutes: owned.reduce((sum, session) => sum + session.bufferAfterMin, 0),
      startMin: starts.length > 0 ? Math.min(...starts) : null,
      endMin: ends.length > 0 ? Math.max(...ends) : null,
      status,
      statusLabel: dailyStatusLabel(status),
      completed,
      doneCount,
      totalCount,
      statusCounts,
      issues,
      validation: validationOf(issues),
    };
  });

  const matrix: DailyPriorityQuadrant[] = DAILY_QUADRANT_ORDER.map((quadrant) => {
    const owned = finalSessions.filter((session) => session.quadrant === quadrant);
    const config = QUADRANT_CONFIG[quadrant];
    return {
      quadrant,
      label: config.fullLabel,
      description: config.description,
      order: config.sortOrder,
      sessions: owned,
      estimatedMinutes: owned.reduce((sum, session) => sum + session.estimatedMinutes, 0),
      actualMinutes: owned.reduce((sum, session) => sum + session.actualMinutes, 0),
      completedCount: owned.filter((session) => session.status === 'COMPLETED').length,
      totalCount: owned.length,
    };
  });

  const totalCount = finalSessions.length;
  const doneCount = finalSessions.filter((session) => session.status === 'COMPLETED').length;

  const result: DailyBreakdownResult = {
    date: normalized.date,
    dayStartMin: normalized.dayStartMin,
    dayEndMin: normalized.dayEndMin,
    incrementMinutes: normalized.incrementMinutes,
    maxContinuousMinutes: normalized.maxContinuousMinutes,
    mandatoryBreakMinutes: normalized.mandatoryBreakMinutes,
    sessions: finalSessions,
    sprints,
    matrix,
    issues: validation.issues,
    validation,
    estimatedMinutes: finalSessions.reduce((sum, session) => sum + session.estimatedMinutes, 0),
    actualMinutes: finalSessions.reduce((sum, session) => sum + session.actualMinutes, 0),
    bufferMinutes: finalSessions.reduce((sum, session) => sum + session.bufferAfterMin, 0),
    mandatoryBreaks: finalSessions.filter((session) => session.mandatoryBreak).length,
    doneCount,
    totalCount,
    progressPercent: totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0,
    activeSessionId:
      finalSessions.find((session) => session.status === 'IN_PROGRESS')?.sessionId ?? null,
  };
  const locale = options.locale ?? getActiveLocale();
  return locale === 'en-US' ? result : localizeDailyBreakdown(result, locale);
}

// ── Auto-validation ──────────────────────────────────────────────────────────

function windowIsValid(session: DailyFocusSession): boolean {
  return (
    isValidDayKey(session.scheduledDate) &&
    Number.isFinite(session.startMin) &&
    Number.isFinite(session.endMin) &&
    session.startMin >= 0 &&
    session.endMin <= 24 * 60 &&
    session.endMin > session.startMin
  );
}

/**
 * Auto-Validation Rules:
 *  - every micro-task must be positive and no longer than the 25-minute increment;
 *  - session windows must be real, non-inverted and inside the day;
 *  - no two sessions (or a session and another's reserved buffer) may overlap;
 *  - no continuous focus run may exceed 50 minutes without a 5-minute break;
 *  - parent links and dependency ids must exist;
 *  - activation additionally requires every dependency to be `[COMPLETED]`.
 */
export function validateDailyBreakdown(
  sessions: readonly DailyFocusSession[],
  context: DailyValidationContext = {},
): DailyValidation {
  const list = (sessions ?? []).filter((session): session is DailyFocusSession => Boolean(session));
  const incrementMinutes = normalizeIncrement(context.incrementMinutes);
  const maxContinuousMinutes = Math.max(
    1,
    Math.round(finiteOr(context.maxContinuousMinutes, DAILY_MAX_CONTINUOUS_FOCUS_MINUTES)),
  );
  const mandatoryBreakMinutes = Math.max(
    1,
    Math.round(finiteOr(context.mandatoryBreakMinutes, DAILY_MANDATORY_BREAK_MINUTES)),
  );
  const dayStartMin =
    context.dayStartMin !== undefined && Number.isFinite(context.dayStartMin)
      ? context.dayStartMin
      : undefined;
  const dayEndMin =
    context.dayEndMin !== undefined && Number.isFinite(context.dayEndMin)
      ? context.dayEndMin
      : undefined;

  const sessionById = new Map(list.map((session) => [session.sessionId, session]));
  const parents = context.parentIds
    ? new Set(uniqueStrings(context.parentIds))
    : new Set(list.map((session) => session.parentId).filter(Boolean));

  const completed = new Set<string>(uniqueStrings(context.completedDependencyIds));
  const sessionsByParent = new Map<string, DailyFocusSession[]>();
  for (const session of list) {
    if (session.status === 'COMPLETED' && session.sessionId) completed.add(session.sessionId);
    const owned = sessionsByParent.get(session.parentId) ?? [];
    owned.push(session);
    sessionsByParent.set(session.parentId, owned);
  }
  for (const [parentId, owned] of sessionsByParent) {
    if (parentId && owned.length > 0 && owned.every((session) => session.status === 'COMPLETED')) {
      completed.add(parentId);
    }
  }

  const known = new Set<string>(uniqueStrings(context.knownDependencyIds));
  for (const parentId of parents) known.add(parentId);
  for (const session of list) if (session.sessionId) known.add(session.sessionId);
  for (const id of completed) known.add(id);

  const issues: DailyIssue[] = [];
  const base = (session: DailyFocusSession) => ({ sessionId: session.sessionId });

  for (const session of list) {
    const estimatedOk = Number.isFinite(session.estimatedMinutes) && session.estimatedMinutes > 0;
    if (!estimatedOk) {
      issues.push({
        ...base(session),
        code: 'invalid-duration',
        severity: 'error',
        message: `“${session.title}” has an invalid estimate (${session.estimatedMinutes} min).`,
        suggestion: 'Set a positive estimated duration before activating this micro-task.',
      });
    }

    // Parent-child link verification.
    if (
      !session.parentId ||
      session.parentId === session.sessionId ||
      !parents.has(session.parentId)
    ) {
      issues.push({
        ...base(session),
        code: 'parent-missing',
        severity: 'error',
        message: session.parentId
          ? `Parent ${session.parentId} for “${session.title}” is missing or invalid.`
          : `“${session.title}” has no Parent ID linking it to a macro objective.`,
        suggestion: 'Link the session to an existing parent objective before activating it.',
        ...(session.parentId ? { parentId: session.parentId } : {}),
      });
    }

    // Dependency id and status verification.
    for (const dependencyId of uniqueStrings(session.dependsOn)) {
      if (dependencyId === session.sessionId) {
        issues.push({
          ...base(session),
          code: 'dependency-cycle',
          severity: 'error',
          message: `“${session.title}” depends on its own Session ID ${dependencyId}.`,
          suggestion: 'Remove the self-dependency so the step waits on an earlier task.',
          relatedId: dependencyId,
        });
        continue;
      }
      if (!known.has(dependencyId)) {
        issues.push({
          ...base(session),
          code: 'dependency-missing',
          severity: 'error',
          message: `Dependency ID ${dependencyId} for “${session.title}” does not exist.`,
          suggestion: 'Link it to an existing micro-task or remove the broken dependency.',
          relatedId: dependencyId,
        });
        continue;
      }
      if (context.requireCompletedDependencies && !completed.has(dependencyId)) {
        const dependency = sessionById.get(dependencyId);
        const dependencyName = dependency ? `“${dependency.title}”` : dependencyId;
        issues.push({
          ...base(session),
          code: 'dependency-incomplete',
          severity: 'error',
          message: `“${session.title}” is waiting on ${dependencyName}, which is not [COMPLETED].`,
          suggestion: `Finish ${dependencyName} before activating this step.`,
          relatedId: dependencyId,
          ...(dependency ? { relatedSessionId: dependency.sessionId } : {}),
        });
      }
    }

    // Explicit time markers.
    if (!windowIsValid(session)) {
      issues.push({
        ...base(session),
        code: 'invalid-session-window',
        severity: 'error',
        message: `“${session.title}” has an invalid session window (${session.scheduledDate}, ${session.startMin}–${session.endMin}).`,
        suggestion: 'Set a real date and positive start/end markers inside the day.',
      });
      continue;
    }

    const scheduledDuration = session.endMin - session.startMin;
    if (
      (estimatedOk && session.estimatedMinutes > incrementMinutes) ||
      scheduledDuration > incrementMinutes
    ) {
      issues.push({
        ...base(session),
        code: 'micro-task-too-long',
        severity: 'error',
        message: `“${session.title}” is ${Math.max(
          estimatedOk ? session.estimatedMinutes : 0,
          scheduledDuration,
        )} minutes long; a micro-task may not exceed ${incrementMinutes} minutes.`,
        suggestion: `Split it into actionable increments of ${incrementMinutes} minutes or less.`,
      });
    }

    if (
      (dayStartMin !== undefined && session.startMin < dayStartMin) ||
      (dayEndMin !== undefined && session.endMin > dayEndMin)
    ) {
      issues.push({
        ...base(session),
        code: 'outside-day-window',
        severity: 'warning',
        message: `“${session.title}” (${formatDailyClock(session.startMin)}–${formatDailyClock(session.endMin)}) sits outside the planner day window.`,
        suggestion: 'Shorten today’s objectives or widen the day window in the planner.',
      });
    }
  }

  // Chronological checks: overlaps, buffers and the mandatory 5-minute break.
  const ordered = list
    .filter(windowIsValid)
    .toSorted(
      (a, b) =>
        a.scheduledDate.localeCompare(b.scheduledDate) ||
        a.startMin - b.startMin ||
        a.endMin - b.endMin ||
        a.sessionId.localeCompare(b.sessionId),
    );
  let previous: DailyFocusSession | null = null;
  let continuousMinutes = 0;

  for (const session of ordered) {
    if (!previous || previous.scheduledDate !== session.scheduledDate) {
      continuousMinutes = 0;
    } else {
      const gap = session.startMin - previous.endMin;
      if (session.startMin < previous.endMin) {
        issues.push({
          ...base(session),
          code: 'session-overlap',
          severity: 'error',
          message: `“${session.title}” (${formatDailyClock(session.startMin)}–${formatDailyClock(session.endMin)}) overlaps “${previous.title}” (${formatDailyClock(previous.startMin)}–${formatDailyClock(previous.endMin)}).`,
          suggestion: 'Move one session so every micro-task owns its own start/end markers.',
          relatedSessionId: previous.sessionId,
        });
      } else if (session.startMin < previous.bufferEndMin) {
        issues.push({
          ...base(session),
          code: 'buffer-overlap',
          severity: 'error',
          message: `“${session.title}” starts inside the ${previous.bufferAfterMin}-minute buffer reserved after “${previous.title}”.`,
          suggestion: `Start it at ${formatDailyClock(previous.bufferEndMin)} or later, once the buffer ends.`,
          relatedSessionId: previous.sessionId,
        });
      }
      if (gap >= mandatoryBreakMinutes) continuousMinutes = 0;
    }

    const duration = session.endMin - session.startMin;
    const runAfter = continuousMinutes + duration;
    if (
      duration > maxContinuousMinutes ||
      (continuousMinutes > 0 && runAfter > maxContinuousMinutes)
    ) {
      issues.push({
        ...base(session),
        code: 'missing-break',
        severity: 'error',
        message:
          duration > maxContinuousMinutes && continuousMinutes === 0
            ? `“${session.title}” runs ${duration} minutes without a mandatory ${mandatoryBreakMinutes}-minute break.`
            : `Continuous focus would reach ${runAfter} minutes at “${session.title}” without a mandatory ${mandatoryBreakMinutes}-minute break (limit ${maxContinuousMinutes} minutes).`,
        suggestion: `Insert a ${mandatoryBreakMinutes}-minute break after at most ${maxContinuousMinutes} minutes of continuous focus.`,
      });
      continuousMinutes = duration;
    } else {
      continuousMinutes = runAfter;
    }
    previous = session;
  }

  const seen = new Set<string>();
  const deduped = issues.filter((issue) => {
    const key = [
      issue.code,
      issue.severity,
      issue.sessionId ?? '',
      issue.relatedSessionId ?? '',
      issue.relatedId ?? '',
      issue.message,
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return validationOf(deduped);
}

// ── Activation gate ──────────────────────────────────────────────────────────

const ACTIVATION_BLOCKING_CODES: ReadonlySet<DailyIssueCode> = new Set([
  'parent-missing',
  'dependency-missing',
  'dependency-incomplete',
  'dependency-cycle',
]);

/**
 * Verifies parent-child links and dependency ids before a micro-task may move
 * from `[TODO]` to `[IN_PROGRESS]`. Missing or unfinished dependencies and
 * missing parents block activation with concrete suggestions.
 */
function localizeDailyIssues(issues: DailyIssue[], locale: SupportedLocale): DailyIssue[] {
  if (locale === 'en-US') return issues;
  return issues.map((issue) => ({
    ...issue,
    message: translateText(issue.message, locale),
    suggestion: translateText(issue.suggestion, locale),
  }));
}

export function validateSessionActivation(
  sessions: readonly DailyFocusSession[],
  sessionId: string,
  context: DailyValidationContext = {},
  locale: SupportedLocale = getActiveLocale(),
): DailyActivationResult {
  const list = [...(sessions ?? [])];
  const session = list.find((entry) => entry.sessionId === sessionId) ?? null;
  if (!session) {
    const issues: DailyIssue[] = localizeDailyIssues(
      [
        {
          code: 'session-missing',
          severity: 'error',
          message: `Session ${sessionId} does not exist in today’s breakdown.`,
          suggestion: 'Rebuild the daily breakdown and select an existing step.',
        },
      ],
      locale,
    );
    return { allowed: false, issues, sessionId, session: null, sessions: list };
  }

  const validation = validateDailyBreakdown(list, {
    ...context,
    requireCompletedDependencies: true,
  });
  const rawIssues = validation.issues.filter(
    (issue) => issue.sessionId === sessionId && ACTIVATION_BLOCKING_CODES.has(issue.code),
  );

  if (session.status === 'COMPLETED') {
    rawIssues.push({
      code: 'session-completed',
      severity: 'error',
      message: `“${session.title}” is already [COMPLETED].`,
      suggestion: 'Reopen the step before starting it again.',
      sessionId,
    });
  }
  const issues = localizeDailyIssues(rawIssues, locale);

  const allowed = issues.every((issue) => issue.severity !== 'error');
  const nextSessions = allowed
    ? list.map((entry) =>
        entry.sessionId === sessionId
          ? {
              ...entry,
              status: 'IN_PROGRESS' as DailySessionStatus,
              statusLabel: dailyStatusLabel('IN_PROGRESS', locale),
            }
          : entry,
      )
    : list;
  const nextSession = nextSessions.find((entry) => entry.sessionId === sessionId) ?? null;

  return { allowed, issues, sessionId, session: nextSession, sessions: nextSessions };
}

/** Pure transition helper: activates a session only when the gate passes. */
export function activateDailySession(
  sessions: readonly DailyFocusSession[],
  sessionId: string,
  context: DailyValidationContext = {},
  locale: SupportedLocale = getActiveLocale(),
): DailyActivationResult {
  return validateSessionActivation(sessions, sessionId, context, locale);
}

// ── Progressive disclosure ───────────────────────────────────────────────────

/**
 * Progressive-disclosure rule: selecting an active sprint opens it, while a
 * completed sprint never opens from selection — it stays collapsed unless the
 * user explicitly opens it to inspect or reopen finished steps.
 */
export function shouldExpandDailySprint(
  sprint: Pick<DailySprint, 'parentId' | 'completed'>,
  selectedSprintId: string | null,
  expandedSprintIds: ReadonlySet<string> = EMPTY_SET,
): boolean {
  if (!sprint) return false;
  if (sprint.completed) return expandedSprintIds.has(sprint.parentId);
  return selectedSprintId === sprint.parentId || expandedSprintIds.has(sprint.parentId);
}
