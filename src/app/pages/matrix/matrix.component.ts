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
import { ScheduleService, dayKey } from '../../core/services/schedule.service';
import { Task, TaskQuadrant, TaskStatus } from '../../core/models/task.model';
import { QUADRANT_CONFIG, STATUS_CONFIG, STATUS_CYCLE } from '../../core/constants/theme.constants';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { TaskEditorService } from '../../core/services/task-editor.service';
import { FocusLauncherService } from '../../core/services/focus-launcher.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { buildBoardLayout, sharesFor, splitShares } from '../../core/utils/quadrant-layout.util';
import type { BoardPlacement } from '../../core/utils/quadrant-layout.util';

const PANE_WIDTH_KEY = 'deepwork_matrix_pane_width';
const PANE_COLLAPSED_KEY = 'deepwork_matrix_pane_collapsed';
const QUADRANT_COLLAPSED_KEY = 'deepwork_matrix_collapsed_quadrants';
/** The share of the board each column and row takes, when it has been dragged. */
const COLUMN_WEIGHTS_KEY = 'deepwork_matrix_column_weights';
const ROW_WEIGHTS_KEY = 'deepwork_matrix_row_weights';

const QUADRANT_IDS: readonly TaskQuadrant[] = [
  'urgent-important',
  'important',
  'urgent',
  'neither',
];

/** Compact labels for the in-card status switch. */
const STATUS_SHORT_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  'in-progress': 'Doing',
  done: 'Done',
};

/** Secondary line shown next to each status inside the right-click menu. */
const STATUS_HINTS: Record<TaskStatus, string> = {
  todo: 'Not started',
  'in-progress': 'Working on it',
  done: 'Completed',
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
  imports: [DragDropModule, RouterLink, TooltipDirective, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:resize)': 'onWindowResize()',
    '(document:click)': 'closeContextMenu()',
    '(document:contextmenu)': 'closeContextMenu()',
    '(document:keydown.escape)': 'closeContextMenu()',
    '(window:blur)': 'closeContextMenu()',
  },
  template: `
    <app-page-header
      eyebrow="Decide what matters"
      title="Eisenhower Matrix"
      subtitle="Sort today's tasks by urgency and importance to know what to do first"
    >
      <div class="header-actions">
        @if (totalTodayTasks() > 0) {
          <div
            class="progress-pill"
            appTooltip="Tasks you've sorted into a quadrant vs. still unassigned"
          >
            <span class="progress-value">{{ assignedCount() }}/{{ totalTodayTasks() }}</span>
            <span class="progress-label">prioritized</span>
          </div>
        }
        <button
          class="guide-toggle"
          type="button"
          (click)="focusFirst()"
          [disabled]="!nextFocusTask()"
          appTooltip="Start focus on the first task in the Do First quadrant"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
              d="M7 4.6v14.8a1 1 0 0 0 1.54.84l11.2-7.4a1 1 0 0 0 0-1.68L8.54 3.76A1 1 0 0 0 7 4.6Z"
            />
          </svg>
          Focus first
        </button>
        <button
          class="guide-toggle"
          type="button"
          (click)="addTask('urgent-important')"
          appTooltip="Add a task already sorted as Do First"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Add task
        </button>
        <button
          class="guide-toggle"
          type="button"
          (click)="guideOpen.set(!guideOpen())"
          [attr.aria-expanded]="guideOpen()"
        >
          {{ guideOpen() ? 'Hide guide' : 'How does this work?' }}
        </button>
        <a
          class="guide-toggle"
          routerLink="/calendar"
          appTooltip="See these tasks mapped onto a pomodoro timeline"
        >
          Open calendar
        </a>
      </div>
    </app-page-header>

    @if (guideOpen()) {
      <div class="guide-panel animate-fade-in">
        <div class="guide-item">
          <span class="guide-dot" style="background: var(--quadrant-q1-color)"></span>
          <div>
            <strong>Do First</strong> — urgent &amp; important. Handle these yourself, right away.
          </div>
        </div>
        <div class="guide-item">
          <span class="guide-dot" style="background: var(--quadrant-q2-color)"></span>
          <div>
            <strong>Schedule</strong> — important but not urgent. Block focus time for these before
            they become urgent.
          </div>
        </div>
        <div class="guide-item">
          <span class="guide-dot" style="background: var(--quadrant-q3-color)"></span>
          <div>
            <strong>Delegate</strong> — urgent but not important. Hand these off if you can, or
            batch them quickly.
          </div>
        </div>
        <div class="guide-item">
          <span class="guide-dot" style="background: var(--quadrant-q4-color)"></span>
          <div>
            <strong>Eliminate</strong> — neither urgent nor important. Question whether these need
            doing at all.
          </div>
        </div>
        <p class="guide-hint">
          Drag a card between columns — or focus a card and press <strong>1</strong> (Do First),
          <strong>2</strong> (Schedule), <strong>3</strong> (Delegate),
          <strong>4</strong> (Eliminate) or <strong>0</strong> (Unassigned). Change a task's status
          with the <strong>To Do / Doing / Done</strong> switch on its card — one click updates it.
          Right-click any card for the full menu: move it to another quadrant and set its status in
          one place. The order of the cards is the order the <strong>Calendar</strong> schedules
          them in — put a task at the top of a quadrant and it runs first, with pomodoro breaks
          reserved between blocks. Drag the <strong>divider</strong> beside the task list to widen
          it (double-click resets, arrow keys work too), drag the dividers <em>between</em> the
          quadrants to rebalance them (double-click evens them out), use the
          <strong>chevrons</strong> to fold a quadrant or the task list away, and the
          <strong>expand arrows</strong> beside a quadrant's title to give it the whole board —
          clicking them again puts the layout back. A folded quadrant becomes a strip at the bottom,
          and the quadrants still open take the space it gave up. Fold all four and the board turns
          into an overview of every quadrant: open one from there, or open all four at once.
        </p>
      </div>
    }

    @if (totalOverallTasks() === 0) {
      <div class="empty-state animate-fade-in">
        <div class="empty-icon">🗂️</div>
        <h3>No tasks for today yet</h3>
        <p>Add a task to start sorting it into a quadrant.</p>
        <a class="empty-cta" routerLink="/tasks">Go to Tasks</a>
      </div>
    } @else {
      <div
        #wrapper
        class="matrix-wrapper"
        [class.resizing]="resizing()"
        [style.--pane-width]="effectivePaneWidth() + 'px'"
      >
        @if (allCollapsed()) {
          <!-- Folding all four used to leave the grid with four 'auto' strips in
               a box that still had a full board height to give away, so the grid
               stretched them into four tall empty boxes. The all-folded state is
               its own view instead: a summary of every quadrant, and one click
               to open any of them (or all of them) again. -->
          <section class="folded-board" aria-labelledby="folded-board-title">
            <div class="folded-inner">
              <header class="folded-head">
                <div>
                  <p class="folded-kicker">Board overview</p>
                  <h2 class="folded-title" id="folded-board-title">
                    All four quadrants are folded
                  </h2>
                  <p class="folded-sub">{{ foldedSummary() }}</p>
                </div>
                <button
                  class="folded-expand-all"
                  type="button"
                  aria-label="Open all quadrants"
                  (click)="openAllQuadrants()"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    aria-hidden="true"
                  >
                    <polyline points="7,8 12,3 17,8" />
                    <polyline points="7,16 12,21 17,16" />
                    <line x1="12" y1="3" x2="12" y2="21" />
                  </svg>
                  Open all
                </button>
              </header>

              <div class="folded-grid">
                @for (tile of foldedTiles(); track tile.id) {
                  <button
                    class="folded-tile"
                    type="button"
                    [class]="tile.id"
                    [attr.aria-label]="foldedTileLabel(tile)"
                    (click)="openQuadrant(tile.id)"
                  >
                    <span class="folded-tile-head">
                      <span class="quadrant-dot" [style.background]="tile.color"></span>
                      <span class="folded-tile-title">{{ tile.label }}</span>
                      <span class="folded-tile-count">{{ tile.tasks.length }}</span>
                      <svg
                        class="folded-tile-open"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.4"
                        aria-hidden="true"
                      >
                        <polyline points="9,6 15,12 9,18" />
                      </svg>
                    </span>
                    <span class="folded-tile-desc">{{ tile.desc }}</span>
                    <span class="folded-preview">
                      @for (task of tile.preview; track task.id) {
                        <span class="folded-preview-task" [class]="'status-' + task.status">
                          <span class="folded-preview-dot"></span>
                          <span class="folded-preview-title">{{ task.title }}</span>
                        </span>
                      } @empty {
                        <span class="folded-preview-empty">No tasks here yet</span>
                      }
                    </span>
                    @if (tile.more > 0) {
                      <span class="folded-preview-more">+{{ tile.more }} more</span>
                    }
                  </button>
                }
              </div>

              <p class="folded-hint">
                Folded quadrants keep their tasks. Open one to see its cards, or
                <strong>open all four</strong> to bring the whole board back.
              </p>
            </div>
          </section>
        } @else {
          <div
            #grid
            class="matrix-grid"
            [class.resizing]="resizingAxis() !== null"
            [style.grid-template-columns]="layout().columns"
            [style.grid-template-rows]="layout().rows"
          >
            @for (q of quadrants; track q.id) {
              <div
                class="quadrant"
                [class]="q.id"
                [class.is-collapsed]="isQuadrantCollapsed(q.id)"
                [class.is-maximized]="maximizedId() === q.id"
                [style.grid-column]="placement(q.id).column"
                [style.grid-row]="placement(q.id).row"
              >
                @if (isQuadrantCollapsed(q.id)) {
                  <!-- A collapsed quadrant is a strip, not a shrunken box: it is
                     one line tall and the space it gave up went to the quadrants
                     that are still open. See buildBoardLayout. -->
                  <div class="quadrant-header quadrant-strip">
                    <span class="quadrant-dot" [style.background]="q.color"></span>
                    <h3>{{ q.label }}</h3>
                    <span class="quadrant-count">{{ getQuadrantTasks(q.id).length }}</span>
                    <span class="strip-hint">{{ q.desc }}</span>
                    <button
                      class="collapse-btn"
                      type="button"
                      (click)="expandQuadrant(q.id)"
                      aria-expanded="false"
                      [attr.aria-label]="'Expand ' + q.label"
                      [appTooltip]="'Expand ' + q.label"
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.5"
                      >
                        <polyline points="6,9 12,15 18,9" />
                      </svg>
                    </button>
                  </div>
                } @else {
                  <div class="quadrant-header">
                    <span class="quadrant-dot" [style.background]="q.color"></span>
                    <h3>{{ q.label }}</h3>
                    <span class="quadrant-count">{{ getQuadrantTasks(q.id).length }}</span>
                    <button
                      class="collapse-btn add-task-btn"
                      type="button"
                      (click)="addTask(q.id)"
                      [attr.aria-label]="'Add a task to ' + q.label"
                      [appTooltip]="'Add a task to ' + q.label"
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.4"
                      >
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                    </button>
                    <!-- Maximise is a shortcut for "collapse the other three":
                       it is what the drag handles can also do, in one click. -->
                    <button
                      class="collapse-btn"
                      type="button"
                      (click)="toggleMaximized(q.id)"
                      [attr.aria-label]="
                        maximizedId() === q.id ? 'Restore the layout' : 'Maximize ' + q.label
                      "
                      [appTooltip]="
                        maximizedId() === q.id
                          ? 'Restore the layout you had'
                          : 'Give ' + q.label + ' the whole board'
                      "
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                      >
                        @if (maximizedId() === q.id) {
                          <polyline points="4,14 10,14 10,20" />
                          <polyline points="20,10 14,10 14,4" />
                          <line x1="14" y1="10" x2="21" y2="3" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        } @else {
                          <polyline points="15,3 21,3 21,9" />
                          <polyline points="9,21 3,21 3,15" />
                          <line x1="21" y1="3" x2="14" y2="10" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        }
                      </svg>
                    </button>
                    <button
                      class="collapse-btn"
                      type="button"
                      (click)="toggleQuadrant(q.id)"
                      aria-expanded="true"
                      [attr.aria-label]="'Collapse ' + q.label"
                      [appTooltip]="'Collapse ' + q.label"
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.5"
                      >
                        <polyline points="18,15 12,9 6,15" />
                      </svg>
                    </button>
                  </div>
                  <p class="quadrant-desc">{{ q.desc }}</p>
                  <div
                    class="task-drop-zone"
                    cdkDropList
                    [cdkDropListData]="q.id"
                    [id]="q.id"
                    [cdkDropListConnectedTo]="allIds"
                    (cdkDropListDropped)="onDrop($event)"
                  >
                    @for (task of getQuadrantTasks(q.id); track task.id) {
                      <div
                        class="matrix-card"
                        [class.status-todo]="task.status === 'todo'"
                        [class.status-in-progress]="task.status === 'in-progress'"
                        [class.status-done]="task.status === 'done'"
                        cdkDrag
                        [cdkDragData]="task"
                        tabindex="0"
                        [attr.aria-label]="cardLabel(task)"
                        (keydown)="onCardKeydown(task, $event)"
                        (contextmenu)="openContextMenu(task, $event)"
                      >
                        <div
                          class="status-switch"
                          role="group"
                          [attr.aria-label]="'Status for ' + task.title"
                          (pointerdown)="$event.stopPropagation()"
                          (mousedown)="$event.stopPropagation()"
                          (keydown)="$event.stopPropagation()"
                        >
                          @for (option of statusOptions; track option.status) {
                            <button
                              type="button"
                              class="status-segment"
                              [attr.data-status]="option.status"
                              [class.active]="task.status === option.status"
                              [attr.aria-pressed]="task.status === option.status"
                              [appTooltip]="option.tooltip"
                              (click)="setCardStatus(task, option.status)"
                            >
                              {{ option.shortLabel }}
                            </button>
                          }
                        </div>
                        <div class="card-body">
                          <span class="card-title" [appTooltip]="cardTooltip(task)">{{
                            task.title
                          }}</span>
                          @if (task.deadline) {
                            <span class="card-deadline"
                              >Due {{ formatDeadline(task.deadline) }}</span
                            >
                          }
                        </div>
                        <span
                          class="card-priority"
                          [style.background]="'var(--priority-p' + task.priority + '-color)'"
                          appTooltip="Priority {{ task.priority }}"
                        ></span>
                        @if (canStartFocus(task)) {
                          <button
                            class="card-focus"
                            type="button"
                            [attr.aria-label]="'Start focus on ' + task.title"
                            appTooltip="Start focus on this task"
                            (pointerdown)="$event.stopPropagation()"
                            (mousedown)="$event.stopPropagation()"
                            (click)="startFocus(task, $event)"
                          >
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                            >
                              <circle cx="12" cy="12" r="9" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>
                        }
                        <button
                          class="card-edit"
                          type="button"
                          [attr.aria-label]="'Edit ' + task.title"
                          appTooltip="Edit task"
                          (pointerdown)="$event.stopPropagation()"
                          (mousedown)="$event.stopPropagation()"
                          (click)="editTask(task, $event)"
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                          >
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                        </button>
                      </div>
                    }
                    @if (getQuadrantTasks(q.id).length === 0) {
                      <div class="empty-hint">Drop tasks here</div>
                    }
                  </div>
                }
              </div>
            }

            <!-- The board's own dividers. They are grid items in the tracks the
               layout reserved for them, which is what makes the drag land where
               the divider is drawn rather than a few pixels beside it. -->
            @if (layout().columnSplitter; as splitter) {
              <div
                class="board-splitter vertical"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize the quadrants"
                tabindex="0"
                appTooltip="Drag to resize · double-click to even them out"
                [style.grid-column]="splitter.column"
                [style.grid-row]="splitter.row"
                (pointerdown)="onColumnSplitterDown($event)"
                (pointermove)="onColumnSplitterMove($event)"
                (pointerup)="onColumnSplitterUp($event)"
                (pointercancel)="onColumnSplitterUp($event)"
                (dblclick)="evenColumns()"
                (keydown)="onColumnSplitterKeydown($event)"
              >
                <span class="splitter-grip"></span>
              </div>
            }
            @if (layout().rowSplitter; as row) {
              <div
                class="board-splitter horizontal"
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize the quadrant rows"
                tabindex="0"
                appTooltip="Drag to resize · double-click to even them out"
                [style.grid-row]="row"
                style="grid-column: 1 / -1"
                (pointerdown)="onRowSplitterDown($event)"
                (pointermove)="onRowSplitterMove($event)"
                (pointerup)="onRowSplitterUp($event)"
                (pointercancel)="onRowSplitterUp($event)"
                (dblclick)="evenRows()"
                (keydown)="onRowSplitterKeydown($event)"
              >
                <span class="splitter-grip"></span>
              </div>
            }
          </div>
        }

        <!-- Divider: drag to resize the task list -->
        @if (!paneCollapsed()) {
          <div
            class="pane-splitter"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the task list"
            [attr.aria-valuenow]="paneWidth()"
            [attr.aria-valuemin]="minPaneWidth"
            [attr.aria-valuemax]="maxPaneWidth()"
            tabindex="0"
            appTooltip="Drag to resize · double-click to reset"
            (pointerdown)="onSplitterPointerDown($event)"
            (pointermove)="onSplitterPointerMove($event)"
            (pointerup)="onSplitterPointerUp($event)"
            (pointercancel)="onSplitterPointerUp($event)"
            (dblclick)="resetPaneWidth()"
            (keydown)="onSplitterKeydown($event)"
          >
            <span class="splitter-grip"></span>
          </div>
        }

        <!-- Unassigned sidebar -->
        <div class="unassigned-panel" [class.is-collapsed]="paneCollapsed()">
          <div class="panel-title">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
            </svg>
            @if (!paneCollapsed()) {
              Unassigned
              <span class="unassigned-count">{{ taskService.getUnassignedTasks().length }}</span>
              <button
                class="collapse-btn add-task-btn"
                type="button"
                (click)="addTask(null)"
                aria-label="Add a task without a quadrant"
                appTooltip="Add a task without a quadrant"
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>
            }
            <button
              class="collapse-btn"
              type="button"
              (click)="togglePane()"
              [attr.aria-expanded]="!paneCollapsed()"
              [appTooltip]="paneCollapsed() ? 'Expand the task list' : 'Collapse the task list'"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
              >
                @if (paneCollapsed()) {
                  <polyline points="15,18 9,12 15,6" />
                } @else {
                  <polyline points="9,6 15,12 9,18" />
                }
              </svg>
            </button>
          </div>
          <div
            class="unassigned-list"
            [class.is-collapsed]="paneCollapsed()"
            cdkDropList
            id="unassigned"
            [cdkDropListData]="'unassigned'"
            [cdkDropListConnectedTo]="allIds"
            (cdkDropListDropped)="onDrop($event)"
          >
            @if (paneCollapsed()) {
              <span class="rail-count">{{ taskService.getUnassignedTasks().length }}</span>
              <span class="rail-label">Drop here</span>
            } @else {
              @for (task of taskService.getUnassignedTasks(); track task.id) {
                <div
                  class="matrix-card"
                  [class.status-todo]="task.status === 'todo'"
                  [class.status-in-progress]="task.status === 'in-progress'"
                  [class.status-done]="task.status === 'done'"
                  cdkDrag
                  [cdkDragData]="task"
                  tabindex="0"
                  [attr.aria-label]="cardLabel(task)"
                  (keydown)="onCardKeydown(task, $event)"
                  (contextmenu)="openContextMenu(task, $event)"
                >
                  <div
                    class="status-switch"
                    role="group"
                    [attr.aria-label]="'Status for ' + task.title"
                    (pointerdown)="$event.stopPropagation()"
                    (mousedown)="$event.stopPropagation()"
                    (keydown)="$event.stopPropagation()"
                  >
                    @for (option of statusOptions; track option.status) {
                      <button
                        type="button"
                        class="status-segment"
                        [attr.data-status]="option.status"
                        [class.active]="task.status === option.status"
                        [attr.aria-pressed]="task.status === option.status"
                        [appTooltip]="option.tooltip"
                        (click)="setCardStatus(task, option.status)"
                      >
                        {{ option.shortLabel }}
                      </button>
                    }
                  </div>
                  <div class="card-body">
                    <span class="card-title" [appTooltip]="cardTooltip(task)">{{
                      task.title
                    }}</span>
                    @if (task.deadline) {
                      <span class="card-deadline">Due {{ formatDeadline(task.deadline) }}</span>
                    }
                  </div>
                  <span
                    class="card-priority"
                    [style.background]="'var(--priority-p' + task.priority + '-color)'"
                    appTooltip="Priority {{ task.priority }}"
                  ></span>
                  @if (canStartFocus(task)) {
                    <button
                      class="card-focus"
                      type="button"
                      [attr.aria-label]="'Start focus on ' + task.title"
                      appTooltip="Start focus on this task"
                      (pointerdown)="$event.stopPropagation()"
                      (mousedown)="$event.stopPropagation()"
                      (click)="startFocus(task, $event)"
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    </button>
                  }
                  <button
                    class="card-edit"
                    type="button"
                    [attr.aria-label]="'Edit ' + task.title"
                    appTooltip="Edit task"
                    (pointerdown)="$event.stopPropagation()"
                    (mousedown)="$event.stopPropagation()"
                    (click)="editTask(task, $event)"
                  >
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    >
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                </div>
              }
              @if (taskService.getUnassignedTasks().length === 0) {
                <p class="empty-text">All tasks assigned!</p>
              }
            }
          </div>
        </div>
      </div>
    }

    @if (contextMenu(); as menu) {
      <div
        #contextMenu
        class="matrix-menu"
        role="menu"
        tabindex="-1"
        [attr.aria-label]="'Actions for ' + menu.task.title"
        [style.left.px]="menu.x"
        [style.top.px]="menu.y"
        (click)="$event.stopPropagation()"
        (contextmenu)="$event.preventDefault(); $event.stopPropagation()"
        (keydown.escape)="closeContextMenu()"
      >
        <div class="menu-header">
          <span class="menu-title">{{ menu.task.title }}</span>
          <span class="menu-subtitle">{{ taskContextLabel(menu.task) }}</span>
        </div>

        <div class="menu-section">
          <button
            class="menu-option"
            type="button"
            role="menuitem"
            (click)="editTaskFromMenu(menu.task)"
          >
            <span class="menu-dot edit"></span>
            <span class="menu-option-label">Edit task</span>
            <span class="menu-option-desc">Title, date, priority, repeat</span>
          </button>
          @if (canStartFocus(menu.task)) {
            <button
              class="menu-option"
              type="button"
              role="menuitem"
              (click)="startFocusFromMenu(menu.task)"
            >
              <span class="menu-dot focus"></span>
              <span class="menu-option-label">Start focus</span>
              <span class="menu-option-desc">Start timer on dashboard</span>
            </button>
          }
        </div>

        <div class="menu-section">
          <span class="menu-section-title">Move to quadrant</span>
          @for (q of quadrants; track q.id) {
            <button
              class="menu-option"
              type="button"
              role="menuitemradio"
              [attr.aria-checked]="menu.task.quadrant === q.id"
              [class.is-current]="menu.task.quadrant === q.id"
              (click)="moveFromMenu(menu.task, q.id)"
            >
              <span class="menu-dot" [style.background]="q.color"></span>
              <span class="menu-option-label">{{ q.label }}</span>
              <span class="menu-option-desc">{{ q.desc }}</span>
              @if (menu.task.quadrant === q.id) {
                <svg
                  class="menu-check"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3"
                >
                  <polyline points="20,6 9,17 4,12" />
                </svg>
              }
            </button>
          }
          @if (menu.task.quadrant) {
            <button
              class="menu-option"
              type="button"
              role="menuitemradio"
              aria-checked="false"
              (click)="moveFromMenu(menu.task, null)"
            >
              <span class="menu-dot unassigned"></span>
              <span class="menu-option-label">Unassigned</span>
              <span class="menu-option-desc">Back to task list</span>
            </button>
          }
        </div>

        <div class="menu-section">
          <span class="menu-section-title">Status</span>
          @for (option of statusOptions; track option.status) {
            <button
              class="menu-option"
              type="button"
              role="menuitemradio"
              [attr.aria-checked]="menu.task.status === option.status"
              [class.is-current]="menu.task.status === option.status"
              (click)="setStatusFromMenu(menu.task, option.status)"
            >
              <span class="menu-dot" [style.background]="option.color"></span>
              <span class="menu-option-label">{{ option.label }}</span>
              <span class="menu-option-desc">{{ option.hint }}</span>
              @if (menu.task.status === option.status) {
                <svg
                  class="menu-check"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3"
                >
                  <polyline points="20,6 9,17 4,12" />
                </svg>
              }
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        /* The page header can be taller than any fixed number guessed here, so
           the board is a flex item that takes whatever height is left rather
           than a block measured against the host with a hard-coded subtraction.
           Without this the wrapper kept a height that assumed an 80px header,
           which pushed the bottom of the board — the third and fourth quadrants
           or their strips — under the host's clipped edge with no scrollbar to
           reach them. */
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        overflow: hidden;
      }
      .page-header {
        margin-bottom: 12px;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .page-title {
        font-size: 24px;
        font-weight: 800;
        letter-spacing: -0.5px;
      }
      .page-subtitle {
        color: var(--color-text-muted);
        margin-top: 4px;
        font-size: 14px;
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .progress-pill {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 4px 12px;
        border-radius: 10px;
        background: var(--glass-bg);
        border: 1px solid rgba(139, 92, 246, 0.12);
      }
      .progress-value {
        font-size: 14px;
        font-weight: 800;
        color: var(--color-text-primary);
      }
      .progress-label {
        font-size: 12px;
        color: var(--color-text-muted);
        text-transform: uppercase;
      }
      .guide-toggle {
        font-size: 13px;
        font-weight: 600;
        padding: 7px 12px;
        border-radius: 10px;
        cursor: pointer;
        background: var(--control-bg);
        border: 1px solid rgba(139, 92, 246, 0.15);
        color: var(--color-text-secondary);
      }
      .guide-toggle:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      .guide-panel {
        margin-bottom: 14px;
        padding: 14px 16px;
        border-radius: 14px;
        background: var(--glass-bg);
        border: 1px solid rgba(139, 92, 246, 0.1);
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px 20px;
        font-size: 13px;
      }
      .guide-item {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        color: var(--color-text-secondary);
        line-height: 1.5;
      }
      .guide-item strong {
        color: var(--color-text-primary);
      }
      .guide-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        margin-top: 4px;
        flex-shrink: 0;
      }
      .guide-hint {
        grid-column: 1 / -1;
        color: var(--color-text-muted);
        font-size: 12px;
        margin: 4px 0 0;
        line-height: 1.6;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 6px;
        padding: 60px 20px;
        border-radius: 16px;
        background: var(--glass-bg);
        border: 1px dashed var(--glass-border);
      }
      .empty-icon {
        font-size: 32px;
      }
      .empty-state h3 {
        font-size: 16px;
        font-weight: 700;
      }
      .empty-state p {
        color: var(--color-text-muted);
        font-size: 14px;
      }
      .empty-cta {
        font-size: 13px;
        font-weight: 700;
        padding: 8px 16px;
        border-radius: 10px;
        text-decoration: none;
        background: rgba(139, 92, 246, 0.15);
        color: var(--color-text-primary);
        border: 1px solid rgba(139, 92, 246, 0.3);
      }

      .matrix-wrapper {
        display: flex;
        gap: 0;
        /* Fill the space the header leaves instead of assuming it is 80px. */
        flex: 1 1 auto;
        min-height: 0;
        align-items: stretch;
      }
      .matrix-wrapper.resizing {
        user-select: none;
        cursor: col-resize;
      }
      .matrix-grid {
        flex: 1 1 auto;
        min-width: 260px;
        display: grid;
        /* The real tracks are set from buildBoardLayout as inline styles; these
           are the same 2x2 shape for the frame before that runs. The gap is 0
           because the board's own divider tracks are what separate the
           quadrants now — a gap on top of them would put 25px between two
           columns and make the divider look like it was floating. */
        grid-template-columns: 1fr 1fr;
        grid-template-rows: 1fr 1fr;
        gap: 0;
        min-height: 0;
      }
      .matrix-grid.resizing {
        user-select: none;
        cursor: col-resize;
      }

      /* ===== The folded board =====
         All four quadrants folded is a state of its own, not four strips. Four
         auto rows in a full-height grid are stretched by the space left over,
         which is what made the old all-folded board read as four tall empty
         boxes; this panel fills the board with what is inside each quadrant and
         one click back into it. */
      .folded-board {
        flex: 1 1 auto;
        min-width: 260px;
        min-height: 0;
        display: flex;
        padding: 20px;
        overflow: auto;
        border-radius: 14px;
        border: 1px solid var(--glass-border);
        background:
          radial-gradient(120% 90% at 50% 0%, rgba(139, 92, 246, 0.09), transparent 62%),
          var(--glass-bg);
        backdrop-filter: blur(16px);
      }
      .folded-inner {
        /* Auto margins centre the summary when the board has room and collapse
           to nothing when it does not, so a short window scrolls the overview
           instead of cutting the heading off the top. */
        width: 100%;
        max-width: 880px;
        margin: auto;
      }
      .folded-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 16px;
        margin-bottom: 16px;
      }
      .folded-kicker {
        color: var(--color-text-muted);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      .folded-title {
        margin-top: 2px;
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.3px;
      }
      .folded-sub {
        max-width: 54ch;
        margin-top: 4px;
        color: var(--color-text-muted);
        font-size: 13px;
        line-height: 1.5;
      }
      .folded-expand-all {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 9px 14px;
        border: 1px solid rgba(139, 92, 246, 0.4);
        border-radius: 10px;
        background: rgba(139, 92, 246, 0.16);
        color: var(--color-text-primary);
        font-size: 13px;
        font-weight: 700;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background 0.18s,
          border-color 0.18s;
      }
      .folded-expand-all:hover {
        border-color: rgba(139, 92, 246, 0.7);
        background: rgba(139, 92, 246, 0.28);
      }
      .folded-expand-all:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }
      .folded-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }
      .folded-tile {
        --folded-accent: var(--quadrant-q4-color);
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 12px 14px 12px 17px;
        overflow: hidden;
        text-align: left;
        color: inherit;
        font: inherit;
        border: 1px solid var(--glass-border);
        border-radius: 12px;
        background: var(--control-bg);
        cursor: pointer;
        transition:
          background 0.18s,
          border-color 0.18s,
          transform 0.18s;
      }
      .folded-tile::before {
        content: '';
        position: absolute;
        top: 12px;
        bottom: 12px;
        left: 0;
        width: 3px;
        border-radius: 0 3px 3px 0;
        background: var(--folded-accent);
        opacity: 0.85;
      }
      .folded-tile.urgent-important {
        --folded-accent: var(--quadrant-q1-color);
      }
      .folded-tile.important {
        --folded-accent: var(--quadrant-q2-color);
      }
      .folded-tile.urgent {
        --folded-accent: var(--quadrant-q3-color);
      }
      .folded-tile:hover {
        border-color: var(--glass-border-accent);
        background: var(--glass-bg-hover);
        transform: translateY(-1px);
      }
      .folded-tile:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }
      .folded-tile-head {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .folded-tile-title {
        font-size: 14px;
        font-weight: 700;
      }
      .folded-tile-count {
        margin-left: auto;
        padding: 1px 7px;
        border-radius: 10px;
        background: rgba(139, 92, 246, 0.1);
        color: var(--color-text-muted);
        font-size: 12px;
      }
      .folded-tile-open {
        flex: 0 0 auto;
        color: var(--color-text-muted);
        transition:
          transform 0.18s,
          color 0.18s;
      }
      .folded-tile:hover .folded-tile-open {
        color: var(--color-text-primary);
        transform: translateX(2px);
      }
      .folded-tile-desc {
        color: var(--color-text-muted);
        font-size: 12px;
      }
      .folded-preview {
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin-top: 2px;
      }
      .folded-preview-task {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        color: var(--color-text-secondary);
        font-size: 12px;
      }
      .folded-preview-task.status-todo {
        --folded-status: var(--status-todo-color);
      }
      .folded-preview-task.status-in-progress {
        --folded-status: var(--status-in-progress-color);
      }
      .folded-preview-task.status-done {
        --folded-status: var(--status-done-color);
      }
      .folded-preview-dot {
        flex: 0 0 auto;
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: var(--folded-status, var(--color-text-muted));
      }
      .folded-preview-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .folded-preview-empty,
      .folded-preview-more {
        color: var(--color-text-muted);
        font-size: 12px;
      }
      .folded-preview-more {
        padding-left: 11px;
      }
      .folded-hint {
        margin-top: 14px;
        color: var(--color-text-muted);
        font-size: 12px;
        line-height: 1.6;
      }
      .folded-hint strong {
        color: var(--color-text-secondary);
      }
      /* min-height:0 lets each grid row stay at 1fr so a full quadrant scrolls
       inside its own box instead of stretching the board. */
      .quadrant {
        background: var(--glass-bg);
        backdrop-filter: blur(16px);
        border: 1px solid var(--glass-border);
        border-radius: 14px;
        padding: 14px;
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        overflow: hidden;
      }
      .quadrant.is-collapsed {
        border-style: dashed;
        /* A strip is one line tall, across the whole board, and the margin is
           what keeps it from touching the row above it now that the grid's gap
           is spent on the divider tracks. */
        flex-direction: row;
        align-items: center;
        padding: 8px 14px;
        margin-top: 8px;
        min-height: 0;
      }
      .quadrant.is-maximized {
        border-color: rgba(139, 92, 246, 0.34);
      }
      .quadrant-strip .quadrant-count {
        margin-left: 0;
      }
      .quadrant-strip .collapse-btn {
        margin-left: auto;
      }
      /* The quadrant's own description, reduced to one line in a strip so the
         four of them still fit across the bottom of the board. */
      .strip-hint {
        flex: 1 1 auto;
        min-width: 0;
        font-size: 12px;
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .quadrant-header {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 2px;
      }
      .quadrant-header h3 {
        font-size: 14px;
        font-weight: 700;
      }
      .quadrant-count {
        margin-left: auto;
        font-size: 12px;
        background: rgba(139, 92, 246, 0.1);
        padding: 2px 7px;
        border-radius: 10px;
        color: var(--color-text-muted);
      }
      .quadrant-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
      }
      .quadrant-desc {
        font-size: 12px;
        color: var(--color-text-muted);
        margin-bottom: 10px;
      }

      .collapse-btn {
        width: 20px;
        height: 20px;
        border-radius: 6px;
        flex-shrink: 0;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        border: none;
        color: var(--color-text-muted);
        transition: all 0.2s;
      }
      .collapse-btn:hover {
        background: rgba(139, 92, 246, 0.12);
        color: var(--color-text-primary);
      }
      .collapse-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 1px;
      }
      /* The "+" beside a quadrant's fold control: add a task to this quadrant. */
      .collapse-btn.add-task-btn {
        color: var(--color-text-secondary);
        border: 1px solid rgba(139, 92, 246, 0.2);
      }
      .collapse-btn.add-task-btn:hover {
        border-color: rgba(139, 92, 246, 0.5);
        color: var(--color-text-primary);
      }

      /* Each quadrant scrolls on its own once its tasks no longer fit. */
      .task-drop-zone {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        border-radius: 10px;
        min-height: 44px;
        padding: 4px;
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        scrollbar-color: rgba(139, 92, 246, 0.35) transparent;
      }
      .task-drop-zone.cdk-drop-list-dragging {
        background: rgba(139, 92, 246, 0.06);
      }

      .matrix-card {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px 8px 14px;
        background: var(--control-bg);
        border: 1px solid rgba(139, 92, 246, 0.08);
        border-radius: 8px;
        cursor: grab;
      }
      .matrix-card::before {
        content: '';
        position: absolute;
        left: 0;
        top: 7px;
        bottom: 7px;
        width: 3px;
        border-radius: 0 2px 2px 0;
        background: var(--matrix-status-color, transparent);
        opacity: 0.85;
      }
      .matrix-card.status-todo {
        --matrix-status-color: var(--status-todo-color);
      }
      .matrix-card.status-in-progress {
        --matrix-status-color: var(--status-in-progress-color);
      }
      .matrix-card.status-done {
        --matrix-status-color: var(--status-done-color);
      }
      .matrix-card:hover {
        background: rgba(139, 92, 246, 0.06);
        border-color: rgba(139, 92, 246, 0.2);
      }
      .matrix-card:focus-visible {
        outline: 2px solid rgba(139, 92, 246, 0.7);
        outline-offset: 1px;
      }
      .matrix-card:active {
        cursor: grabbing;
      }
      .cdk-drag-preview {
        background: var(--surface-float);
        backdrop-filter: blur(12px);
        border: 1px solid rgba(139, 92, 246, 0.3);
        border-radius: 8px;
        padding: 8px 12px;
        box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
        min-width: 240px;
        max-width: 420px;
      }
      .cdk-drag-preview .card-title {
        white-space: normal;
        overflow: visible;
        -webkit-line-clamp: none;
      }
      .cdk-drag-placeholder {
        background: rgba(139, 92, 246, 0.05);
        border: 1px dashed rgba(139, 92, 246, 0.3);
        border-radius: 8px;
      }
      .cdk-drag-animating {
        transition: transform 200ms ease;
      }

      /* Inline status switch — the quick, always-visible alternative to a menu. */
      .status-switch {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        flex-shrink: 0;
        padding: 2px;
        border-radius: 8px;
        user-select: none;
        background: rgba(0, 0, 0, 0.18);
        border: 1px solid rgba(139, 92, 246, 0.12);
      }
      .status-segment {
        border: none;
        background: transparent;
        cursor: pointer;
        line-height: 1;
        padding: 3px 5px;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-muted);
        transition:
          background 0.15s,
          color 0.15s;
      }
      .status-segment:hover {
        color: var(--color-text-primary);
        background: rgba(139, 92, 246, 0.1);
      }
      .status-segment:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 1px;
      }
      .status-segment.active[data-status='todo'] {
        color: var(--status-todo-color);
        background: var(--status-todo-bg);
      }
      .status-segment.active[data-status='in-progress'] {
        color: var(--status-in-progress-color);
        background: var(--status-in-progress-bg);
      }
      .status-segment.active[data-status='done'] {
        color: var(--status-done-color);
        background: var(--status-done-bg);
      }

      .card-body {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        flex: 1;
      }
      .card-priority {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      /* The way into the task form straight from a card, without right-clicking
         for the menu — the complaint this answers was that a card could be read
         here but never changed. */
      .card-edit,
      .card-focus {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        border: none;
        background: transparent;
        color: var(--color-text-muted);
        cursor: pointer;
        transition: all 0.2s;
      }
      .card-edit:hover,
      .card-focus:hover {
        background: rgba(139, 92, 246, 0.12);
        color: var(--color-text-primary);
      }
      .card-edit:focus-visible,
      .card-focus:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 1px;
      }
      /* Titles wrap onto two lines so they stay readable in a narrow list. */
      .card-title {
        /* The title carries the tooltip, so it must be only as wide as its
           text: stretched across the card, a short title popped the tooltip
           over the empty space beside it. Long titles still clamp at the
           card's full width. */
        align-self: flex-start;
        max-width: 100%;
        font-size: 13px;
        color: var(--color-text-primary);
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        overflow-wrap: anywhere;
      }
      .card-deadline {
        font-size: 12px;
        color: var(--color-text-muted);
      }

      .empty-hint {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px dashed var(--glass-border);
        border-radius: 10px;
        color: var(--color-text-muted);
        font-size: 12px;
      }

      /* Right-click menu: quadrant moves and status changes in one panel. */
      .matrix-menu {
        position: fixed;
        z-index: 1200;
        width: 300px;
        max-width: calc(100vw - 16px);
        /* The height is capped against the dynamic viewport, not the small
           one: on a phone vh is the height the window would have with the URL
           bar hidden, so a menu measured against it can open with its last
           options below the fold. The vh line stays first as the fallback for a
           browser without dvh, and the two are identical on a desktop, so
           nothing above the breakpoints moves. */
        max-height: calc(100vh - 16px);
        max-height: calc(100dvh - 16px);
        overflow-y: auto;
        padding: 8px;
        background: var(--surface-float);
        backdrop-filter: blur(18px);
        border: 1px solid rgba(139, 92, 246, 0.28);
        border-radius: 14px;
        box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
        animation: matrix-menu-in 0.12s ease-out;
      }
      @keyframes matrix-menu-in {
        from {
          opacity: 0;
          transform: translateY(-4px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }
      .menu-header {
        padding: 6px 10px 10px;
        margin-bottom: 4px;
        border-bottom: 1px solid var(--glass-border);
      }
      .menu-title {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        overflow-wrap: anywhere;
        font-size: 13px;
        font-weight: 700;
        color: var(--color-text-primary);
      }
      .menu-subtitle {
        display: block;
        margin-top: 3px;
        font-size: 12px;
        color: var(--color-text-muted);
      }
      .menu-section {
        padding: 2px 0;
      }
      .menu-section + .menu-section {
        margin-top: 6px;
        padding-top: 8px;
        border-top: 1px solid var(--glass-border);
      }
      .menu-section-title {
        display: block;
        padding: 2px 10px 6px;
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--color-text-muted);
      }
      .menu-option {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 7px 10px;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: var(--color-text-secondary);
        text-align: left;
        cursor: pointer;
        transition:
          background 0.15s,
          color 0.15s;
      }
      .menu-option:hover,
      .menu-option:focus-visible {
        background: rgba(139, 92, 246, 0.13);
        color: var(--color-text-primary);
        outline: none;
      }
      .menu-option.is-current {
        background: rgba(139, 92, 246, 0.08);
      }
      .menu-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .menu-dot.unassigned {
        background: var(--color-text-muted);
      }
      .menu-dot.edit {
        background: var(--color-accent-primary);
      }
      .menu-dot.focus {
        background: #34d399;
      }
      .menu-option-label {
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-primary);
        white-space: nowrap;
      }
      .menu-option-desc {
        margin-left: auto;
        font-size: 12px;
        color: var(--color-text-muted);
        text-align: right;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .menu-check {
        flex-shrink: 0;
        color: var(--color-accent-primary);
      }

      /* Resizable divider between the board and the task list */
      .pane-splitter {
        flex: 0 0 14px;
        position: relative;
        cursor: col-resize;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        border: none;
        touch-action: none;
      }
      .splitter-grip {
        width: 3px;
        height: 48px;
        border-radius: 2px;
        background: rgba(139, 92, 246, 0.18);
      }
      .pane-splitter:hover .splitter-grip,
      .pane-splitter:focus-visible .splitter-grip,
      .matrix-wrapper.resizing .splitter-grip {
        background: var(--color-accent-primary);
        height: 72%;
      }
      .pane-splitter:focus-visible {
        outline: none;
      }

      /* The board's own dividers. Each one is a grid item in the track the
         layout reserved for it, so what is dragged and what is drawn are the
         same box. The visible grip is a 3px pill; the thing a pointer can hit is
         the whole track plus a few pixels either side, which is what makes it
         grabbable without being a 14px stripe down the middle of the board. */
      .board-splitter {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        touch-action: none;
        z-index: 3;
      }
      .board-splitter::before {
        content: '';
        position: absolute;
        inset: -5px;
      }
      .board-splitter.vertical {
        cursor: col-resize;
        /* The two dividers cross in the middle of a 2x2 board. One of them has
           to own that pixel; the vertical one does, because the row divider is
           still grabbable along the rest of its length while the column divider
           would otherwise be blocked at exactly the point most people aim for. */
        z-index: 4;
      }
      .board-splitter.horizontal {
        cursor: row-resize;
      }
      .board-splitter .splitter-grip {
        background: rgba(139, 92, 246, 0.28);
        transition: background 0.2s;
      }
      .board-splitter.vertical .splitter-grip {
        width: 3px;
        height: 56px;
      }
      .board-splitter.horizontal .splitter-grip {
        width: 56px;
        height: 3px;
      }
      .board-splitter:hover .splitter-grip,
      .board-splitter:focus-visible .splitter-grip {
        background: var(--color-accent-primary);
      }
      .board-splitter:focus-visible {
        outline: 2px solid rgba(139, 92, 246, 0.6);
        outline-offset: -2px;
        border-radius: 4px;
      }

      /* Unassigned panel */
      .unassigned-panel {
        flex: 0 0 auto;
        width: var(--pane-width, 300px);
        background: var(--glass-bg);
        border: 1px solid rgba(139, 92, 246, 0.06);
        border-radius: 14px;
        padding: 14px;
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .unassigned-panel.is-collapsed {
        width: 58px;
        padding: 10px 6px;
      }
      .panel-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        font-weight: 700;
        margin-bottom: 12px;
        color: var(--color-text-secondary);
      }
      .unassigned-panel.is-collapsed .panel-title {
        flex-direction: column;
        gap: 6px;
      }
      .unassigned-count {
        margin-left: auto;
        font-size: 12px;
        background: rgba(139, 92, 246, 0.1);
        padding: 2px 7px;
        border-radius: 10px;
        color: var(--color-text-muted);
      }

      .unassigned-list {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .unassigned-list.is-collapsed {
        align-items: center;
        justify-content: center;
        gap: 8px;
        overflow: hidden;
      }
      .rail-count {
        font-size: 14px;
        font-weight: 800;
        color: var(--color-text-primary);
        background: rgba(139, 92, 246, 0.12);
        border-radius: 10px;
        padding: 4px 9px;
      }
      .rail-label {
        font-size: 12px;
        color: var(--color-text-muted);
        writing-mode: vertical-rl;
        text-transform: uppercase;
      }
      .empty-text {
        font-size: 12px;
        color: var(--color-text-muted);
        text-align: center;
        padding: 20px 0;
      }

      @media (max-width: 900px) {
        .matrix-wrapper {
          flex-direction: column;
          height: auto;
          overflow-y: auto;
          gap: 12px;
        }
        .matrix-grid {
          /* The compact layout gives up the grid entirely: one quadrant per
             row, each at least 160px, which is the shape the old fixed
             'grid-template-rows' was describing. The inline placement the board
             writes is overridden with '!important' below, because an inline
             'grid-column' would otherwise place a quadrant in a column that no
             longer exists. */
          display: flex;
          flex-direction: column;
          gap: 12px;
          grid-template-rows: none;
          grid-template-columns: none;
          min-width: 0;
          padding-right: 0;
        }
        .matrix-grid > .quadrant {
          grid-column: auto !important;
          grid-row: auto !important;
        }
        .quadrant.is-collapsed {
          margin-top: 0;
        }
        .board-splitter {
          display: none;
        }
        .pane-splitter {
          display: none;
        }
        .unassigned-panel,
        .unassigned-panel.is-collapsed {
          width: 100%;
          flex: 1 1 auto;
          padding: 14px;
        }
        .unassigned-panel.is-collapsed .panel-title {
          flex-direction: row;
        }
        .unassigned-list.is-collapsed {
          justify-content: flex-start;
          overflow-y: auto;
        }
        .rail-label {
          writing-mode: horizontal-tb;
        }
        .guide-panel {
          grid-template-columns: 1fr;
        }
      }
      @media (max-width: 560px) {
        /* The board is a flex column from 900px down, so its grid template no
           longer has a say; this block is kept (empty of the old
           'grid-template-columns') only to mark where the one-column phone
           layout begins. Everything that changes shape there is above. */
      }

      /* The compact board releases the desktop's fixed-height window.

         Above 900px the board is designed to sit inside the host's own
         100%-tall, clipped box with every quadrant scrolling inside itself,
         which is what keeps the four of them in one screenful. The compact
         block above turns the board into one long column instead, and the host
         box then cuts it off at the first screenful with nothing left to
         scroll: the lower quadrants and the whole task list become
         unreachable. Scrolling this page belongs to .main-content in the shell
         stylesheet, so the host hands its height and its clipping back. */
      @media (max-width: 900px) {
        :host {
          height: auto;
          overflow: visible;
        }
      }

      @media (max-width: 640px) {
        /* One quadrant per row. The compact block above already turns the board
           into a single column with a real gap between the boxes; this is the
           phone breakpoint where the shell's other grids stack, and the
           controls below grow for a thumb.
        */

        /* The header's three controls — the progress pill, the guide toggle and
           the calendar link — ask for something close to 360px side by side,
           and a 320px phone leaves this page 288px of column. Wrapping them
           onto as many lines as they need is what keeps the calendar link on
           screen instead of past the right edge. */
        .header-actions {
          flex-wrap: wrap;
          gap: var(--space-sm);
          width: 100%;
        }

        /* The folded overview is one column at phone width: two 150px tiles side
           by side leave no room for a task title next to its status dot. */
        .folded-board {
          padding: 14px;
        }
        .folded-grid {
          grid-template-columns: 1fr;
        }

        /* Every control a thumb has to hit grows to the 44px a fingertip
           reliably lands on. The icon buttons keep their 20–22px glyphs and
           take the extra as box around it, so the drawing stays the size it
           was designed at while the thing being tapped is the size of the
           finger tapping it. */
        .collapse-btn,
        .card-edit,
        .card-focus {
          width: 44px;
          height: 44px;
        }
        .guide-toggle,
        .empty-cta,
        .menu-option {
          min-height: 44px;
        }
        /* The toggle's label names one control, so it is not allowed to break
           across two lines and read as two. Both it and the empty state's link
           are anchors rather than buttons, and an anchor puts its one line of
           text at the top of a taller box, so they centre it themselves. */
        .guide-toggle {
          white-space: nowrap;
        }
        .guide-toggle,
        .empty-cta {
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }

        /* The two 44px buttons in a quadrant header take twice the width they
           take on the desktop, so the title beside them has to be allowed to
           shrink and wrap rather than holding them out of the box. */
        .quadrant-header h3 {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        /* At 320px a card has 228px inside it and its controls — the three
           status segments, the priority dot and the pencil — came to more than
           that, which left the title one word per line. Letting the card wrap
           puts the switch on a line of its own, where each segment can take a
           third of the card: a bigger target and a wider title underneath it,
           out of the same card width. */
        .matrix-card {
          flex-wrap: wrap;
        }
        .status-switch {
          flex: 1 0 100%;
        }
        .status-segment {
          flex: 1 1 auto;
          min-width: 44px;
          min-height: 44px;
        }

        /* Every scroll region on this page stops its own scrolling from
           chaining into the page behind it, and gets momentum scrolling on iOS
           while it does. */
        .task-drop-zone,
        .unassigned-list,
        .matrix-menu {
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
        }

        /* The openContextMenu method measures the menu as 470px tall against
           the window and clamps its top to innerHeight - 470 - 8, so 470px is
           the most the menu can ever show with its bottom still on screen —
           anything taller would hang its last options off the display with no
           way to reach them. A 44px menu row makes the real menu taller than
           that, so the menu keeps a scrollbar of its own inside the height it
           was measured for rather than growing past it. The second max-height
           repeats both bounds against dvh, the height a phone actually shows,
           with the vh pair left above it as the fallback. */
        .matrix-menu {
          max-height: min(470px, calc(100vh - 16px));
          max-height: min(470px, calc(100dvh - 16px));
        }

        /* The drag preview is the one card that is not inside a column, so the
           desktop's 240px floor and 420px ceiling are measured against a 320px
           screen rather than against a quadrant. It takes the width there is
           room for and no more. */
        .cdk-drag-preview {
          min-width: 0;
          max-width: calc(100vw - 24px);
        }
      }

      /* ===== 1920px and up: the board gets a shape =====

         Past 1920px the shell gives this page a column up to 2200px wide, and a
         2x2 board poured into it makes every quadrant a ~1000px box holding two
         lines of text while the action buttons sit an arm's length from the
         heading they belong to.

         So the header, the guide panel, the empty state and the board are all
         capped at the same 1720px and centred, which is one deliberate band in
         the middle of a 3840px screen rather than four rows each stretching to
         whatever the window happens to be.

         The board is capped as a whole — wrapper, splitter and task list
         together — and not the grid on its own. The divider's drag maths lives
         in TypeScript and measures the wrapper: it reads the wrapper's
         clientWidth, clamps the pane against that width, and turns a pixel of
         pointer travel into a pixel of panel. A capped, centred wrapper is
         therefore still a box the splitter can measure honestly, and a drag that
         moves the divider 200px moves it 200px on screen. Capping only the grid
         would leave the divider being dragged against a 2200px measurement while
         the box under it was 1240px, so a small drag would throw the pane across
         the board. */
      @media (min-width: 1920px) {
        .page-header,
        .guide-panel,
        .empty-state {
          width: 100%;
          max-width: 1720px;
          margin-inline: auto;
        }

        .matrix-wrapper {
          /* The host is a column flex container so the board can take the
             height the header leaves. In a flex container, margin-inline:auto
             makes a cross-axis item shrink to its content — which collapsed the
             whole board into the middle of a wide screen. Width 100% restores
             the block layout's old width, with max-width still capping it and
             the auto margins still centring it. */
          width: 100%;
          max-width: 1720px;
          margin-inline: auto;
        }
      }

      /* ===== 2560px and up: a screen read from across a room =====

         The same board, 160px wider, with the few sizes that are actually read
         from the sofa stepped up onto the ladder styles.css raises at this
         breakpoint. Everything here is a whole pixel and none of it goes below
         the 10px floor the ladder stops at. */
      @media (min-width: 2560px) {
        .page-header,
        .guide-panel,
        .empty-state,
        .matrix-wrapper {
          max-width: 1880px;
        }

        /* Room for the raised sizes below to sit in rather than against the
           quadrant's edge. */
        .quadrant,
        .unassigned-panel {
          padding: 18px;
        }

        /* The three labels a person reads a quadrant by, and the count beside
           them, all one step up the ladder. */
        .quadrant-header h3 {
          font-size: var(--text-base);
        }
        .quadrant-desc,
        .quadrant-count {
          font-size: var(--text-2xs);
        }

        /* The card title and the status switch on it, which is where the eye
           lands when looking for the next thing to do. The switch is not grown
           to the phone block's 44px targets — this is a mouse and a keyboard —
           so only the type in it steps up. */
        .card-title {
          font-size: var(--text-md);
        }
        .card-deadline {
          font-size: var(--text-2xs);
        }
        .status-segment {
          font-size: var(--text-2xs);
          padding: 4px 7px;
        }

        /* The task list's own heading and the rail label on a collapsed pane:
           the same step, so the two sides of the board agree. */
        .panel-title {
          font-size: var(--text-sm);
        }
        .rail-label {
          font-size: var(--text-2xs);
        }
        .empty-text,
        .empty-hint {
          font-size: var(--text-xs);
        }
      }
    `,
  ],
})
export class MatrixComponent implements OnInit {
  taskService = inject(TaskService);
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
  readonly paneCollapsed = signal(this.readStoredPaneCollapsed());
  readonly paneWidth = signal(this.readStoredPaneWidth());
  readonly collapsedQuadrants = signal<Record<TaskQuadrant, boolean>>(
    this.readStoredQuadrantCollapse(),
  );

  /**
   * How the board divides, as shares that always add up to one.
   *
   * Kept separately per axis, and kept when a quadrant is collapsed: minimising
   * Schedule and opening it again must give back the shape the user dragged,
   * not an even split. See `sharesFor`.
   */
  readonly columnWeights = signal<number[]>(this.readStoredWeights(COLUMN_WEIGHTS_KEY));
  readonly rowWeights = signal<number[]>(this.readStoredWeights(ROW_WEIGHTS_KEY));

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
      QUADRANT_IDS,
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
    if (sorted === 0) {
      return 'Nothing is sorted into a quadrant yet. Open one to start sorting today’s work.';
    }
    return `${sorted} ${sorted === 1 ? 'task is' : 'tasks are'} sorted and waiting inside. Open a quadrant to see its cards.`;
  });

  private readonly wrapperWidth = signal(0);

  private resizeStartX = 0;
  private resizeStartWidth = 0;

  quadrants = (Object.keys(QUADRANT_CONFIG) as TaskQuadrant[]).map((id) => ({
    id,
    label: QUADRANT_CONFIG[id].label,
    desc: QUADRANT_CONFIG[id].description,
    color: QUADRANT_CONFIG[id].color,
  }));

  readonly statusOptions = STATUS_CYCLE.map((status) => ({
    status,
    label: STATUS_CONFIG[status].label,
    shortLabel: STATUS_SHORT_LABELS[status],
    hint: STATUS_HINTS[status],
    color: STATUS_CONFIG[status].color,
    tooltip: `Mark as ${STATUS_CONFIG[status].label}`,
  }));

  allIds = ['urgent-important', 'important', 'urgent', 'neither', 'unassigned'];

  totalTodayTasks = computed(
    () => this.assignedCount() + this.taskService.getUnassignedTasks().length,
  );

  assignedCount = computed(() =>
    QUADRANT_IDS.reduce((sum, q) => sum + this.getQuadrantTasks(q).length, 0),
  );

  totalOverallTasks = computed(() => this.totalTodayTasks());

  /**
   * The first task in quadrant order that the focus launcher can start —
   * Do First first, and only the quadrant today is working through.
   */
  readonly nextFocusTask = computed(
    () =>
      QUADRANT_IDS.flatMap((quadrant) =>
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
    this.taskEditor.openAdd({ quadrant, deadline: dayKey() });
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
      await this.schedule.moveTaskToQuadrant(task.id, null, 0, dayKey());
      return;
    }
    const index = this.getQuadrantTasks(quadrant).filter((item) => item.id !== task.id).length;
    await this.schedule.moveTaskToQuadrant(task.id, quadrant, index, dayKey());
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
  async onDrop(event: CdkDragDrop<any>): Promise<void> {
    const task: Task = event.item.data;
    const targetQuadrant = event.container.data as string;
    const newQuadrant: TaskQuadrant | null =
      targetQuadrant === 'unassigned' ? null : (targetQuadrant as TaskQuadrant);

    await this.schedule.moveTaskToQuadrant(task.id, newQuadrant, event.currentIndex, dayKey());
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
    this.persist(PANE_WIDTH_KEY, String(this.paneWidth()));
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
    this.persist(PANE_WIDTH_KEY, String(this.paneWidth()));
  }

  setPaneWidth(value: number): void {
    this.paneWidth.set(this.clampPaneWidth(value));
  }

  resetPaneWidth(): void {
    this.measureWrapper();
    this.setPaneWidth(this.defaultPaneWidth);
    this.persist(PANE_WIDTH_KEY, String(this.paneWidth()));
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
    const count = tile.tasks.length;
    return `Open ${tile.label} — ${count} ${count === 1 ? 'task' : 'tasks'}`;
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
    for (const quadrant of QUADRANT_IDS) next[quadrant] = quadrant !== id;
    this.maximizedId.set(id);
    this.applyCollapse(next);
  }

  /** Hands back the layout the maximise was taken from. */
  restoreLayout(): void {
    const snapshot = this.maximizeSnapshot ?? this.readStoredQuadrantCollapse();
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
    this.persistWeights(COLUMN_WEIGHTS_KEY, this.columnWeights());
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
    this.persistWeights(ROW_WEIGHTS_KEY, this.rowWeights());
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
    this.persistWeights(COLUMN_WEIGHTS_KEY, this.columnWeights());
  }

  nudgeRows(delta: number): void {
    this.rowWeights.set(splitShares(sharesFor(this.rowWeights(), 2), 0, delta));
    this.persistWeights(ROW_WEIGHTS_KEY, this.rowWeights());
  }

  evenColumns(): void {
    this.columnWeights.set([0.5, 0.5]);
    this.persistWeights(COLUMN_WEIGHTS_KEY, this.columnWeights());
  }

  evenRows(): void {
    this.rowWeights.set([0.5, 0.5]);
    this.persistWeights(ROW_WEIGHTS_KEY, this.rowWeights());
  }

  private applyCollapse(next: Record<TaskQuadrant, boolean>): void {
    this.collapsedQuadrants.set(next);
    this.persist(QUADRANT_COLLAPSED_KEY, JSON.stringify(next));
  }

  togglePane(): void {
    const next = !this.paneCollapsed();
    this.paneCollapsed.set(next);
    this.persist(PANE_COLLAPSED_KEY, String(next));
    if (!next) {
      // Restore a readable width when re-opening the list.
      this.measureWrapper();
      this.setPaneWidth(Math.max(this.paneWidth(), this.defaultPaneWidth));
    }
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  private readStoredPaneWidth(): number {
    const raw = this.read(PANE_WIDTH_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    if (!Number.isFinite(parsed)) return this.defaultPaneWidth;
    return Math.min(Math.max(Math.round(parsed), this.minPaneWidth), this.absoluteMaxPaneWidth);
  }

  private readStoredPaneCollapsed(): boolean {
    return this.read(PANE_COLLAPSED_KEY) === 'true';
  }

  private readStoredQuadrantCollapse(): Record<TaskQuadrant, boolean> {
    const empty: Record<TaskQuadrant, boolean> = {
      'urgent-important': false,
      important: false,
      urgent: false,
      neither: false,
    };
    const raw = this.read(QUADRANT_COLLAPSED_KEY);
    if (!raw) return empty;
    try {
      const parsed = JSON.parse(raw) as Partial<Record<TaskQuadrant, boolean>>;
      return {
        'urgent-important': parsed['urgent-important'] === true,
        important: parsed['important'] === true,
        urgent: parsed['urgent'] === true,
        neither: parsed['neither'] === true,
      };
    } catch {
      return empty;
    }
  }

  /**
   * A stored column or row split, repaired into two usable shares.
   *
   * The pair is a share of the board rather than two pixel widths, so it survives
   * a window resize and a different monitor. A store that cannot be read, or
   * that holds one number, falls back to an even split rather than to a board
   * with a missing column.
   */
  private readStoredWeights(key: string): number[] {
    const raw = this.read(key);
    if (!raw) return [0.5, 0.5];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [0.5, 0.5];
      const values = parsed
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value) && value > 0);
      return values.length >= 2 ? values.slice(0, 2) : [0.5, 0.5];
    } catch {
      return [0.5, 0.5];
    }
  }

  private persistWeights(key: string, weights: number[]): void {
    this.persist(key, JSON.stringify(weights));
  }

  private read(key: string): string | null {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private persist(key: string, value: string): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      // Layout preferences are best-effort only.
    }
  }

  cardLabel(task: Task): string {
    return `${task.title} — ${this.taskContextLabel(task)}. Use the status buttons to change status, press 1-4 or 0 to move it, or right-click for all options.`;
  }

  cardTooltip(task: Task): string {
    return `${task.title}\n\n${this.taskContextLabel(task)} · click a status button · drag or press 1–4 / 0 · right-click for all options`;
  }

  taskContextLabel(task: Task): string {
    const quadrant = task.quadrant ? QUADRANT_CONFIG[task.quadrant].label : 'Unassigned';
    return `${quadrant} · ${STATUS_CONFIG[task.status].label}`;
  }

  formatDeadline(date: string): string {
    const d = new Date(date + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((d.getTime() - today.getTime()) / 86400000);
    if (diffDays === 0) return 'today';
    if (diffDays === 1) return 'tomorrow';
    if (diffDays === -1) return 'yesterday';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
}
