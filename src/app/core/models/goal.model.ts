/**
 * A DeepWork goal, structured for focus.
 *
 * Goals are the bridge between "what came up in my tasks, sessions and notes"
 * and "what gets protected time on the calendar". They are deliberately
 * separate from tasks: a task is a unit of work with a status, while a goal is
 * an objective with a timeline, a cadence, a breakdown, a parent and a set of
 * validation rules that keep it from colliding with the rest of the plan.
 */

/** The two arenas every extracted goal belongs to. */
export type GoalDomain = 'professional' | 'personal';

/** How a goal repeats: every day, on chosen weekdays, or on a custom rhythm. */
export type GoalCadence = 'daily' | 'weekly' | 'custom';

/** The approach used to break a goal into milestones. */
export type GoalBreakdownMethod = 'milestones' | 'weekly-sprints' | 'focus-blocks' | 'checklist';

/** Whether a goal came out of extraction or was written by hand. */
export type GoalOrigin = 'extracted' | 'manual';

/** The five colour-coded status chip families. */
export type GoalStatusKey = 'on-track' | 'at-risk' | 'blocked' | 'planned' | 'completed';

/** Semantic colour name behind a status chip. */
export type GoalChipColor = 'green' | 'amber' | 'red' | 'blue' | 'gray';

/** Titles are headlines, like task titles; long objectives wrap, not truncate. */
export const GOAL_NAME_MAX_LENGTH = 120;

export interface GoalFrequency {
  cadence: GoalCadence;
  /** Every N days (daily), weeks (weekly) or cycles (custom). Always >= 1. */
  interval: number;
  /** Chosen weekdays for a weekly cadence, 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** Suggested number of focused sessions per week, when there is a rhythm. */
  sessionsPerWeek: number | null;
  /** Free-text detail for a custom cadence, e.g. "3 deep-work blocks per week". */
  note: string;
}

/** One actionable sub-task on the way to a goal. */
export interface GoalMilestone {
  id: string;
  title: string;
  /** Local `YYYY-MM-DD`, or null when the milestone has no date yet. */
  targetDate: string | null;
  done: boolean;
}

export interface Goal {
  id: string;
  /** The structured "Task Name" field: the objective, stated as an action. */
  name: string;
  /** Plain-language evidence for why this goal matters and how it aligns. */
  why: string;
  domain: GoalDomain;
  /** Local `YYYY-MM-DD` — kickoff. */
  startDate: string;
  /** Local `YYYY-MM-DD` — target completion. */
  endDate: string;
  frequency: GoalFrequency;
  breakdownMethod: GoalBreakdownMethod;
  /** One line describing how the milestones split the work. */
  breakdownNote: string;
  milestones: GoalMilestone[];
  /** Relational Parent ID for hierarchical tracking, or null when top-level. */
  parentId: string | null;
  /** Existing DeepWork task ids used to check scheduled focus-block conflicts. */
  linkedTaskIds: string[];
  /** 0–100: how strongly the goal's evidence reflects DeepWork focus. */
  focusAlignment: number;
  origin: GoalOrigin;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

/** Trim and clamp a goal name the same way task titles are normalised. */
export function normalizeGoalName(name: string): string {
  const trimmed = (name ?? '').trim();
  return trimmed.length > GOAL_NAME_MAX_LENGTH
    ? trimmed.slice(0, GOAL_NAME_MAX_LENGTH).trimEnd()
    : trimmed;
}
