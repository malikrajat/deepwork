import {
  Component,
  inject,
  OnInit,
  ChangeDetectionStrategy,
  computed,
  signal,
  viewChild,
  ElementRef,
  afterNextRender,
} from '@angular/core';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { RouterLink } from '@angular/router';
import { NotificationService } from '../../core/services/notification.service';
import { TaskService } from '../../core/services/task.service';
import { DbService } from '../../core/services/db.service';
import { ScheduleService } from '../../core/services/schedule.service';
import { localDayKey } from '../../core/utils/task-day.util';
import { Task, TaskQuadrant, TaskStatus } from '../../core/models/task.model';
import { QUADRANT_CONFIG, STATUS_CONFIG, STATUS_CYCLE } from '../../core/constants/theme.constants';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { TaskEditorService } from '../../core/services/task-editor.service';
import { FocusLauncherService } from '../../core/services/focus-launcher.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { buildBoardLayout, sharesFor, splitShares } from '../../core/utils/quadrant-layout.util';
import type { BoardPlacement } from '../../core/utils/quadrant-layout.util';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import {
  MATRIX_COLUMN_WEIGHTS_KEY,
  MATRIX_PANE_COLLAPSED_KEY,
  MATRIX_PANE_WIDTH_KEY,
  MATRIX_QUADRANT_COLLAPSED_KEY,
  MATRIX_QUADRANT_IDS,
  MATRIX_ROW_WEIGHTS_KEY,
  persistStoredValue,
  persistStoredWeights,
  readStoredPaneCollapsed,
  readStoredPaneWidth,
  readStoredQuadrantCollapse,
  readStoredWeights,
} from './matrix-storage';
import '../../core/i18n/packs/matrix';

const QUADRANT_KEY: Record<TaskQuadrant, string> = {
  'urgent-important': 'urgentImportant',
  important: 'important',
  urgent: 'urgent',
  neither: 'neither',
};

const STATUS_KEY: Record<TaskStatus, string> = {
  todo: 'todo',
  'in-progress': 'inProgress',
  done: 'done',
};

interface MatrixContextMenu {
  task: Task;
  x: number;
  y: number;
}

/** One quadrant's row in the all-folded overview. */
interface FoldedQuadrant {
  id: TaskQuadrant;
  label: string;
  desc: string;
  color: string;
  tasks: Task[];
  /** The first two tasks, the only ones the summary has room to show. */
  preview: Task[];
  /** How many tasks the preview left out. */
  more: number;
}

/**
 * Eisenhower Matrix with a resizable task list.
 *
 * The unassigned list and the quadrant board share a draggable divider: drag it
 * (or use the arrow keys when it is focused, or double-click to reset) to give
 * either side more room. Task cards wrap onto two lines and the drag preview
 * shows the full title, so long titles stay readable while dragging.
 */
@Component({
  selector: 'app-matrix',
  imports: [DragDropModule, RouterLink, TooltipDirective, PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:resize)': 'onWindowResize()',
    '(document:click)': 'closeContextMenu()',
    '(document:contextmenu)': 'closeContextMenu()',
    '(document:keydown.escape)': 'closeContextMenu()',
    '(window:blur)': 'closeContextMenu()',
  },
  templateUrl: './matrix.component.html',
  styleUrl: './matrix.component.css',
})
export class MatrixComponent implements OnInit {
  taskService = inject(TaskService);
  private readonly i18n = inject(I18nService);
  private readonly schedule = inject(ScheduleService);
  private readonly db = inject(DbService);
  private readonly notifications = inject(NotificationService);
  private readonly taskEditor = inject(TaskEditorService);
  private readonly focusLauncher = inject(FocusLauncherService);

  private readonly wrapperRef = viewChild<ElementRef<HTMLElement>>('wrapper');
  private readonly contextMenuRef = viewChild<ElementRef<HTMLElement>>('contextMenu');

  /** Divider bounds, in pixels. */
  readonly minPaneWidth = 220;
  readonly defaultPaneWidth = 300;
  private readonly absoluteMaxPaneWidth = 760;
  /** Space the quadrant board always keeps for itself. */
  private readonly boardMinWidth = 300;

  guideOpen = signal(false);
  readonly resizing = signal(false);
  readonly contextMenu = signal<MatrixContextMenu | null>(null);
  readonly paneCollapsed = signal(readStoredPaneCollapsed());
  readonly paneWidth = signal(
    readStoredPaneWidth({
      min: this.minPaneWidth,
      default: this.defaultPaneWidth,
      max: this.absoluteMaxPaneWidth,
    }),
  );
  readonly collapsedQuadrants = signal<Record<TaskQuadrant, boolean>>(readStoredQuadrantCollapse());

  /**
   * How the board divides, as shares that always add up to one.
   *
   * Kept separately per axis, and kept when a quadrant is collapsed: minimising
   * Schedule and opening it again must give back the shape the user dragged,
   * not an even split. See `sharesFor`.
   */
  readonly columnWeights = signal<number[]>(readStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY));
  readonly rowWeights = signal<number[]>(readStoredWeights(MATRIX_ROW_WEIGHTS_KEY));

  /**
   * The quadrant that has taken the whole board, if any.
   *
   * Not persisted: a maximised quadrant is a moment's choice, and reopening the
   * app into a board with three quadrants hidden would read as three missing
   * quadrants rather than as a layout.
   */
  readonly maximizedId = signal<TaskQuadrant | null>(null);

  /** Which of the board's own dividers is being dragged, if any. */
  readonly resizingAxis = signal<'column' | 'row' | null>(null);

  private readonly gridRef = viewChild<ElementRef<HTMLElement>>('grid');

  /** What the board looked like before a maximise, for **Restore**. */
  private maximizeSnapshot: Record<TaskQuadrant, boolean> | null = null;

  private dragStartPosition = 0;
  private dragStartShares: number[] = [];

  /** The board for the current collapse states and shares. */
  readonly layout = computed(() =>
    buildBoardLayout(
      MATRIX_QUADRANT_IDS,
      this.collapsedQuadrants(),
      this.columnWeights(),
      this.rowWeights(),
    ),
  );

  /** Every quadrant is folded, so the board shows the overview instead of a grid. */
  readonly allCollapsed = computed(() => this.layout().allCollapsed);

  /** What the folded overview shows for each quadrant. */
  readonly foldedTiles = computed<FoldedQuadrant[]>(() =>
    this.quadrants.map((quadrant) => {
      const tasks = this.schedule.tasksInQuadrant(quadrant.id);
      return {
        ...quadrant,
        tasks,
        preview: tasks.slice(0, 2),
        more: Math.max(0, tasks.length - 2),
      };
    }),
  );

  /** The one line under the overview's heading, which changes with the board. */
  readonly foldedSummary = computed(() => {
    const sorted = this.assignedCount();
    if (sorted === 0) return this.i18n.t('pages.matrix.ts.foldedSummaryEmpty');
    return this.i18n.t('pages.matrix.ts.foldedSummary', { count: sorted });
  });

  private readonly wrapperWidth = signal(0);

  private resizeStartX = 0;
  private resizeStartWidth = 0;

  get quadrants() {
    return (Object.keys(QUADRANT_CONFIG) as TaskQuadrant[]).map((id) => ({
      id,
      label: this.i18n.t(`common.quadrants.${QUADRANT_KEY[id]}.label`),
      desc: this.i18n.t(`common.quadrants.${QUADRANT_KEY[id]}.description`),
      color: QUADRANT_CONFIG[id].color,
    }));
  }

  get statusOptions() {
    return STATUS_CYCLE.map((status) => {
      const label = this.i18n.t(`common.statuses.${STATUS_KEY[status]}.label`);
      return {
        status,
        label,
        shortLabel: this.i18n.t(`common.statuses.${STATUS_KEY[status]}.short`),
        hint: this.i18n.t(`common.statuses.${STATUS_KEY[status]}.hint`),
        color: STATUS_CONFIG[status].color,
        tooltip: this.i18n.t('pages.matrix.ts.markAs', { status: label }),
      };
    });
  }

  allIds = ['urgent-important', 'important', 'urgent', 'neither', 'unassigned'];

  /** CdkDropList data is a plain string on both kinds of list so the drop handler shares one type. */
  dropListData(quadrant: TaskQuadrant | null): string {
    return quadrant ?? 'unassigned';
  }

  totalTodayTasks = computed(
    () => this.assignedCount() + this.taskService.getUnassignedTasks().length,
  );

  assignedCount = computed(() =>
    MATRIX_QUADRANT_IDS.reduce((sum, q) => sum + this.getQuadrantTasks(q).length, 0),
  );

  totalOverallTasks = computed(() => this.totalTodayTasks());

  /**
   * The first task in quadrant order that the focus launcher can start —
   * Do First first, and only the quadrant today is working through.
   */
  readonly nextFocusTask = computed(
    () =>
      MATRIX_QUADRANT_IDS.flatMap((quadrant) =>
        this.getQuadrantTasks(quadrant).filter((task) => this.focusLauncher.canStart(task)),
      )[0] ?? null,
  );

  /** Width actually applied — the panel becomes a slim rail when collapsed. */
  readonly effectivePaneWidth = computed(() => (this.paneCollapsed() ? 58 : this.paneWidth()));

  /** Never let the task list squeeze the board out of the page. */
  readonly maxPaneWidth = computed(() => {
    const available = this.wrapperWidth();
    if (!available) return this.absoluteMaxPaneWidth;
    return Math.max(
      this.minPaneWidth,
      Math.min(this.absoluteMaxPaneWidth, available - this.boardMinWidth),
    );
  });

  constructor() {
    afterNextRender(() => {
      this.measureWrapper();
      this.paneWidth.set(this.clampPaneWidth(this.paneWidth()));
    });
  }

  ngOnInit(): void {
    this.initAsync();
  }

  private async initAsync(): Promise<void> {
    await this.db.init();
    await this.schedule.load();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
  }

  getQuadrantTasks(quadrant: TaskQuadrant): Task[] {
    return this.schedule.tasksInQuadrant(quadrant);
  }

  /**
   * A card's pencil, and the menu's own "Edit task".
   *
   * The matrix reads tasks — it sorts them, re-times them and checks them off —
   * but it deliberately owns no form: the app has one editor, the shell's panel.
   * Both controls open it over this board, so the task can be corrected from
   * wherever it was noticed and the matrix is still there behind the panel.
   */
  editTask(task: Task, event: Event): void {
    event.stopPropagation();
    this.closeContextMenu();
    this.taskEditor.openEdit(task);
  }

  editTaskFromMenu(task: Task): void {
    this.closeContextMenu();
    this.taskEditor.openEdit(task);
  }

  /** Whether the card is in the quadrant the day is working through. */
  canStartFocus(task: Task): boolean {
    return this.focusLauncher.canStart(task);
  }

  /**
   * The card's target button, and the menu's "Start focus": both hand the task
   * to the shared launcher, which starts the clock and opens the dashboard.
   */
  startFocus(task: Task, event: Event): void {
    event.stopPropagation();
    this.closeContextMenu();
    void this.focusLauncher.start(task);
  }

  startFocusFromMenu(task: Task): void {
    this.closeContextMenu();
    void this.focusLauncher.start(task);
  }

  /** A quadrant's "+" (or the unassigned list's) opens the form already sorted. */
  addTask(quadrant: TaskQuadrant | null): void {
    this.taskEditor.openAdd({ quadrant, deadline: localDayKey() });
  }

  /** Begin the first piece of work the sorted board offers. */
  focusFirst(): void {
    const task = this.nextFocusTask();
    if (task) void this.focusLauncher.start(task);
  }

  /** Drop, the 1–4 / 0 shortcuts, or the right-click menu re-prioritise a card. */
  async onCardKeydown(task: Task, event: KeyboardEvent): Promise<void> {
    const targets: Record<string, TaskQuadrant | null> = {
      '1': 'urgent-important',
      '2': 'important',
      '3': 'urgent',
      '4': 'neither',
      '0': null,
    };

    if (event.key in targets) {
      event.preventDefault();
      await this.moveTask(task, targets[event.key]);
      return;
    }
  }

  private async moveTask(task: Task, quadrant: TaskQuadrant | null): Promise<void> {
    if (quadrant === null) {
      await this.schedule.moveTaskToQuadrant(task.id, null, 0, localDayKey());
      return;
    }
    const index = this.getQuadrantTasks(quadrant).filter((item) => item.id !== task.id).length;
    await this.schedule.moveTaskToQuadrant(task.id, quadrant, index, localDayKey());
  }

  /**
   * The one-click status switch shown on every card. It writes straight to the
   * task service, so the change is reflected everywhere immediately — and a
   * completed task leaves the matrix (the matrix only shows open work).
   */
  async setCardStatus(task: Task, status: TaskStatus): Promise<void> {
    if (task.status === status) return;
    await this.taskService.setStatus(task, status);
    if (status === 'done') {
      // The card carries the news; the line under it is the encouragement, and
      // it comes from the app's own list for a finished task rather than from
      // the session lists. See `NotificationService.announceTaskCompleted`.
      this.notifications.announceTaskCompleted(task.title);
    }
  }

  openContextMenu(task: Task, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();

    const margin = 8;
    const menuWidth = 300;
    const menuHeight = 470;
    const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight;
    const maxX = viewportWidth ? viewportWidth - menuWidth - margin : event.clientX;
    const maxY = viewportHeight ? viewportHeight - menuHeight - margin : event.clientY;

    this.contextMenu.set({
      task,
      x: Math.max(margin, Math.min(event.clientX, maxX)),
      y: Math.max(margin, Math.min(event.clientY, maxY)),
    });

    // Move keyboard focus into the menu so Tab/Enter work after a right-click.
    setTimeout(() => {
      const element = this.contextMenuRef()?.nativeElement;
      element?.querySelector<HTMLElement>('.menu-option')?.focus();
    });
  }

  closeContextMenu(): void {
    if (this.contextMenu()) this.contextMenu.set(null);
  }

  async moveFromMenu(task: Task, quadrant: TaskQuadrant | null): Promise<void> {
    this.closeContextMenu();
    if (task.quadrant === quadrant) return;
    await this.moveTask(task, quadrant);
  }

  async setStatusFromMenu(task: Task, status: TaskStatus): Promise<void> {
    this.closeContextMenu();
    await this.setCardStatus(task, status);
  }

  /**
   * Dropping a card re-sequences the quadrant, and because the calendar reads
   * the same queue the timeline updates with it.
   */
  async onDrop(event: CdkDragDrop<string, string, Task>): Promise<void> {
    const task: Task = event.item.data;
    const targetQuadrant = event.container.data as string;
    const newQuadrant: TaskQuadrant | null =
      targetQuadrant === 'unassigned' ? null : (targetQuadrant as TaskQuadrant);

    await this.schedule.moveTaskToQuadrant(task.id, newQuadrant, event.currentIndex, localDayKey());
  }

  // ── Resizing ──────────────────────────────────────────────────────────────

  onSplitterPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    this.measureWrapper();
    this.resizing.set(true);
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.paneWidth();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  onSplitterPointerMove(event: PointerEvent): void {
    if (!this.resizing()) return;
    event.preventDefault();
    // The task list sits to the right of the divider: moving left widens it.
    this.paneWidth.set(
      this.clampPaneWidth(this.resizeStartWidth + (this.resizeStartX - event.clientX)),
    );
  }

  onSplitterPointerUp(event: PointerEvent): void {
    if (!this.resizing()) return;
    this.resizing.set(false);
    const element = event.currentTarget as HTMLElement;
    if (element.hasPointerCapture?.(event.pointerId))
      element.releasePointerCapture(event.pointerId);
    persistStoredValue(MATRIX_PANE_WIDTH_KEY, String(this.paneWidth()));
  }

  onSplitterKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;
    switch (event.key) {
      case 'ArrowLeft':
        this.setPaneWidth(this.paneWidth() + step);
        break;
      case 'ArrowRight':
        this.setPaneWidth(this.paneWidth() - step);
        break;
      case 'Home':
        this.setPaneWidth(this.minPaneWidth);
        break;
      case 'End':
        this.setPaneWidth(this.maxPaneWidth());
        break;
      case 'Enter':
      case ' ':
        this.resetPaneWidth();
        return;
      default:
        return;
    }
    event.preventDefault();
    persistStoredValue(MATRIX_PANE_WIDTH_KEY, String(this.paneWidth()));
  }

  setPaneWidth(value: number): void {
    this.paneWidth.set(this.clampPaneWidth(value));
  }

  resetPaneWidth(): void {
    this.measureWrapper();
    this.setPaneWidth(this.defaultPaneWidth);
    persistStoredValue(MATRIX_PANE_WIDTH_KEY, String(this.paneWidth()));
  }

  onWindowResize(): void {
    this.closeContextMenu();
    this.measureWrapper();
    this.paneWidth.set(this.clampPaneWidth(this.paneWidth()));
  }

  private measureWrapper(): void {
    this.wrapperWidth.set(this.wrapperRef()?.nativeElement.clientWidth ?? 0);
  }

  private clampPaneWidth(value: number): number {
    return Math.round(Math.min(Math.max(value, this.minPaneWidth), this.maxPaneWidth()));
  }

  // ── Collapsing, maximising and resizing ───────────────────────────────────

  isQuadrantCollapsed(id: TaskQuadrant): boolean {
    return this.collapsedQuadrants()[id] === true;
  }

  /** Where a quadrant sits in the board as it is currently shaped. */
  placement(id: TaskQuadrant): BoardPlacement {
    return this.layout().placements[id] ?? { column: '1', row: '1' };
  }

  /**
   * Folds a quadrant into a strip, or opens it again.
   *
   * Opening one while another is maximised leaves the maximised state, because
   * the two cannot both be true: the board would have to show a quadrant and
   * also hide it. The shared board then lays out the open ones side by side.
   */
  toggleQuadrant(id: TaskQuadrant): void {
    if (this.isQuadrantCollapsed(id)) this.expandQuadrant(id);
    else this.collapseQuadrant(id);
  }

  collapseQuadrant(id: TaskQuadrant): void {
    // Collapsing the maximised quadrant ends the maximise rather than leaving a
    // `Restore` button pointing at a quadrant that is no longer on the board.
    if (this.maximizedId() === id) {
      this.maximizedId.set(null);
      this.maximizeSnapshot = null;
    }
    this.applyCollapse({ ...this.collapsedQuadrants(), [id]: true });
  }

  expandQuadrant(id: TaskQuadrant): void {
    this.maximizedId.set(null);
    this.maximizeSnapshot = null;
    this.applyCollapse({ ...this.collapsedQuadrants(), [id]: false });
  }

  /**
   * Opens one quadrant from the folded overview.
   *
   * The tile the user clicked disappears with the overview, so focus moves to
   * the quadrant that replaced it rather than falling back to the page body.
   */
  openQuadrant(id: TaskQuadrant): void {
    this.expandQuadrant(id);
    this.focusQuadrantHeader(id);
  }

  /** Brings the whole board back from the folded overview. */
  openAllQuadrants(): void {
    this.maximizedId.set(null);
    this.maximizeSnapshot = null;
    this.applyCollapse({
      'urgent-important': false,
      important: false,
      urgent: false,
      neither: false,
    });
    this.focusQuadrantHeader('urgent-important');
  }

  /** The accessible name of a folded-overview tile. */
  foldedTileLabel(tile: FoldedQuadrant): string {
    return this.i18n.t('pages.matrix.ts.foldedTileLabel', {
      label: tile.label,
      count: tile.tasks.length,
    });
  }

  /**
   * Moves focus into a quadrant after the overview has handed the board back.
   *
   * The focus call has to wait for the render that replaces the overview with
   * the grid; without it the element the user activated is gone and focus drops
   * to the page body, which reads as a lost place in the app.
   */
  private focusQuadrantHeader(id: TaskQuadrant): void {
    setTimeout(() => {
      this.gridRef()
        ?.nativeElement.querySelector<HTMLElement>(
          `.quadrant.${id} .quadrant-header .collapse-btn:last-child`,
        )
        ?.focus();
    });
  }

  /**
   * Gives one quadrant the whole board, or puts back what was there before.
   *
   * "Maximise" is the same operation as collapsing the other three, and it is
   * kept that way on purpose: the layout only ever has one rule to explain, and
   * the three strips at the bottom are still there to click if the user would
   * rather have a different quadrant large.
   */
  toggleMaximized(id: TaskQuadrant): void {
    if (this.maximizedId() === id) {
      this.restoreLayout();
      return;
    }

    this.maximizeSnapshot = { ...this.collapsedQuadrants() };
    const next = { ...this.collapsedQuadrants() };
    for (const quadrant of MATRIX_QUADRANT_IDS) next[quadrant] = quadrant !== id;
    this.maximizedId.set(id);
    this.applyCollapse(next);
  }

  /** Hands back the layout the maximise was taken from. */
  restoreLayout(): void {
    const snapshot = this.maximizeSnapshot ?? readStoredQuadrantCollapse();
    this.maximizedId.set(null);
    this.maximizeSnapshot = null;
    this.applyCollapse(snapshot);
  }

  /**
   * The vertical divider between the columns.
   *
   * The drag is a share of the board's own width, so the same gesture moves the
   * same amount of board at every window size and never has to be redone after a
   * resize. `splitShares` keeps the pair's combined share, which is what stops
   * one drag from pushing the second column off the edge.
   */
  onColumnSplitterDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const width = this.gridRef()?.nativeElement.clientWidth ?? 0;
    if (!width) return;
    event.preventDefault();
    this.resizingAxis.set('column');
    this.dragStartPosition = event.clientX;
    this.dragStartShares = sharesFor(this.columnWeights(), 2);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  onColumnSplitterMove(event: PointerEvent): void {
    if (this.resizingAxis() !== 'column') return;
    const width = this.gridRef()?.nativeElement.clientWidth ?? 0;
    if (!width) return;
    this.columnWeights.set(
      splitShares(this.dragStartShares, 0, (event.clientX - this.dragStartPosition) / width),
    );
  }

  onColumnSplitterUp(event: PointerEvent): void {
    if (this.resizingAxis() !== 'column') return;
    this.resizingAxis.set(null);
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
    persistStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY, this.columnWeights());
  }

  onColumnSplitterKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 0.08 : 0.03;
    if (event.key === 'ArrowLeft') this.nudgeColumns(-step);
    else if (event.key === 'ArrowRight') this.nudgeColumns(step);
    else if (event.key === 'Home') this.evenColumns();
    else if (event.key === 'End') this.evenColumns();
    else return;
    event.preventDefault();
  }

  /** The horizontal divider between the rows, the same way round. */
  onRowSplitterDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const height = this.gridRef()?.nativeElement.clientHeight ?? 0;
    if (!height) return;
    event.preventDefault();
    this.resizingAxis.set('row');
    this.dragStartPosition = event.clientY;
    this.dragStartShares = sharesFor(this.rowWeights(), 2);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  onRowSplitterMove(event: PointerEvent): void {
    if (this.resizingAxis() !== 'row') return;
    const height = this.gridRef()?.nativeElement.clientHeight ?? 0;
    if (!height) return;
    this.rowWeights.set(
      splitShares(this.dragStartShares, 0, (event.clientY - this.dragStartPosition) / height),
    );
  }

  onRowSplitterUp(event: PointerEvent): void {
    if (this.resizingAxis() !== 'row') return;
    this.resizingAxis.set(null);
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
    persistStoredWeights(MATRIX_ROW_WEIGHTS_KEY, this.rowWeights());
  }

  onRowSplitterKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 0.08 : 0.03;
    if (event.key === 'ArrowUp') this.nudgeRows(-step);
    else if (event.key === 'ArrowDown') this.nudgeRows(step);
    else if (event.key === 'Home' || event.key === 'End') this.evenRows();
    else return;
    event.preventDefault();
  }

  nudgeColumns(delta: number): void {
    this.columnWeights.set(splitShares(sharesFor(this.columnWeights(), 2), 0, delta));
    persistStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY, this.columnWeights());
  }

  nudgeRows(delta: number): void {
    this.rowWeights.set(splitShares(sharesFor(this.rowWeights(), 2), 0, delta));
    persistStoredWeights(MATRIX_ROW_WEIGHTS_KEY, this.rowWeights());
  }

  evenColumns(): void {
    this.columnWeights.set([0.5, 0.5]);
    persistStoredWeights(MATRIX_COLUMN_WEIGHTS_KEY, this.columnWeights());
  }

  evenRows(): void {
    this.rowWeights.set([0.5, 0.5]);
    persistStoredWeights(MATRIX_ROW_WEIGHTS_KEY, this.rowWeights());
  }

  private applyCollapse(next: Record<TaskQuadrant, boolean>): void {
    this.collapsedQuadrants.set(next);
    persistStoredValue(MATRIX_QUADRANT_COLLAPSED_KEY, JSON.stringify(next));
  }

  togglePane(): void {
    const next = !this.paneCollapsed();
    this.paneCollapsed.set(next);
    persistStoredValue(MATRIX_PANE_COLLAPSED_KEY, String(next));
    if (!next) {
      // Restore a readable width when re-opening the list.
      this.measureWrapper();
      this.setPaneWidth(Math.max(this.paneWidth(), this.defaultPaneWidth));
    }
  }

  cardLabel(task: Task): string {
    return this.i18n.t('pages.matrix.ts.cardLabel', {
      title: task.title,
      context: this.taskContextLabel(task),
    });
  }

  cardTooltip(task: Task): string {
    return this.i18n.t('pages.matrix.ts.cardTooltip', {
      title: task.title,
      context: this.taskContextLabel(task),
    });
  }

  taskContextLabel(task: Task): string {
    const quadrant = task.quadrant
      ? this.i18n.t(`common.quadrants.${QUADRANT_KEY[task.quadrant]}.label`)
      : this.i18n.t('common.unassigned');
    const status = this.i18n.t(`common.statuses.${STATUS_KEY[task.status]}.label`);
    return `${quadrant} · ${status}`;
  }

  formatDeadline(date: string): string {
    const d = new Date(date + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((d.getTime() - today.getTime()) / 86400000);
    if (diffDays === 0) return this.i18n.t('pages.matrix.ts.deadline.today');
    if (diffDays === 1) return this.i18n.t('pages.matrix.ts.deadline.tomorrow');
    if (diffDays === -1) return this.i18n.t('pages.matrix.ts.deadline.yesterday');
    return d.toLocaleDateString(this.i18n.locale(), { month: 'short', day: 'numeric' });
  }
}
