import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { form, FormField } from '@angular/forms/signals';
import { AnimatedClockComponent } from '../../shared/components/animated-clock/animated-clock.component';
import { TimelineBarComponent } from '../../shared/components/timeline-bar/timeline-bar.component';
import { ConfettiComponent } from '../../shared/components/confetti/confetti.component';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { DesktopPrefsPanelComponent } from '../../shared/components/desktop-prefs-panel/desktop-prefs-panel.component';
import { WaterCardComponent } from '../../shared/components/water-card/water-card.component';
import { DeskHealthCardComponent } from '../../shared/components/desk-health-card/desk-health-card.component';
import { IconComponent, IconName } from '../../shared/components/icon/icon.component';
import { TimerService } from '../../core/services/timer.service';
import { NotificationService } from '../../core/services/notification.service';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { SettingsService } from '../../core/services/settings.service';
import { UiService } from '../../core/services/ui.service';
import { PomodoroSession, TimerType } from '../../core/models/session.model';
import { Task, TaskQuadrant } from '../../core/models/task.model';
import { QUADRANT_CONFIG } from '../../core/constants/theme.constants';
import { TaskEditorService } from '../../core/services/task-editor.service';
import { readFocusedTaskId, saveFocusedTaskId } from '../../core/utils/focus-task.util';
import { localDayKey } from '../../core/utils/nudge-schedule.util';
import { TaskSelectFormModel, createTaskSelectFormDefaults } from '../../shared/models/form.models';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import {
  DASHBOARD_COMMAND_GROUP_KEYS,
  filterDashboardCommands,
  groupDashboardCommands,
  type DashboardCommand,
  type DashboardCommandGroup,
} from './dashboard-commands';
import '../../core/i18n/packs/dashboard';

const QUADRANT_KEY: Record<TaskQuadrant, string> = {
  'urgent-important': 'urgentImportant',
  important: 'important',
  urgent: 'urgent',
  neither: 'neither',
};

const TIMER_TYPE_KEY: Record<TimerType, string> = {
  work: 'work',
  'short-break': 'shortBreak',
  'long-break': 'longBreak',
};

@Component({
  selector: 'app-dashboard',
  imports: [
    AnimatedClockComponent,
    TimelineBarComponent,
    ConfettiComponent,
    TooltipDirective,
    FormField,
    DesktopPrefsPanelComponent,
    WaterCardComponent,
    DeskHealthCardComponent,
    IconComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
  },
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly timer = inject(TimerService);
  private readonly notifications = inject(NotificationService);
  private readonly db = inject(DbService);
  readonly taskService = inject(TaskService);
  private readonly settingsService = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  readonly ui = inject(UiService);
  private readonly taskEditor = inject(TaskEditorService);
  private readonly router = inject(Router);

  readonly confetti = viewChild(ConfettiComponent);

  /** The three surfaces a keyboard user can be inside. */
  readonly paletteInput = viewChild<ElementRef<HTMLInputElement>>('paletteInput');
  readonly exitFullscreenBtn = viewChild<ElementRef<HTMLButtonElement>>('exitFullscreenBtn');
  readonly fullscreenActionBtn = viewChild<ElementRef<HTMLButtonElement>>('fullscreenActionBtn');

  readonly todaySessions = signal<PomodoroSession[]>([]);
  readonly sessionsLoading = signal(true);
  readonly isFullscreen = signal(false);
  readonly selectedTaskId = signal<string>('');

  /** Command palette state. */
  readonly paletteOpen = signal(false);
  readonly paletteQuery = signal('');
  readonly paletteIndex = signal(0);
  private paletteReturnFocus: HTMLElement | null = null;

  /** Keyboard shortcut dialog state. */
  readonly shortcutsOpen = signal(false);
  private shortcutsReturnFocus: HTMLElement | null = null;

  private readonly taskSelectModel = signal<TaskSelectFormModel>(createTaskSelectFormDefaults());
  readonly taskSelectForm = form(this.taskSelectModel);

  readonly shortcuts = computed(() => [
    { keys: 'Space', label: this.i18n.t('pages.dashboard.shortcuts.items.startPause') },
    { keys: 'S', label: this.i18n.t('pages.dashboard.shortcuts.items.skip') },
    { keys: 'R', label: this.i18n.t('pages.dashboard.shortcuts.items.reset') },
    { keys: 'F', label: this.i18n.t('pages.dashboard.shortcuts.items.fullscreen') },
    { keys: 'N', label: this.i18n.t('pages.dashboard.shortcuts.items.nextTask') },
    { keys: 'E', label: this.i18n.t('pages.dashboard.shortcuts.items.editTask') },
    { keys: 'M', label: this.i18n.t('pages.dashboard.shortcuts.items.mini') },
    { keys: 'Ctrl / ⌘ + K', label: this.i18n.t('pages.dashboard.shortcuts.items.palette') },
    { keys: '?', label: this.i18n.t('pages.dashboard.shortcuts.items.list') },
    { keys: 'Esc', label: this.i18n.t('pages.dashboard.shortcuts.items.closeDialog') },
  ]);

  readonly selectedTaskQuadrant = computed(() => {
    const id = this.selectedTaskId();
    if (!id) return '';
    // The picker can name a task that was started from the Tasks page and is not
    // on today's list, so the badge reads the task itself rather than today's
    // subset.
    const task = this.taskService.tasks().find((t) => t.id === id);
    return task?.quadrant ?? '';
  });
  readonly taskGroups = computed(() => {
    // Every open task with a quadrant is offered, grouped in the same priority
    // order the board uses. The old picker showed only the quadrant the day was
    // working through, which left a task chosen elsewhere (a persisted focus, or
    // one started from Today) selected but not listed — the select then read as
    // blank even though the session was linked.
    const tasks = [...this.taskService.todayTasks()];
    const selectedId = this.selectedTaskId();
    const selected = selectedId
      ? this.taskService.tasks().find((task) => task.id === selectedId)
      : null;
    if (selected && !tasks.some((task) => task.id === selected.id)) {
      tasks.push(selected);
    }

    const groups: Array<{ quadrant: string; label: string; tasks: Task[] }> = [];
    for (const quadrant of Object.keys(QUADRANT_CONFIG) as TaskQuadrant[]) {
      const quadrantTasks = tasks.filter((task) => task.quadrant === quadrant);
      if (quadrantTasks.length) {
        groups.push({
          quadrant,
          label: `${QUADRANT_CONFIG[quadrant].emoji} ${this.i18n.t(
            `common.quadrants.${QUADRANT_KEY[quadrant]}.label`,
          )}`,
          tasks: quadrantTasks,
        });
      }
    }
    const unassigned = tasks.filter((task) => !task.quadrant);
    if (unassigned.length) {
      groups.push({
        quadrant: 'unassigned',
        label: this.i18n.t('common.unassigned'),
        tasks: unassigned,
      });
    }
    return groups;
  });
  private confettiTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Watches for midnight so the page's "today" counters start the day at zero. */
  private dayIntervalId: ReturnType<typeof setInterval> | null = null;

  readonly sessionsBeforeLongBreak = computed(
    () => this.settingsService.settings().sessionsBeforeLongBreak,
  );

  /**
   * Task titles are shown inside a native <select>, which sizes itself to the
   * longest option — trim long titles so the picker stays compact. The full
   * title is still available from the picker's tooltip.
   */
  taskOptionLabel(title: string, max = 42): string {
    const trimmed = title.trim();
    return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
  }

  /** Full title of the linked task, for the picker's tooltip. */
  selectedTaskFullTitle(): string {
    const id = this.selectedTaskId();
    if (!id) return '';
    return this.taskService.tasks().find((task) => task.id === id)?.title ?? '';
  }

  /** Current position within the configured session cycle, resets after each cycle. */
  readonly cyclePosition = computed(() => {
    // The timer's own cycle counter: skip is a deliberate "not this block" and
    // advances the cycle even though it records no completed session, which is
    // what the full-cycle test (and the user's expectation of a Pomodoro cycle)
    // depends on. It is restored from the timer's saved state, so it survives a
    // reload within the same day.
    const count = this.timer.sessionCount();
    if (count === 0) return 0;
    const sessionsBeforeLongBreak = this.sessionsBeforeLongBreak();
    const pos = count % sessionsBeforeLongBreak;
    return pos === 0 ? sessionsBeforeLongBreak : pos;
  });

  readonly cycleSteps = computed(() => {
    const total = this.sessionsBeforeLongBreak();
    const position = this.cyclePosition();
    return Array.from({ length: total }, (_, index) => ({
      index: index + 1,
      done: index < position,
      current: index === position,
    }));
  });

  readonly cycleProgressPercent = computed(() =>
    Math.min(100, Math.round((this.cyclePosition() / this.sessionsBeforeLongBreak()) * 100)),
  );

  /** Elapsed seconds for the active running session (wall-clock since start/resume) */
  readonly activeElapsedSec = computed(() => {
    if (!this.timer.isRunning()) return 0;
    const started = this.timer.activeStartedAt();
    if (!started) return 0;
    // Read remainingSeconds as a reactive trigger (updates every second)
    this.timer.remainingSeconds();
    return Math.max(0, Math.floor((Date.now() - new Date(started).getTime()) / 1000));
  });

  readonly completedWorkSessions = computed(
    () => this.todaySessions().filter((s) => s.type === 'work' && !s.interrupted).length,
  );
  readonly completedBreakSessions = computed(
    () => this.todaySessions().filter((s) => s.type !== 'work' && !s.interrupted).length,
  );

  readonly focusTimeDisplay = computed(() => {
    const totalSec = this.todaySessions()
      .filter((s) => s.type === 'work')
      .reduce((sum, s) => sum + s.durationActual, 0);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    if (h > 0) {
      return this.i18n.t('common.duration.hoursMinutes', { hours: h, minutes: m });
    }
    return this.i18n.t('common.duration.minutes', { minutes: m });
  });

  readonly dailyGoalTarget = 8;
  readonly dailyGoalProgress = computed(
    () => `${this.completedWorkSessions()}/${this.dailyGoalTarget}`,
  );
  readonly dailyGoalPercentage = computed(() =>
    Math.min(100, Math.round((this.completedWorkSessions() / this.dailyGoalTarget) * 100)),
  );
  readonly dailyGoalValueText = computed(() =>
    this.i18n.t('pages.dashboard.focusRail.goalValue', {
      done: this.completedWorkSessions(),
      total: this.dailyGoalTarget,
    }),
  );
  readonly dailyGoalMessage = computed(() => {
    const remaining = Math.max(0, this.dailyGoalTarget - this.completedWorkSessions());
    return remaining === 0
      ? this.i18n.t('pages.dashboard.focusRail.goalAchieved')
      : this.i18n.t('pages.dashboard.focusRail.goalRemaining', { count: remaining });
  });
  /** Circumference of the daily-goal ring (r = 52 in a 120×120 viewBox). */
  readonly goalRingCircumference = 2 * Math.PI * 52;
  readonly goalRingOffset = computed(
    () => this.goalRingCircumference * (1 - this.dailyGoalPercentage() / 100),
  );
  readonly activeTask = computed<Task | null>(() => {
    const selectedTaskId = this.selectedTaskId();
    if (!selectedTaskId) return null;
    // A task started from another page may not be on today's list; the card
    // names whatever is linked, not only today's subset.
    return this.taskService.tasks().find((task) => task.id === selectedTaskId) ?? null;
  });
  readonly openTodayTasks = computed(() => this.taskService.todayTasks().length);
  /** A short "up next" row: open work other than the linked task, best first. */
  readonly focusQueue = computed(() =>
    this.taskService
      .todayTasks()
      .filter((task) => task.id !== this.selectedTaskId())
      .slice(0, 3),
  );
  /** The local day the page's counters belong to; rolled by the day watcher. */
  readonly todayKey = signal(localDayKey(new Date()));
  readonly completedTodayTasks = computed(() => {
    const today = this.todayKey();
    return this.taskService
      .tasks()
      .filter((task) => task.completedAt && localDayKey(new Date(task.completedAt)) === today)
      .length;
  });
  readonly averageFocusTimeDisplay = computed(() => {
    const focusSessions = this.todaySessions().filter(
      (session) => session.type === 'work' && !session.interrupted,
    );
    if (!focusSessions.length) return this.i18n.t('common.duration.zeroMinutes');
    const averageSeconds =
      focusSessions.reduce((total, session) => total + session.durationActual, 0) /
      focusSessions.length;
    return this.formatDuration(averageSeconds);
  });
  readonly nextBreakMessage = computed(() => {
    if (this.timer.timerType() === 'long-break') {
      return this.i18n.t('pages.dashboard.focusRail.nextBreakLong');
    }
    if (this.timer.timerType() === 'short-break') {
      return this.i18n.t('pages.dashboard.focusRail.nextBreakShort');
    }
    const position = this.cyclePosition();
    const remaining =
      position === this.sessionsBeforeLongBreak()
        ? this.sessionsBeforeLongBreak()
        : this.sessionsBeforeLongBreak() - position;
    return this.i18n.t('pages.dashboard.focusRail.nextBreakRemaining', { count: remaining });
  });
  readonly scheduleHeadline = computed(() => {
    const type = this.timer.timerType();
    if (this.timer.isRunning()) {
      if (type === 'work') return this.i18n.t('pages.dashboard.focusRail.scheduleRunningWork');
      return this.i18n.t(
        type === 'short-break'
          ? 'pages.dashboard.focusRail.scheduleRunningShort'
          : 'pages.dashboard.focusRail.scheduleRunningLong',
      );
    }
    if (type === 'work') return this.i18n.t('pages.dashboard.focusRail.scheduleReadyFocus');
    return this.i18n.t(
      type === 'short-break'
        ? 'pages.dashboard.focusRail.scheduleNextShort'
        : 'pages.dashboard.focusRail.scheduleNextLong',
    );
  });

  /** The mode name, said once so the chip and screen reader agree. */
  readonly timerModeLabel = computed(() =>
    this.i18n.t(`common.timerTypes.${TIMER_TYPE_KEY[this.timer.timerType()]}`),
  );
  readonly timerModeIcon = computed<IconName>(() => {
    switch (this.timer.timerType()) {
      case 'short-break':
        return 'coffee';
      case 'long-break':
        return 'moon';
      default:
        return 'target';
    }
  });
  /** Changes only when the timer's state changes, never on a tick. */
  readonly timerStateLabel = computed(() =>
    this.i18n.t(
      this.timer.isRunning()
        ? 'pages.dashboard.timer.stateInProgress'
        : 'pages.dashboard.timer.stateReadyTemplate',
      { mode: this.timerModeLabel() },
    ),
  );

  /** The label a start/resume button would show right now. */
  readonly startLabel = computed(() => {
    if (this.timer.remainingSeconds() < this.timer.totalDuration()) {
      return this.i18n.t('pages.dashboard.timer.resume');
    }
    return this.i18n.t(
      this.timer.timerType() === 'work'
        ? 'pages.dashboard.timer.startFocus'
        : 'pages.dashboard.timer.startBreak',
    );
  });
  readonly quickStartLabel = computed(() => {
    if (this.timer.remainingSeconds() < this.timer.totalDuration()) {
      return this.i18n.t('pages.dashboard.timer.quickResume');
    }
    return this.i18n.t(
      this.timer.timerType() === 'work'
        ? 'pages.dashboard.timer.quickStartFocus'
        : 'pages.dashboard.timer.quickStartBreak',
    );
  });

  readonly todayLabel = computed(() => {
    this.todayKey();
    return new Intl.DateTimeFormat(this.i18n.locale(), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }).format(new Date());
  });
  readonly greeting = computed(() => {
    const hour = new Date().getHours();
    if (hour < 12) return this.i18n.t('pages.dashboard.greeting.morning');
    if (hour < 18) return this.i18n.t('pages.dashboard.greeting.afternoon');
    return this.i18n.t('pages.dashboard.greeting.evening');
  });

  /** Newest first. The card scrolls, so the badge and the list always agree. */
  readonly recentSessions = computed(() =>
    this.todaySessions().toSorted(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    ),
  );

  readonly commands = computed<DashboardCommand[]>(() => {
    const commands: DashboardCommand[] = [];
    if (this.timer.isRunning()) {
      commands.push({
        id: 'pause',
        label: this.i18n.t('pages.dashboard.palette.commands.pause'),
        hint: this.timerModeLabel(),
        keywords: 'stop hold break focus',
        group: 'Timer',
        icon: 'pause',
        shortcut: 'Space',
        run: () => this.timer.pause(),
      });
    } else {
      commands.push({
        id: 'start',
        label: this.startLabel(),
        hint: this.i18n.t('pages.dashboard.palette.commands.startHint', {
          mode: this.timerModeLabel(),
        }),
        keywords: 'begin resume play focus break timer',
        group: 'Timer',
        icon: 'play',
        shortcut: 'Space',
        run: () => this.startTimer(),
      });
    }
    commands.push(
      {
        id: 'skip',
        label: this.i18n.t('pages.dashboard.palette.commands.skipLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.skipHint'),
        keywords: 'next advance break focus timer',
        group: 'Timer',
        icon: 'skip',
        shortcut: 'S',
        run: () => this.skipTimer(),
      },
      {
        id: 'reset',
        label: this.i18n.t('pages.dashboard.palette.commands.resetLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.resetHint'),
        keywords: 'restart cycle timer',
        group: 'Timer',
        icon: 'reset',
        shortcut: 'R',
        run: () => this.resetTimer(),
      },
      {
        id: 'fullscreen',
        label: this.i18n.t('pages.dashboard.palette.commands.fullscreenLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.fullscreenHint'),
        keywords: 'zen focus distraction timer',
        group: 'Timer',
        icon: 'fullscreen',
        shortcut: 'F',
        run: () => this.toggleFullscreen(),
      },
      {
        id: 'mini',
        label: this.i18n.t('pages.dashboard.palette.commands.miniLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.miniHint'),
        keywords: 'floating small widget window',
        group: 'Timer',
        icon: 'mini',
        shortcut: 'M',
        run: () => void this.toggleMiniMode(),
      },
      {
        id: 'next-task',
        label: this.i18n.t('pages.dashboard.palette.commands.nextTaskLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.nextTaskHint', {
          count: this.openTodayTasks(),
        }),
        keywords: 'task next work today',
        group: 'Tasks',
        icon: 'target',
        shortcut: 'N',
        run: () => this.focusNextTask(),
      },
      {
        id: 'add-task',
        label: this.i18n.t('pages.dashboard.palette.commands.addTaskLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.addTaskHint'),
        keywords: 'new create task today',
        group: 'Tasks',
        icon: 'plus',
        shortcut: 'Ctrl N',
        run: () => this.addTaskForToday(),
      },
      {
        id: 'settings',
        label: this.i18n.t('pages.dashboard.palette.commands.settingsLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.settingsHint'),
        keywords: 'preferences options configure page',
        group: 'Pages',
        icon: 'settings',
        run: () => this.openPage('/settings'),
      },
      {
        id: 'tasks',
        label: this.i18n.t('pages.dashboard.palette.commands.tasksLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.tasksHint'),
        keywords: 'board work page',
        group: 'Pages',
        icon: 'tasks',
        run: () => this.openPage('/tasks'),
      },
      {
        id: 'analytics',
        label: this.i18n.t('pages.dashboard.palette.commands.analyticsLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.analyticsHint'),
        keywords: 'stats charts report page',
        group: 'Pages',
        icon: 'chart',
        run: () => this.openPage('/analytics'),
      },
      {
        id: 'today',
        label: this.i18n.t('pages.dashboard.palette.commands.todayLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.todayHint'),
        keywords: 'today board page',
        group: 'Pages',
        icon: 'sun',
        run: () => this.openPage('/today'),
      },
      {
        id: 'shortcuts',
        label: this.i18n.t('pages.dashboard.palette.commands.shortcutsLabel'),
        hint: this.i18n.t('pages.dashboard.palette.commands.shortcutsHint'),
        keywords: 'keys help accessibility',
        group: 'Help',
        icon: 'keyboard',
        shortcut: '?',
        run: () => this.openShortcuts(),
      },
    );
    return commands;
  });

  readonly filteredCommands = computed(() =>
    filterDashboardCommands(this.commands(), this.paletteQuery()),
  );

  readonly activeCommandId = computed(() => {
    const command = this.paletteCommands()[this.paletteIndex()];
    return command ? `dashboard-command-${command.id}` : null;
  });

  /** The filtered commands split into labelled groups in painted order. */
  readonly paletteGroups = computed(() =>
    groupDashboardCommands(this.filteredCommands(), (group) => this.paletteGroupLabel(group)),
  );

  private paletteGroupLabel(group: DashboardCommandGroup): string {
    return this.i18n.t(`pages.dashboard.palette.groups.${DASHBOARD_COMMAND_GROUP_KEYS[group]}`);
  }

  /** The same rows as `paletteGroups`, flattened for keyboard navigation. */
  readonly paletteCommands = computed(() =>
    this.paletteGroups().flatMap((group) => group.items.map((entry) => entry.command)),
  );

  constructor() {
    // Move focus into the palette the moment it is rendered. The signal view
    // query is the only reliable way to reach it: the dialog does not exist
    // until the `@if` above resolves.
    effect(() => {
      if (!this.paletteOpen()) return;
      const input = this.paletteInput();
      if (input) input.nativeElement.focus();
    });
  }

  ngOnInit(): void {
    this.initAsync();
  }

  private async initAsync(): Promise<void> {
    await this.timer.init();
    await this.settingsService.loadSettings();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();

    // Restore the focused task, but only if it was chosen today: a task picked
    // yesterday is not this morning's task, and the dashboard used to link the
    // timer to it anyway (see CHANGELOG).
    const focusId = readFocusedTaskId();
    if (focusId) {
      this.selectedTaskId.set(focusId);
      this.taskSelectModel.update((m) => ({ ...m, taskId: focusId }));
    }

    // What this page does when a session ends — and only what this page can do.
    // The alert itself (tone, card, system notification) is raised by
    // `TimerService`, which is always alive: this callback only exists while the
    // Dashboard is mounted, and a session that ended on another page used to
    // finish in silence because the ring hung off it (see the CHANGELOG).
    this.timer.onComplete((completedType) => {
      this.loadTodaySessions();
      // Fire confetti when the configured number of focus sessions completes.
      if (
        completedType === 'work' &&
        this.timer.sessionCount() % this.sessionsBeforeLongBreak() === 0
      ) {
        this.confettiTimeout = setTimeout(() => this.confetti()?.fire(), 300);
      }
    });

    this.loadTodaySessions();
    this.watchDay();
  }

  /**
   * Starts the page's counters over when the local day turns while it is open.
   *
   * The timer service starts its own cycle over at midnight; this is the other
   * half — the session list, the daily goal and the completed-task count read
   * from the database, and without a reload they would keep showing yesterday's
   * numbers until the page was left and opened again.
   */
  private watchDay(): void {
    if (this.dayIntervalId) return;
    this.dayIntervalId = setInterval(() => {
      const day = localDayKey(new Date());
      if (day === this.todayKey()) return;
      this.todayKey.set(day);
      // A focused task is a choice for one day, so the new day starts without
      // one — the same rule `readFocusedTaskId` applies on the next launch.
      this.selectTask('');
      void this.loadTodaySessions();
    }, 60_000);
  }

  startTimer(): void {
    this.notifications.dismiss();
    const taskId = this.selectedTaskId() || null;
    this.timer.linkTask(taskId, this.linkedTaskTitle(taskId));
    this.timer.start();
    this.loadTodaySessions();
  }

  stopTimer(): void {
    this.timer.stop();
    this.loadTodaySessions();
  }

  skipTimer(): void {
    this.timer.skip();
    this.loadTodaySessions();
  }

  resetTimer(): void {
    this.timer.reset();
    this.loadTodaySessions();
  }

  focusNextTask(): void {
    const quadrant = this.taskService.focusQuadrant();
    const nextTask = this.taskService
      .todayTasks()
      .find((task) => task.quadrant === quadrant && task.id !== this.selectedTaskId());
    if (nextTask) this.selectTask(nextTask.id);
  }

  clearFocusedTask(): void {
    this.selectTask('');
  }

  /** One click on an "up next" row: link the task and start the block. */
  startTaskNow(taskId: string): void {
    this.selectTask(taskId);
    this.startTimer();
  }

  addTaskForToday(): void {
    this.taskEditor.openAdd({ addToToday: true });
  }

  /**
   * The task the timer is running against can be corrected from here.
   *
   * The dashboard says which task the session is for and how much of the day is
   * done; a wrong title or a deadline that has moved is fixed in the app's one
   * task form, which opens over this page — the clock, the session and the
   * dashboard itself stay exactly as they were, and so does the route.
   */
  editActiveTask(): void {
    const task = this.activeTask();
    if (!task) return;
    this.taskEditor.openEdit(task);
  }

  selectTask(taskId: string): void {
    this.selectedTaskId.set(taskId);
    this.taskSelectModel.update((m) => ({ ...m, taskId }));
    saveFocusedTaskId(taskId);
    this.timer.linkTask(taskId || null, this.linkedTaskTitle(taskId || null));
  }

  onTaskSelect(): void {
    const taskId = this.taskSelectModel().taskId;
    this.selectedTaskId.set(taskId);
    saveFocusedTaskId(taskId);
    this.timer.linkTask(taskId || null, this.linkedTaskTitle(taskId || null));
  }

  /** The title travels with the id so a session keeps its work's name. */
  private linkedTaskTitle(taskId: string | null): string | null {
    return taskId
      ? (this.taskService.tasks().find((task) => task.id === taskId)?.title ?? null)
      : null;
  }

  quadrantFullLabel(quadrant: string | null): string {
    const key = quadrant ? QUADRANT_KEY[quadrant as TaskQuadrant] : null;
    if (!key || !QUADRANT_CONFIG[quadrant as TaskQuadrant]) {
      return this.i18n.t('common.unassigned');
    }
    return this.i18n.t(`common.quadrants.${key}.fullLabel`);
  }

  /** An icon that says the same thing as the quadrant's colour. */
  quadrantIcon(quadrant: string | null): IconName {
    switch (quadrant) {
      case 'urgent-important':
        return 'flame';
      case 'important':
        return 'target';
      case 'urgent':
        return 'clock';
      case 'neither':
        return 'moon';
      default:
        return 'x';
    }
  }

  sessionTypeLabel(type: TimerType): string {
    if (type === 'work') return this.i18n.t('pages.dashboard.sessionTypes.focus');
    return this.i18n.t(
      type === 'long-break'
        ? 'pages.dashboard.sessionTypes.longBreak'
        : 'pages.dashboard.sessionTypes.shortBreak',
    );
  }

  sessionIcon(type: TimerType): IconName {
    if (type === 'work') return 'target';
    return type === 'long-break' ? 'moon' : 'coffee';
  }

  sessionTitle(session: PomodoroSession): string {
    const title = session.taskTitle?.trim();
    return title && title.length > 0 ? title : this.sessionTypeLabel(session.type);
  }

  sessionDuration(session: PomodoroSession): string {
    if (session.durationActual < 60) {
      return this.i18n.t('common.duration.seconds', {
        seconds: Math.max(0, session.durationActual),
      });
    }
    return this.formatDuration(session.durationActual);
  }

  sessionClock(session: PomodoroSession): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(session.startedAt));
  }

  private formatDuration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) {
      return this.i18n.t('common.duration.hoursMinutes', { hours, minutes: minutes % 60 });
    }
    return this.i18n.t('common.duration.minutes', { minutes });
  }

  // ===== Command palette =====

  openPalette(): void {
    this.paletteReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.paletteQuery.set('');
    this.paletteIndex.set(0);
    this.paletteOpen.set(true);
  }

  closePalette(): void {
    if (!this.paletteOpen()) return;
    this.paletteOpen.set(false);
    this.paletteQuery.set('');
    this.paletteIndex.set(0);
    this.restoreFocus(this.paletteReturnFocus);
    this.paletteReturnFocus = null;
  }

  onPaletteInput(event: Event): void {
    this.paletteQuery.set((event.target as HTMLInputElement).value);
    this.paletteIndex.set(0);
  }

  onPaletteKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.closePalette();
        return;
      case 'Tab':
        this.trapTab(event);
        return;
      case 'ArrowDown':
      case 'ArrowUp':
      case 'Home':
      case 'End': {
        const list = this.paletteCommands();
        if (!list.length) return;
        event.preventDefault();
        event.stopPropagation();
        let index = this.paletteIndex();
        if (event.key === 'ArrowDown') index = (index + 1) % list.length;
        if (event.key === 'ArrowUp') index = (index - 1 + list.length) % list.length;
        if (event.key === 'Home') index = 0;
        if (event.key === 'End') index = list.length - 1;
        this.paletteIndex.set(index);
        return;
      }
      case 'Enter': {
        const command = this.paletteCommands()[this.paletteIndex()];
        if (!command) return;
        event.preventDefault();
        event.stopPropagation();
        this.runCommand(command);
        return;
      }
      default:
        return;
    }
  }

  runCommand(command: DashboardCommand): void {
    const restore = this.paletteReturnFocus;
    this.paletteOpen.set(false);
    this.paletteQuery.set('');
    this.paletteIndex.set(0);
    this.paletteReturnFocus = null;
    setTimeout(() => {
      command.run();
      if (!this.paletteOpen() && !this.shortcutsOpen()) this.restoreFocus(restore);
    }, 0);
  }

  // ===== Shortcuts dialog =====

  openShortcuts(): void {
    this.shortcutsReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.shortcutsOpen.set(true);
    setTimeout(() => this.focusFirstInShortcuts(), 0);
  }

  closeShortcuts(): void {
    if (!this.shortcutsOpen()) return;
    this.shortcutsOpen.set(false);
    this.restoreFocus(this.shortcutsReturnFocus);
    this.shortcutsReturnFocus = null;
  }

  onShortcutsKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeShortcuts();
      return;
    }
    if (event.key === 'Tab') this.trapTab(event);
  }

  private focusFirstInShortcuts(): void {
    const panel = document.querySelector<HTMLElement>('.shortcuts-dialog');
    panel?.querySelector<HTMLElement>('button')?.focus();
  }

  // ===== Keyboard =====

  onWindowKeydown(event: KeyboardEvent): void {
    if (this.paletteOpen() || this.shortcutsOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.paletteOpen()) this.closePalette();
        else this.closeShortcuts();
      }
      return;
    }
    if (event.key === 'Escape' && this.isFullscreen()) {
      event.preventDefault();
      this.toggleFullscreen();
      return;
    }
    if (event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.openPalette();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.isTypingTarget(event.target)) return;

    // `?` is Shift+/ on most layouts, but the reported key is not guaranteed on
    // every one; both spellings open the same dialog.
    if (event.key === '?' || (event.shiftKey && event.code === 'Slash')) {
      event.preventDefault();
      this.openShortcuts();
      return;
    }

    switch (event.key.toLowerCase()) {
      case 's':
        event.preventDefault();
        this.skipTimer();
        return;
      case 'r':
        event.preventDefault();
        this.resetTimer();
        return;
      case 'f':
        event.preventDefault();
        this.toggleFullscreen();
        return;
      case 'n':
        event.preventDefault();
        this.focusNextTask();
        return;
      case 'e':
        event.preventDefault();
        this.editActiveTask();
        return;
      case 'm':
        event.preventDefault();
        void this.toggleMiniMode();
        return;
      default:
        return;
    }
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return (
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      target.isContentEditable ||
      target.getAttribute('role') === 'textbox' ||
      target.getAttribute('role') === 'combobox'
    );
  }

  private trapTab(event: KeyboardEvent): void {
    const panel = event.currentTarget as HTMLElement | null;
    if (!panel) return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private restoreFocus(element: HTMLElement | null): void {
    if (element?.isConnected) element.focus();
  }

  openPage(path: string): void {
    void this.router.navigate([path]);
  }

  toggleFullscreen(): void {
    const opening = !this.isFullscreen();
    this.isFullscreen.set(opening);
    setTimeout(() => {
      if (opening) this.exitFullscreenBtn()?.nativeElement.focus();
      else this.fullscreenActionBtn()?.nativeElement.focus();
    }, 0);
  }

  async toggleMiniMode(): Promise<void> {
    if (this.ui.isMiniMode()) {
      await this.ui.exitMiniMode();
    } else {
      await this.ui.enterMiniMode();
    }
  }

  ngOnDestroy(): void {
    if (this.confettiTimeout) {
      clearTimeout(this.confettiTimeout);
      this.confettiTimeout = null;
    }
    if (this.dayIntervalId) {
      clearInterval(this.dayIntervalId);
      this.dayIntervalId = null;
    }
    this.timer.onComplete(null);
  }

  private async loadTodaySessions(): Promise<void> {
    const sessions = await this.db.getTodaySessions();
    this.todaySessions.set(sessions);
    this.sessionsLoading.set(false);
  }
}
