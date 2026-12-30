import {
  Component,
  inject,
  OnInit,
  ChangeDetectionStrategy,
  ElementRef,
  signal,
} from '@angular/core';
import { form, FormField, min, max } from '@angular/forms/signals';
import {
  WATER_AMOUNT_OPTIONS,
  WATER_GOAL_OPTIONS,
  WATER_INTERVAL_OPTIONS,
} from '../../core/constants/water.constants';
import { MOVEMENT_INTERVAL_OPTIONS } from '../../core/constants/movement.constants';
import { ALERT_SHAKE_OPTIONS, formatShakeDuration } from '../../core/constants/alert.constants';
import { DbService } from '../../core/services/db.service';
import { SettingsService } from '../../core/services/settings.service';
import { ThemeService } from '../../core/services/theme.service';
import { NotificationService } from '../../core/services/notification.service';
import { WaterService } from '../../core/services/water.service';
import { WaterReminderService } from '../../core/services/water-reminder.service';
import { MovementReminderService } from '../../core/services/movement-reminder.service';
import { ReminderService } from '../../core/services/reminder.service';
import { AttentionService } from '../../core/services/attention.service';
import { LaunchPromptService } from '../../core/services/launch-prompt.service';
import { DesktopPrefsService } from '../../core/services/desktop-prefs.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { formatMillilitres, parseTimeOfDay } from '../../core/utils/water.util';
import { describeBackupSummary, validateBackup } from '../../core/utils/backup.util';
import type { AppSettings } from '../../core/models/settings.model';
import { DesktopPrefsPanelComponent } from '../../shared/components/desktop-prefs-panel/desktop-prefs-panel.component';
import { QuietPanelComponent } from '../../shared/components/quiet-panel/quiet-panel.component';
import { LogsPanelComponent } from '../../shared/components/logs-panel/logs-panel.component';
import { VisitorCounterPanelComponent } from '../../shared/components/visitor-counter-panel/visitor-counter-panel.component';
import { SettingsFormModel, createSettingsFormDefaults } from '../../shared/models/form.models';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { LanguageSettingsComponent } from '../../shared/components/language-settings/language-settings.component';
import { I18nService } from '../../core/services/i18n.service';
import { BodyReminderPromptService } from '../../core/services/body-reminder-prompt.service';
import { TaskService } from '../../core/services/task.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { GoalService } from '../../core/services/goal.service';
import { GoalPlanService } from '../../core/services/goal-plan.service';
import { DailyBreakdownService } from '../../core/services/daily-breakdown.service';
import { ProgressService } from '../../core/services/progress.service';
import { VoiceService } from '../../core/services/voice.service';
import { TimerService } from '../../core/services/timer.service';
import '../../core/i18n/packs/settings';

@Component({
  selector: 'app-settings',
  imports: [
    FormField,
    DesktopPrefsPanelComponent,
    QuietPanelComponent,
    LogsPanelComponent,
    VisitorCounterPanelComponent,
    PageHeaderComponent,
    LanguageSettingsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  settingsService = inject(SettingsService);
  private readonly host = inject<ElementRef<HTMLElement> | null>(ElementRef, { optional: true });
  private readonly db = inject(DbService);
  private readonly theme = inject(ThemeService);
  private readonly notifications = inject(NotificationService);
  private readonly water = inject(WaterService);
  private readonly waterReminder = inject(WaterReminderService);
  private readonly movementReminder = inject(MovementReminderService);
  private readonly reminders = inject(ReminderService);
  private readonly attention = inject(AttentionService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly tasks = inject(TaskService);
  private readonly schedule = inject(ScheduleService);
  private readonly goals = inject(GoalService);
  private readonly goalPlan = inject(GoalPlanService);
  private readonly dailyBreakdown = inject(DailyBreakdownService);
  private readonly progress = inject(ProgressService);
  private readonly voice = inject(VoiceService);
  private readonly timer = inject(TimerService);
  protected readonly launch = inject(LaunchPromptService);
  protected readonly desktop = inject(DesktopPrefsService);
  protected readonly i18n = inject(I18nService);
  protected readonly bodyPrompts = inject(BodyReminderPromptService);

  /** Where the last successful import put its pre-import safety copy. */
  readonly lastSafetyBackup = signal<string | null>(null);

  /** The fixed choices the water reminder offers. */
  protected readonly waterIntervalOptions = WATER_INTERVAL_OPTIONS;
  protected readonly waterAmountOptions = WATER_AMOUNT_OPTIONS;
  protected readonly waterGoalOptions = WATER_GOAL_OPTIONS;
  protected readonly formatWater = formatMillilitres;

  /** The fixed choices the stand-and-walk reminder offers, and its why-line. */
  protected readonly movementIntervalOptions = MOVEMENT_INTERVAL_OPTIONS;

  /** The fixed choices the alert's shake offers, and how they read. */
  protected readonly alertShakeOptions = ALERT_SHAKE_OPTIONS;
  protected readonly formatShake = formatShakeDuration;

  readonly settingsModel = signal<SettingsFormModel>(createSettingsFormDefaults());
  readonly settingsForm = form(this.settingsModel, (s) => {
    // Timer duration ranges (in seconds)
    min(s.workDuration, 300, { message: this.i18n.t('pages.settings.validation.minWork') });
    max(s.workDuration, 5400, { message: this.i18n.t('pages.settings.validation.maxWork') });
    min(s.shortBreak, 60, { message: this.i18n.t('pages.settings.validation.minShortBreak') });
    max(s.shortBreak, 1800, { message: this.i18n.t('pages.settings.validation.maxShortBreak') });
    min(s.longBreak, 300, { message: this.i18n.t('pages.settings.validation.minLongBreak') });
    max(s.longBreak, 3600, { message: this.i18n.t('pages.settings.validation.maxLongBreak') });
    min(s.sessionsBeforeLongBreak, 2, {
      message: this.i18n.t('pages.settings.validation.minSessions'),
    });
    max(s.sessionsBeforeLongBreak, 8, {
      message: this.i18n.t('pages.settings.validation.maxSessions'),
    });
    min(s.notificationRepeatInterval, 30, {
      message: this.i18n.t('pages.settings.validation.minRepeat'),
    });
    max(s.notificationRepeatInterval, 300, {
      message: this.i18n.t('pages.settings.validation.maxRepeat'),
    });
  });

  ngOnInit(): void {
    this.initAsync();
  }

  /** The settings search: a query, kept so the clear button can know it exists. */
  readonly searchQuery = signal('');

  /** True when the query removed every card — a state worth explaining. */
  readonly noResults = signal(false);

  /** The one settings card chosen by the filter row, or `all` for the wall. */
  readonly activeGroup = signal('all');

  searchSettings(event: Event): void {
    const query = (event.target as HTMLInputElement).value;
    this.searchQuery.set(query);
    // A search is for the whole settings page, so it starts from the full wall
    // instead of silently hiding matches behind whichever chip was active.
    if (query.trim()) this.activeGroup.set('all');
    this.applySettingsFilter(query);
  }

  clearSettingsSearch(): void {
    this.searchQuery.set('');
    this.applySettingsFilter('');
  }

  /**
   * Shows one settings box, or every box again.
   *
   * These chips used to scroll the page, which meant a click still left the
   * other cards around the one the user asked for. They are filters now: the
   * selected chip shows only its box, and pressing it again (or All) returns
   * the whole page. This is a view change, never a scroll.
   */
  filterGroup(group: string): void {
    const next = group !== 'all' && this.activeGroup() === group ? 'all' : group;
    this.activeGroup.set(next);
    this.applySettingsFilter(this.searchQuery());
  }

  /**
   * Narrow the wall of cards to the rows whose own words match.
   *
   * The cards are static markup — dozens of rows across ten groups — so the
   * filter works on the rendered rows rather than duplicating every label into
   * a data model that could drift from the markup. A group with nothing left to
   * show is hidden as a whole, which is what keeps the result from reading as a
   * wall of empty glass.
   */
  private applySettingsFilter(query: string): void {
    const root = this.host?.nativeElement;
    if (!root) return;
    const needle = query.trim().toLowerCase();
    const selectedGroup = this.activeGroup();
    const groups = root.querySelectorAll<HTMLElement>('.setting-group');
    for (const group of Array.from(groups)) {
      const heading = (group.querySelector('.group-header')?.textContent ?? '').toLowerCase();
      const groupMatches = needle !== '' && heading.includes(needle);
      const groupAllowed =
        selectedGroup === 'all' || group.dataset['settingsGroup'] === selectedGroup;
      const rows = group.querySelectorAll<HTMLElement>('.setting-item');
      let visible = 0;
      if (rows.length === 0) {
        // Composite panels (language, quiet, desktop prefs) own their markup
        // rather than drawing `.setting-item` rows. Match their whole card, and
        // always count that card as content when no search is active.
        const match =
          !needle || groupMatches || (group.textContent ?? '').toLowerCase().includes(needle);
        visible = match ? 1 : 0;
      } else {
        for (const row of Array.from(rows)) {
          const match =
            !needle || groupMatches || (row.textContent ?? '').toLowerCase().includes(needle);
          row.classList.toggle('filtered-out', !match);
          if (match) visible++;
        }
      }
      group.classList.toggle('filtered-out', !groupAllowed || (needle !== '' && visible === 0));
    }
    this.noResults.set(
      needle !== '' &&
        !Array.from(groups).some((group) => !group.classList.contains('filtered-out')),
    );
  }

  /** Scroll to the language & region card (works in every UI language). */
  jumpToLanguage(): void {
    const target =
      this.host?.nativeElement?.querySelector<HTMLElement>('#language-settings-group') ??
      (typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('#language-settings-group')
        : null);
    target?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }

  /** Put one settings group under the user's eye, without a scroll hunt. */
  jumpToGroup(labelKey: string): void {
    const root = this.host?.nativeElement;
    if (!root) return;
    const needle = this.i18n.t(labelKey).toLowerCase();
    const groups = root.querySelectorAll<HTMLElement>('.setting-group');
    for (const group of Array.from(groups)) {
      const heading = (group.querySelector('.group-header')?.textContent ?? '').toLowerCase();
      if (!heading.includes(needle)) continue;
      group.scrollIntoView({
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
        block: 'start',
      });
      return;
    }
  }

  private async initAsync(): Promise<void> {
    await this.db.init();
    await this.settingsService.loadSettings();
    // The pin switch explains itself with the taskbar's current state, and the
    // user may have pinned or unpinned DeepWork since the app started.
    await this.launch.refreshPin();
    this.syncSettingsModel(this.settingsService.settings());
  }

  /** Mirrors stored settings into the page's form model after load or import. */
  private syncSettingsModel(s: AppSettings): void {
    this.settingsModel.set({
      workDuration: s.workDuration,
      shortBreak: s.shortBreak,
      longBreak: s.longBreak,
      sessionsBeforeLongBreak: s.sessionsBeforeLongBreak,
      notificationSound: s.notificationSound,
      notificationRepeatInterval: s.notificationRepeatInterval,
      alertShakeMs: s.alertShakeMs,
      trayBehavior: s.trayBehavior,
      theme: s.theme,
      waterReminders: s.waterReminders,
      waterStart: s.waterStart,
      waterEnd: s.waterEnd,
      waterIntervalMinutes: s.waterIntervalMinutes,
      waterAmountMl: s.waterAmountMl,
      waterGoalMl: s.waterGoalMl,
      waterAutoLogWhenMinimized: s.waterAutoLogWhenMinimized,
      movementReminders: s.movementReminders,
      movementStart: s.movementStart,
      movementEnd: s.movementEnd,
      movementIntervalMinutes: s.movementIntervalMinutes,
      carryForwardTasks: s.carryForwardTasks,
    });
  }

  /** Turns the water reminder on or off, and lets the loop re-plan at once. */
  /** The deterministic daily why-line, translated for the active UI locale. */
  protected movementWhy(): string {
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000);
    const index = ((dayOfYear % 8) + 8) % 8;
    return this.i18n.t(`pages.settings.movement.why${index}`);
  }

  async toggleWaterReminders(): Promise<void> {
    const next = !this.settingsModel().waterReminders;
    this.settingsModel.update((model) => ({ ...model, waterReminders: next }));
    await this.settingsService.updateField('waterReminders', next);
    await this.waterReminder.tick();
  }

  /** One end of the working hours. The value arrives as `HH:MM` from the picker. */
  async setWaterTime(key: 'waterStart' | 'waterEnd', event: Event): Promise<void> {
    const value = (event.target as HTMLInputElement).value;
    if (parseTimeOfDay(value) === null) return;

    this.settingsModel.update((model) => ({ ...model, [key]: value }));
    await this.settingsService.updateField(key, value);
    await this.waterReminder.tick();
  }

  /**
   * One of the three fixed-number answers (cadence, glass, target).
   *
   * A value that is not one of the offered options — a stale page, a fought-with
   * DOM — is ignored rather than stored, so those three can only ever hold a
   * number the app knows how to use.
   */
  async setWaterOption(
    key: 'waterIntervalMinutes' | 'waterAmountMl' | 'waterGoalMl',
    event: Event,
  ): Promise<void> {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!allowedWaterValues(key).includes(value)) return;

    this.settingsModel.update((model) => ({ ...model, [key]: value }));
    await this.settingsService.updateField(key, value);
    await this.waterReminder.tick();
  }

  /** Sends the reminder now — the one button that proves it works. */
  async testWaterReminder(): Promise<void> {
    await this.waterReminder.remindNow();
  }

  /**
   * Whether a reminder that lands while the window is minimised counts the drink
   * by itself — see `WaterReminderService`.
   */
  async toggleWaterAutoLogWhenMinimized(): Promise<void> {
    const next = !this.settingsModel().waterAutoLogWhenMinimized;
    this.settingsModel.update((model) => ({ ...model, waterAutoLogWhenMinimized: next }));
    await this.settingsService.updateField('waterAutoLogWhenMinimized', next);
    await this.waterReminder.tick();
  }

  /** Turns the stand-and-walk reminder on or off, and lets its loop re-plan. */
  async toggleMovementReminders(): Promise<void> {
    const next = !this.settingsModel().movementReminders;
    this.settingsModel.update((model) => ({ ...model, movementReminders: next }));
    await this.settingsService.updateField('movementReminders', next);
    await this.movementReminder.tick();
  }

  /** One end of the movement reminder's working hours. */
  async setMovementTime(key: 'movementStart' | 'movementEnd', event: Event): Promise<void> {
    const value = (event.target as HTMLInputElement).value;
    if (parseTimeOfDay(value) === null) return;

    this.settingsModel.update((model) => ({ ...model, [key]: value }));
    await this.settingsService.updateField(key, value);
    await this.movementReminder.tick();
  }

  /**
   * The cadence, from the fixed list the reminder offers.
   *
   * A value that is not on the list is ignored rather than stored, for the same
   * reason the water numbers are: a stale template or a fought-with DOM must not
   * be able to set a reminder the app cannot reason about.
   */
  async setMovementInterval(event: Event): Promise<void> {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!MOVEMENT_INTERVAL_OPTIONS.includes(value)) return;

    this.settingsModel.update((model) => ({ ...model, movementIntervalMinutes: value }));
    await this.settingsService.updateField('movementIntervalMinutes', value);
    await this.movementReminder.tick();
  }

  /** Sends the movement reminder now — the one button that proves it works. */
  async testMovementReminder(): Promise<void> {
    await this.movementReminder.remindNow();
  }

  /** What the setup-offer row should say for a body reminder. */
  protected setupOfferNote(feature: 'water' | 'movement'): string {
    const enabled =
      feature === 'water'
        ? this.settingsModel().waterReminders
        : this.settingsModel().movementReminders;
    if (enabled) return this.i18n.t('pages.settings.setupOffer.notSent');
    const state = this.bodyPrompts.offerState(feature);
    if (state.optedOut) return this.i18n.t('pages.settings.setupOffer.optedOut');
    if (state.nextAt === null) return this.i18n.t('pages.settings.setupOffer.waiting');
    return this.i18n.t('pages.settings.setupOffer.next', {
      when: this.i18n.formatDateTime(new Date(state.nextAt)),
    });
  }

  /** Undo Stop asking for one body reminder. */
  protected resumeSetupOffer(feature: 'water' | 'movement'): void {
    this.bodyPrompts.resumeOffers(feature);
  }

  /**
   * Carry-forward: whether unfinished work from earlier days appears on today's
   * list.
   *
   * It is a view over the tasks, not a rewrite: switching it never changes a
   * task's date or status. On, past To Do and In Progress work is carried onto
   * today until finished; off, today holds only today's tasks and earlier days
   * stay on their own dates in Tasks history.
   */
  async toggleCarryForwardTasks(): Promise<void> {
    const next = !this.settingsModel().carryForwardTasks;
    this.settingsModel.update((model) => ({ ...model, carryForwardTasks: next }));
    await this.settingsService.updateField('carryForwardTasks', next);
  }

  async persist<K extends keyof AppSettings & keyof SettingsFormModel>(key: K): Promise<void> {
    const value = this.settingsModel()[key];
    await this.settingsService.updateField(key, value as AppSettings[K]);
  }

  /**
   * Ends (or restarts) the startup reminder.
   *
   * Turning it back on starts from the next planned reminder rather than the one
   * that came round an hour ago: a switch that was just flipped is not a reason
   * to be reminded immediately.
   */
  async toggleStartupNudge(): Promise<void> {
    await this.launch.setStartupNudge(!this.settingsService.settings().startupNudge);
  }

  /** Ends (or restarts) the pin reminder. */
  async togglePinNudge(): Promise<void> {
    await this.launch.setPinNudge(!this.settingsService.settings().taskbarPinNudge);
  }

  /**
   * Puts the first-run introduction back on screen.
   *
   * The setup is once-only by design, which is exactly what makes it impossible
   * to show someone again. This is the deliberate door: the preferences dialog
   * and then the startup question, in the order a fresh install asks them.
   */
  async reopenFirstRunSetup(): Promise<void> {
    await this.launch.reopenSetup();
  }

  /** Puts the reminder sound back on from Settings, wherever it was muted. */
  turnSoundOn(): void {
    this.attention.unmute();
    this.notifications.showToastMessage(
      this.i18n.t('pages.settings.soundBackOnTitle'),
      this.i18n.t('pages.settings.soundBackOnBody'),
      'work',
      this.notifications.nextQuote('unmute'),
    );
  }

  async updateNotificationSound(): Promise<void> {
    const sound = this.settingsModel().notificationSound;
    this.notifications.previewSound(sound);
    await this.settingsService.updateField('notificationSound', sound);
  }

  /**
   * Sets how long the alert's shake lasts.
   *
   * Guarded against the fixed list for the same reason the water numbers are: a
   * `<select>` is the only thing that calls this today, and a value that is not
   * on the list would be a stray string from a stale template rather than a
   * choice anyone made.
   */
  async setAlertShake(event: Event): Promise<void> {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!ALERT_SHAKE_OPTIONS.includes(value)) return;

    this.settingsModel.update((model) => ({ ...model, alertShakeMs: value }));
    await this.settingsService.updateField('alertShakeMs', value);
  }

  previewNotificationSound(): void {
    this.notifications.previewSound(this.settingsModel().notificationSound);
  }

  async exportData(): Promise<void> {
    const data = await this.db.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deepwork-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  importData(): void {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    input?.click();
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        this.reportImportError(this.i18n.t('pages.settings.import.invalidJson'));
        return;
      }
      const validation = validateBackup(parsed, this.i18n.locale());
      if (!validation.ok) {
        this.reportImportError(
          validation.errors[0] ?? this.i18n.t('pages.settings.import.invalidFile'),
        );
        return;
      }
      const confirmed = await this.confirmDialog.confirm({
        tone: 'danger',
        title: this.i18n.t('pages.settings.import.replaceTitle'),
        message: describeBackupSummary(validation.summary, this.i18n.locale()),
        confirmLabel: this.i18n.t('pages.settings.import.replaceConfirm'),
        cancelLabel: this.i18n.t('pages.settings.import.replaceCancel'),
      });
      if (!confirmed) return;
      const safetyBackup = await this.db.importBackup(validation.data);
      await this.settingsService.loadSettings();
      await this.i18n.refreshPreference();
      this.theme.apply();
      // Reload every root cache that outlives the Settings page so no screen
      // keeps showing (or persisting) pre-import state after the restore.
      await Promise.all([
        this.tasks.loadTasks(),
        this.schedule.load(true),
        this.goals.loadGoals(true),
        this.goalPlan.load(true),
        this.dailyBreakdown.load(true),
        this.progress.load(true),
        this.voice.ensureLoaded(true),
        this.water.load(),
        this.timer.reloadFromDb(),
      ]);
      this.reminders.reloadFromStorage();
      this.lastSafetyBackup.set(safetyBackup);
      this.syncSettingsModel(this.settingsService.settings());
      this.notifications.showToastMessage(
        this.i18n.t('pages.settings.import.successTitle'),
        this.i18n.t('pages.settings.import.successBody'),
        'work',
        this.notifications.nextQuote('desktop'),
      );
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message
          : this.i18n.t('pages.settings.import.failedFallback');
      this.reportImportError(message);
    } finally {
      input.value = '';
    }
  }

  /** One consistent in-app error card — never a blocking browser alert. */
  private reportImportError(message: string): void {
    this.notifications.showToastMessage(
      this.i18n.t('pages.settings.import.failedTitle'),
      message,
      'work',
      this.notifications.nextQuote('desktop'),
    );
  }
}

/** The fixed list one of the three water numbers is allowed to come from. */
function allowedWaterValues(
  key: 'waterIntervalMinutes' | 'waterAmountMl' | 'waterGoalMl',
): readonly number[] {
  switch (key) {
    case 'waterIntervalMinutes':
      return WATER_INTERVAL_OPTIONS;
    case 'waterAmountMl':
      return WATER_AMOUNT_OPTIONS;
    default:
      return WATER_GOAL_OPTIONS;
  }
}
