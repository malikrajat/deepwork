import { Injectable, inject, signal } from '@angular/core';
import { DbService } from './db.service';
import { Goal, normalizeGoalName } from '../models/goal.model';
import { clamp } from '../utils/goal.util';

/**
 * The stored goals and the small set of changes the page makes to them.
 *
 * Extraction produces `Goal` records already; this service adds normalisation,
 * persistence, and the completion semantics that keep a goal's milestones and
 * status chip in agreement.
 */
@Injectable({ providedIn: 'root' })
export class GoalService {
  private readonly db = inject(DbService);
  private loaded = false;

  readonly goals = signal<Goal[]>([]);

  async loadGoals(force = false): Promise<void> {
    if (this.loaded && !force) return;
    const stored = await this.db.getGoals();
    this.goals.set(stored.map((goal) => this.normalize(goal)));
    this.loaded = true;
  }

  async createGoal(goal: Goal): Promise<Goal> {
    const normalized = this.normalize(goal);
    await this.db.createGoal(normalized);
    this.goals.update((list) => [normalized, ...list.filter((item) => item.id !== normalized.id)]);
    return normalized;
  }

  async updateGoal(goal: Goal): Promise<Goal> {
    const normalized = this.normalize({ ...goal, updatedAt: new Date().toISOString() });
    await this.db.updateGoal(normalized);
    this.goals.update((list) =>
      list.map((item) => (item.id === normalized.id ? normalized : item)),
    );
    return normalized;
  }

  async deleteGoal(id: string): Promise<void> {
    await this.db.deleteGoal(id);
    this.goals.update((list) =>
      list
        .filter((goal) => goal.id !== id)
        .map((goal) => (goal.parentId === id ? { ...goal, parentId: null } : goal)),
    );
  }

  /** Flips one milestone; finishing the last one completes the goal. */
  async toggleMilestone(goalId: string, milestoneId: string): Promise<boolean> {
    const goal = this.goals().find((item) => item.id === goalId);
    if (!goal || !goal.milestones.some((milestone) => milestone.id === milestoneId)) return false;
    const milestones = goal.milestones.map((milestone) =>
      milestone.id === milestoneId ? { ...milestone, done: !milestone.done } : milestone,
    );
    const allDone = milestones.length > 0 && milestones.every((milestone) => milestone.done);
    const completedAt = allDone ? (goal.completedAt ?? new Date().toISOString()) : null;
    await this.updateGoal({ ...goal, milestones, completedAt });
    return true;
  }

  /** Marks a goal complete (all milestones done) or reopens it. */
  async setCompleted(goalId: string, complete: boolean): Promise<boolean> {
    const goal = this.goals().find((item) => item.id === goalId);
    if (!goal) return false;
    const milestones = complete
      ? goal.milestones.map((milestone) => ({ ...milestone, done: true }))
      : goal.milestones;
    await this.updateGoal({
      ...goal,
      milestones,
      completedAt: complete ? new Date().toISOString() : null,
    });
    return true;
  }

  private normalize(goal: Goal): Goal {
    return {
      ...goal,
      name: normalizeGoalName(goal.name),
      why: goal.why ?? '',
      linkedTaskIds: [...new Set(goal.linkedTaskIds ?? [])],
      milestones: goal.milestones ?? [],
      focusAlignment: Math.round(clamp(goal.focusAlignment ?? 0, 0, 100)),
    };
  }
}
