import { Injectable, inject, signal } from '@angular/core';
import { DbService } from './db.service';
import { Goal } from '../models/goal.model';

const GOAL_PLAN_STATE_KEY = 'goal_plan_done';

interface StoredGoalPlanState {
  doneIds: string[];
}

/**
 * Persists which scheduled action blocks and child tasks are done.
 *
 * The plan itself is deterministic and rebuilt from the goals, the clock and
 * the planner's existing focus blocks; only completion state has to survive a
 * reload. Like the day planner's state it uses the app-state store, so the
 * browser build and the packaged desktop app behave identically without a
 * schema change.
 */
@Injectable({ providedIn: 'root' })
export class GoalPlanService {
  private readonly db = inject(DbService);
  private loaded = false;

  /** Ids of completed plan items (action blocks and child tasks). */
  readonly doneIds = signal<ReadonlySet<string>>(new Set());

  /**
   * The latest extraction result from the Goals page, including candidates
   * parsed from a pasted log. Breakdown merges this in memory so suggested
   * goals can be reviewed as plans before they are tracked.
   */
  readonly extractedCandidates = signal<Goal[]>([]);

  setExtractedCandidates(goals: Goal[]): void {
    this.extractedCandidates.set([...(goals ?? [])]);
  }

  async load(force = false): Promise<void> {
    if (this.loaded && !force) return;
    const stored = await this.db.getAppState<StoredGoalPlanState | string[] | null>(
      GOAL_PLAN_STATE_KEY,
      null,
    );
    const ids = Array.isArray(stored) ? stored : (stored?.doneIds ?? []);
    this.doneIds.set(
      new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0)),
    );
    this.loaded = true;
  }

  async setDone(id: string, done: boolean): Promise<void> {
    await this.setManyDone([id], done);
  }

  /** Marks several leaves done/undone in one persisted update. */
  async setManyDone(ids: string[], done: boolean): Promise<void> {
    const next = new Set(this.doneIds());
    for (const id of ids) {
      if (!id) continue;
      if (done) next.add(id);
      else next.delete(id);
    }
    await this.write(next);
  }

  /** Applies a batch of explicit changes (`true` marks done, `false` reopens). */
  async applyDoneState(changes: ReadonlyArray<{ id: string; done: boolean }>): Promise<void> {
    const next = new Set(this.doneIds());
    for (const change of changes) {
      if (!change.id) continue;
      if (change.done) next.add(change.id);
      else next.delete(change.id);
    }
    await this.write(next);
  }

  private async write(next: ReadonlySet<string>): Promise<void> {
    const snapshot: ReadonlySet<string> = new Set(next);
    this.doneIds.set(snapshot);
    const payload: StoredGoalPlanState = { doneIds: [...snapshot].toSorted() };
    await this.db.setAppState(GOAL_PLAN_STATE_KEY, payload);
  }
}
