import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { AttentionService } from './attention.service';
import { DailyBreakdownService } from './daily-breakdown.service';
import { DbService } from './db.service';
import { GoalPlanService } from './goal-plan.service';
import { GoalService } from './goal.service';
import { LogService } from './log.service';
import { NotificationService } from './notification.service';
import { ProgressService } from './progress.service';
import { ScheduleService } from './schedule.service';
import { TaskService } from './task.service';
import { ProgressTrigger } from '../models/progress.model';
import { localDateKey } from '../utils/goal.util';
import { buildBreakdownPlans } from '../utils/goal-plan.util';
import { buildProactiveTriggers, isTriggerDue } from '../utils/progress-coach.util';
import { buildProgressDashboard } from '../utils/progress.util';

/** How often proactive triggers are re-evaluated. */
const TICK_MS = 60_000;

/**
 * Proactive progress reminders and check-ins.
 *
 * One timer evaluates the smart notification triggers computed from the live
 * progress dashboard: planned session starts, milestone / cadence check-ins and
 * impending deadline risks. Each trigger carries a stable key and is recorded
 * as sent through `ProgressService`, so a check-in fires once and survives a
 * restart; quiet hours and the attention pause are respected before speaking.
 *
 * Public `tick(now)` is clock-injectable so the trigger loop can be tested
 * without waiting for a real minute to pass.
 */
@Injectable({ providedIn: 'root' })
export class ProgressReminderService implements OnDestroy {
  private readonly db = inject(DbService);
  private readonly tasks = inject(TaskService);
  private readonly goals = inject(GoalService);
  private readonly planState = inject(GoalPlanService);
  private readonly dailyState = inject(DailyBreakdownService);
  private readonly schedule = inject(ScheduleService);
  private readonly progress = inject(ProgressService);
  private readonly notifications = inject(NotificationService);
  private readonly attention = inject(AttentionService, { optional: true });
  private readonly log = inject(LogService, { optional: true });

  readonly running = signal(false);
  /** The most recent trigger spoken in this session, for the page's status line. */
  readonly lastFired = signal<ProgressTrigger | null>(null);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private ticking = false;

  start(): void {
    if (this.running()) return;
    this.running.set(true);
    void this.tick();
  }

  stop(): void {
    this.running.set(false);
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Runs one evaluation pass and posts every due, unsent trigger. Returns the
   * triggers that were fired so callers (and tests) can inspect the result.
   */
  async tick(now: Date = new Date()): Promise<ProgressTrigger[]> {
    if (this.ticking) return [];
    this.ticking = true;
    try {
      return await this.runPass(now);
    } catch (error) {
      this.log?.warn(
        'system',
        `progress reminder tick failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    } finally {
      this.ticking = false;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      if (this.running()) {
        this.timer = setTimeout(() => void this.tick(), TICK_MS);
      }
    }
  }

  private async runPass(now: Date): Promise<ProgressTrigger[]> {
    // A paused user is saying "nothing for a while"; held check-ins stay unsent
    // and speak on the first pass after the pause ends.
    if (this.attention?.paused()) return [];

    await this.db.init();
    await Promise.all([
      this.progress.load(),
      this.goals.loadGoals(),
      this.planState.load(),
      this.dailyState.load(),
      this.schedule.load(),
    ]);
    await this.tasks.loadTasks();

    const preferences = this.progress.preferences();
    if (
      !preferences.notifySessionStart &&
      !preferences.notifyMilestoneCheckIn &&
      !preferences.notifyDeadlineRisk
    ) {
      return [];
    }

    const today = localDateKey(now);
    const goals = this.goals.goals();
    const plan = buildBreakdownPlans(goals, this.schedule.plannedFocusBlocks(), {
      today,
      dayStartMin: this.schedule.prefs().dayStart,
      dayEndMin: this.schedule.prefs().dayEnd,
      focusMinutes: this.schedule.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
    });
    const sessions = await this.db.getAllSessions();
    const dashboard = buildProgressDashboard({
      today,
      goals,
      plan,
      tasks: this.tasks.tasks(),
      sessions,
      dailyRecords: this.dailyState.records(),
      disruptions: this.progress.disruptions(),
      appliedReschedules: this.progress.appliedReschedules(),
    });
    const triggers = buildProactiveTriggers({
      today,
      now,
      dashboard,
      plan,
      goals,
      tasks: this.tasks.tasks(),
      disruptions: this.progress.disruptions(),
      preferences,
      feedback: this.progress.feedback(),
      sentTriggerKeys: this.progress.sentTriggerKeys(),
      appliedReschedules: this.progress.appliedReschedules(),
    });
    const due = triggers.filter(
      (trigger) =>
        !this.progress.isTriggerSent(trigger.key) && isTriggerDue(trigger, preferences, now),
    );
    const fired: ProgressTrigger[] = [];
    for (const trigger of due.slice(0, 6)) {
      try {
        await this.notifications.announce(trigger.title, trigger.body, { tag: trigger.tag });
      } catch {
        // A notification surface that cannot post is not a reason to lose the
        // check-in: the in-app log still records it once.
      }
      await this.progress.recordTriggerFired(trigger, now.toISOString());
      this.lastFired.set(trigger);
      this.log?.info('flow', `progress check-in · ${trigger.kind} · ${trigger.title}`);
      fired.push(trigger);
    }
    return fired;
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
