import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { DailyBreakdownService } from '../../core/services/daily-breakdown.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { I18nService } from '../../core/services/i18n.service';
import { Goal } from '../../core/models/goal.model';
import {
  GoalPlan,
  GoalPlanItem,
  PlanBreakdownMethod,
  PlanFrequency,
} from '../../core/models/goal-plan.model';
import {
  DailyObjective,
  DailySessionStatus,
  DailySprint,
  DailyFocusSession,
} from '../../core/models/daily-breakdown.model';
import {
  PLAN_BREAKDOWN_LABELS,
  buildBreakdownPlans,
  planLeafIds,
  sessionMinutes,
} from '../../core/utils/goal-plan.util';
import {
  DAILY_FOCUS_INCREMENT_MINUTES,
  buildDailyBreakdown,
  dailyQuadrantLabel,
  defaultDailyTaskEstimate,
  deriveDailyQuadrant,
  formatDailyClock,
  shouldExpandDailySprint,
  validateSessionActivation,
  type DailyValidationContext,
} from '../../core/utils/daily-breakdown.util';
import { GOAL_DOMAIN_LABELS, formatBlockRange, localDateKey } from '../../core/utils/goal.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import '../../core/i18n/packs/breakdown';

/**
 * Breakdown & schedule — turns extracted or tracked goals into dated,
 * dependency-aware action blocks and milestones, reserves a conflict-free
 * DeepWork session for each actionable item, and validates the whole hierarchy
 * on every render.
 *
 * The page is built around progressive disclosure: a goal plan, its top-level
 * milestones (or direct action blocks for short goals) and status chips are
 * visible first; child tasks, their structured fields, reserved sessions and
 * the validation log open on demand. Suggestions come from the same
 * deterministic offline extraction used by Goals, and every label carries text
 * alongside its colour so status never depends on colour alone.
 */
@Component({
  selector: 'app-breakdown',
  imports: [PageHeaderComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './breakdown.component.html',
  styleUrl: './breakdown.component.css',
})
export class BreakdownComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly taskService = inject(TaskService);
  private readonly scheduleService = inject(ScheduleService);
  private readonly goalService = inject(GoalService);
  private readonly planState = inject(GoalPlanService);
  private readonly dailyState = inject(DailyBreakdownService);
  protected readonly i18n = inject(I18nService);

  /** Local day key at page load; the page's deterministic "today". */
  protected readonly today = localDateKey();

  protected readonly formatRange = formatBlockRange;
  protected readonly formatClock = formatDailyClock;
  protected readonly sessionMinutes = sessionMinutes;

  protected dailyChipLabel(key: string): string {
    return this.i18n.t(`pages.breakdown.daily.chips.${key}.label`);
  }

  protected domainLabel(domain: keyof typeof GOAL_DOMAIN_LABELS): string {
    const fallback = GOAL_DOMAIN_LABELS[domain];
    return this.i18n.t(`pages.goals.form.domainOptions.${domain}`, fallback);
  }

  protected quadrantLabel(quadrant: Parameters<typeof dailyQuadrantLabel>[0]): string {
    return dailyQuadrantLabel(quadrant, this.i18n.locale());
  }

  protected frequencyLabel(frequency: PlanFrequency): string {
    const every = Math.max(1, Math.round(frequency?.interval || 1));
    const cadence = frequency?.cadence ?? 'one-time';
    let base: string;
    if (cadence === 'one-time') {
      base = this.i18n.t('pages.breakdown.frequency.oneTime');
    } else if (cadence === 'daily') {
      base =
        every > 1
          ? this.i18n.t('pages.breakdown.frequency.dailyEvery', { count: every })
          : this.i18n.t('pages.breakdown.frequency.daily');
    } else if (cadence === 'weekly') {
      const days = sortWeekdaysLocal(frequency.days ?? []);
      const prefix =
        every > 1
          ? this.i18n.t('pages.breakdown.frequency.everyWeeks', { count: every })
          : this.i18n.t('pages.breakdown.frequency.weekly');
      base = days.length
        ? `${prefix} · ${days.map((day) => this.weekdayShort(day)).join(', ')}`
        : prefix;
    } else {
      base =
        every > 1
          ? this.i18n.t('pages.breakdown.frequency.customEvery', { count: every })
          : this.i18n.t('pages.breakdown.frequency.custom');
      const days = sortWeekdaysLocal(frequency?.days ?? []);
      if (days.length > 0) {
        base += ` · ${days.map((day) => this.weekdayShort(day)).join(', ')}`;
      }
    }
    const note = frequency?.note?.trim();
    return note ? `${base} · ${note}` : base;
  }

  private weekdayShort(day: number): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'short' }).format(
      new Date(2024, 0, 7 + day),
    );
  }

  protected readonly goals = this.goalService.goals;
  protected readonly loading = signal(true);
  protected readonly notice = signal('');

  /** Progressive-disclosure selection for the daily sprint list. */
  protected readonly selectedSprintId = signal<string | null>(null);
  protected readonly selectedSessionId = signal<string | null>(null);
  /** One goal chosen from the picker or the `goalId` link from Goals. */
  protected readonly selectedGoalId = signal<string | null>(null);
  private readonly expandedDailySprintIds = signal<ReadonlySet<string>>(new Set());

  protected readonly trackedIds = computed(() => new Set(this.goals().map((goal) => goal.id)));

  /**
   * Tracked goals plus suggestions the user explicitly extracted on Goals.
   * Opening Breakdown never runs extraction on its own: with no tracked goals
   * and no explicit extraction, the page stays empty and invites the user to
   * create their first goal.
   */
  protected readonly combinedGoals = computed<Goal[]>(() => {
    const merged = new Map<string, Goal>();
    for (const goal of [...this.goals(), ...this.planState.extractedCandidates()]) {
      if (!goal || merged.has(goal.id)) continue;
      merged.set(goal.id, goal);
    }
    return [...merged.values()];
  });

  protected readonly planResult = computed(() =>
    buildBreakdownPlans(this.combinedGoals(), this.scheduleService.plannedFocusBlocks(), {
      today: this.today,
      dayStartMin: this.scheduleService.prefs().dayStart,
      dayEndMin: this.scheduleService.prefs().dayEnd,
      focusMinutes: this.scheduleService.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      locale: this.i18n.locale(),
    }),
  );

  /**
   * Today's macro objectives: open tasks from the Today list plus every open
   * leaf of a tracked goal whose reserved focus block falls on today. Suggested
   * (untracked) goal plans stay previews on the plan cards and do not claim
   * daily slots. Task estimates come from the day planner's reserved pomodoros
   * when there is more than one, otherwise from the priority quadrant's default
   * focus estimate.
   */
  protected readonly dailyObjectives = computed<DailyObjective[]>(() => {
    const today = this.today;
    const focusMinutes = this.scheduleService.focusMinutes();
    const scheduledToday = this.scheduleService.selectedDate() === today;
    const objectives = new Map<string, DailyObjective>();

    for (const task of this.taskService.todayTasks()) {
      if (task.status === 'done') continue;
      const quadrant = deriveDailyQuadrant(
        { quadrant: task.quadrant, priority: task.priority, deadline: task.deadline },
        today,
      );
      const reserved = scheduledToday ? this.scheduleService.pomodorosOf(task.id) : 1;
      const plannedMinutes = reserved > 1 ? reserved * focusMinutes : 0;
      objectives.set(task.id, {
        id: task.id,
        title: task.title,
        estimatedMinutes: plannedMinutes > 0 ? plannedMinutes : defaultDailyTaskEstimate(quadrant),
        quadrant,
        priority: task.priority,
        deadline: task.deadline,
        source: 'task',
        parentId: null,
        dependsOn: [],
      });
    }

    const planResult = this.planResult();
    const tracked = this.trackedIds();
    for (const goalPlan of planResult.plans) {
      if (!tracked.has(goalPlan.goal.id)) continue;
      const priority =
        goalPlan.goal.focusAlignment >= 75
          ? 1
          : goalPlan.goal.focusAlignment >= 55
            ? 2
            : goalPlan.goal.focusAlignment >= 35
              ? 3
              : 4;
      const quadrant = deriveDailyQuadrant({ priority, deadline: goalPlan.goal.endDate }, today);
      for (const leaf of goalPlan.leaves) {
        if (leaf.done || objectives.has(leaf.id)) continue;
        const todaysSessions = leaf.sessions.filter((session) => session.date === today);
        if (todaysSessions.length === 0) continue;
        const estimated = todaysSessions.reduce((sum, session) => sum + sessionMinutes(session), 0);
        objectives.set(leaf.id, {
          id: leaf.id,
          title: leaf.name,
          estimatedMinutes: estimated > 0 ? estimated : DAILY_FOCUS_INCREMENT_MINUTES,
          quadrant,
          priority,
          deadline: goalPlan.goal.endDate,
          source: 'goal',
          parentId: goalPlan.goal.id,
          dependsOn: [...leaf.dependsOn],
        });
      }
    }

    return [...objectives.values()];
  });

  /** Known and completed ids used to verify parent-child dependency links. */
  protected readonly dailyValidationContext = computed<DailyValidationContext>(() => {
    const planResult = this.planResult();
    const known = new Set<string>();
    const completed = new Set<string>();
    for (const item of planResult.allItems) known.add(item.id);
    for (const goalPlan of planResult.plans) {
      for (const leaf of goalPlan.leaves) {
        if (!leaf.done) continue;
        known.add(leaf.id);
        completed.add(leaf.id);
      }
    }
    const objectives = this.dailyObjectives();
    for (const objective of objectives) known.add(objective.id);
    return {
      parentIds: objectives.map((objective) => objective.id),
      knownDependencyIds: [...known],
      completedDependencyIds: [...completed],
    };
  });

  protected readonly daily = computed(() => {
    const records = this.dailyState.records();
    const statusById: Record<string, DailySessionStatus> = {};
    const actualMinutesById: Record<string, number> = {};
    for (const [sessionId, record] of Object.entries(records)) {
      statusById[sessionId] = record.status;
      actualMinutesById[sessionId] = record.actualMinutes;
    }
    const context = this.dailyValidationContext();
    const prefs = this.scheduleService.prefs();
    return buildDailyBreakdown(this.dailyObjectives(), {
      date: this.today,
      dayStartMin: prefs.dayStart,
      dayEndMin: prefs.dayEnd,
      incrementMinutes: DAILY_FOCUS_INCREMENT_MINUTES,
      statusById,
      actualMinutesById,
      parentIds: context.parentIds,
      knownDependencyIds: context.knownDependencyIds,
      completedDependencyIds: context.completedDependencyIds,
      locale: this.i18n.locale(),
    });
  });

  protected readonly rows = computed(() => this.planResult().rows);
  protected readonly visibleRows = computed(() => {
    const selected = this.selectedGoalId();
    const rows = this.rows();
    return selected ? rows.filter((row) => row.plan.goal.id === selected) : rows;
  });

  async ngOnInit(): Promise<void> {
    this.selectedGoalId.set(this.route.snapshot.queryParamMap.get('goalId'));
    await this.db.init();
    await Promise.all([
      this.taskService.loadTasks(),
      this.goalService.loadGoals(),
      this.scheduleService.load(),
      this.planState.load(),
      this.dailyState.load(),
    ]);
    if (
      this.selectedGoalId() &&
      !this.rows().some((row) => row.plan.goal.id === this.selectedGoalId())
    ) {
      this.selectedGoalId.set(null);
    }
    this.loading.set(false);
    this.restoreDailySelection();
  }

  /** Focuses the plans on one goal, and keeps that choice in the address bar. */
  protected onGoalPickerChange(event: Event): void {
    const goalId = (event.target as HTMLSelectElement).value || null;
    this.selectedGoalId.set(goalId);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { goalId },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Reopens the sprint that owns a persisted `[IN_PROGRESS]` session. */
  private restoreDailySelection(): void {
    const active = this.daily().sessions.find((session) => session.status === 'IN_PROGRESS');
    if (!active) return;
    this.selectedSprintId.set(active.parentId);
    this.selectedSessionId.set(active.sessionId);
    this.expandedDailySprintIds.set(new Set([active.parentId]));
  }

  protected isSuggested(goalId: string): boolean {
    return !this.trackedIds().has(goalId);
  }

  protected async trackGoal(goal: Goal): Promise<void> {
    if (this.trackedIds().has(goal.id)) return;
    await this.goalService.createGoal(goal);
    this.notice.set(this.i18n.t('pages.breakdown.notices.tracking', { name: goal.name }));
  }

  /**
   * Toggles a leaf, or every leaf under a milestone. Completing the last leaf
   * completes the parent goal; reopening a leaf on a completed goal preserves
   * the other completed leaves while reopening that goal.
   */
  protected async toggleItem(goal: Goal, item: GoalPlanItem): Promise<void> {
    const plan = this.planResult().planByGoalId.get(goal.id);
    if (!plan) return;
    const leafIds = planLeafIds(item);
    if (leafIds.length === 0) return;
    const targetDone = !item.done;
    const changes: Array<{ id: string; done: boolean }> = [];

    if (!targetDone && goal.completedAt) {
      for (const leaf of plan.leaves) {
        if (!leafIds.includes(leaf.id)) changes.push({ id: leaf.id, done: true });
      }
    }
    for (const id of leafIds) changes.push({ id, done: targetDone });
    await this.planState.applyDoneState(changes);

    if (targetDone) {
      const doneIds = this.planState.doneIds();
      const allDone = plan.leaves.length > 0 && plan.leaves.every((leaf) => doneIds.has(leaf.id));
      if (allDone && !goal.completedAt) await this.goalService.setCompleted(goal.id, true);
      this.notice.set(this.i18n.t('pages.breakdown.notices.markedDone', { count: leafIds.length }));
    } else {
      if (goal.completedAt) await this.goalService.setCompleted(goal.id, false);
      this.notice.set(this.i18n.t('pages.breakdown.notices.reopened', { count: leafIds.length }));
    }
  }

  protected issueSummary(plan: GoalPlan): string {
    const { errors, warnings } = plan.validation;
    if (errors.length > 0) {
      return this.i18n.t('pages.breakdown.issues.conflicts', { count: errors.length });
    }
    if (warnings.length > 0) {
      return this.i18n.t('pages.breakdown.issues.overlapWarnings', { count: warnings.length });
    }
    return this.i18n.t('pages.breakdown.issues.none');
  }

  protected breakdownLabel(method: PlanBreakdownMethod): string {
    const fallback = PLAN_BREAKDOWN_LABELS[method] ?? PLAN_BREAKDOWN_LABELS['milestone-based'];
    return this.i18n.t(`pages.breakdown.breakdownLabels.${method}`, fallback);
  }

  protected sessionSummary(item: GoalPlanItem): string {
    const session = item.sessions[0];
    if (!session) return this.i18n.t('pages.breakdown.plan.noFreeSlot');
    return `${session.date} · ${formatBlockRange(session)}`;
  }

  protected childActionLabel(done: boolean): string {
    return this.i18n.t(
      done
        ? 'pages.breakdown.plan.childActions.reopenTask'
        : 'pages.breakdown.plan.childActions.markDone',
    );
  }

  protected childActionAria(name: string, done: boolean): string {
    return this.i18n.t(
      done
        ? 'pages.breakdown.plan.childActions.reopenTaskAria'
        : 'pages.breakdown.plan.childActions.markDoneAria',
      { name },
    );
  }

  // ── Daily task breakdown ──────────────────────────────────────────────────

  protected isDailySprintOpen(sprint: DailySprint): boolean {
    return shouldExpandDailySprint(sprint, this.selectedSprintId(), this.expandedDailySprintIds());
  }

  protected onDailySprintSummaryClick(sprint: DailySprint, _event: MouseEvent): void {
    if (sprint.completed) {
      // Completed blocks stay collapsed on selection; the native summary toggle
      // still lets the user explicitly open one to inspect or reopen finished steps.
      if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
      this.selectedSessionId.set(null);
      return;
    }
    this.selectedSprintId.set(sprint.parentId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
  }

  protected onDailySprintToggle(sprint: DailySprint, event: Event): void {
    const details = event.target as HTMLDetailsElement;
    if (sprint.completed) {
      this.expandedDailySprintIds.update((ids) => {
        const next = new Set(ids);
        if (details.open) next.add(sprint.parentId);
        else next.delete(sprint.parentId);
        return next;
      });
      if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
      return;
    }
    if (details.open) {
      this.selectedSprintId.set(sprint.parentId);
      this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
      return;
    }
    this.expandedDailySprintIds.update((ids) => {
      const next = new Set(ids);
      next.delete(sprint.parentId);
      return next;
    });
    if (this.selectedSprintId() === sprint.parentId) this.selectedSprintId.set(null);
  }

  private collapseDailySprint(parentId: string): void {
    this.expandedDailySprintIds.update((ids) => {
      const next = new Set(ids);
      next.delete(parentId);
      return next;
    });
    if (this.selectedSprintId() === parentId) this.selectedSprintId.set(null);
    this.selectedSessionId.set(null);
  }

  protected async startDailySession(sprint: DailySprint, step: DailyFocusSession): Promise<void> {
    const activation = validateSessionActivation(
      this.daily().sessions,
      step.sessionId,
      this.dailyValidationContext(),
      this.i18n.locale(),
    );
    if (!activation.allowed) {
      const first = activation.issues[0];
      this.notice.set(
        this.i18n
          .t('pages.breakdown.notices.cannotStart', {
            title: step.title,
            reason: first?.message ?? this.i18n.t('pages.breakdown.notices.dependencyFailed'),
            suggestion: first?.suggestion ?? '',
          })
          .trim(),
      );
      this.selectedSprintId.set(sprint.parentId);
      this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
      return;
    }
    await this.dailyState.setStatus(step.sessionId, 'IN_PROGRESS');
    this.selectedSprintId.set(sprint.parentId);
    this.selectedSessionId.set(step.sessionId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
    this.notice.set(this.i18n.t('pages.breakdown.notices.started', { title: step.title }));
  }

  protected async completeDailySession(
    sprint: DailySprint,
    step: DailyFocusSession,
  ): Promise<void> {
    if (step.status !== 'IN_PROGRESS') {
      const activation = validateSessionActivation(
        this.daily().sessions,
        step.sessionId,
        this.dailyValidationContext(),
        this.i18n.locale(),
      );
      if (!activation.allowed) {
        const first = activation.issues[0];
        this.notice.set(
          this.i18n
            .t('pages.breakdown.notices.cannotComplete', {
              title: step.title,
              reason: first?.message ?? this.i18n.t('pages.breakdown.notices.dependencyFailed'),
              suggestion: first?.suggestion ?? '',
            })
            .trim(),
        );
        this.selectedSprintId.set(sprint.parentId);
        this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
        return;
      }
    }
    const actual = step.actualMinutes > 0 ? step.actualMinutes : step.estimatedMinutes;
    await this.dailyState.setStatus(step.sessionId, 'COMPLETED', {
      actualMinutes: actual,
      fallbackActualMinutes: step.estimatedMinutes,
    });
    const updated = this.daily().sprints.find((entry) => entry.parentId === sprint.parentId);
    if (updated?.completed) {
      // Completed blocks collapse automatically.
      this.collapseDailySprint(sprint.parentId);
    } else {
      this.selectedSprintId.set(sprint.parentId);
      this.selectedSessionId.set(step.sessionId);
    }
    this.notice.set(
      this.i18n.t('pages.breakdown.notices.completed', { title: step.title, actual }),
    );
  }

  protected async reopenDailySession(sprint: DailySprint, step: DailyFocusSession): Promise<void> {
    await this.dailyState.resetSession(step.sessionId);
    this.selectedSprintId.set(sprint.parentId);
    this.selectedSessionId.set(step.sessionId);
    this.expandedDailySprintIds.update((ids) => new Set(ids).add(sprint.parentId));
    this.notice.set(this.i18n.t('pages.breakdown.notices.reopenedStep', { title: step.title }));
  }

  protected async updateDailyActual(step: DailyFocusSession, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const parsed = Number(input.value);
    const minutes = Number.isFinite(parsed)
      ? Math.max(0, Math.min(24 * 60, Math.round(parsed)))
      : step.actualMinutes;
    input.value = String(minutes);
    await this.dailyState.setActualMinutes(step.sessionId, minutes);
    this.notice.set(this.i18n.t('pages.breakdown.notices.logged', { minutes, title: step.title }));
  }

  protected dailyRangeLabel(sprint: DailySprint): string {
    if (sprint.startMin === null || sprint.endMin === null) {
      return this.i18n.t('pages.breakdown.unscheduled');
    }
    return `${formatDailyClock(sprint.startMin)} → ${formatDailyClock(sprint.endMin)}`;
  }

  protected dailyIssueSummary(): string {
    const { errors, warnings } = this.daily().validation;
    if (errors.length > 0) {
      return this.i18n.t('pages.breakdown.issues.blocking', { count: errors.length });
    }
    return this.i18n.t('pages.breakdown.issues.warnings', { count: warnings.length });
  }

  protected formatMinutes(minutes: number): string {
    const total = Math.max(0, Math.round(minutes || 0));
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    if (hours > 0 && rest > 0) return `${hours}h ${rest}m`;
    if (hours > 0) return `${hours}h`;
    return `${rest}m`;
  }
}

/** Monday-first weekday order for frequency display. */
function sortWeekdaysLocal(days: number[]): number[] {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].toSorted(
    (a, b) => order.indexOf(a) - order.indexOf(b),
  );
}
