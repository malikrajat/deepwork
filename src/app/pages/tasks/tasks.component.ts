import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TaskService } from '../../core/services/task.service';
import { DbService } from '../../core/services/db.service';
import { TaskAddPrefill, TaskEditorService } from '../../core/services/task-editor.service';
import { FocusLauncherService } from '../../core/services/focus-launcher.service';
import { Task, taskActivityIso } from '../../core/models/task.model';
import { ImportCommitResult } from '../../core/models/task-import.model';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { TaskImportPanelComponent } from '../../shared/components/task-import-panel/task-import-panel.component';
import { TaskExportPanelComponent } from '../../shared/components/task-export-panel/task-export-panel.component';
import {
  BoardMove,
  BoardQuadrantChange,
  TaskBoardComponent,
} from '../../shared/components/task-board/task-board.component';
import { SearchFormModel, createSearchFormDefaults } from '../../shared/models/form.models';
import { isPinnedToToday } from '../../core/utils/task-day.util';
import { localDayKey } from '../../core/utils/nudge-schedule.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import {
  TaskDateGroup,
  groupAddDate,
  groupTasksByDate,
  sectionKeyFor,
} from './task-date-groups.view';
import { TASK_LINK_PARAMS, parseTaskDeepLink } from '../../core/utils/task-link.util';

type SortKey = 'updated' | 'priority' | 'deadline' | 'newest';

@Component({
  selector: 'app-tasks',
  imports: [
    FormField,
    TooltipDirective,
    TaskImportPanelComponent,
    TaskExportPanelComponent,
    TaskBoardComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tasks.component.html',
  styleUrl: './tasks.component.css',
})
export class TasksComponent implements OnInit {
  private taskService = inject(TaskService);
  /** Exposed to the board so its start-focus controls follow today's quadrant. */
  readonly focusQuadrant = this.taskService.focusQuadrant;
  private db = inject(DbService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly focusLauncher = inject(FocusLauncherService);

  sortBy = signal<SortKey>('updated');
  importOpen = signal(false);
  exportOpen = signal(false);
  /** Task ids on the board when the import panel opened — see `onTasksImported`. */
  private idsBeforeImport = new Set<string>();

  /** The app's one task form, which this page opens rather than owns. */
  private readonly taskEditor = inject(TaskEditorService);
  /** The save this page has already answered — see the effect below. */
  private answeredSaveId = 0;

  constructor() {
    // A task added through the panel has to be reachable: its deadline decides
    // which date section it lands in, and a section left folded would read as a
    // task that vanished. The panel reports what it wrote, and the request id is
    // what keeps one save from being answered twice.
    effect(() => {
      const save = this.taskEditor.lastSave();
      if (!save || save.requestId === this.answeredSaveId) return;
      untracked(() => {
        this.answeredSaveId = save.requestId;
        if (save.created) this.openSectionsFor([save.task]);
      });
    });

    // Keep the open sections in step with what is on the page: the newest
    // section opens on first paint, a section that disappears (a search, an
    // edit, a delete) drops out of the list, and a search opens its matches.
    effect(() => {
      const groups = this.taskGroups();
      const keys = groups.map((group) => group.key);
      const searching = this.searchQuery().trim() !== '';
      const previous = untracked(() => this.openGroups());

      if (!keys.length) {
        if (previous.length) this.openGroups.set([]);
        return;
      }

      if (searching) {
        if (keys.some((key) => !previous.includes(key))) this.openGroups.set(keys);
        return;
      }

      if (!untracked(() => this.groupsInitialised)) {
        this.groupsInitialised = true;
        this.openGroups.set([this.defaultOpenKey(groups)]);
        return;
      }

      const surviving = previous.filter((key) => keys.includes(key));
      if (surviving.length !== previous.length) {
        this.openGroups.set(surviving.length ? surviving : [this.defaultOpenKey(groups)]);
      }
    });
  }

  /** Buttons every card on this page carries. */
  readonly boardActions = ['today', 'focus', 'edit', 'delete'] as const;

  // Search form
  private readonly searchModel = signal<SearchFormModel>(createSearchFormDefaults());
  readonly searchForm = form(this.searchModel);
  readonly searchQuery = computed(() => this.searchModel().query);

  /**
   * The board is the list: search narrows it, the sort control orders every
   * column, and the columns themselves are the status filter — so no task is
   * ever hidden behind a pill. What survives is then filed into date sections.
   */
  filteredTasks = computed(() => {
    let tasks = this.taskService.tasks();
    const q = this.searchQuery().toLowerCase();
    if (q) {
      tasks = tasks.filter(
        (t) => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q),
      );
    }
    return tasks.toSorted((a, b) => this.compareTasks(a, b, this.sortBy()));
  });

  /** The counts the header and the Focus next button read. */
  readonly openCount = computed(
    () => this.taskService.tasks().filter((task) => task.status !== 'done').length,
  );
  readonly overdueCount = computed(() => {
    const today = localDayKey(new Date());
    return this.taskService
      .tasks()
      .filter(
        (task) =>
          task.status !== 'done' &&
          task.deadline !== null &&
          task.deadline !== '' &&
          task.deadline < today,
      ).length;
  });

  /** The next open task today's focus order allows the clock to start on. */
  readonly nextFocusTask = computed(
    () =>
      this.taskService
        .tasks()
        .filter((task) => task.status !== 'done')
        .find((task) => this.focusLauncher.canStart(task)) ?? null,
  );

  /** Start the first open task today's focus quadrant allows, without hunting. */
  async focusNext(): Promise<void> {
    const next = this.nextFocusTask();
    if (next) await this.focusLauncher.start(next);
  }

  // ── Date sections ──────────────────────────────────────────────────────────
  /** The tasks, filed by their own date — today first, then back through time. */
  readonly taskGroups = computed<TaskDateGroup[]>(() => groupTasksByDate(this.filteredTasks()));

  /** Sections the user has open. Today starts open; the rest are one click away. */
  readonly openGroups = signal<string[]>([]);
  private groupsInitialised = false;

  readonly allExpanded = computed(() => {
    const keys = this.taskGroups().map((group) => group.key);
    return keys.length > 0 && keys.every((key) => this.openGroups().includes(key));
  });

  isGroupOpen(key: string): boolean {
    return this.openGroups().includes(key);
  }

  /** Sections open independently, so yesterday can be read next to today. */
  toggleGroup(key: string): void {
    const open = this.openGroups();
    this.openGroups.set(open.includes(key) ? open.filter((k) => k !== key) : [...open, key]);
  }

  toggleAllGroups(): void {
    this.openGroups.set(this.allExpanded() ? [] : this.taskGroups().map((group) => group.key));
  }

  /**
   * Opens the sections the given tasks belong to, keeping the rest as they were.
   * Anything just added or imported should be visible, wherever its date puts it.
   */
  private openSectionsFor(tasks: readonly Task[]): void {
    if (!tasks.length) return;
    // Revealing a task settles which sections are open, so the "first paint
    // opens one section" branch below cannot overwrite it afterwards — the
    // imported tasks write into the list before this runs.
    this.groupsInitialised = true;
    const keys = new Set(this.openGroups());
    for (const task of tasks) keys.add(sectionKeyFor(task));
    this.openGroups.set([...keys]);
  }

  /** What to open for the user: today when it has tasks, otherwise the newest. */
  private defaultOpenKey(groups: TaskDateGroup[]): string {
    return (groups.find((group) => group.key === 'today') ?? groups[0]).key;
  }

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.taskService.loadTasks();
    // The Tasks page is a deep link like any other, so it opens the day the same
    // way the boards do: expired work closed, quadrants re-asked, today's
    // recurring instances in place.
    await this.taskService.runDailyUpkeep();
    await this.answerDeepLink();
  }

  /**
   * Answers a `/tasks` link that names a task or an add form.
   *
   * Nothing in the app navigates like this any more — every Edit control opens
   * the shell's panel in place — but a link is an address, and one that was
   * bookmarked, shared or handed over from an older version still means what it
   * said: `?edit=<id>` opens that task, `?add=1` (with an optional `date`,
   * `quadrant` and `today`) opens the form already filled in.
   *
   * Both are one-shot instructions rather than page state, so they are cleared
   * out of the URL before the user can reload or bookmark a panel that has
   * since been closed. Only the parameters are rewritten; the page itself does
   * not move.
   */
  private async answerDeepLink(): Promise<void> {
    const link = parseTaskDeepLink((name) => this.route.snapshot.queryParamMap.get(name));

    if (link.editId) {
      // A link whose task is gone (deleted between the click and the load)
      // simply leaves the page as it is; the parameter is still cleared below.
      const task = this.taskService.tasks().find((candidate) => candidate.id === link.editId);
      if (task) this.openEditPanel(task);
    } else if (link.add) {
      this.openAddPanel({
        deadline: link.deadline,
        quadrant: link.quadrant,
        addToToday: link.addToToday,
      });
    }

    if (!link.present) return;
    const cleared: Record<string, null> = {};
    for (const name of TASK_LINK_PARAMS) cleared[name] = null;
    await this.router.navigate([], {
      relativeTo: this.route,
      queryParams: cleared,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /**
   * Opens the Add Task form, optionally already decided.
   *
   * Defaults come from the panel — today's date, P3, no quadrant — and a caller
   * only overrides the one thing its button promised: the "+" in a date section
   * sets the day, the Matrix's per-quadrant "+" sets the quadrant, and the Today
   * page's button also asks for the new task to land on today's list.
   *
   * The form is the shell's panel, so asking for it never moves this page: the
   * board, the search and the open sections are still there behind it.
   */
  openAddPanel(prefill: TaskAddPrefill = {}): void {
    this.taskEditor.openAdd(prefill);
  }

  /** The day a section's "+" writes onto a new task, or '' when it has none. */
  addDateFor(groupKey: string): string {
    return groupAddDate(groupKey);
  }

  /** A task added from a date section's header belongs to that day. */
  addTaskInGroup(deadline: string): void {
    this.openAddPanel({ deadline });
  }

  /**
   * The import writes into the task list itself, so the ids that were there
   * before the panel opened are how the page tells what the file brought in.
   */
  openImportPanel(): void {
    this.idsBeforeImport = new Set(this.taskService.tasks().map((task) => task.id));
    this.importOpen.set(true);
  }

  /** Opens the app's one task form on `task`, without leaving this page. */
  openEditPanel(task: Task): void {
    this.taskEditor.openEdit(task);
  }

  /**
   * Starts the task from this page: the shared launcher selects it, starts the
   * focus clock and opens the dashboard, where the task is waiting under the
   * clock. It follows the active quadrant, so only Do First — or whichever
   * quadrant is next once that one is finished — offers the control.
   */
  startFocus(task: Task): void {
    void this.focusLauncher.start(task);
  }

  closeImportPanel(): void {
    this.importOpen.set(false);
  }

  /** Called after the importer wrote tasks, so the board reflects the database. */
  async onTasksImported(result: ImportCommitResult): Promise<void> {
    if (result.created <= 0) return;
    await this.taskService.loadTasks();
    // A task with a deadline in another month lives in that month's section, and
    // a card that lands in a folded section reads as a task the import lost.
    this.openSectionsFor(
      this.taskService.tasks().filter((task) => !this.idsBeforeImport.has(task.id)),
    );
  }

  /**
   * Dropping a card in another column *is* the status change. Dropping inside
   * its own column changes nothing: the list is sorted, not hand-ordered.
   */
  async onMoved(move: BoardMove): Promise<void> {
    if (move.task.status === move.status) return;
    await this.taskService.setStatus(move.task, move.status);
  }

  /**
   * The right-click menu's quadrant choice. The Matrix reads a task's own
   * `quadrant`, so writing it here puts the card in that column there too; the
   * menu is only offered on today's and future sections, where the move is
   * planning rather than rewriting a day that has already gone.
   */
  async onQuadrantRequested(change: BoardQuadrantChange): Promise<void> {
    if (change.task.quadrant === change.quadrant) return;
    await this.taskService.setQuadrant(change.task.id, change.quadrant);
  }

  async toggleToday(task: Task): Promise<void> {
    if (isPinnedToToday(task)) {
      await this.taskService.removeFromToday(task.id);
    } else {
      await this.taskService.addToToday(task.id);
    }
  }

  async deleteTask(id: string): Promise<void> {
    await this.taskService.deleteTask(id);
  }

  clearSearch(): void {
    this.searchModel.set(createSearchFormDefaults());
  }

  onSortChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as SortKey;
    if (value === 'updated' || value === 'priority' || value === 'deadline' || value === 'newest') {
      this.sortBy.set(value);
    }
  }

  private compareTasks(a: Task, b: Task, sortBy: SortKey): number {
    if (sortBy === 'updated') {
      // Newest activity first; ties keep the more important task on top.
      return taskActivityIso(b).localeCompare(taskActivityIso(a)) || a.priority - b.priority;
    }
    if (sortBy === 'priority') {
      return a.priority - b.priority || taskActivityIso(b).localeCompare(taskActivityIso(a));
    }
    if (sortBy === 'deadline') {
      const aDeadline = a.deadline ?? '9999-12-31';
      const bDeadline = b.deadline ?? '9999-12-31';
      return aDeadline.localeCompare(bDeadline) || a.priority - b.priority;
    }
    return b.createdAt.localeCompare(a.createdAt);
  }
}
