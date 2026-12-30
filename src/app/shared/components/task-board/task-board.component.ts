import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { Task, TaskQuadrant, TaskStatus, taskActivityIso } from '../../../core/models/task.model';
import { isPinnedToToday } from '../../../core/utils/task-day.util';
import { localDayKey } from '../../../core/utils/nudge-schedule.util';
import {
  QUADRANT_CONFIG,
  STATUS_CONFIG,
  STATUS_CYCLE,
} from '../../../core/constants/theme.constants';
import { TooltipDirective } from '../../directives/tooltip.directive';
import { formatActivityLabel } from '../../../core/utils/task-activity.util';
import { BoardColumn, adjacentStatus, boardColumns, statusShortcut } from './task-board.view';

/**
 * Extra buttons a card can carry. Each page picks the ones that make sense
 * there, so the board itself stays free of page-specific behaviour.
 *
 * `edit` is the one every page wants: the card is where a task is read, so the
 * way to change it belongs on the card rather than only on the page that owns
 * the form. A page that has no form of its own answers the request by linking
 * to the Tasks page's editor (see `task-link.util.ts`).
 */
export type TaskCardAction = 'today' | 'focus' | 'edit' | 'delete';

/** A card that was dragged (or nudged with the keyboard) into a column. */
export interface BoardMove {
  task: Task;
  status: TaskStatus;
  /** Where in the target column it landed. */
  index: number;
}

/** A right-click menu asking the page to re-sort a task. */
export interface BoardQuadrantChange {
  task: Task;
  quadrant: TaskQuadrant | null;
}

const QUADRANT_IDS: readonly TaskQuadrant[] = [
  'urgent-important',
  'important',
  'urgent',
  'neither',
];

/** Secondary line shown next to each status inside the right-click menu. */
const STATUS_HINTS: Record<TaskStatus, string> = {
  todo: 'Not started',
  'in-progress': 'Working on it',
  done: 'Completed',
};

interface BoardContextMenu {
  task: Task;
  x: number;
  y: number;
}

/**
 * The Jira-style task board: one column per task status, cards dragged between
 * them to change status.
 *
 * Both the Tasks and the Today page render this component, which is what keeps
 * the columns, the drag behaviour and the card colours identical on both — a
 * card is tinted, accented and titled the same way for a given status wherever
 * it appears (see `STATUS_CONFIG.cardClass` and the tokens in `styles.css`).
 *
 * Cards keep the task's own details — deadline, quadrant, repeat, priority and
 * the last-changed stamp — so grouping by status costs the list nothing.
 * Sorting stays with the page (Tasks exposes a sort control, Today follows its
 * own daily sequence), so the board partitions whatever order it is given.
 */
@Component({
  selector: 'app-task-board',
  imports: [DragDropModule, TooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'closeContextMenu()',
    '(document:click)': 'closeContextMenu()',
    '(document:contextmenu)': 'closeContextMenu()',
    '(document:keydown.escape)': 'closeContextMenu()',
    '(window:blur)': 'closeContextMenu()',
    '(window:resize)': 'closeContextMenu()',
  },
  templateUrl: './task-board.component.html',
  styleUrl: './task-board.component.css',
})
export class TaskBoardComponent {
  /** Tasks to spread over the status columns, in the order the page decided. */
  readonly tasks = input.required<readonly Task[]>();
  /** Which extra buttons each card shows. */
  readonly actions = input<readonly TaskCardAction[]>([]);
  /** Show "1, 2, 3…" inside each column (the Today board's daily sequence). */
  readonly showOrder = input(false);
  /** Task that is linked to the timer, so its focus button reads as active. */
  readonly highlightedTaskId = input<string | null>(null);
  /**
   * The quadrant the day is currently working through. Cards outside it keep
   * their edit and delete controls but do not offer "start focus": the matrix
   * order says Do First comes before the other quadrants.
   */
  readonly focusQuadrant = input<TaskQuadrant | null>(null);
  /** What an empty column says. */
  readonly emptyText = input('Nothing here yet');
  /**
   * Whether a card opens the right-click menu.
   *
   * The board is shared: Today and the Tasks page's today/future sections pass
   * `true`, while the Tasks page's past sections leave it off. A past card is a
   * record of work that has already slipped, not something to re-sort today.
   */
  readonly contextMenuEnabled = input(false);

  /** A card was dragged or nudged into another status column. */
  readonly moved = output<BoardMove>();
  /** A card was clicked or activated with Enter. */
  readonly opened = output<Task>();
  readonly todayToggled = output<Task>();
  readonly focusRequested = output<Task>();
  /** The card's pencil: the page opens its editor, or links to the one on Tasks. */
  readonly editRequested = output<Task>();
  readonly deleteRequested = output<Task>();
  /** The right-click menu's quadrant choice. */
  readonly quadrantRequested = output<BoardQuadrantChange>();

  /** The menu's live position and task; `null` when it is closed. */
  readonly contextMenu = signal<BoardContextMenu | null>(null);
  private readonly contextMenuRef = viewChild<ElementRef<HTMLElement>>('contextMenu');

  readonly quadrantOptions = QUADRANT_IDS.map((id) => ({
    id,
    color: QUADRANT_CONFIG[id].color,
    label: QUADRANT_CONFIG[id].label,
    desc: QUADRANT_CONFIG[id].description,
  }));

  readonly statusOptions = STATUS_CYCLE.map((status) => ({
    status,
    label: STATUS_CONFIG[status].label,
    hint: STATUS_HINTS[status],
    color: STATUS_CONFIG[status].color,
  }));

  readonly columns = computed<BoardColumn[]>(() => boardColumns(this.tasks()));

  hasAction(action: TaskCardAction): boolean {
    return this.actions().includes(action);
  }

  /**
   * The start button is for open work in the quadrant the day is on, and only
   * where the page asked for a focus control at all.
   */
  canStartFocus(task: Task): boolean {
    return (
      this.hasAction('focus') && task.status !== 'done' && task.quadrant === this.focusQuadrant()
    );
  }

  /** Whether the card's star is *today's*, not one left over from an earlier day. */
  pinnedToday(task: Task): boolean {
    return isPinnedToToday(task);
  }

  // ── Right-click menu ──────────────────────────────────────────────────────

  /**
   * Opens the card menu at the pointer, keeping it inside the viewport.
   *
   * A past section passes `contextMenuEnabled = false`, so the browser's own
   * menu stays available there and no task is re-written by accident.
   */
  openContextMenu(task: Task, event: MouseEvent): void {
    if (!this.contextMenuEnabled()) return;
    event.preventDefault();
    event.stopPropagation();
    this.openMenuAt(task, event.clientX, event.clientY);
  }

  closeContextMenu(): void {
    if (this.contextMenu()) this.contextMenu.set(null);
  }

  private openMenuAt(task: Task, clientX: number, clientY: number): void {
    const margin = 8;
    // A little taller than the Matrix's menu: a board card can also carry the
    // Today toggle and the status hints.
    const menuWidth = 300;
    const menuHeight = 510;
    const viewportWidth = typeof window === 'undefined' ? 0 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight;
    const maxX = viewportWidth ? viewportWidth - menuWidth - margin : clientX;
    const maxY = viewportHeight ? viewportHeight - menuHeight - margin : clientY;

    this.contextMenu.set({
      task,
      x: Math.max(margin, Math.min(clientX, maxX)),
      y: Math.max(margin, Math.min(clientY, maxY)),
    });

    // Move keyboard focus into the menu so Tab/Enter work after a right-click.
    setTimeout(() => {
      const element = this.contextMenuRef()?.nativeElement;
      element?.querySelector<HTMLElement>('.menu-option')?.focus();
    });
  }

  editFromMenu(task: Task): void {
    this.closeContextMenu();
    this.editRequested.emit(task);
  }

  focusFromMenu(task: Task): void {
    this.closeContextMenu();
    this.focusRequested.emit(task);
  }

  toggleTodayFromMenu(task: Task): void {
    this.closeContextMenu();
    this.todayToggled.emit(task);
  }

  moveFromMenu(task: Task, quadrant: TaskQuadrant | null): void {
    this.closeContextMenu();
    if (task.quadrant === quadrant) return;
    this.quadrantRequested.emit({ task, quadrant });
  }

  setStatusFromMenu(task: Task, status: TaskStatus): void {
    this.closeContextMenu();
    if (task.status === status) return;
    this.moved.emit({ task, status, index: 0 });
  }

  taskContextLabel(task: Task): string {
    const quadrant = task.quadrant ? QUADRANT_CONFIG[task.quadrant].label : 'Unassigned';
    return `${quadrant} · ${STATUS_CONFIG[task.status].label}`;
  }

  /**
   * Dropping a card in another column is the status change; the index keeps
   * working for pages that remember a manual order (Today does, Tasks sorts).
   */
  onDrop(event: CdkDragDrop<TaskStatus>): void {
    const task = event.item.data as Task;
    this.moved.emit({ task, status: event.container.data, index: event.currentIndex });
  }

  /**
   * Drag & drop with the keyboard: `1`/`2`/`3` jump straight to a status and
   * the arrow keys walk the columns, so the status is still reachable without
   * a mouse (the board has no checkbox to click any more). `Enter` opens the
   * task where the page supports editing.
   */
  onCardKeydown(task: Task, event: KeyboardEvent): void {
    const direct = statusShortcut(event.key);
    if (direct) {
      event.preventDefault();
      if (direct !== task.status) this.moved.emit({ task, status: direct, index: 0 });
      return;
    }

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = adjacentStatus(task.status, event.key === 'ArrowRight' ? 1 : -1);
      if (next) this.moved.emit({ task, status: next, index: 0 });
      return;
    }

    if (
      this.contextMenuEnabled() &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    ) {
      event.preventDefault();
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.openMenuAt(task, rect.left + 16, rect.top + 16);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      this.opened.emit(task);
    }
  }

  cardLabel(task: Task): string {
    return `${task.title} — ${STATUS_CONFIG[task.status].label}. Press 1, 2 or 3 to move it to To Do, In Progress or Done, or use the arrow keys.`;
  }

  activityLabel(task: Task): string {
    return formatActivityLabel(taskActivityIso(task));
  }

  /** Done cards show when they were finished instead of the last-changed stamp. */
  completedLabel(task: Task): string | null {
    if (task.status !== 'done' || !task.completedAt) return null;
    return `Done ${new Date(task.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }

  isOverdue(task: Task): boolean {
    if (!task.deadline) return false;
    // Deadlines are chosen as calendar dates, so "overdue" is a question about
    // the local day — the same day the rest of the app starts over at midnight.
    return new Date(task.deadline) < new Date(localDayKey(new Date()));
  }

  formatDeadline(deadline: string): string {
    return new Date(deadline).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  quadrantLabel(quadrant: TaskQuadrant): string {
    return QUADRANT_CONFIG[quadrant].label;
  }
}
