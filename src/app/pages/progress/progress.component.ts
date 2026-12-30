import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { DailyBreakdownService } from '../../core/services/daily-breakdown.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { ProgressService } from '../../core/services/progress.service';
import { ProgressReminderService } from '../../core/services/progress-reminder.service';
import { I18nService } from '../../core/services/i18n.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { PomodoroSession } from '../../core/models/session.model';
import {
  CheckInCadence,
  DISRUPTION_KINDS,
  DisruptionKind,
  EnergyPeak,
  FeedbackKind,
  FeedbackTarget,
  PlanningIntensity,
  PROGRESS_BREAK_OPTIONS,
  PROGRESS_FOCUS_OPTIONS,
  PROGRESS_LEAD_OPTIONS,
  PROGRESS_STATUS_LEGEND,
  ProgressFeedback,
  ProgressPreferences,
  ProgressTrigger,
  RescheduleProposal,
  TIP_CATEGORIES,
  TipCategory,
  WorkEnvironment,
} from '../../core/models/progress.model';
import { isValidDayKey, localDateKey } from '../../core/utils/goal.util';
import { buildBreakdownPlans } from '../../core/utils/goal-plan.util';
import {
  buildProgressDashboard,
  formatProgressDuration,
  formatSignedDays,
} from '../../core/utils/progress.util';
import {
  buildAdaptedGoal,
  buildAppliedRescheduleRecord,
  buildRescheduleProposals,
  buildTaskDeadlineShifts,
  formatDayShort,
} from '../../core/utils/reschedule.util';
import {
  buildCheckInFeed,
  buildFeedbackRefinements,
  buildProactiveTriggers,
  buildTailoredRoutine,
  buildTailoredSuggestions,
  describeTriggerKind,
  inQuietHours,
  isTriggerDue,
  selectProductivityTips,
} from '../../core/utils/progress-coach.util';
import '../../core/i18n/packs/progress';

/**
 * Progress & adaptive rescheduling.
 *
 * The unified macro and micro dashboard: overall deep-work totals, completion
 * rates, planned-versus-actual velocity, forward projections, charts, and a
 * dedicated analytics and forecast view for every goal, milestone, task and
 * subtask. Around that sit disruption-aware adaptive rescheduling, proactive
 * check-ins and smart notification triggers, evidence-based productivity tips,
 * and a tailoring loop that turns preferences and captured feedback into
 * concrete routine adjustments.
 *
 * Everything is computed offline and deterministically from the records the
 * app already keeps; only preferences, disruptions, feedback, applied
 * reschedules and the check-in log are persisted (`progress_state`).
 */
@Component({
  selector: 'app-progress',
  imports: [PageHeaderComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './progress.component.html',
  styleUrl: './progress.component.css',
})
export class ProgressComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskService = inject(TaskService);
  private readonly goalService = inject(GoalService);
  private readonly planState = inject(GoalPlanService);
  private readonly dailyState = inject(DailyBreakdownService);
  private readonly schedule = inject(ScheduleService);
  protected readonly progress = inject(ProgressService);
  protected readonly reminder = inject(ProgressReminderService);
  protected readonly i18n = inject(I18nService);

  protected readonly today = localDateKey();
  protected readonly loading = signal(true);
  protected readonly notice = signal('');
  private readonly sessions = signal<PomodoroSession[]>([]);
  private readonly now = signal(new Date());

  protected readonly goals = this.goalService.goals;
  protected readonly tasks = this.taskService.tasks;
  protected readonly preferences = this.progress.preferences;
  protected readonly disruptions = this.progress.disruptions;
  protected readonly feedback = this.progress.feedback;
  protected readonly appliedReschedules = this.progress.appliedReschedules;
  private readonly sentTriggerKeys = this.progress.sentTriggerKeys;
  protected readonly checkInLog = this.progress.checkInLog;

  protected readonly statusLegend = PROGRESS_STATUS_LEGEND;
  protected readonly disruptionKinds = DISRUPTION_KINDS;
  protected readonly tipCategories = TIP_CATEGORIES;
  protected readonly focusOptions = PROGRESS_FOCUS_OPTIONS;
  protected readonly breakOptions = PROGRESS_BREAK_OPTIONS;
  protected readonly leadOptions = PROGRESS_LEAD_OPTIONS;
  protected readonly energyOptions: readonly EnergyPeak[] = ['morning', 'afternoon', 'evening'];
  protected readonly intensityOptions: readonly PlanningIntensity[] = [
    'gentle',
    'balanced',
    'ambitious',
  ];
  protected readonly cadenceOptions: readonly CheckInCadence[] = ['daily', 'weekly', 'milestones'];
  protected readonly environmentOptions: readonly WorkEnvironment[] = [
    'quiet-room',
    'home-office',
    'shared-office',
    'cafe',
    'other',
  ];
  protected readonly feedbackKinds: readonly FeedbackKind[] = [
    'worked-well',
    'adjust',
    'blocker',
    'note',
  ];
  protected readonly feedbackTargets: readonly FeedbackTarget[] = [
    'schedule',
    'energy',
    'environment',
    'notifications',
    'breakdown',
    'routine',
  ];
  protected readonly ratings = [1, 2, 3, 4, 5] as const;

  // Disruption form state.
  protected readonly disruptionKind = signal<DisruptionKind>('sickness');
  private readonly disruptionLabel = signal('');
  private readonly disruptionStart = signal(this.today);
  private readonly disruptionEnd = signal(this.today);
  protected readonly disruptionCapacity = signal(0);
  private readonly disruptionNotes = signal('');

  // Feedback form state.
  protected readonly feedbackKind = signal<FeedbackKind>('adjust');
  protected readonly feedbackTarget = signal<FeedbackTarget>('schedule');
  protected readonly feedbackRating = signal(4);
  protected readonly feedbackMessage = signal('');

  protected formatDuration(minutes: number): string {
    return formatProgressDuration(minutes, this.i18n.locale());
  }

  protected formatDays(days: number | null): string {
    return formatSignedDays(days, this.i18n.locale());
  }

  protected formatDay(key: string): string {
    return formatDayShort(key, this.i18n.locale());
  }
  protected readonly triggerKindLabel = (kind: ProgressTrigger['kind']) =>
    describeTriggerKind(kind, this.i18n.locale());

  protected readonly planResult = computed(() =>
    buildBreakdownPlans(this.goals(), this.schedule.plannedFocusBlocks(), {
      today: this.today,
      dayStartMin: this.schedule.prefs().dayStart,
      dayEndMin: this.schedule.prefs().dayEnd,
      focusMinutes: this.schedule.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      locale: this.i18n.locale(),
    }),
  );

  private readonly taskEstimates = computed<Record<string, number>>(() => {
    const focusMinutes = this.schedule.focusMinutes();
    const selectedToday = this.schedule.selectedDate() === this.today;
    const estimates: Record<string, number> = {};
    for (const task of this.tasks()) {
      const reserved = selectedToday ? this.schedule.pomodorosOf(task.id) : 1;
      const planned = reserved > 1 ? reserved * focusMinutes : 0;
      if (planned > 0) estimates[task.id] = planned;
    }
    return estimates;
  });

  protected readonly dashboard = computed(() =>
    buildProgressDashboard({
      today: this.today,
      goals: this.goals(),
      plan: this.planResult(),
      tasks: this.tasks(),
      sessions: this.sessions(),
      dailyRecords: this.dailyState.records(),
      disruptions: this.disruptions(),
      taskEstimates: this.taskEstimates(),
      appliedReschedules: this.appliedReschedules(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly macro = computed(() => this.dashboard().macro);
  protected readonly charts = computed(() => this.dashboard().charts);
  protected readonly bottlenecks = computed(() => this.dashboard().bottlenecks);

  protected readonly rescheduleProposals = computed<RescheduleProposal[]>(() =>
    buildRescheduleProposals({
      today: this.today,
      goals: this.goals(),
      plan: this.planResult(),
      disruptions: this.disruptions(),
      existingBlocks: this.schedule.plannedFocusBlocks(),
      dayStartMin: this.schedule.prefs().dayStart,
      dayEndMin: this.schedule.prefs().dayEnd,
      focusMinutes: this.schedule.focusMinutes(),
      snapMinutes: 5,
      doneIds: this.planState.doneIds(),
      appliedReschedules: this.appliedReschedules(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly taskDeadlineShifts = computed(() =>
    buildTaskDeadlineShifts(
      this.tasks(),
      this.disruptions(),
      this.today,
      this.appliedReschedules(),
      this.i18n.locale(),
    ),
  );

  private readonly coachInput = computed(() => ({
    today: this.today,
    now: this.now(),
    dashboard: this.dashboard(),
    plan: this.planResult(),
    goals: this.goals(),
    tasks: this.tasks(),
    disruptions: this.disruptions(),
    preferences: this.preferences(),
    feedback: this.feedback(),
    sentTriggerKeys: this.sentTriggerKeys(),
    appliedReschedules: this.appliedReschedules(),
    locale: this.i18n.locale(),
  }));

  protected readonly suggestions = computed(() => buildTailoredSuggestions(this.coachInput()));
  protected readonly routine = computed(() =>
    buildTailoredRoutine(this.preferences(), this.dashboard(), this.i18n.locale()),
  );
  protected readonly tips = computed(() =>
    selectProductivityTips(this.dashboard(), this.preferences(), this.i18n.locale()),
  );
  protected readonly checkIns = computed(() => buildCheckInFeed(this.coachInput()));
  protected readonly refinements = computed(() =>
    buildFeedbackRefinements(this.feedback(), this.preferences(), this.i18n.locale()),
  );

  private readonly triggers = computed(() => buildProactiveTriggers(this.coachInput()));

  protected readonly upcomingTriggers = computed(() => {
    const sent = this.sentTriggerKeys();
    return this.triggers().filter((trigger) => !sent.has(trigger.key));
  });

  protected readonly dueTriggers = computed(() => {
    const prefs = this.preferences();
    const now = this.now();
    return this.upcomingTriggers().filter((trigger) => isTriggerDue(trigger, prefs, now));
  });

  protected readonly quietNow = computed(() => inQuietHours(this.preferences(), this.now()));

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await Promise.all([
      this.taskService.loadTasks(),
      this.goalService.loadGoals(),
      this.schedule.load(),
      this.planState.load(),
      this.dailyState.load(),
      this.progress.load(),
    ]);
    const sessions = await this.db.getAllSessions();
    this.sessions.set(sessions);
    this.now.set(new Date());
    this.loading.set(false);
  }

  protected jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  // ── Display helpers ────────────────────────────────────────────────────

  protected bucketPercent(
    value: number,
    buckets: ReadonlyArray<{ cumulativeMinutes: number }>,
  ): number {
    const max = Math.max(1, ...buckets.map((bucket) => bucket.cumulativeMinutes));
    if (value <= 0) return 2;
    return Math.max(4, Math.round((value / max) * 100));
  }

  protected miniPercent(
    value: number,
    periods: ReadonlyArray<{ plannedUnits: number; completedUnits: number }>,
  ): number {
    const max = Math.max(
      1,
      ...periods.flatMap((period) => [period.plannedUnits, period.completedUnits]),
    );
    if (value <= 0) return 0;
    return Math.max(4, Math.round((value / max) * 100));
  }

  protected statusLabel(key: string): string {
    return this.i18n.t(`pages.progress.legend.${key}.label`);
  }

  protected statusDescription(key: string): string {
    return this.i18n.t(`pages.progress.legend.${key}.description`);
  }

  protected categoryLabel(category: TipCategory): string {
    const fallback = TIP_CATEGORIES.find((entry) => entry.key === category)?.label ?? category;
    return this.i18n.t(`pages.progress.coach.categories.${category}`, fallback);
  }

  protected disruptionKindLabel(kind: DisruptionKind): string {
    const fallback = DISRUPTION_KINDS.find((entry) => entry.kind === kind)?.label ?? kind;
    return this.i18n.t(`pages.progress.reschedule.kinds.${kind}`, fallback);
  }

  protected feedbackKindLabel(kind: FeedbackKind): string {
    return this.i18n.t(`pages.progress.feedback.kinds.${kind}`, kind);
  }

  protected feedbackTargetLabel(target: FeedbackTarget): string {
    return this.i18n.t(`pages.progress.feedback.targets.${target}`, target);
  }

  protected itemKindLabel(kind: string): string {
    switch (kind) {
      case 'milestone':
        return this.i18n.t('pages.progress.micro.kind.milestone');
      case 'subtask':
        return this.i18n.t('pages.progress.micro.kind.subtask');
      case 'action-block':
        return this.i18n.t('pages.progress.micro.kind.actionBlock');
      case 'task':
        return this.i18n.t('pages.progress.micro.kind.task');
      default:
        return this.i18n.t('pages.progress.micro.kind.goal');
    }
  }

  protected changeKindLabel(kind: string): string {
    return this.i18n.t(`pages.progress.reschedule.changeKind.${kind}`, kind);
  }

  protected formatVarianceDays(days: number | null): string {
    if (days === null || !Number.isFinite(days)) {
      return this.i18n.t('pages.progress.helpers.varianceNoTarget');
    }
    if (days === 0) return this.i18n.t('pages.progress.helpers.varianceOnTarget');
    return days > 0
      ? this.i18n.t('pages.progress.helpers.varianceLate', { days })
      : this.i18n.t('pages.progress.helpers.varianceEarly', { days: Math.abs(days) });
  }

  protected patchSummary(patch: Partial<ProgressPreferences>): string {
    const parts: string[] = [];
    const onOff = (value: boolean) =>
      this.i18n.t(value ? 'pages.progress.helpers.on' : 'pages.progress.helpers.off');
    if (patch.focusBlockMinutes !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchFocus', { minutes: patch.focusBlockMinutes }),
      );
    }
    if (patch.breakEveryMinutes !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchBreak', { minutes: patch.breakEveryMinutes }),
      );
    }
    if (patch.energyPeak) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchEnergy', {
          energy: this.i18n.t(`pages.progress.preferences.energy.${patch.energyPeak}`),
        }),
      );
    }
    if (patch.planningIntensity) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchIntensity', {
          intensity: this.i18n.t(`pages.progress.preferences.intensity.${patch.planningIntensity}`),
        }),
      );
    }
    if (patch.preferredStartTime) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchStart', { time: patch.preferredStartTime }),
      );
    }
    if (patch.checkInTime) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchCheckInTime', { time: patch.checkInTime }),
      );
    }
    if (patch.checkInCadence) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchCadence', {
          cadence: this.i18n.t(`pages.progress.preferences.cadence.${patch.checkInCadence}`),
        }),
      );
    }
    if (patch.reminderLeadDays !== undefined) {
      parts.push(this.i18n.t('pages.progress.helpers.patchLead', { days: patch.reminderLeadDays }));
    }
    if (patch.notifySessionStart !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchSession', {
          state: onOff(patch.notifySessionStart),
        }),
      );
    }
    if (patch.notifyMilestoneCheckIn !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchMilestone', {
          state: onOff(patch.notifyMilestoneCheckIn),
        }),
      );
    }
    if (patch.notifyDeadlineRisk !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchDeadline', {
          state: onOff(patch.notifyDeadlineRisk),
        }),
      );
    }
    if (patch.batchShallowWork !== undefined) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchBatch', { state: onOff(patch.batchShallowWork) }),
      );
    }
    if (patch.tipCategories) {
      parts.push(
        this.i18n.t('pages.progress.helpers.patchTips', {
          list: patch.tipCategories.map((category) => this.categoryLabel(category)).join(', '),
        }),
      );
    }
    if (patch.workflowNotes !== undefined) {
      parts.push(this.i18n.t('pages.progress.helpers.patchWorkflow'));
    }
    return parts.join(' · ') || this.i18n.t('pages.progress.helpers.noPreferenceChange');
  }

  protected refinementFor(feedbackId: string) {
    return this.refinements().find((entry) => entry.feedbackId === feedbackId) ?? null;
  }

  protected isDue(trigger: ProgressTrigger): boolean {
    return isTriggerDue(trigger, this.preferences(), this.now());
  }

  // ── Event helpers ──────────────────────────────────────────────────────

  private valueOf(event: Event): string {
    const target = event.target as
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
    return target?.value ?? '';
  }

  private checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement | null)?.checked ?? false;
  }

  protected onDisruptionKindInput(event: Event): void {
    const kind = this.valueOf(event) as DisruptionKind;
    this.disruptionKind.set(kind);
    const option = DISRUPTION_KINDS.find((entry) => entry.kind === kind);
    if (option) this.disruptionCapacity.set(option.defaultCapacityPercent);
  }

  protected onDisruptionLabelInput(event: Event): void {
    this.disruptionLabel.set(this.valueOf(event));
  }

  protected onDisruptionStartInput(event: Event): void {
    this.disruptionStart.set(this.valueOf(event));
  }

  protected onDisruptionEndInput(event: Event): void {
    this.disruptionEnd.set(this.valueOf(event));
  }

  protected onDisruptionCapacityInput(event: Event): void {
    const value = Number(this.valueOf(event));
    this.disruptionCapacity.set(Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0);
  }

  protected onDisruptionNotesInput(event: Event): void {
    this.disruptionNotes.set(this.valueOf(event));
  }

  protected async submitDisruption(event: Event): Promise<void> {
    event.preventDefault();
    const start = this.disruptionStart();
    const end = this.disruptionEnd();
    if (!isValidDayKey(start) || !isValidDayKey(end)) {
      this.notice.set(this.i18n.t('pages.progress.notices.invalidDates'));
      return;
    }
    const record = await this.progress.addDisruption({
      kind: this.disruptionKind(),
      label: this.disruptionLabel(),
      startDate: start,
      endDate: end,
      capacityPercent: this.disruptionCapacity(),
      notes: this.disruptionNotes(),
    });
    if (!record) {
      this.notice.set(this.i18n.t('pages.progress.notices.saveFailed'));
      return;
    }
    this.disruptionLabel.set('');
    this.disruptionNotes.set('');
    this.now.set(new Date());
    this.notice.set(
      this.i18n.t('pages.progress.notices.logged', {
        label: record.label,
        start: formatDayShort(record.startDate),
        end: formatDayShort(record.endDate),
      }),
    );
  }

  protected async removeDisruption(id: string): Promise<void> {
    await this.progress.removeDisruption(id);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.removed'));
  }

  protected async applyProposal(proposal: RescheduleProposal): Promise<void> {
    const goal = this.goals().find((entry) => entry.id === proposal.goalId);
    if (!goal) {
      this.notice.set(this.i18n.t('pages.progress.notices.goalMissing'));
      return;
    }
    await this.goalService.updateGoal(buildAdaptedGoal(goal, proposal));
    const appliedAt = new Date().toISOString();
    const record = buildAppliedRescheduleRecord(
      [proposal],
      [],
      appliedAt,
      undefined,
      this.i18n.locale(),
    );
    await this.progress.recordAppliedReschedule({ ...record, appliedAt });
    this.now.set(new Date());
    this.notice.set(
      this.i18n.t('pages.progress.notices.adapted', {
        name: proposal.goalName,
        date: proposal.newEndDate,
        count: proposal.changes.length,
      }),
    );
  }

  protected async applyTaskDeadlineShifts(): Promise<void> {
    const shifts = this.taskDeadlineShifts();
    if (shifts.length === 0) return;
    for (const shift of shifts) {
      const task = this.tasks().find((entry) => entry.id === shift.taskId);
      if (!task) continue;
      await this.taskService.updateTask({ ...task, deadline: shift.newDeadline });
    }
    const record = buildAppliedRescheduleRecord(
      [],
      shifts,
      new Date().toISOString(),
      undefined,
      this.i18n.locale(),
    );
    await this.progress.recordAppliedReschedule(record);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.shiftsApplied', { count: shifts.length }));
  }

  protected async applyAllReschedules(): Promise<void> {
    const proposals = [...this.rescheduleProposals()];
    const shifts = [...this.taskDeadlineShifts()];
    if (proposals.length === 0 && shifts.length === 0) return;
    for (const proposal of proposals) {
      const goal = this.goals().find((entry) => entry.id === proposal.goalId);
      if (goal) await this.goalService.updateGoal(buildAdaptedGoal(goal, proposal));
    }
    for (const shift of shifts) {
      const task = this.tasks().find((entry) => entry.id === shift.taskId);
      if (task) await this.taskService.updateTask({ ...task, deadline: shift.newDeadline });
    }
    const record = buildAppliedRescheduleRecord(
      proposals,
      shifts,
      new Date().toISOString(),
      undefined,
      this.i18n.locale(),
    );
    await this.progress.recordAppliedReschedule(record);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.allApplied', { summary: record.summary }));
  }

  protected async applyPatch(patch: Partial<ProgressPreferences>, label: string): Promise<void> {
    if (Object.keys(patch).length === 0) {
      this.notice.set(this.i18n.t('pages.progress.notices.noPatchChange', { label }));
      return;
    }
    await this.progress.updatePreferences(patch);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.patchApplied', { label }));
  }

  protected async onPrefNumber(
    key: 'focusBlockMinutes' | 'breakEveryMinutes' | 'reminderLeadDays',
    event: Event,
  ): Promise<void> {
    const value = Number(this.valueOf(event));
    if (!Number.isFinite(value)) return;
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.prefsSaved'));
  }

  protected async onPrefText(
    key:
      'preferredStartTime' | 'checkInTime' | 'quietHoursStart' | 'quietHoursEnd' | 'workflowNotes',
    event: Event,
  ): Promise<void> {
    const value = this.valueOf(event);
    if (key !== 'workflowNotes' && !/^\d{2}:\d{2}$/.test(value)) return;
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set(
      key === 'workflowNotes'
        ? this.i18n.t('pages.progress.notices.workflowSaved')
        : this.i18n.t('pages.progress.notices.prefsSaved'),
    );
  }

  protected async onPrefSelect(
    key: 'energyPeak' | 'planningIntensity' | 'workEnvironment' | 'checkInCadence',
    event: Event,
  ): Promise<void> {
    const value = this.valueOf(event);
    await this.progress.updatePreferences({ [key]: value } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.prefsSaved'));
  }

  protected async onPrefToggle(
    key:
      'batchShallowWork' | 'notifySessionStart' | 'notifyMilestoneCheckIn' | 'notifyDeadlineRisk',
    event: Event,
  ): Promise<void> {
    await this.progress.updatePreferences({
      [key]: this.checkedOf(event),
    } as Partial<ProgressPreferences>);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.prefsSaved'));
  }

  protected async onTipToggle(category: TipCategory, event: Event): Promise<void> {
    const checked = this.checkedOf(event);
    const current = new Set(this.preferences().tipCategories);
    if (checked) current.add(category);
    else current.delete(category);
    if (current.size === 0) {
      const input = event.target as HTMLInputElement | null;
      if (input) input.checked = true;
      this.notice.set(this.i18n.t('pages.progress.notices.keepTip'));
      return;
    }
    const ordered = TIP_CATEGORIES.map((entry) => entry.key).filter((key) => current.has(key));
    await this.progress.updatePreferences({ tipCategories: ordered });
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.tipsSaved'));
  }

  protected onFeedbackKindInput(event: Event): void {
    this.feedbackKind.set(this.valueOf(event) as FeedbackKind);
  }

  protected onFeedbackTargetInput(event: Event): void {
    this.feedbackTarget.set(this.valueOf(event) as FeedbackTarget);
  }

  protected onFeedbackRatingInput(event: Event): void {
    const value = Number(this.valueOf(event));
    this.feedbackRating.set(Number.isFinite(value) ? Math.max(1, Math.min(5, value)) : 3);
  }

  protected onFeedbackMessageInput(event: Event): void {
    this.feedbackMessage.set(this.valueOf(event));
  }

  protected async submitFeedback(event: Event): Promise<void> {
    event.preventDefault();
    const message = this.feedbackMessage().trim();
    if (!message) {
      this.notice.set(this.i18n.t('pages.progress.notices.feedbackEmpty'));
      return;
    }
    const record: ProgressFeedback | null = await this.progress.addFeedback({
      kind: this.feedbackKind(),
      target: this.feedbackTarget(),
      rating: this.feedbackRating(),
      message,
    });
    if (!record) {
      this.notice.set(this.i18n.t('pages.progress.notices.feedbackFailed'));
      return;
    }
    this.feedbackMessage.set('');
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.feedbackCaptured'));
  }

  protected async removeFeedback(id: string): Promise<void> {
    await this.progress.removeFeedback(id);
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.feedbackRemoved'));
  }

  protected async runCheckIn(): Promise<void> {
    const now = new Date();
    this.now.set(now);
    const fired = await this.reminder.tick(now);
    if (fired.length > 0) {
      this.notice.set(
        this.i18n.t('pages.progress.notices.checkInsFired', {
          count: fired.length,
          titles: fired.map((entry) => entry.title).join('; '),
        }),
      );
    } else {
      this.notice.set(
        this.quietNow()
          ? this.i18n.t('pages.progress.notices.quietHeld')
          : this.i18n.t('pages.progress.notices.noneDue'),
      );
    }
  }

  protected async clearHistory(): Promise<void> {
    await this.progress.clearTriggerHistory();
    this.now.set(new Date());
    this.notice.set(this.i18n.t('pages.progress.notices.historyCleared'));
  }
}
