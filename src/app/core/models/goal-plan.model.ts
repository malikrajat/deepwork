import { Goal } from './goal.model';

/**
 * The scheduled breakdown of a DeepWork goal.
 *
 * A goal says what to protect; a plan turns it into dated, dependency-aware
 * action blocks and reserves a DeepWork session for each one. Short goals skip
 * the intermediate milestone layer entirely and become daily or multi-day
 * action blocks directly. Long goals keep milestones as the summary layer, with
 * child tasks underneath and a validation log that runs on every render.
 */

/** Execution cadence of one plan item. */
export type PlanFrequencyCadence = 'one-time' | 'daily' | 'weekly' | 'custom';

export interface PlanFrequency {
  cadence: PlanFrequencyCadence;
  /** Every N days (daily), weeks (weekly) or cycles (custom); always >= 1. */
  interval: number;
  /** Chosen weekdays for a weekly cadence, 0 = Sunday … 6 = Saturday. */
  days: number[];
  note: string;
}

/** How the goal was decomposed into its plan items. */
export type PlanBreakdownMethod =
  | 'time-boxed-sprints'
  | 'milestone-based'
  | 'dependency-driven'
  | 'checklist'
  | 'direct-daily-blocks'
  | 'direct-multiday-blocks';

export type PlanItemKind = 'milestone' | 'task' | 'action-block';

/** The five status chip families for the breakdown view. */
export type PlanStatusKey = 'on-track' | 'at-risk' | 'blocked' | 'scheduled' | 'done';

export type PlanChipColor = 'green' | 'amber' | 'red' | 'blue' | 'gray';

/** One reserved DeepWork time block. */
export interface PlanSession {
  id: string;
  /** Local `YYYY-MM-DD`. */
  date: string;
  startMin: number;
  endMin: number;
}

/** A decomposed, dated unit of a goal plan before view fields are attached. */
export interface PlanItem {
  id: string;
  /** The structured "Task Name" field: an action block, child task or milestone. */
  name: string;
  /** Local `YYYY-MM-DD` — scheduled start. */
  startDate: string;
  /** Local `YYYY-MM-DD` — scheduled completion. */
  endDate: string;
  frequency: PlanFrequency;
  breakdownMethod: PlanBreakdownMethod;
  /** Relational Parent ID: the owning goal id for top-level items, or the parent item id. */
  parentId: string;
  /** The goal that owns this item. */
  goalId: string;
  kind: PlanItemKind;
  /** Items that must finish before this item starts. */
  dependsOn: string[];
  /** Reserved DeepWork sessions. Summary milestones carry none of their own. */
  sessions: PlanSession[];
  /** Child item ids (milestones only). */
  childIds: string[];
  /** 0-based position among siblings. */
  order: number;
}

export type PlanIssueCode =
  | 'invalid-range'
  | 'parent-cycle'
  | 'parent-missing'
  | 'item-outside-parent'
  | 'dependency-missing'
  | 'dependency-cycle'
  | 'dependency-order'
  | 'session-outside-window'
  | 'session-overlap'
  | 'session-block-overlap'
  | 'unscheduled'
  | 'goal-block-outside-range'
  | 'goal-block-overlap'
  | 'goal-child-outside-parent'
  | 'goal-sibling-overlap';

export interface PlanIssue {
  code: PlanIssueCode;
  severity: 'error' | 'warning';
  message: string;
  suggestion: string;
  /** The plan item this issue belongs to, when it is item-specific. */
  itemId?: string;
  /** The other item in a dependency or overlap conflict. */
  relatedItemId?: string;
  /** The other goal in a cross-goal conflict. */
  relatedGoalId?: string;
}

export interface PlanValidation {
  issues: PlanIssue[];
  errors: PlanIssue[];
  warnings: PlanIssue[];
  hasErrors: boolean;
  hasWarnings: boolean;
  valid: boolean;
}

export interface PlanChipInfo {
  key: PlanStatusKey;
  label: string;
  color: PlanChipColor;
  description: string;
}

/** A plan item with its live validation, progress and rolled-up status chip. */
export interface GoalPlanItem extends PlanItem {
  done: boolean;
  chip: PlanChipInfo;
  /** Issues attached directly to this item. */
  issues: PlanIssue[];
  /** Own plus descendant issues; this is what the summary chip reflects. */
  rollupIssues: PlanIssue[];
  validation: PlanValidation;
  /** Names of resolved dependencies, for the structured detail view. */
  dependencyNames: string[];
  /** The goal name for top-level items, or the parent item name for children. */
  parentName: string;
  children: GoalPlanItem[];
  /** 0 for top-level items, 1 for child tasks. */
  depth: number;
  doneCount: number;
  totalCount: number;
  progressPercent: number;
}

/** One goal's complete breakdown and validation state. */
export interface GoalPlan {
  goal: Goal;
  /** 0 for top-level goals, 1+ for child goals. */
  goalDepth: number;
  parentGoalName: string | null;
  strategy: PlanBreakdownMethod;
  /** True when the goal was short enough to bypass the milestone layer. */
  direct: boolean;
  /** Inclusive calendar days in the goal's window. */
  totalDays: number;
  /** Top-level summaries: milestones for long goals, action blocks for short ones. */
  roots: GoalPlanItem[];
  /** Flat pre-order list of every item in this plan. */
  items: GoalPlanItem[];
  /** Actionable leaves (child tasks and direct action blocks). */
  leaves: GoalPlanItem[];
  validation: PlanValidation;
  chip: PlanChipInfo;
  leafCount: number;
  doneLeafCount: number;
  progressPercent: number;
  sessionCount: number;
  scheduledMinutes: number;
}

export interface GoalPlanRow {
  plan: GoalPlan;
  depth: number;
}

export interface BreakdownPlanResult {
  /** Every goal plan in goal-tree order. */
  plans: GoalPlan[];
  /** Goal plans with nesting depth, ready for progressive-disclosure rendering. */
  rows: GoalPlanRow[];
  planByGoalId: Map<string, GoalPlan>;
  allItems: GoalPlanItem[];
  errorCount: number;
  warningCount: number;
  sessionCount: number;
  scheduledMinutes: number;
}
