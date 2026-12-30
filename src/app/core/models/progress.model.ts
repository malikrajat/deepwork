import { PlanSession } from './goal-plan.model';
import { Goal } from './goal.model';
import { Task } from './task.model';

/**
 * DeepWork progress tracking, velocity and adaptive rescheduling model.
 *
 * Goals, the breakdown plan and the daily Pomodoro rhythm answer "what should
 * be protected, when, and what do I do next?". This layer answers the next
 * questions: how far along is each goal, task and subtask, is actual output
 * keeping up with the planned pace, where will the current trajectory land,
 * what happened when a disruption knocked the plan off course, and how should
 * the remaining schedule adapt?
 *
 * Everything here is deterministic and offline: the same goals, plan, daily
 * records, focus sessions, disruptions, preferences and clock always produce
 * the same rollups, charts, projections, triggers and reschedule proposals.
 */

// ── Status chips ────────────────────────────────────────────────────────────

export type ProgressStatusKey = 'ahead' | 'on-track' | 'at-risk' | 'behind' | 'done';

export type ProgressChipColor = 'green' | 'blue' | 'amber' | 'red' | 'gray';

export interface ProgressStatusChip {
  key: ProgressStatusKey;
  label: string;
  color: ProgressChipColor;
  description: string;
}

export const PROGRESS_STATUS_LEGEND: ReadonlyArray<ProgressStatusChip> = [
  {
    key: 'ahead',
    label: 'Ahead',
    color: 'green',
    description: 'Actual velocity is ahead of the planned pace and the projected finish is early.',
  },
  {
    key: 'on-track',
    label: 'On Track',
    color: 'blue',
    description:
      'Progress matches elapsed time and the projected finish lands on or before target.',
  },
  {
    key: 'at-risk',
    label: 'At Risk',
    color: 'amber',
    description: 'Progress or velocity is slipping; the deadline is at risk without an adjustment.',
  },
  {
    key: 'behind',
    label: 'Behind',
    color: 'red',
    description: 'The target date has passed or the projection lands more than a week late.',
  },
  {
    key: 'done',
    label: 'Done',
    color: 'gray',
    description: 'Every unit of work is complete.',
  },
];

// ── Disruptions and adaptive rescheduling ───────────────────────────────────

export type DisruptionKind = 'sickness' | 'personal-event' | 'travel' | 'workload' | 'other';

export interface DisruptionKindOption {
  kind: DisruptionKind;
  label: string;
  description: string;
  defaultCapacityPercent: number;
}

export const DISRUPTION_KINDS: ReadonlyArray<DisruptionKindOption> = [
  {
    kind: 'sickness',
    label: 'Sickness',
    description: 'Illness or recovery days with little or no focus capacity.',
    defaultCapacityPercent: 0,
  },
  {
    kind: 'personal-event',
    label: 'Personal event',
    description: 'Family, care or life events that take the day away from deep work.',
    defaultCapacityPercent: 0,
  },
  {
    kind: 'travel',
    label: 'Travel / away',
    description: 'Travel days where only a reduced amount of focused time is possible.',
    defaultCapacityPercent: 25,
  },
  {
    kind: 'workload',
    label: 'Heavier workload',
    description: 'A crunch or interruption-heavy stretch that halves focus capacity.',
    defaultCapacityPercent: 50,
  },
  {
    kind: 'other',
    label: 'Other disruption',
    description: 'Any other event that reduces the focus capacity of the window.',
    defaultCapacityPercent: 50,
  },
];

/** A dated window in which the user has less than full focus capacity. */
export interface Disruption {
  id: string;
  kind: DisruptionKind;
  label: string;
  /** Local `YYYY-MM-DD`. */
  startDate: string;
  /** Local `YYYY-MM-DD`, inclusive. */
  endDate: string;
  /** Share of normal focus capacity available during the window, 0–100. */
  capacityPercent: number;
  notes: string;
  createdAt: string;
}

export type DisruptionDraft = Omit<Disruption, 'id' | 'createdAt'> &
  Partial<Pick<Disruption, 'id' | 'createdAt'>>;

export interface MilestoneShift {
  milestoneId: string;
  title: string;
  done: boolean;
  oldTargetDate: string | null;
  newTargetDate: string | null;
}

export type RescheduleChangeKind = 'moved' | 'extended' | 'trimmed' | 'added';

export interface RescheduleChange {
  itemId: string;
  itemName: string;
  itemKind: 'milestone' | 'task' | 'action-block';
  changeKind: RescheduleChangeKind;
  oldStartDate: string | null;
  oldEndDate: string | null;
  newStartDate: string;
  newEndDate: string;
  oldSessions: PlanSession[];
  newSessions: PlanSession[];
  shiftDays: number;
  note: string;
}

/** A deterministic, reviewable adaptation for one goal. */
export interface RescheduleProposal {
  id: string;
  goalId: string;
  goalName: string;
  generatedFor: string;
  disruptionIds: string[];
  /** Why the schedule needs to adapt. */
  reasons: string[];
  slipDays: number;
  slipped: boolean;
  originalStartDate: string;
  originalEndDate: string;
  newEndDate: string;
  milestoneShifts: MilestoneShift[];
  changes: RescheduleChange[];
  affectedItemCount: number;
  displacedSessions: number;
  preservedDoneCount: number;
  /** Overall velocity projection for the goal after the adaptation. */
  projectedEndDate: string | null;
  summary: string;
}

/** A slipped task deadline that adaptive rescheduling would move. */
export interface TaskDeadlineShift {
  taskId: string;
  title: string;
  oldDeadline: string;
  newDeadline: string;
  shiftDays: number;
  reason: string;
  /** Disruptions that caused or overlapped this move. */
  disruptionIds: string[];
}

export interface AppliedGoalAdjustment {
  goalId: string;
  goalName: string;
  previousEndDate: string;
  newEndDate: string;
  slipDays: number;
}

export interface AppliedTaskAdjustment {
  taskId: string;
  title: string;
  previousDeadline: string;
  newDeadline: string;
  shiftDays: number;
}

/** Audit record written when a proposal is applied to goals and tasks. */
export interface AppliedReschedule {
  id: string;
  appliedAt: string;
  disruptionIds: string[];
  goalAdjustments: AppliedGoalAdjustment[];
  taskAdjustments: AppliedTaskAdjustment[];
  summary: string;
}

// ── Preferences, workflow tailoring and feedback loops ──────────────────────

export type EnergyPeak = 'morning' | 'afternoon' | 'evening';
export type PlanningIntensity = 'gentle' | 'balanced' | 'ambitious';
export type CheckInCadence = 'daily' | 'weekly' | 'milestones';
export type WorkEnvironment = 'quiet-room' | 'home-office' | 'shared-office' | 'cafe' | 'other';
export type TipCategory = 'time-boxing' | 'environment' | 'switching-cost' | 'energy' | 'recovery';

export interface ProgressPreferences {
  /** Preferred focus block length in minutes. */
  focusBlockMinutes: number;
  /** Preferred daily deep-work start, `HH:MM` local time. */
  preferredStartTime: string;
  /** When the user's energy is highest. */
  energyPeak: EnergyPeak;
  /** How much planned load the user wants in a day. */
  planningIntensity: PlanningIntensity;
  /** The environment the user usually works in. */
  workEnvironment: WorkEnvironment;
  /** Batch shallow work into windows to reduce cognitive switching costs. */
  batchShallowWork: boolean;
  /** Minutes of continuous focus before a recovery break. */
  breakEveryMinutes: number;
  /** How many days before a target date deadline-risk reminders begin. */
  reminderLeadDays: number;
  /** Local `HH:MM` when milestone and daily check-ins are sent. */
  checkInTime: string;
  /** Cadence of proactive check-ins. */
  checkInCadence: CheckInCadence;
  /** Notify when a planned focus session is about to start. */
  notifySessionStart: boolean;
  /** Notify for milestone check-ins. */
  notifyMilestoneCheckIn: boolean;
  /** Notify when a deadline is at risk. */
  notifyDeadlineRisk: boolean;
  /** Quiet-hours window start, `HH:MM`. */
  quietHoursStart: string;
  /** Quiet-hours window end, `HH:MM`. */
  quietHoursEnd: string;
  /** Tip categories the user wants to see. */
  tipCategories: TipCategory[];
  /** Free-form workflow notes captured for dynamic tailoring. */
  workflowNotes: string;
}

export const PROGRESS_FOCUS_OPTIONS = [25, 45, 50, 90] as const;
export const PROGRESS_BREAK_OPTIONS = [30, 45, 50, 90] as const;
export const PROGRESS_LEAD_OPTIONS = [1, 2, 3, 5, 7] as const;
export const TIP_CATEGORIES: ReadonlyArray<{
  key: TipCategory;
  label: string;
  description: string;
}> = [
  {
    key: 'time-boxing',
    label: 'Time-boxing',
    description: 'Fixed, bounded blocks that make starting easy and finishing visible.',
  },
  {
    key: 'environment',
    label: 'Environment optimization',
    description: 'Designing the desk, cues and tools so focus is the default.',
  },
  {
    key: 'switching-cost',
    label: 'Reducing cognitive switching costs',
    description: 'Batching shallow work and protecting attention from context switches.',
  },
  {
    key: 'energy',
    label: 'Strategic energy management',
    description: 'Matching demanding work to peak energy and recovering before depletion.',
  },
  {
    key: 'recovery',
    label: 'Recovery & shutdown',
    description: 'Breaks, shutdown rituals and sustainable pacing across weeks.',
  },
];

export const DEFAULT_PROGRESS_PREFERENCES: ProgressPreferences = {
  focusBlockMinutes: 25,
  preferredStartTime: '09:00',
  energyPeak: 'morning',
  planningIntensity: 'balanced',
  workEnvironment: 'home-office',
  batchShallowWork: true,
  breakEveryMinutes: 50,
  reminderLeadDays: 3,
  checkInTime: '09:00',
  checkInCadence: 'daily',
  notifySessionStart: true,
  notifyMilestoneCheckIn: true,
  notifyDeadlineRisk: true,
  quietHoursStart: '21:00',
  quietHoursEnd: '07:00',
  tipCategories: ['time-boxing', 'environment', 'switching-cost', 'energy', 'recovery'],
  workflowNotes: '',
};

export type FeedbackKind = 'worked-well' | 'adjust' | 'blocker' | 'note';
export type FeedbackTarget =
  'schedule' | 'energy' | 'environment' | 'notifications' | 'breakdown' | 'routine';

export interface ProgressFeedback {
  id: string;
  createdAt: string;
  kind: FeedbackKind;
  target: FeedbackTarget;
  /** 1 (poor fit) … 5 (excellent fit). */
  rating: number;
  message: string;
}

export type FeedbackDraft = Omit<ProgressFeedback, 'id' | 'createdAt'> &
  Partial<Pick<ProgressFeedback, 'id' | 'createdAt'>>;

export interface FeedbackRefinement {
  id: string;
  feedbackId: string;
  title: string;
  rationale: string;
  patch: Partial<ProgressPreferences>;
  applied: boolean;
}

export interface TailoredSuggestion {
  id: string;
  title: string;
  rationale: string;
  category: FeedbackTarget;
  patch: Partial<ProgressPreferences>;
  source: 'preferences' | 'feedback' | 'analytics';
  applied: boolean;
}

// ── Velocity, projections and analytics ────────────────────────────────────

export interface VelocityProjection {
  /** Units the plan expected per week. */
  plannedPerWeek: number;
  /** Units actually delivered per week since the window started. */
  actualPerWeek: number;
  /** Units per week needed from today to hit the target date. */
  requiredPerWeek: number;
  /** Local `YYYY-MM-DD` the current pace projects completion. */
  projectedDate: string | null;
  projectedDaysFromNow: number | null;
  targetDate: string | null;
  /** Positive = projected after target (late), negative = projected early. */
  varianceDays: number | null;
  /** Share of the total projected to be finished by the target date, 0–100. */
  projectedCompletionPercent: number;
  confidence: 'low' | 'medium' | 'high';
  willMiss: boolean;
  recommendation: string;
}

export interface VelocityPeriod {
  key: string;
  label: string;
  plannedUnits: number;
  completedUnits: number;
  plannedMinutes: number;
  actualMinutes: number;
}

export interface TimeBucket {
  key: string;
  label: string;
  minutes: number;
  cumulativeMinutes: number;
  completedUnits: number;
}

export interface EntityVelocity {
  plannedPerWeek: number;
  actualPerWeek: number;
  /** actual ÷ planned; null when nothing was planned per week. */
  ratio: number | null;
  variancePercent: number | null;
  trend: 'up' | 'down' | 'flat';
  weekly: VelocityPeriod[];
}

export type ProgressEntityKind = 'goal' | 'milestone' | 'task' | 'action-block' | 'subtask';

export interface ProgressEntityAnalytics {
  id: string;
  name: string;
  kind: ProgressEntityKind;
  parentId: string | null;
  parentName: string | null;
  goalId: string | null;
  depth: number;
  done: boolean;
  completedUnits: number;
  totalUnits: number;
  completionPercent: number;
  expectedPercent: number;
  progressVariance: number;
  plannedMinutes: number;
  actualMinutes: number;
  cumulativeMinutes: number;
  /** Estimated minutes ÷ actual minutes × 100; null until actual time is logged. */
  breakdownEfficiency: number | null;
  startDate: string | null;
  endDate: string | null;
  targetDate: string | null;
  status: ProgressStatusChip;
  velocity: EntityVelocity;
  forecast: VelocityProjection;
  /** Cumulative minutes by week for the trailing window. */
  weekly: TimeBucket[];
  /** Cumulative minutes by month for the trailing window. */
  monthly: TimeBucket[];
  bottleneck: string | null;
}

export interface GoalProgressAnalytics {
  goal: Goal;
  entity: ProgressEntityAnalytics;
  /** Top-level milestones or action blocks with nested plan items in pre-order. */
  items: ProgressEntityAnalytics[];
  leaves: ProgressEntityAnalytics[];
}

export interface TaskProgressAnalytics {
  task: Task;
  entity: ProgressEntityAnalytics;
}

export interface MacroProgress {
  totalDeepWorkMinutes: number;
  totalDeepWorkHours: number;
  totalFocusSessions: number;
  interruptedSessions: number;
  interruptedShare: number;
  averageSessionMinutes: number;
  activeDaysLast30: number;
  streakDays: number;
  deepWorkDeltaPercent: number | null;
  totalGoals: number;
  activeGoals: number;
  completedGoals: number;
  totalLeaves: number;
  completedLeaves: number;
  leafCompletionRate: number;
  openTasks: number;
  completedTasks: number;
  totalTasks: number;
  taskCompletionRate: number;
  /** Combined completion across goal leaves and tasks, 0–100. */
  completionRate: number;
  plannedMinutes: number;
  plannedUnits: number;
  completedUnits: number;
  statusCounts: Record<ProgressStatusKey, number>;
  overallVelocity: {
    plannedPerWeek: number;
    actualPerWeek: number;
    ratio: number | null;
    variancePercent: number | null;
  };
  weeklyHours: TimeBucket[];
  monthlyHours: TimeBucket[];
  weeklyVelocity: VelocityPeriod[];
  /** Deep-work minutes by local clock hour (0–23). */
  workByHour: number[];
  peakHour: number | null;
  appliedRescheduleCount: number;
  disruptionsActiveToday: number;
}

export interface PieSlice {
  key: string;
  label: string;
  value: number;
  percent: number;
  /** Cumulative start offset 0–100, for SVG stroke-dashoffset. */
  offset: number;
  display: string;
  color: string;
}

export interface BarPoint {
  key: string;
  label: string;
  value: number;
  display: string;
  percent: number;
  /** Optional second series drawn beside the first (planned vs actual). */
  secondaryValue: number | null;
  secondaryDisplay: string | null;
  secondaryPercent: number | null;
  highlight: boolean;
}

export interface ProgressCharts {
  /** Completed vs remaining work across all goal leaves and tasks. */
  completionPie: PieSlice[];
  /** Active goals by status chip. */
  statusPie: PieSlice[];
  /** Planned focus minutes allocated per goal plus standalone tasks. */
  timeAllocationPie: PieSlice[];
  /** Deep-work hours per week for the trailing window. */
  weeklyDeepWorkBars: BarPoint[];
  /** Units planned vs completed per week. */
  velocityBars: BarPoint[];
}

export interface Bottleneck {
  id: string;
  entityId: string;
  entityName: string;
  severity: 'warning' | 'error';
  kind: 'velocity' | 'deadline' | 'disruption' | 'estimate' | 'overdue';
  message: string;
  suggestion: string;
}

export interface ProgressDashboard {
  today: string;
  macro: MacroProgress;
  goals: GoalProgressAnalytics[];
  tasks: TaskProgressAnalytics[];
  charts: ProgressCharts;
  bottlenecks: Bottleneck[];
  /** Goal id → its overall entity analytics (used by triggers and rescheduling). */
  goalAnalyticsById: Record<string, ProgressEntityAnalytics>;
}

// ── Productivity tips, suggestions and proactive triggers ───────────────────

export interface ProductivityTip {
  id: string;
  category: TipCategory;
  title: string;
  summary: string;
  evidence: string;
  action: string;
}

export interface RankedTip extends ProductivityTip {
  relevance: number;
  reason: string;
}

export type ProgressTriggerKind = 'session-start' | 'milestone-checkin' | 'deadline-risk';

export interface ProgressTrigger {
  /** Stable idempotency key, e.g. `deadline-risk:goal-1:2026-12-17`. */
  key: string;
  kind: ProgressTriggerKind;
  title: string;
  body: string;
  entityId: string | null;
  entityName: string | null;
  /** Local `YYYY-MM-DD` the trigger becomes due. */
  dueDate: string;
  /** Local `HH:MM` the trigger becomes due. */
  dueTime: string;
  priority: 'low' | 'normal' | 'high';
  reason: string;
  /** Notification handle used when posting the system notification. */
  tag: string;
}

export type ProgressCheckInKind =
  'milestone' | 'deadline-risk' | 'velocity' | 'session' | 'reschedule' | 'encouragement';

export interface CheckInMessage {
  id: string;
  kind: ProgressCheckInKind;
  tone: 'positive' | 'neutral' | 'warning';
  title: string;
  body: string;
  entityId: string | null;
  entityName: string | null;
}

export interface ProgressCheckInLogEntry {
  id: string;
  triggerKey: string;
  kind: ProgressTriggerKind;
  title: string;
  body: string;
  entityId: string | null;
  entityName: string | null;
  firedAt: string;
}

export interface StoredProgressState {
  preferences: ProgressPreferences;
  disruptions: Disruption[];
  feedback: ProgressFeedback[];
  appliedReschedules: AppliedReschedule[];
  sentTriggerKeys: string[];
  checkInLog: ProgressCheckInLogEntry[];
}

export type { Goal, Task };
