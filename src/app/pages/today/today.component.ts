import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TaskService } from '../../core/services/task.service';
import { DbService } from '../../core/services/db.service';
import { Task } from '../../core/models/task.model';
import {
  BoardMove,
  BoardQuadrantChange,
  TaskBoardComponent,
} from '../../shared/components/task-board/task-board.component';
import { sequenceAfterMove } from '../../shared/components/task-board/task-board.view';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { TaskEditorService } from '../../core/services/task-editor.service';
import { FocusLauncherService } from '../../core/services/focus-launcher.service';
import { readFocusedTaskId } from '../../core/utils/focus-task.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/today';

/**
 * Today is the same status board as the Tasks page, scoped to the day's list:
 * the columns are the plan, dragging a card between them moves the work along,
 * and the position inside a column is the order the user wants to work in.
 *
 * Because the board renders today's tasks in *every* status, a card dropped in
 * Done stays in Done (greyed out, struck through) instead of vanishing — the
 * dashboard's `todayTasks()` still only counts open work.
 */
@Component({
  selector: 'app-today',
  imports: [TaskBoardComponent, TooltipDirective, PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './today.component.html',
  styleUrl: './today.component.css',
})
export class TodayComponent implements OnInit {
  private readonly db = inject(DbService);
  private readonly taskEditor = inject(TaskEditorService);
  private readonly focusLauncher = inject(FocusLauncherService);

  /** The quadrant the day's start-focus controls belong to. */
  readonly taskService = inject(TaskService);
  protected readonly i18n = inject(I18nService);

  readonly todayLabel = computed(() =>
    new Intl.DateTimeFormat(this.i18n.locale(), {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(new Date()),
  );

  /** Buttons every card on this page carries. */
  readonly boardActions = ['edit', 'focus', 'delete'] as const;

  /** Today's tasks in every status — the board shows Done as well. */
  readonly boardTasks = this.taskService.todayBoardTasks;
  readonly completedCount = computed(
    () => this.boardTasks().filter((t) => t.status === 'done').length,
  );
  readonly openCount = computed(() => this.boardTasks().length - this.completedCount());
  /** The next task the day's focus order allows the clock to start on. */
  readonly nextFocusTask = computed(
    () => this.taskService.todayTasks().find((task) => this.focusLauncher.canStart(task)) ?? null,
  );
  readonly searchQuery = signal('');
  /** All, only work left, or only what is finished. */
  readonly statusFilter = signal<'all' | 'open' | 'done'>('all');
  readonly filteredBoardTasks = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const filter = this.statusFilter();
    return this.boardTasks().filter((task) => {
      if (filter === 'open' && task.status === 'done') return false;
      if (filter === 'done' && task.status !== 'done') return false;
      if (!query) return true;
      return (
        task.title.toLowerCase().includes(query) || task.description.toLowerCase().includes(query)
      );
    });
  });

  private readonly focusedId = signal<string | null>(null);
  readonly focusedTaskId = this.focusedId.asReadonly();

  ngOnInit(): void {
    this.focusedId.set(readFocusedTaskId());
    this.initAsync();
  }

  onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  clearSearch(): void {
    this.searchQuery.set('');
  }

  /**
   * Start the highest-priority open task without hunting for its card.
   *
   * The focus launcher walks to the dashboard and links the task to the clock;
   * if the first open task belongs to a later quadrant it declines, and the
   * button simply does nothing rather than silently switching the queue.
   */
  async focusNext(): Promise<void> {
    const next = this.nextFocusTask();
    if (next) await this.focusLauncher.start(next);
  }

  private async initAsync(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    await this.taskService.runDailyUpkeep();
  }

  /**
   * Dragging is two writes: the card may have changed status, and it certainly
   * changed position in the day's sequence. The sequence is taken from the
   * board as it was *before* the move, so the card still sits in the column it
   * came from; quadrant priority keeps deciding the top of each column.
   */
  async onMoved(move: BoardMove): Promise<void> {
    const sequence = sequenceAfterMove(this.boardTasks(), move);
    if (move.task.status !== move.status) {
      await this.taskService.setStatus(move.task, move.status);
    }
    await this.taskService.reorderToday(sequence);
  }

  /** The right-click menu's quadrant choice, kept in step with the Matrix. */
  async onQuadrantRequested(change: BoardQuadrantChange): Promise<void> {
    if (change.task.quadrant === change.quadrant) return;
    await this.taskService.setQuadrant(change.task.id, change.quadrant);
  }

  /** The delete control on a card removes the task, matching the Tasks board. */
  async deleteTask(task: Task): Promise<void> {
    await this.taskService.deleteTask(task.id);
  }

  async focusTask(task: Task): Promise<void> {
    if (await this.focusLauncher.start(task)) this.focusedId.set(task.id);
  }

  /**
   * A card's pencil, and the header's Add task button.
   *
   * This page is a view of the day, not an editor: it has no task form and the
   * app deliberately has only one. Both controls therefore open the shell's
   * panel over this page — editing on that task, adding on a form dated today
   * that also pins the result to today's list, which is what "Add task" here
   * promises. Neither one navigates: Today is still on screen when the panel
   * closes, with the card already corrected in place.
   */
  editTask(task: Task): void {
    this.taskEditor.openEdit(task);
  }

  addTask(): void {
    this.taskEditor.openAdd({ addToToday: true });
  }
}
