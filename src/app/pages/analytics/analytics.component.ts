import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import {
  DbService,
  type HabitEntryRecord,
  type HabitRecord,
  type JournalEntryRecord,
} from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { PomodoroSession } from '../../core/models/session.model';
import {
  AnalyticsReport,
  buildAnalytics,
  journalFocusCorrelation,
  localDay,
} from '../../core/utils/insights.util';
import { journalText } from '../../core/utils/journal-content.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/analytics';

/**
 * Analytics.
 *
 * Everything on this page is derived from records the app already keeps —
 * pomodoro sessions, tasks, habits, habit check-ins and journal entries — and
 * every number is paired with a plain-language reading of it, so the page
 * answers "what should I change?" rather than just showing charts.
 */
@Component({
  selector: 'app-analytics',
  imports: [TooltipDirective, DecimalPipe, PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.css',
})
export class AnalyticsComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskService = inject(TaskService);
  protected readonly i18n = inject(I18nService);

  readonly sessions = signal<PomodoroSession[]>([]);
  private readonly habits = signal<HabitRecord[]>([]);
  private readonly habitEntries = signal<HabitEntryRecord[]>([]);
  private readonly journal = signal<JournalEntryRecord[]>([]);

  protected readonly weekdayNames = computed(() => {
    const format = new Intl.DateTimeFormat(this.i18n.locale(), { weekday: 'narrow' });
    return Array.from({ length: 7 }, (_, index) => format.format(new Date(2024, 0, 1 + index)));
  });

  /** One pass over all records produces every number on the page. */
  readonly report = computed<AnalyticsReport>(() =>
    buildAnalytics({
      sessions: this.sessions(),
      tasks: this.taskService.tasks(),
      habits: this.habits(),
      habitEntries: this.habitEntries(),
      journal: this.journal(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly totals = computed(() => this.report().totals);

  /**
   * Put one reading under the user's eye without making them scroll a page of
   * charts to find it. The chips are the page's chapter list.
   */
  jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  private readonly heatByDate = computed(() => {
    const map = new Map<string, { level: number; label: string }>();
    for (const cell of this.report().heatmap)
      map.set(cell.date, { level: cell.level, label: cell.label });
    return map;
  });

  readonly recentSessions = computed(() => {
    const tasks = this.taskService.tasks();
    return this.sessions()
      .filter((session) => session.type === 'work')
      .slice(0, 40)
      .map((session) => ({
        ...session,
        taskName: session.taskId
          ? (tasks.find((task) => task.id === session.taskId)?.title ??
            this.i18n.t('pages.analytics.sessions.unknownTask'))
          : null,
      }));
  });

  readonly journalCorrelation = computed(() => {
    const byDay = new Map<string, number>();
    for (const session of this.sessions()) {
      if (session.type !== 'work') continue;
      const date = new Date(session.startedAt);
      if (Number.isNaN(date.getTime())) continue;
      const key = localDay(date);
      byDay.set(key, (byDay.get(key) ?? 0) + session.durationActual / 60);
    }
    if (!byDay.size) return null;
    const match = journalFocusCorrelation(
      byDay,
      this.journal()
        .filter((entry) => journalText(entry.content).length > 0)
        .map((entry) => entry.date),
    );
    return match.journalledDays >= 3 && match.otherDays >= 3 ? match : null;
  });

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
    const [sessions, habits, habitEntries, journal] = await Promise.all([
      this.db.getAllSessions(),
      this.db.getHabits(),
      this.db.getAllHabitEntries(),
      this.db.getJournalEntries(),
    ]);
    this.sessions.set(sessions);
    this.habits.set(habits);
    this.habitEntries.set(habitEntries);
    this.journal.set(journal);
  }

  // ── Template helpers ──────────────────────────────────────────────────────
  protected levelFor(date: string): number {
    return this.heatByDate().get(date)?.level ?? 0;
  }

  protected labelFor(date: string): string {
    return this.heatByDate().get(date)?.label ?? date;
  }

  protected twoDigit(value: number): string {
    return String(value).padStart(2, '0');
  }

  protected sparkPoints(values: number[]): string {
    if (!values.length) return '';
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? 100 / (values.length - 1) : 100;
    return values
      .map((value, index) => `${(index * step).toFixed(1)},${(23 - (value / max) * 21).toFixed(1)}`)
      .join(' ');
  }

  private flowMax = computed(() =>
    Math.max(1, ...this.report().taskFlow.flatMap((week) => [week.created, week.completed])),
  );

  protected flowPercent(value: number): number {
    return (value / this.flowMax()) * 100;
  }

  private journalMax = computed(() =>
    Math.max(1, ...this.report().journal.weeks.map((week) => week.words)),
  );

  protected journalPercent(words: number): number {
    return (words / this.journalMax()) * 100;
  }

  protected minutes(seconds: number): string {
    const total = Math.round(seconds / 60);
    if (total >= 60) {
      return this.i18n.t('common.duration.hoursMinutes', {
        hours: Math.floor(total / 60),
        minutes: total % 60,
      });
    }
    return this.i18n.t('common.duration.minutes', { minutes: total });
  }

  protected formatTime(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : this.i18n.formatTime(date);
  }

  protected dayLabel(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const today = localDay(new Date());
    if (localDay(date) === today) return this.i18n.t('pages.analytics.sessions.today');
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (localDay(date) === localDay(yesterday))
      return this.i18n.t('pages.analytics.sessions.yesterday');
    return date.toLocaleDateString(this.i18n.locale(), { day: 'numeric', month: 'short' });
  }
}
