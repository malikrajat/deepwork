import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TaskService } from '../../core/services/task.service';
import {
  QUADRANT_ORDER,
  ScheduleService,
  clampMinute,
  dayKey,
  formatMinute,
  parseTimeInput,
  snapMinute,
} from '../../core/services/schedule.service';
import { QUADRANT_CONFIG } from '../../core/constants/theme.constants';
import {
  Task,
  TaskQuadrant,
  TASK_TITLE_MAX_LENGTH,
  normalizeTaskTitle,
} from '../../core/models/task.model';
import {
  BreakBlock,
  DaySchedule,
  FocusBlock,
  MAX_POMODOROS,
  MIN_POMODOROS,
  MinuteOfDay,
  ScheduleBlock,
} from '../../core/models/schedule.model';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { TaskEditorService } from '../../core/services/task-editor.service';
import { FocusLauncherService } from '../../core/services/focus-launcher.service';
import { SpeechService } from '../../core/services/speech.service';
import { MicButtonComponent } from '../../shared/components/mic-button/mic-button.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { insertDictationIntoField } from '../../core/utils/dictation.util';
import { I18nService } from '../../core/services/i18n.service';
import { localDayKey } from '../../core/utils/task-day.util';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/calendar';

const QUADRANT_KEY: Record<TaskQuadrant, string> = {
  'urgent-important': 'urgentImportant',
  important: 'important',
  urgent: 'urgent',
  neither: 'neither',
};

interface BlockLayout {
  block: ScheduleBlock;
  top: number;
  height: number;
  left: number;
  width: number;
  tasks: Task[];
  color: string;
  tint: string;
  stroke: string;
}

interface DragState {
  taskId: string;
  title: string;
  source: 'rail' | 'event';
  originStart: MinuteOfDay;
  grabOffsetMin: number;
  previewStart: MinuteOfDay;
  startX: number;
  startY: number;
  overGrid: boolean;
  moved: boolean;
}

interface ResizeState {
  taskId: string;
  startY: number;
  basePomodoros: number;
}

interface PanelState {
  startMin: MinuteOfDay;
  blockId: string | null;
}

/** "rgba(r, g, b, a)" needs the channels, and color-mix() is not available everywhere. */
function hexToRgb(hex: string): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const int = Number.parseInt(full, 16);
  if (!Number.isFinite(int)) return '139, 92, 246';
  return `${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}`;
}

const COLLAPSED_GROUPS_KEY = 'deepwork_calendar_collapsed_groups';
const RAIL_GROUP_IDS = [
  'urgent-important',
  'important',
  'urgent',
  'neither',
  'unassigned',
] as const;

/** Which queue groups the user folded away — remembered between sessions. */
function readCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_GROUPS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function persistCollapsedGroups(value: Record<string, boolean>): void {
  try {
    localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(value));
  } catch {
    /* layout preference only — safe to drop */
  }
}

/**
 * Google-Calendar-style timeline for the four quadrants.
 *
 * The page is a projection of the Eisenhower matrix: tasks are queued in
 * quadrant order and in the order they appear inside a quadrant, then poured
 * into pomodoro focus blocks with the short/long breaks reserved between them.
 * Dragging on the timeline pins a task and re-sequences its quadrant, so both
 * views always describe the same plan.
 */
@Component({
  selector: 'app-calendar',
  imports: [TooltipDirective, MicButtonComponent, PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:pointermove)': 'onPointerMove($event)',
    '(window:pointerup)': 'onPointerUp($event)',
    '(window:pointercancel)': 'onPointerUp($event)',
    '(window:keydown.escape)': 'onEscape()',
  },
  templateUrl: './calendar.component.html',
  styleUrl: './calendar.component.css',
})
export class CalendarComponent implements OnInit, OnDestroy {
  protected readonly schedule = inject(ScheduleService);
  private readonly taskService = inject(TaskService);
  private readonly taskEditor = inject(TaskEditorService);
  private readonly focusLauncher = inject(FocusLauncherService);
  protected readonly speech = inject(SpeechService);
  protected readonly i18n = inject(I18nService);

  protected readonly pomodoroChoices = [1, 2, 3, 4, 5, 6];
  protected readonly pxPerMinute = 1.8;
  /** Shared task-title limit, applied to the panel's new-task input. */
  protected readonly titleMax = TASK_TITLE_MAX_LENGTH;

  private readonly gridRef = viewChild<ElementRef<HTMLElement>>('grid');
  private readonly newTitleInput = viewChild<ElementRef<HTMLInputElement>>('newTitleInput');
  private readonly clock = signal(new Date());
  private timerId: ReturnType<typeof setInterval> | null = null;

  // Interaction state
  private drag: DragState | null = null;
  private resize: ResizeState | null = null;
  private suppressClick = false;

  protected readonly dragTaskId = signal<string | null>(null);
  protected readonly dragGhost = signal<{ x: number; y: number; title: string } | null>(null);
  protected readonly dragPreviewStart = signal<MinuteOfDay | null>(null);
  protected readonly panel = signal<PanelState | null>(null);
  protected readonly search = signal('');
  protected readonly newTitle = signal('');
  protected readonly newPomodoros = signal(1);
  protected readonly collapsedGroups = signal<Record<string, boolean>>(readCollapsedGroups());

  // ── Derived state ─────────────────────────────────────────────────────────
  protected readonly selectedDate = this.schedule.selectedDate;
  protected readonly focusMinutes = this.schedule.focusMinutes;
  protected readonly pomodorosBeforeLongBreak = this.schedule.pomodorosBeforeLongBreak;

  protected readonly daySchedule = computed<DaySchedule>(() => this.schedule.schedule());
  protected readonly totals = computed(() => this.daySchedule().totals);
  protected readonly overflow = computed(() => this.daySchedule().unscheduled);
  protected readonly hasPins = computed(() =>
    this.daySchedule().placements.some((placement) => placement.pinned),
  );

  /** The first task in queue order that today's focus quadrant allows. */
  protected readonly nextFocusTask = computed(
    () =>
      this.queueGroups()
        .flatMap((group) => group.items)
        .find((item) => this.focusLauncher.canStart(item.task))?.task ?? null,
  );

  protected readonly startTime = computed(() => formatMinute(this.schedule.prefs().dayStart));
  protected readonly endTime = computed(() => formatMinute(this.schedule.prefs().dayEnd));
  protected readonly longDate = computed(() =>
    new Date(`${this.selectedDate()}T00:00:00Z`).toLocaleDateString(this.i18n.locale(), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  );

  protected readonly isToday = computed(() => this.selectedDate() === localDayKey(this.clock()));

  protected readonly weekStrip = computed(() =>
    this.schedule.weekDates().map((date) => {
      const summary = this.schedule.summaryFor(date);
      const d = new Date(`${date}T00:00:00Z`);
      return {
        date,
        weekday: d.toLocaleDateString(this.i18n.locale(), {
          weekday: 'short',
          timeZone: 'UTC',
        }),
        dayNumber: d.getUTCDate(),
        isToday: date === localDayKey(this.clock()),
        tasks: summary.tasks,
        focusLabel: summary.focusMinutes ? this.duration(summary.focusMinutes) : '—',
      };
    }),
  );

  protected readonly queueGroups = computed(() => {
    const queue = this.schedule.queue();
    const placements = this.daySchedule().placements;

    return QUADRANT_ORDER.map((quadrant) => {
      const items = queue.filter((item) => item.quadrant === quadrant);
      const cards = items.map((item, position) => {
        const placement = placements.find((p) => p.taskId === item.task.id);
        return {
          task: item.task,
          seq: item.index + 1,
          pomodoros: this.schedule.pomodorosOf(item.task.id),
          pinned: !!placement?.pinned,
          atLabel: placement
            ? `${formatMinute(placement.startMin)}–${formatMinute(placement.endMin)}`
            : this.i18n.t('pages.calendar.queue.auto'),
          isFirst: position === 0,
          isLast: position === items.length - 1,
        };
      });
      const focusMinutes =
        cards.reduce((sum, card) => sum + card.pomodoros, 0) * this.schedule.focusMinutes();
      return {
        id: quadrant,
        label: this.quadrantName(quadrant),
        color: QUADRANT_CONFIG[quadrant].color,
        items: cards,
        focusLabel: focusMinutes ? this.duration(focusMinutes) : '—',
      };
    });
  });

  protected readonly unassignedItems = computed(() => {
    const placements = this.daySchedule().placements;
    return this.schedule.unassigned().map((task) => {
      const placement = placements.find((p) => p.taskId === task.id);
      return {
        task,
        pinned: !!placement?.pinned,
        atLabel: placement
          ? formatMinute(placement.startMin)
          : this.i18n.t('pages.calendar.queue.notScheduled'),
      };
    });
  });

  protected readonly panelBlockId = computed(() => this.panel()?.blockId ?? null);

  protected readonly panelBlock = computed(() => {
    const target = this.panel();
    if (!target?.blockId) return null;
    const block = this.daySchedule().blocks.find((candidate) => candidate.id === target.blockId);
    return block && block.kind === 'focus' ? block : null;
  });

  protected readonly panelBreak = computed(() => {
    const target = this.panel();
    if (!target?.blockId) return null;
    const block = this.daySchedule().blocks.find((candidate) => candidate.id === target.blockId);
    return block && block.kind !== 'focus' ? (block as BreakBlock) : null;
  });

  protected readonly panelSubtitle = computed(() => {
    const brk = this.panelBreak();
    if (brk) {
      return this.i18n.t(
        brk.kind === 'long-break'
          ? 'pages.calendar.panel.breakReservedLong'
          : 'pages.calendar.panel.breakReservedShort',
      );
    }
    const block = this.panelBlock();
    if (!block) return this.i18n.t('pages.calendar.panel.freeTime');
    return this.i18n.t('pages.calendar.panel.focusBlock', {
      index: block.index,
      duration: this.duration(block.endMin - block.startMin),
    });
  });

  protected readonly panelTasks = computed(() => {
    const block = this.panelBlock();
    if (block) {
      return block.taskIds
        .map((id) => this.taskService.tasks().find((task) => task.id === id))
        .filter((task): task is Task => !!task);
    }
    const target = this.panel();
    if (!target) return [];
    return this.daySchedule()
      .placements.filter((p) => target.startMin >= p.startMin && target.startMin < p.endMin)
      .map((p) => this.taskService.tasks().find((task) => task.id === p.taskId))
      .filter((task): task is Task => !!task);
  });

  protected readonly candidates = computed(() => {
    const query = this.search().trim().toLowerCase();
    const inPanel = new Set(this.panelTasks().map((task) => task.id));
    const scheduled = new Set(this.daySchedule().placements.map((p) => p.taskId));

    return this.poolTasks()
      .filter((task) => !inPanel.has(task.id))
      .filter((task) => !query || task.title.toLowerCase().includes(query))
      .sort(
        (a, b) =>
          Number(scheduled.has(a.id)) - Number(scheduled.has(b.id)) || a.priority - b.priority,
      )
      .slice(0, 30);
  });

  protected readonly hourMarks = computed(() => {
    const start = Math.floor(this.daySchedule().viewStartMin / 60);
    const end = Math.ceil(this.daySchedule().viewEndMin / 60);
    return Array.from({ length: Math.max(1, end - start) }, (_, i) => start + i);
  });

  protected readonly gridHeight = computed(
    () => (this.daySchedule().viewEndMin - this.daySchedule().viewStartMin) * this.pxPerMinute,
  );

  protected readonly layout = computed<BlockLayout[]>(() => {
    const tasks = this.taskService.tasks();
    const nodes = this.daySchedule().blocks.map((block) => ({
      block,
      start: block.startMin,
      end: block.endMin,
      column: 0,
      columns: 1,
    }));

    const columnEnds: number[] = [];
    for (const node of nodes.toSorted((a, b) => a.start - b.start || a.end - b.end)) {
      let column = columnEnds.findIndex((end) => end <= node.start);
      if (column === -1) {
        column = columnEnds.length;
      }
      columnEnds[column] = node.end;
      node.column = column;
    }

    for (const node of nodes) {
      const overlapping = nodes.filter((other) => other.start < node.end && other.end > node.start);
      node.columns = Math.max(1, ...overlapping.map((other) => other.column + 1));
    }

    const viewStart = this.daySchedule().viewStartMin;
    const width = 100;

    return nodes
      .map((node) => {
        const block = node.block;
        const blockTasks =
          block.kind === 'focus'
            ? block.taskIds
                .map((id) => tasks.find((task) => task.id === id))
                .filter((task): task is Task => !!task)
            : [];
        const first = blockTasks[0];
        const color = first?.quadrant ? QUADRANT_CONFIG[first.quadrant].color : '#8b5cf6';
        const rgb = hexToRgb(color);
        return {
          block,
          top: (block.startMin - viewStart) * this.pxPerMinute,
          height: Math.max(6, (block.endMin - block.startMin) * this.pxPerMinute),
          left: (node.column / node.columns) * width,
          width: width / node.columns,
          tasks: blockTasks,
          color,
          tint: `rgba(${rgb}, 0.24)`,
          stroke: `rgba(${rgb}, 0.55)`,
        };
      })
      .sort((a, b) => a.top - b.top);
  });

  protected readonly nowTop = computed(() => {
    if (!this.isToday()) return null;
    const now = this.clock();
    const minute = now.getHours() * 60 + now.getMinutes();
    const { viewStartMin, viewEndMin } = this.daySchedule();
    if (minute < viewStartMin || minute > viewEndMin) return null;
    return this.minuteToPx(minute);
  });

  protected readonly dragPreviewTop = computed(() => {
    const start = this.dragPreviewStart();
    if (start === null || this.dragTaskId() === null) return null;
    return this.minuteToPx(start);
  });

  constructor() {
    // Keep the "now" indicator and the date fresh without leaning on zone.js.
    this.timerId = setInterval(() => this.clock.set(new Date()), 30_000);
  }

  ngOnInit(): void {
    void this.init();
  }

  private async init(): Promise<void> {
    await this.schedule.load();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
    // Open on today once the stored plan and tasks are in.
    this.schedule.selectedDate.set(localDayKey());
  }

  ngOnDestroy(): void {
    if (this.timerId !== null) clearInterval(this.timerId);
    this.speech.stopOwner('calendar-new-title');
  }

  // ── Formatting helpers used by the template ───────────────────────────────
  protected readonly formatMinute = formatMinute;

  protected duration(minutes: number): string {
    const total = Math.max(0, Math.round(minutes));
    if (total === 0) return this.i18n.t('common.duration.zeroMinutes');
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    if (!hours) return this.i18n.t('common.duration.minutes', { minutes: rest });
    if (!rest) return this.i18n.t('common.duration.hours', { hours });
    return this.i18n.t('common.duration.hoursMinutes', { hours, minutes: rest });
  }

  protected hourLabel(hour: number): string {
    return `${String(hour % 24).padStart(2, '0')}:00`;
  }

  protected minuteToPx(minute: number): number {
    return (minute - this.daySchedule().viewStartMin) * this.pxPerMinute;
  }

  protected pxPerHour(): number {
    return 60 * this.pxPerMinute;
  }

  protected breakLabel(block: ScheduleBlock): string {
    return this.i18n.t(
      block.kind === 'long-break'
        ? 'pages.calendar.timeline.longBreak'
        : 'pages.calendar.timeline.shortBreak',
    );
  }

  private quadrantName(quadrant: TaskQuadrant): string {
    return this.i18n.t(`common.quadrants.${QUADRANT_KEY[quadrant]}.label`);
  }

  protected quadrantLabel(task: Task): string {
    return task.quadrant ? this.quadrantName(task.quadrant) : this.i18n.t('common.unassigned');
  }

  protected quadrantColor(task: Task): string {
    return task.quadrant ? QUADRANT_CONFIG[task.quadrant].color : '#9ca3af';
  }

  protected quadrantTint(task: Task): string {
    return `rgba(${hexToRgb(this.quadrantColor(task))}, 0.16)`;
  }

  /** "09:00–09:50" for a task on the timeline, or a hint when it is not placed. */
  protected taskTimeLabel(task: Task): string {
    const placement = this.schedule.placementOf(task.id);
    if (!placement) return this.i18n.t('pages.calendar.queue.auto');
    return `${formatMinute(placement.startMin)}–${formatMinute(placement.endMin)}`;
  }

  protected pomodoros(taskId: string): number {
    return this.schedule.pomodorosOf(taskId);
  }

  protected isPinned(taskId: string): boolean {
    return !!this.schedule.placementOf(taskId)?.pinned;
  }

  protected isDraggingBlock(block: FocusBlock): boolean {
    return !!this.dragTaskId() && block.taskIds.includes(this.dragTaskId()!);
  }

  protected blockTop(item: BlockLayout): number {
    if (item.block.kind === 'focus' && this.isDraggingBlock(item.block)) {
      const preview = this.dragPreviewStart();
      const placement = this.schedule.placementOf(item.block.taskIds[0]);
      if (preview !== null && placement) {
        const offset = item.block.startMin - placement.startMin;
        return this.minuteToPx(preview + offset);
      }
    }
    return item.top;
  }

  private poolTasks(): Task[] {
    const day = this.schedule.selectedDate();
    const active = this.taskService.tasks().filter((task) => task.status !== 'done');
    const forDay = active.filter(
      (task) => task.deadline === day || task.createdAt.startsWith(day) || !!task.quadrant,
    );
    return forDay.length ? forDay : active;
  }

  // ── Queue rail: fold quadrants away so long lists stay manageable ─────────
  protected isGroupCollapsed(id: string): boolean {
    return this.collapsedGroups()[id] === true;
  }

  protected toggleGroup(id: string): void {
    const next = { ...this.collapsedGroups(), [id]: !this.collapsedGroups()[id] };
    this.collapsedGroups.set(next);
    persistCollapsedGroups(next);
  }

  protected allGroupsCollapsed(): boolean {
    const state = this.collapsedGroups();
    return RAIL_GROUP_IDS.every((id) => state[id] === true);
  }

  protected toggleAllGroups(): void {
    const collapse = !this.allGroupsCollapsed();
    const next: Record<string, boolean> = { ...this.collapsedGroups() };
    for (const id of RAIL_GROUP_IDS) next[id] = collapse;
    this.collapsedGroups.set(next);
    persistCollapsedGroups(next);
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  protected selectDate(date: string): void {
    this.schedule.selectedDate.set(date);
    this.closePanel();
  }

  protected shiftDay(delta: number): void {
    const current = new Date(`${this.selectedDate()}T00:00:00Z`);
    current.setUTCDate(current.getUTCDate() + delta);
    this.selectDate(dayKey(current));
  }

  protected goToday(): void {
    this.selectDate(localDayKey());
  }

  protected onDateInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (value) this.selectDate(value);
  }

  protected onDayStart(event: Event): void {
    const parsed = parseTimeInput((event.target as HTMLInputElement).value);
    if (parsed !== null) void this.schedule.setPrefs({ dayStart: parsed });
  }

  protected onDayEnd(event: Event): void {
    const parsed = parseTimeInput((event.target as HTMLInputElement).value);
    if (parsed !== null) void this.schedule.setPrefs({ dayEnd: parsed });
  }

  protected clearPins(): void {
    void this.schedule.clearPins();
  }

  protected fitDay(): void {
    void this.schedule.fitDayToTasks();
  }

  // ── Queue actions ─────────────────────────────────────────────────────────
  protected async reorder(task: Task, delta: number, event: Event): Promise<void> {
    event.stopPropagation();
    const quadrant = task.quadrant;
    if (!quadrant) return;
    const ids = this.schedule.tasksInQuadrant(quadrant).map((item) => item.id);
    const from = ids.indexOf(task.id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    await this.schedule.moveTaskToQuadrant(task.id, quadrant, to);
  }

  protected async togglePin(task: Task, event: Event): Promise<void> {
    event.stopPropagation();
    await this.schedule.togglePin(task.id);
  }

  protected async assignToQuadrant(task: Task, event: Event): Promise<void> {
    event.stopPropagation();
    await this.schedule.moveTaskToQuadrant(task.id, 'urgent-important', 0);
  }

  /** Quadrant of the slot's owning task, used for the read-only badge and new tasks. */
  private slotQuadrant(): TaskQuadrant {
    const owner = this.panelBlock()
      ?.taskIds.map((id) => this.taskService.tasks().find((task) => task.id === id))
      .find((task): task is Task => !!task);
    return owner?.quadrant ?? 'urgent-important';
  }

  /** Move a task between quadrants straight from the slot panel. */
  protected slotQuadrantLabel(): string {
    return this.quadrantName(this.slotQuadrant());
  }

  protected async complete(task: Task, event: Event): Promise<void> {
    event.stopPropagation();
    await this.taskService.toggleStatus(task);
  }

  /**
   * The pencil on a rail card, and the panel's own Edit button.
   *
   * The calendar decides *when* a task runs, not what it is: a title that turns
   * out to be wrong, or a deadline that moved, is corrected in the app's one
   * task form. It opens over this page, so the day being planned — the rail, the
   * timeline and the slot panel — is never left to go and fix a word.
   */
  protected editTask(task: Task, event: Event): void {
    event.stopPropagation();
    this.taskEditor.openEdit(task);
  }

  /**
   * The start control on a rail card, a timeline block or the slot panel.
   *
   * The calendar already knows where the task sits in the plan; the shared
   * launcher knows how to begin it. Clicking starts a fresh focus block and
   * opens the dashboard with the task selected under the clock.
   */
  protected canStartFocus(task: Task): boolean {
    return this.focusLauncher.canStart(task);
  }

  protected startFocus(task: Task, event: Event): void {
    event.stopPropagation();
    void this.focusLauncher.start(task);
  }

  /** The header's one-click "begin the queue" control. */
  protected focusFirst(): void {
    const task = this.nextFocusTask();
    if (task) void this.focusLauncher.start(task);
  }

  // ── Slot panel ────────────────────────────────────────────────────────────
  protected openPanel(block: FocusBlock, event: Event): void {
    event.stopPropagation();
    if (this.suppressClick) return;
    this.panel.set({ startMin: block.startMin, blockId: block.id });
    this.resetPanelInputs();
  }

  protected onBlockKeydown(event: KeyboardEvent, block: FocusBlock): void {
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.openPanel(block, event);
  }

  protected closePanel(): void {
    this.panel.set(null);
    this.search.set('');
    this.newTitle.set('');
    this.speech.stopOwner('calendar-new-title');
  }

  private resetPanelInputs(): void {
    this.speech.stopOwner('calendar-new-title');
    this.search.set('');
    this.newTitle.set('');
    this.newPomodoros.set(1);
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected onNewTitle(event: Event): void {
    this.newTitle.set((event.target as HTMLInputElement).value);
  }

  /** One finished phrase, placed where the caret was in the new-task title. */
  protected insertIntoNewTitle(text: string): void {
    const field = this.newTitleInput()?.nativeElement;
    if (field) insertDictationIntoField(field, text, TASK_TITLE_MAX_LENGTH);
  }

  protected onNewPomodoros(event: Event): void {
    this.newPomodoros.set(Number((event.target as HTMLSelectElement).value) || 1);
  }

  protected async addExisting(task: Task, startMin: MinuteOfDay): Promise<void> {
    await this.schedule.pinTask(task.id, startMin);
    await this.schedule.applySequence(this.schedule.scheduledTaskIds());
    this.search.set('');
  }

  protected async createTask(startMin: MinuteOfDay): Promise<void> {
    const title = normalizeTaskTitle(this.newTitle());
    if (!title) return;
    this.speech.stopOwner('calendar-new-title');
    const created = await this.taskService.createTask({
      title,
      quadrant: this.slotQuadrant(),
      deadline: this.selectedDate(),
      status: 'todo',
    });
    await this.schedule.pinTask(created.id, startMin, this.newPomodoros());
    await this.schedule.applySequence(this.schedule.scheduledTaskIds());
    this.newTitle.set('');
  }

  protected async nudge(task: Task, delta: number, event: Event): Promise<void> {
    event.stopPropagation();
    await this.schedule.nudgeTask(task.id, delta);
    await this.schedule.applySequence(this.schedule.scheduledTaskIds());
  }

  protected async bumpPomodoros(task: Task, delta: number, event: Event): Promise<void> {
    event.stopPropagation();
    const next = this.schedule.pomodorosOf(task.id) + delta;
    if (next < MIN_POMODOROS || next > MAX_POMODOROS) return;
    await this.schedule.setPomodoros(task.id, next);
  }

  protected async unschedule(task: Task, event: Event): Promise<void> {
    event.stopPropagation();
    await this.schedule.removeFromSlot(task.id);
  }

  // ── Timeline geometry ─────────────────────────────────────────────────────
  private gridRect(): DOMRect | null {
    return this.gridRef()?.nativeElement.getBoundingClientRect() ?? null;
  }

  private minuteAt(clientY: number): number {
    const rect = this.gridRect();
    if (!rect) return this.schedule.prefs().dayStart;
    return this.daySchedule().viewStartMin + (clientY - rect.top) / this.pxPerMinute;
  }

  /** Focus slot the dropped task should join, snapped to the pomodoro rhythm. */
  private resolveSlot(minute: number): MinuteOfDay {
    const blocks = this.daySchedule().blocks;
    const focus = blocks.filter((block): block is FocusBlock => block.kind === 'focus');
    const inside = focus.find((block) => minute >= block.startMin && minute < block.endMin);
    if (inside) return inside.startMin;

    const next = focus.find((block) => block.startMin > minute);
    if (next && next.startMin - minute <= 30) return next.startMin;

    return clampMinute(minute);
  }

  protected onGridClick(event: MouseEvent): void {
    if (this.suppressClick) return;
    const target = event.target as HTMLElement;
    if (target.closest('.ev')) return;
    const minute = snapMinute(this.minuteAt(event.clientY));
    const slot = this.resolveSlot(minute);
    const block = this.daySchedule().blocks.find(
      (candidate) => candidate.kind === 'focus' && candidate.startMin === slot,
    );
    this.panel.set({ startMin: slot, blockId: block?.id ?? null });
    this.resetPanelInputs();
  }

  // ── Dragging ──────────────────────────────────────────────────────────────
  protected onItemPointerDown(event: PointerEvent, task: Task): void {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    const placement = this.schedule.placementOf(task.id);
    this.beginDrag(event, task, placement?.startMin ?? this.schedule.prefs().dayStart, 0, 'rail');
  }

  protected onBlockPointerDown(event: PointerEvent, item: BlockLayout): void {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button') || target.closest('.ev-resize')) return;
    const taskId = item.block.kind === 'focus' ? item.block.taskIds[0] : null;
    if (!taskId) return;
    const task = this.taskService.tasks().find((candidate) => candidate.id === taskId);
    if (!task) return;
    const placement = this.schedule.placementOf(taskId);
    const origin = placement?.startMin ?? item.block.startMin;
    const grabOffset = this.minuteAt(event.clientY) - origin;
    this.beginDrag(event, task, origin, grabOffset, 'event');
  }

  private beginDrag(
    event: PointerEvent,
    task: Task,
    origin: MinuteOfDay,
    grabOffset: number,
    source: 'rail' | 'event',
  ): void {
    this.drag = {
      taskId: task.id,
      title: task.title,
      source,
      originStart: origin,
      grabOffsetMin: grabOffset,
      previewStart: origin,
      startX: event.clientX,
      startY: event.clientY,
      overGrid: false,
      moved: false,
    };
    this.dragTaskId.set(task.id);
    this.dragPreviewStart.set(origin);
    this.dragGhost.set({ x: event.clientX + 12, y: event.clientY + 12, title: task.title });
  }

  protected onPointerMove(event: PointerEvent): void {
    if (this.resize) {
      this.applyResize(event);
      return;
    }
    const drag = this.drag;
    if (!drag) return;

    drag.moved =
      drag.moved ||
      Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) > 4;

    const rect = this.gridRect();
    const overGrid =
      !!rect &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;

    drag.overGrid = overGrid;
    this.dragGhost.set({ x: event.clientX + 12, y: event.clientY + 12, title: drag.title });

    if (overGrid) {
      const minute = snapMinute(this.minuteAt(event.clientY) - drag.grabOffsetMin);
      drag.previewStart = minute;
      this.dragPreviewStart.set(minute);
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    if (this.resize) {
      this.resize = null;
      return;
    }
    const drag = this.drag;
    if (!drag) return;

    const shouldCommit = drag.moved && drag.overGrid;
    const taskId = drag.taskId;
    const minute = drag.previewStart;
    const wasMoved = drag.moved;

    this.drag = null;
    this.dragTaskId.set(null);
    this.dragPreviewStart.set(null);
    this.dragGhost.set(null);

    if (wasMoved) {
      // Swallow the click that follows a drag gesture.
      this.suppressClick = true;
      setTimeout(() => (this.suppressClick = false), 0);
    }

    if (shouldCommit) {
      void this.applyDrop(taskId, minute);
    }

    event.preventDefault();
  }

  protected onEscape(): void {
    this.drag = null;
    this.resize = null;
    this.dragTaskId.set(null);
    this.dragPreviewStart.set(null);
    this.dragGhost.set(null);
    this.closePanel();
  }

  private async applyDrop(taskId: string, minute: MinuteOfDay): Promise<void> {
    const slot = this.resolveSlot(minute);
    await this.schedule.pinTask(taskId, slot);
    // Mirror the new visual order back onto the quadrant sequence.
    await this.schedule.applySequence(this.schedule.scheduledTaskIds());
  }

  // ── Resizing (add / remove pomodoros) ─────────────────────────────────────
  protected onResizePointerDown(event: PointerEvent, item: BlockLayout): void {
    if (event.button !== 0 || item.block.kind !== 'focus') return;
    event.preventDefault();
    event.stopPropagation();
    const taskId = item.block.taskIds[0];
    this.resize = {
      taskId,
      startY: event.clientY,
      basePomodoros: this.schedule.pomodorosOf(taskId),
    };
  }

  private applyResize(event: PointerEvent): void {
    const resize = this.resize;
    if (!resize) return;
    const step = this.schedule.focusMinutes() * this.pxPerMinute;
    const delta = Math.round((event.clientY - resize.startY) / Math.max(8, step));
    const next = Math.max(MIN_POMODOROS, Math.min(MAX_POMODOROS, resize.basePomodoros + delta));
    if (next !== this.schedule.pomodorosOf(resize.taskId)) {
      void this.schedule.setPomodoros(resize.taskId, next);
    }
  }
}
