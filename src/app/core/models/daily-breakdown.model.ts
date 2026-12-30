import { TaskQuadrant } from './task.model';

/**
 * Daily task-breakdown model.
 *
 * The goal plan answers "what should my focused time protect and when?".
 * This layer turns today's macro objectives into 25-minute Pomodoro steps on a
 * daily rhythm, grouped by the Eisenhower priority matrix. Every step keeps
 * its Session ID and Parent ID, estimated versus actual minutes, explicit
 * start/end and buffer markers, and a `[TODO]` / `[IN_PROGRESS]` /
 * `[COMPLETED]` status chip that survives a reload.
 */

/** Status chips for one Pomodoro focus session. */
export type DailySessionStatus = 'TODO' | 'IN_PROGRESS' | 'COMPLETED';

/** Semantic colour behind a daily status chip. */
export type DailyChipColor = 'gray' | 'blue' | 'green';

export interface DailyStatusChip {
  key: DailySessionStatus;
  /** Exact bracketed chip text, e.g. `[TODO]`. */
  label: string;
  color: DailyChipColor;
  description: string;
}

/** Where a macro objective came from. */
export type DailyObjectiveSource = 'task' | 'goal' | 'manual';

/** A macro objective fed into the daily decomposition. */
export interface DailyObjective {
  id: string;
  title: string;
  /** Total estimated minutes. Invalid or missing values use the 25-minute increment. */
  estimatedMinutes?: number;
  /** Explicit Eisenhower quadrant; otherwise derived from priority and deadline. */
  quadrant?: TaskQuadrant | null;
  /** 1 (highest) … 4 (lowest). */
  priority?: number;
  /** Local `YYYY-MM-DD` deadline used to derive urgency. */
  deadline?: string | null;
  source?: DailyObjectiveSource;
  /** Optional owning goal/task id kept for rollup metadata. */
  parentId?: string | null;
  /** Finish-to-start dependency ids at the macro level. */
  dependsOn?: string[];
  /** Completed objectives are left out of today's rhythm. */
  done?: boolean;
}

/** One Pomodoro focus session / micro-task on the day's rhythm. */
export interface DailyFocusSession {
  /** Session ID linking this step to its parent objective. */
  sessionId: string;
  /** Parent ID: the macro objective this micro-task belongs to. */
  parentId: string;
  parentTitle: string;
  title: string;
  /** 1-based step number inside the parent objective. */
  stepNumber: number;
  stepCount: number;
  estimatedMinutes: number;
  actualMinutes: number;
  status: DailySessionStatus;
  /** Bracketed chip label matching `status`. */
  statusLabel: string;
  quadrant: TaskQuadrant;
  priority: number;
  source: DailyObjectiveSource;
  /** Local `YYYY-MM-DD`. */
  scheduledDate: string;
  /** Explicit start marker in minutes from local midnight. */
  startMin: number;
  /** Explicit end marker in minutes from local midnight. */
  endMin: number;
  /** Gap between the previous buffer and this session's start marker. */
  bufferBeforeMin: number;
  /** Reserved buffer after this session (the mandatory 5-minute break when flagged). */
  bufferAfterMin: number;
  bufferStartMin: number;
  bufferEndMin: number;
  /** True when the buffer after this step is the mandatory 5-minute break. */
  mandatoryBreak: boolean;
  /** Parent/step dependency ids that must be COMPLETED before activation. */
  dependsOn: string[];
  /** Auto-validation issues attached to this step. */
  issues: DailyIssue[];
}

/** A macro objective with its decomposed focus sessions. */
export interface DailySprint {
  parentId: string;
  title: string;
  quadrant: TaskQuadrant;
  priority: number;
  source: DailyObjectiveSource;
  sessions: DailyFocusSession[];
  estimatedMinutes: number;
  actualMinutes: number;
  bufferMinutes: number;
  startMin: number | null;
  endMin: number | null;
  status: DailySessionStatus;
  statusLabel: string;
  completed: boolean;
  doneCount: number;
  totalCount: number;
  statusCounts: Record<DailySessionStatus, number>;
  issues: DailyIssue[];
  validation: DailyValidation;
}

/** One cell of the priority matrix, holding the day's sessions in that quadrant. */
export interface DailyPriorityQuadrant {
  quadrant: TaskQuadrant;
  label: string;
  description: string;
  order: number;
  sessions: DailyFocusSession[];
  estimatedMinutes: number;
  actualMinutes: number;
  completedCount: number;
  totalCount: number;
}

export type DailyIssueCode =
  | 'invalid-duration'
  | 'micro-task-too-long'
  | 'invalid-session-window'
  | 'outside-day-window'
  | 'session-overlap'
  | 'buffer-overlap'
  | 'missing-break'
  | 'parent-missing'
  | 'dependency-missing'
  | 'dependency-incomplete'
  | 'dependency-cycle'
  | 'session-missing'
  | 'session-completed';

export interface DailyIssue {
  code: DailyIssueCode;
  severity: 'error' | 'warning';
  message: string;
  suggestion: string;
  sessionId?: string;
  parentId?: string;
  relatedSessionId?: string;
  relatedId?: string;
}

export interface DailyValidation {
  issues: DailyIssue[];
  errors: DailyIssue[];
  warnings: DailyIssue[];
  hasErrors: boolean;
  hasWarnings: boolean;
  valid: boolean;
}

export interface DailyBreakdownResult {
  date: string;
  dayStartMin: number;
  dayEndMin: number;
  incrementMinutes: number;
  maxContinuousMinutes: number;
  mandatoryBreakMinutes: number;
  sessions: DailyFocusSession[];
  sprints: DailySprint[];
  matrix: DailyPriorityQuadrant[];
  issues: DailyIssue[];
  validation: DailyValidation;
  estimatedMinutes: number;
  actualMinutes: number;
  bufferMinutes: number;
  mandatoryBreaks: number;
  doneCount: number;
  totalCount: number;
  progressPercent: number;
  activeSessionId: string | null;
}

/** Persisted per-session tracking state. */
export interface DailySessionRecord {
  status: DailySessionStatus;
  actualMinutes: number;
}

export interface StoredDailyBreakdownState {
  sessions: Record<string, DailySessionRecord>;
}

export interface DailyActivationResult {
  allowed: boolean;
  issues: DailyIssue[];
  sessionId: string;
  session: DailyFocusSession | null;
  /** Sessions with the status applied when activation is allowed. */
  sessions: DailyFocusSession[];
}
