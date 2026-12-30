import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { I18nService } from '../../core/services/i18n.service';
import { PomodoroSession } from '../../core/models/session.model';
import {
  GOAL_NAME_MAX_LENGTH,
  Goal,
  GoalBreakdownMethod,
  GoalCadence,
  GoalDomain,
  GoalFrequency,
  GoalMilestone,
  normalizeGoalName,
} from '../../core/models/goal.model';
import { journalText } from '../../core/utils/journal-content.util';
import {
  FocusBlockLike,
  GOAL_BREAKDOWN_LABELS,
  GOAL_BREAKDOWN_OPTIONS,
  GOAL_CADENCE_OPTIONS,
  GOAL_DOMAIN_LABELS,
  GOAL_STATUS_LEGEND,
  GoalCardView,
  addDaysToKey,
  buildGoalViews,
  clamp,
  descendantIds,
  estimateGoalAlignment,
  isValidDayKey,
  localDateKey,
  milestoneTargetDate,
  orderGoalTree,
  shortGoalId,
  sortWeekdays,
} from '../../core/utils/goal.util';
import {
  ExtractionSession,
  extractGoals,
  parsePastedLog,
} from '../../core/utils/goal-extraction.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import '../../core/i18n/packs/goals';

interface GoalFormState {
  name: string;
  domain: GoalDomain;
  why: string;
  startDate: string;
  endDate: string;
  cadence: GoalCadence;
  interval: number;
  days: number[];
  customNote: string;
  breakdownMethod: GoalBreakdownMethod;
  stepsText: string;
  parentId: string | null;
  linkedTaskIds: string[];
}

interface JournalRow {
  date: string;
  content: string;
}

interface HabitRow {
  name: string;
}

/**
 * Goals — goal extraction and structured focus tracking.
 *
 * The page is deliberately two surfaces in one place: an extraction workbench
 * that turns the records DeepWork already has (plus any pasted activity log)
 * into structured goal candidates, and a tracked-goal list whose cards use
 * progressive disclosure — summary first, sub-tasks and timeline validation
 * underneath — so a long list stays readable.
 *
 * Every status chip is computed live from the goal's dates, milestones,
 * hierarchy and the focus blocks already planned on the Calendar. Nothing here
 * calls a model or a network: extraction is deterministic arithmetic over the
 * user's own records, on their own machine.
 */
@Component({
  selector: 'app-goals',
  imports: [PageHeaderComponent, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './goals.component.html',
  styleUrl: './goals.component.css',
})
export class GoalsComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly route = inject(ActivatedRoute);
  protected readonly taskService = inject(TaskService);
  private readonly scheduleService = inject(ScheduleService);
  private readonly goalService = inject(GoalService);
  private readonly goalPlanService = inject(GoalPlanService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly i18n = inject(I18nService);

  /** Re-run an existing extraction when the active language changes. */
  private readonly localeSync = effect(() => {
    const locale = this.i18n.locale();
    untracked(() => {
      if (locale && this.extraction()) this.runExtraction(false);
    });
  });

  /** Local day key at page load; the page's deterministic "today". */
  protected readonly today = localDateKey();

  protected readonly maxNameLength = GOAL_NAME_MAX_LENGTH;
  protected readonly statusLegend = GOAL_STATUS_LEGEND;
  protected readonly domainLabels = GOAL_DOMAIN_LABELS;
  protected readonly breakdownLabels = GOAL_BREAKDOWN_LABELS;
  protected readonly breakdownOptions = GOAL_BREAKDOWN_OPTIONS;
  protected readonly cadenceOptions = GOAL_CADENCE_OPTIONS;
  protected readonly domainOptions: ReadonlyArray<GoalDomain> = ['professional', 'personal'];
  protected readonly weekdayOptions = [1, 2, 3, 4, 5, 6, 0];
  protected readonly shortId = shortGoalId;

  protected statusLabel(key: string): string {
    return this.i18n.t(`pages.goals.legend.${key}.label`);
  }

  protected statusDescription(key: string): string {
    return this.i18n.t(`pages.goals.legend.${key}.description`);
  }

  protected domainLabel(domain: GoalDomain): string {
    return this.i18n.t(`pages.goals.form.domainOptions.${domain}`, GOAL_DOMAIN_LABELS[domain]);
  }

  protected breakdownLabel(method: GoalBreakdownMethod): string {
    return this.i18n.t(`pages.goals.form.breakdownLabels.${method}`, GOAL_BREAKDOWN_LABELS[method]);
  }

  protected breakdownHint(method: GoalBreakdownMethod): string {
    const fallback = GOAL_BREAKDOWN_OPTIONS.find((option) => option.value === method)?.hint ?? '';
    return this.i18n.t(`pages.goals.form.breakdownHints.${method}`, fallback);
  }

  protected cadenceLabel(cadence: GoalCadence): string {
    return this.i18n.t(`pages.goals.form.frequencyOptions.${cadence}`);
  }

  protected weekdayShort(day: number): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'short' }).format(
      new Date(2024, 0, 7 + day),
    );
  }

  protected weekdayLong(day: number): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'long' }).format(
      new Date(2024, 0, 7 + day),
    );
  }

  protected frequencyLabel(frequency: GoalFrequency): string {
    const every = Math.max(1, Math.round(frequency?.interval || 1));
    const cadence = frequency?.cadence ?? 'custom';
    let base: string;
    if (cadence === 'daily') {
      base =
        every > 1
          ? this.i18n.t('pages.goals.form.frequencyOptions.daily') +
            ' · ' +
            this.i18n.t('pages.goals.form.intervalSuffix.days') +
            ' ' +
            every
          : this.i18n.t('pages.goals.form.frequencyOptions.daily');
    } else if (cadence === 'weekly') {
      const days = sortWeekdays(frequency.days ?? []);
      const prefix =
        every > 1
          ? `${this.i18n.t('pages.goals.form.repeatEvery')} ${every} ${this.i18n.t('pages.goals.form.intervalSuffix.weeks')}`
          : this.i18n.t('pages.goals.form.frequencyOptions.weekly');
      base = days.length
        ? `${prefix} · ${days.map((day) => this.weekdayShort(day)).join(', ')}`
        : prefix;
    } else {
      base =
        every > 1
          ? `${this.i18n.t('pages.goals.form.frequencyOptions.custom')} · ${every} ${this.i18n.t('pages.goals.form.intervalSuffix.cycles')}`
          : this.i18n.t('pages.goals.form.frequencyOptions.custom');
      if (!frequency?.note?.trim() && frequency?.sessionsPerWeek) {
        base += ` · ${frequency.sessionsPerWeek}×`;
      }
    }
    const note = frequency?.note?.trim();
    return note ? `${base} · ${note}` : base;
  }

  protected readonly goals = this.goalService.goals;

  protected readonly sessions = signal<PomodoroSession[]>([]);
  protected readonly journal = signal<JournalRow[]>([]);
  protected readonly habits = signal<HabitRow[]>([]);

  protected readonly extraction = signal<ReturnType<typeof extractGoals> | null>(null);
  protected readonly pastedText = signal('');
  protected readonly includeRecords = signal(true);
  protected readonly extractionStale = signal(false);
  protected readonly notice = signal('');

  protected readonly formOpen = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly formError = signal('');
  protected readonly form = signal<GoalFormState>(this.blankForm());

  private readonly formNameInput = viewChild<ElementRef<HTMLInputElement>>('goalNameInput');

  private readonly blocks = computed<FocusBlockLike[]>(() =>
    this.scheduleService.plannedFocusBlocks(),
  );

  protected readonly localRecordCount = computed(
    () =>
      this.taskService.tasks().length +
      this.sessions().length +
      this.journal().length +
      this.habits().length +
      this.blocks().length,
  );

  protected readonly savedViews = computed(() => {
    const locale = this.i18n.locale();
    return buildGoalViews(
      this.goals(),
      this.blocks(),
      this.taskService.tasks(),
      this.today,
      locale,
    );
  });

  protected readonly goalRows = computed(() => orderGoalTree(this.savedViews()));

  protected readonly trackedIds = computed(() => new Set(this.goals().map((goal) => goal.id)));

  protected readonly candidateGoals = computed(() => this.extraction()?.candidates ?? []);

  /**
   * Candidate cards are validated against the tracked goals (and vice versa) so
   * a suggested goal that would overlap a tracked one shows the warning before
   * it is added.
   */
  protected readonly candidateViews = computed<GoalCardView[]>(() => {
    const locale = this.i18n.locale();
    const candidates = this.candidateGoals();
    if (candidates.length === 0) return [];
    const candidateIds = new Set(candidates.map((goal) => goal.id));
    const combined = [...this.goals().filter((goal) => !candidateIds.has(goal.id)), ...candidates];
    const views = buildGoalViews(
      combined,
      this.blocks(),
      this.taskService.tasks(),
      this.today,
      locale,
    );
    const byId = new Map(views.map((view) => [view.goal.id, view]));
    return candidates
      .map((goal) => byId.get(goal.id))
      .filter((view): view is GoalCardView => view !== undefined);
  });

  protected readonly untrackedCandidates = computed(() =>
    this.candidateViews().filter((view) => !this.trackedIds().has(view.goal.id)),
  );

  protected readonly activeCount = computed(
    () => this.savedViews().filter((view) => !view.goal.completedAt).length,
  );

  protected readonly attentionCount = computed(
    () =>
      this.savedViews().filter(
        (view) =>
          !view.goal.completedAt && (view.chip.key === 'at-risk' || view.chip.key === 'blocked'),
      ).length,
  );

  protected readonly headerAlignment = computed(() => {
    const views = this.savedViews();
    const active = views.filter((view) => !view.goal.completedAt);
    const pool = active.length > 0 ? active : views;
    if (pool.length > 0) {
      return Math.round(
        pool.reduce((sum, view) => sum + view.goal.focusAlignment, 0) / pool.length,
      );
    }
    return this.extraction()?.focusAlignment ?? 0;
  });

  /** Priority 1–3 among tracked active goals, shown as a badge. */
  private readonly priorityRanks = computed(() => {
    const ranks = new Map<string, number>();
    this.savedViews()
      .filter((view) => !view.goal.completedAt)
      .toSorted(
        (a, b) =>
          b.priorityScore - a.priorityScore ||
          a.goal.endDate.localeCompare(b.goal.endDate) ||
          a.goal.name.localeCompare(b.goal.name),
      )
      .slice(0, 3)
      .forEach((view, index) => ranks.set(view.goal.id, index + 1));
    return ranks;
  });

  protected readonly parentOptions = computed(() => {
    const editing = this.editingId();
    const blocked = editing ? descendantIds(this.goals(), editing) : new Set<string>();
    if (editing) blocked.add(editing);
    return this.goals()
      .filter((goal) => !blocked.has(goal.id))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly linkedTaskList = computed(() =>
    this.taskService
      .tasks()
      .toSorted(
        (a, b) =>
          Number(a.status === 'done') - Number(b.status === 'done') ||
          a.title.localeCompare(b.title),
      ),
  );

  protected readonly intervalSuffix = computed(() => {
    const cadence = this.form().cadence;
    const one = this.form().interval === 1;
    if (cadence === 'daily') {
      return this.i18n.t(
        one ? 'pages.goals.form.intervalSuffix.day' : 'pages.goals.form.intervalSuffix.days',
      );
    }
    if (cadence === 'weekly') {
      return this.i18n.t(
        one ? 'pages.goals.form.intervalSuffix.week' : 'pages.goals.form.intervalSuffix.weeks',
      );
    }
    return this.i18n.t(
      one ? 'pages.goals.form.intervalSuffix.cycle' : 'pages.goals.form.intervalSuffix.cycles',
    );
  });

  protected readonly cadenceNotePlaceholder = computed(() => {
    const cadence = this.form().cadence;
    return this.i18n.t(`pages.goals.form.cadencePlaceholders.${cadence}`);
  });

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
    await Promise.all([this.goalService.loadGoals(), this.scheduleService.load()]);
    const [sessions, journal, habits] = await Promise.all([
      this.db.getAllSessions(),
      this.db.getJournalEntries(),
      this.db.getHabits(),
    ]);
    this.sessions.set(sessions);
    this.journal.set(journal.map((entry) => ({ date: entry.date, content: entry.content })));
    this.habits.set(habits.map((habit) => ({ name: habit.name })));

    // Start every visit clean: existing tasks, sessions or journal notes are
    // never turned into suggestions until the user explicitly asks to extract.
    // Also drop any in-memory candidates left over from an earlier visit so
    // Breakdown cannot reopen with stale suggestions the user did not track.
    this.goalPlanService.setExtractedCandidates([]);
    this.openRequestedGoal();
  }

  /** Opens the goal's edit form when Breakdown sends the user back with `goalId`. */
  private openRequestedGoal(): void {
    const goalId = this.route.snapshot.queryParamMap.get('goalId');
    if (!goalId || this.formOpen()) return;
    const goal = this.goals().find((entry) => entry.id === goalId);
    if (goal) this.openEditGoal(goal);
  }

  // ── Form ─────────────────────────────────────────────────────────────────

  private blankForm(): GoalFormState {
    return {
      name: '',
      domain: 'professional',
      why: '',
      startDate: this.today,
      endDate: addDaysToKey(this.today, 21),
      cadence: 'weekly',
      interval: 1,
      days: [],
      customNote: '',
      breakdownMethod: 'weekly-sprints',
      stepsText: '',
      parentId: null,
      linkedTaskIds: [],
    };
  }

  private patchForm(patch: Partial<GoalFormState>): void {
    this.form.update((current) => ({ ...current, ...patch }));
  }

  protected openCreateGoal(): void {
    this.editingId.set(null);
    this.formError.set('');
    this.form.set(this.blankForm());
    this.formOpen.set(true);
    setTimeout(() => this.formNameInput()?.nativeElement.focus());
  }

  protected openEditGoal(goal: Goal): void {
    this.editingId.set(goal.id);
    this.formError.set('');
    this.form.set({
      name: goal.name,
      domain: goal.domain,
      why: goal.why,
      startDate: goal.startDate,
      endDate: goal.endDate,
      cadence: goal.frequency.cadence,
      interval: goal.frequency.interval,
      days: [...goal.frequency.days],
      customNote: goal.frequency.note,
      breakdownMethod: goal.breakdownMethod,
      stepsText: goal.milestones.map((milestone) => milestone.title).join('\n'),
      parentId: goal.parentId,
      linkedTaskIds: [...goal.linkedTaskIds],
    });
    this.formOpen.set(true);
    setTimeout(() => this.formNameInput()?.nativeElement.focus());
  }

  protected cancelForm(): void {
    this.formOpen.set(false);
    this.editingId.set(null);
    this.formError.set('');
  }

  protected onTextInput(field: 'name' | 'why' | 'customNote' | 'stepsText', event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.patchForm({ [field]: value } as Partial<GoalFormState>);
  }

  protected onDateInput(field: 'startDate' | 'endDate', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.patchForm({ [field]: value } as Partial<GoalFormState>);
    if (this.formError()) this.formError.set('');
  }

  protected onDomainChange(event: Event): void {
    this.patchForm({ domain: (event.target as HTMLSelectElement).value as GoalDomain });
  }

  protected onBreakdownChange(event: Event): void {
    this.patchForm({
      breakdownMethod: (event.target as HTMLSelectElement).value as GoalBreakdownMethod,
    });
  }

  protected onCadenceChange(event: Event): void {
    this.patchForm({ cadence: (event.target as HTMLSelectElement).value as GoalCadence });
  }

  protected onIntervalInput(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    this.patchForm({ interval: Number.isFinite(raw) ? clamp(Math.round(raw), 1, 52) : 1 });
  }

  protected onParentChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.patchForm({ parentId: value || null });
  }

  protected toggleWeekday(day: number): void {
    const selected = this.form().days.includes(day)
      ? this.form().days.filter((item) => item !== day)
      : [...this.form().days, day];
    this.patchForm({ days: sortWeekdays(selected) });
  }

  protected toggleLinkedTask(taskId: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const selected = checked
      ? [...this.form().linkedTaskIds, taskId]
      : this.form().linkedTaskIds.filter((id) => id !== taskId);
    this.patchForm({ linkedTaskIds: [...new Set(selected)] });
  }

  protected async saveForm(event: Event): Promise<void> {
    event.preventDefault();
    const values = this.form();
    const name = normalizeGoalName(values.name);

    if (!name) {
      this.formError.set(this.i18n.t('pages.goals.errors.nameRequired'));
      this.formNameInput()?.nativeElement.focus();
      return;
    }
    if (!isValidDayKey(values.startDate) || !isValidDayKey(values.endDate)) {
      this.formError.set(this.i18n.t('pages.goals.errors.invalidDates'));
      return;
    }
    if (values.startDate > values.endDate) {
      this.formError.set(
        this.i18n.t('pages.goals.errors.endBeforeStart', {
          end: values.endDate,
          start: values.startDate,
        }),
      );
      return;
    }

    const days = values.cadence === 'weekly' ? sortWeekdays(values.days) : [];
    const frequency: GoalFrequency = {
      cadence: values.cadence,
      interval: clamp(Math.round(values.interval || 1), 1, 52),
      days,
      sessionsPerWeek: values.cadence === 'weekly' && days.length > 0 ? days.length : null,
      note: values.customNote.trim(),
    };
    const linkedIds = [...new Set(values.linkedTaskIds)];
    const linkedTasks = this.taskService.tasks().filter((task) => linkedIds.includes(task.id));
    const existing = this.editingId()
      ? this.goals().find((goal) => goal.id === this.editingId())
      : undefined;
    const now = new Date().toISOString();
    const hint = this.breakdownHint(values.breakdownMethod);

    let goal: Goal;
    if (existing) {
      goal = {
        ...existing,
        name,
        domain: values.domain,
        why: values.why.trim(),
        startDate: values.startDate,
        endDate: values.endDate,
        frequency,
        breakdownMethod: values.breakdownMethod,
        breakdownNote:
          existing.breakdownMethod === values.breakdownMethod && existing.breakdownNote
            ? existing.breakdownNote
            : hint,
        milestones: this.milestonesFromText(values, existing),
        parentId: values.parentId,
        linkedTaskIds: linkedIds,
        updatedAt: now,
      };
      goal.focusAlignment = estimateGoalAlignment(goal, linkedTasks, this.blocks());
      await this.goalService.updateGoal(goal);
      this.notice.set(this.i18n.t('pages.goals.notices.updated', { name }));
    } else {
      const milestones = this.milestonesFromText(values);
      goal = {
        id: crypto.randomUUID(),
        name,
        why: values.why.trim(),
        domain: values.domain,
        startDate: values.startDate,
        endDate: values.endDate,
        frequency,
        breakdownMethod: values.breakdownMethod,
        breakdownNote: hint,
        milestones,
        parentId: values.parentId,
        linkedTaskIds: linkedIds,
        focusAlignment: 0,
        origin: 'manual',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      goal.focusAlignment = estimateGoalAlignment(goal, linkedTasks, this.blocks());
      await this.goalService.createGoal(goal);
      this.notice.set(this.i18n.t('pages.goals.notices.added', { name }));
    }

    this.formOpen.set(false);
    this.editingId.set(null);
    this.formError.set('');
  }

  /**
   * Turns the lines the user typed into real milestones.
   *
   * A new goal receives exactly the steps the user entered. No invented
   * milestones are added: the old starter milestones looked like real work but
   * were only placeholder text, which made both Goals and Breakdown noisy.
   */
  private milestonesFromText(values: GoalFormState, existing?: Goal): GoalMilestone[] {
    const seen = new Set<string>();
    const titles: string[] = [];
    for (const raw of values.stepsText.split(/\r?\n/)) {
      const title = normalizeGoalName(raw);
      const key = title.toLowerCase();
      if (!title || seen.has(key)) continue;
      seen.add(key);
      titles.push(title);
      if (titles.length >= 30) break;
    }
    return titles.map((title, index) => {
      const previous =
        existing?.milestones.find(
          (milestone) => milestone.title.toLowerCase() === title.toLowerCase(),
        ) ?? existing?.milestones[index];
      const keepPrevious = previous?.title.toLowerCase() === title.toLowerCase();
      return {
        id: keepPrevious ? previous!.id : crypto.randomUUID(),
        title,
        targetDate:
          keepPrevious && previous!.targetDate
            ? previous!.targetDate
            : milestoneTargetDate(values.startDate, values.endDate, index, titles.length),
        done: keepPrevious ? previous!.done : false,
      };
    });
  }

  // ── Extraction ───────────────────────────────────────────────────────────

  protected onPastedInput(event: Event): void {
    this.pastedText.set((event.target as HTMLTextAreaElement).value);
    if (this.extraction()) this.extractionStale.set(true);
  }

  protected onIncludeRecords(event: Event): void {
    this.includeRecords.set((event.target as HTMLInputElement).checked);
    if (this.extraction()) this.extractionStale.set(true);
  }

  protected runExtraction(announce = true): void {
    const now = new Date();
    const parsed = parsePastedLog(this.pastedText(), now);
    const include = this.includeRecords();
    const localTasks = include ? this.taskService.tasks() : [];
    const localSessions: ExtractionSession[] = include ? this.sessions() : [];
    const localNotes = include
      ? this.journal()
          .map((entry) => ({ date: entry.date, content: journalText(entry.content) }))
          .filter((entry) => entry.content.trim().length > 0)
      : [];
    const localHabits = include ? this.habits() : [];
    const localBlocks = include ? this.blocks() : [];

    const result = extractGoals({
      tasks: [...localTasks, ...parsed.tasks],
      sessions: [...localSessions, ...parsed.sessions],
      notes: [...localNotes, ...parsed.notes],
      habits: [...localHabits],
      blocks: [...localBlocks],
      now,
      maxGoals: 6,
      locale: this.i18n.locale(),
    });
    this.extraction.set(result);
    this.goalPlanService.setExtractedCandidates(result.candidates);
    this.extractionStale.set(false);
    if (announce) {
      this.notice.set(
        result.candidates.length > 0
          ? this.i18n.t('pages.goals.notices.extracted', { count: result.candidates.length })
          : this.i18n.t('pages.goals.notices.noSignals'),
      );
    }
  }

  protected clearExtraction(): void {
    this.extraction.set(null);
    this.goalPlanService.setExtractedCandidates([]);
    this.extractionStale.set(false);
    this.notice.set('');
  }

  protected async trackCandidate(goal: Goal): Promise<void> {
    if (this.trackedIds().has(goal.id)) return;
    await this.goalService.createGoal(goal);
    this.notice.set(this.i18n.t('pages.goals.notices.tracking', { name: goal.name }));
  }

  protected async trackAll(): Promise<void> {
    const untracked = this.untrackedCandidates().map((view) => view.goal);
    for (const goal of untracked) {
      await this.goalService.createGoal(goal);
    }
    if (untracked.length > 0) {
      this.notice.set(this.i18n.t('pages.goals.notices.trackingMany', { count: untracked.length }));
    }
  }

  protected isTracked(goalId: string): boolean {
    return this.trackedIds().has(goalId);
  }

  // ── Tracked goals ────────────────────────────────────────────────────────

  protected async toggleMilestone(goalId: string, milestoneId: string): Promise<void> {
    await this.goalService.toggleMilestone(goalId, milestoneId);
  }

  protected async setCompleted(goal: Goal, complete: boolean): Promise<void> {
    await this.goalService.setCompleted(goal.id, complete);
    this.notice.set(
      this.i18n.t(complete ? 'pages.goals.notices.completed' : 'pages.goals.notices.reopened', {
        name: goal.name,
      }),
    );
  }

  protected async deleteGoal(goal: Goal): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: this.i18n.t('pages.goals.delete.title'),
      message: this.i18n.t('pages.goals.delete.message', { name: goal.name }),
      confirmLabel: this.i18n.t('pages.goals.delete.confirm'),
      tone: 'danger',
      icon: 'warning',
    });
    if (!confirmed) return;
    await this.goalService.deleteGoal(goal.id);
    this.notice.set(this.i18n.t('pages.goals.notices.deleted', { name: goal.name }));
  }

  protected priorityRank(goalId: string): number | null {
    return this.priorityRanks().get(goalId) ?? null;
  }

  // ── Template helpers ─────────────────────────────────────────────────────

  protected doneMilestones(goal: Goal): number {
    return goal.milestones.filter((milestone) => milestone.done).length;
  }

  protected issueSummary(view: GoalCardView): string {
    const { errors, warnings } = view.validation;
    if (errors.length > 0) {
      return this.i18n.t('pages.goals.issues.blocking', { count: errors.length });
    }
    if (warnings.length > 0) {
      return this.i18n.t('pages.goals.issues.warning', { count: warnings.length });
    }
    return this.i18n.t('pages.goals.issues.none');
  }

  protected linkedTaskNames(view: GoalCardView): string {
    return view.linkedTasks.map((task) => task.title).join(', ');
  }
}
