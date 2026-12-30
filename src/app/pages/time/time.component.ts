import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DbService } from '../../core/services/db.service';
import { TaskService } from '../../core/services/task.service';
import { PomodoroSession } from '../../core/models/session.model';
import { TimeCadence, TimePeriodKey } from '../../core/models/time-report.model';
import {
  TIME_PERIODS,
  buildTimeReport,
  dayKey,
  formatDayLabel,
  formatDuration,
  formatTimeOfDay,
} from '../../core/utils/time-report.util';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { VirtualWindowDirective } from '../../shared/directives/virtual-window.directive';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/time';

/**
 * Time, grouped by the work it paid for.
 *
 * The app already recorded every focus session against a task; what it could
 * not answer was "how much of my life has code review taken?", because a
 * repeating task arrives as a new row each day. This page groups those rows by
 * title, so a daily copy adds to the same total, and puts the answer in three
 * places at once: the all-time figure (till today), the period in view, and the
 * shape of the period as a bar per day/week/month/year.
 *
 * It is deliberately a page rather than another card on Analytics: it is about
 * one question, and the answer is a list long enough to read.
 */
@Component({
  selector: 'app-time',
  imports: [
    RouterLink,
    TooltipDirective,
    VirtualWindowDirective,
    PageHeaderComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown.escape)': 'onEscape($event)',
  },
  templateUrl: './time.component.html',
  styleUrl: './time.component.css',
})
export class TimeComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskService = inject(TaskService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly i18n = inject(I18nService);

  readonly sessions = signal<PomodoroSession[]>([]);
  readonly period = signal<TimePeriodKey>('month');
  readonly searchQuery = signal('');
  readonly selectedKey = signal<string | null>(null);
  readonly customFrom = signal(TimeComponent.dayOffset(-6));
  readonly customTo = signal(dayKey(new Date()));

  protected readonly periodOptions = computed(() =>
    TIME_PERIODS.map((option) => ({
      key: option.key,
      label: this.i18n.t(option.labelKey),
    })),
  );
  protected readonly maxDate = dayKey(new Date());

  /**
   * The list is a fixed-height virtual window. Cards are 160px tall on a wide
   * screen, 224px below 900px and 200px on a 2560px screen, so the row pitch is
   * the card plus its gap; the directive below only ever creates the rows
   * inside the viewport.
   */
  private readonly wideQuery: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 901px)')
      : null;
  private readonly hugeQuery: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 2560px)')
      : null;
  private readonly wide = signal(this.wideQuery?.matches ?? true);
  private readonly huge = signal(this.hugeQuery?.matches ?? false);
  protected readonly rowHeight = computed(() => (this.huge() ? 216 : this.wide() ? 176 : 240));
  private readonly listViewport = viewChild<ElementRef<HTMLElement>>('timeViewport');
  private readonly detailClose = viewChild<ElementRef<HTMLButtonElement>>('detailClose');

  /** One pass over sessions and tasks produces every number on the page. */
  readonly report = computed(() =>
    buildTimeReport({
      sessions: this.sessions(),
      tasks: this.taskService.tasks(),
      period: this.period(),
      customFrom: this.customFrom(),
      customTo: this.customTo(),
      locale: this.i18n.locale(),
    }),
  );

  protected readonly totals = computed(() => this.report().totals);
  protected readonly groups = computed(() => this.report().groups);
  protected readonly insights = computed(() => this.report().insights);
  protected readonly currentPeriod = computed(() => this.report().period);
  protected readonly hasAnySessions = computed(() => this.report().hasAnySessions);
  protected readonly selectedGroup = computed(
    () => this.groups().find((group) => group.key === this.selectedKey()) ?? null,
  );

  protected readonly filteredGroups = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) return this.groups();
    return this.groups().filter((group) => group.title.toLowerCase().includes(query));
  });

  /**
   * The whole period as one bar: the five largest pieces of work and how much of
   * the tracked time each took. The list below answers "how much", this answers
   * "how much of the total" without a single click.
   */
  protected readonly allocation = computed(() => {
    const total = Math.max(1, this.totals().seconds);
    const sorted = this.groups().toSorted((a, b) => b.periodSeconds - a.periodSeconds);
    const top = sorted.slice(0, 5);
    const topSeconds = top.reduce((sum, group) => sum + group.periodSeconds, 0);
    return {
      parts: top.map((group, index) => ({
        key: group.key,
        title: group.title,
        seconds: group.periodSeconds,
        percent: Math.max(1, Math.round((group.periodSeconds / total) * 100)),
        tone: index,
      })),
      rest: Math.max(0, total - topSeconds),
      restPercent: Math.max(0, Math.round(((total - topSeconds) / total) * 100)),
    };
  });

  protected readonly periodRange = computed(() => {
    const period = this.currentPeriod();
    if (!period.from) return '';
    return period.from === period.to
      ? this.dayLabel(period.from)
      : `${this.dayLabel(period.from)} – ${this.dayLabel(period.to)}`;
  });

  protected duration(seconds: number): string {
    return formatDuration(seconds, this.i18n.locale());
  }

  /** The allocation bar, read aloud as words rather than as five widths. */
  protected allocationLabel(): string {
    const parts = this.allocation().parts;
    if (!parts.length) return this.i18n.t('pages.time.allocation.emptyAria');
    return parts.map((part) => `${part.title} ${part.percent}%`).join(', ');
  }

  protected dayLabel(value: string): string {
    return formatDayLabel(value, this.i18n.locale());
  }

  protected timeLabel(value: string): string {
    return formatTimeOfDay(value, this.i18n.locale());
  }

  constructor() {
    this.listenTo(this.wideQuery, this.wide);
    this.listenTo(this.hugeQuery, this.huge);
    // A dialog that opens should take the keyboard with it; the close button is
    // the first thing a keyboard user needs. Deferred because the sheet is only
    // in the DOM after the render that follows `selectedKey`.
    effect(() => {
      if (!this.selectedKey()) return;
      setTimeout(() => this.detailClose()?.nativeElement.focus());
    });
  }

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
    this.sessions.set(await this.db.getAllSessions());
  }

  protected setPeriod(period: TimePeriodKey): void {
    this.period.set(period);
    // A row that is not in the new window cannot stay open, and a new window
    // starts at its own top rather than at the old scroll offset.
    this.selectedKey.set(null);
    this.resetScroll();
  }

  protected onCustomFrom(event: Event): void {
    const value = this.clampDate((event.target as HTMLInputElement).value);
    if (!value) return;
    this.customFrom.set(value);
    if (value > this.customTo()) this.customTo.set(value);
    this.enterCustomRange();
  }

  protected onCustomTo(event: Event): void {
    const value = this.clampDate((event.target as HTMLInputElement).value);
    if (!value) return;
    this.customTo.set(value);
    if (value < this.customFrom()) this.customFrom.set(value);
    this.enterCustomRange();
  }

  protected openGroup(key: string): void {
    this.selectedKey.set(key);
  }

  protected closeDetail(): void {
    this.selectedKey.set(null);
  }

  /** Escape closes the detail sheet before it reaches the shell's shortcuts. */
  protected onEscape(event: Event): void {
    if (!this.selectedKey()) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeDetail();
  }

  protected onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
    this.resetScroll();
  }

  protected clearSearch(): void {
    this.searchQuery.set('');
    this.resetScroll();
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  /** The colour family a card's bars wear, matching the legend and its badge. */
  protected toneOf(group: { cadence: TimeCadence }): string {
    switch (group.cadence) {
      case 'one-off':
        return 'one-off';
      case 'multi-day':
        return 'multi-day';
      case 'untasked':
        return 'untasked';
      default:
        return 'repeating';
    }
  }

  protected chartLabel(group: {
    title: string;
    buckets: { label: string; seconds: number }[];
  }): string {
    const total = group.buckets.reduce((sum, bucket) => sum + bucket.seconds, 0);
    return this.i18n.t('pages.time.row.chartLabel', {
      title: group.title,
      duration: this.duration(total),
      period: this.currentPeriod().shortLabel,
    });
  }

  private enterCustomRange(): void {
    this.period.set('custom');
    this.selectedKey.set(null);
    this.resetScroll();
  }

  private resetScroll(): void {
    const viewport = this.listViewport()?.nativeElement;
    if (viewport) viewport.scrollTop = 0;
  }

  private listenTo(query: MediaQueryList | null, state: { set(value: boolean): void }): void {
    if (!query) return;
    const onChange = (event: MediaQueryListEvent): void => state.set(event.matches);
    query.addEventListener('change', onChange);
    this.destroyRef.onDestroy(() => query.removeEventListener('change', onChange));
  }

  private clampDate(value: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    return value > this.maxDate ? this.maxDate : value;
  }

  private static dayOffset(offset: number): string {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return dayKey(date);
  }
}
