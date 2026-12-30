import { Injectable, inject, signal, computed } from '@angular/core';
import { DbService } from './db.service';
import { SettingsService } from './settings.service';
import {
  Task,
  TaskQuadrant,
  TaskStatus,
  RecurrenceConfig,
  normalizeTaskTitle,
} from '../models/task.model';
import { QUADRANT_CONFIG, STATUS_CYCLE } from '../constants/theme.constants';
import { isPinnedToToday, localDayKey, taskDayKey, writtenDayKey } from '../utils/task-day.util';

/** Marks a generated occurrence so it is never mistaken for a series template. */
const RECURRING_TAG = 'recurring';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly db = inject(DbService);
  private readonly settings = inject(SettingsService);

  readonly tasks = signal<Task[]>([]);
  private static readonly QUADRANT_PRIORITY: Record<string, number> = Object.fromEntries(
    Object.entries(QUADRANT_CONFIG).map(([key, cfg]) => [key, cfg.sortOrder]),
  );

  /**
   * Whether a task belongs on today's list — the one rule every "today" surface
   * reads.
   *
   * A task's own date decides where it lives: its deadline when it has one, the
   * day it was written when it has not. In practice:
   *
   * - A deadline **in the future** takes the task off today. This is the rule an
   *   import needs: a sheet dated for tomorrow is tomorrow's work, and putting
   *   every row on today because the file happened to be opened today throws away
   *   the date the user typed. The task is not lost — the Tasks page files it
   *   under its own day, and that section is opened for it.
   * - A task dated **today** (deadline today, or no deadline and written today)
   *   is on today. A past-due task written today is also here, where the slip is
   *   visible.
   * - **Carry forward** (the setting, on by default): To Do and In Progress
   *   tasks whose own day has passed appear on today's list too, and stay there
   *   until they are finished. This is a *view*: the task's own date, status and
   *   history are never rewritten. A carried task finished today stays in
   *   today's Done column until the day ends; with the setting off, earlier
   *   days' work stays only under its own date in Tasks history.
   * - **Add to Today** (`todayOrder`) always wins, because it is the user saying
   *   so by hand — but only for the day it was said on. See
   *   {@link isPinnedToToday}: a star from yesterday is not today's.
   */
  static isOnToday(task: Task, today: string, carryForward: boolean): boolean {
    if (isPinnedToToday(task, today)) return true;
    if (TaskService.datedToday(task, today)) return true;
    return carryForward && TaskService.carriedForward(task, today);
  }

  /**
   * Unfinished work from an earlier day, carried onto today's list when the
   * user has asked for that. Nothing is moved or re-dated: the task remains on
   * its own day, in its own status, and simply also appears on today.
   *
   * A carried task completed today stays on today's board (Done column) until
   * the day is over, so dropping it into Done does not make the card vanish.
   * One completed on an earlier day is not carried.
   */
  private static carriedForward(task: Task, today: string): boolean {
    const ownDay = taskDayKey(task);
    if (!ownDay || ownDay >= today) return false;
    if (task.status !== 'done') return true;
    if (!task.completedAt) return false;
    const completed = new Date(task.completedAt);
    return !Number.isNaN(completed.getTime()) && localDayKey(completed) === today;
  }

  /**
   * Whether the task's *own* date puts it on today, before "Add to Today" is
   * read.
   *
   * The two questions are asked separately because they answer differently when
   * the same work exists twice — see {@link withoutRepeats}.
   */
  private static datedToday(task: Task, today: string): boolean {
    const deadline = task.deadline?.slice(0, 10) ?? '';
    if (deadline !== '' && deadline > today) return false;
    return deadline === today || writtenDayKey(task) === today;
  }

  /**
   * One card per piece of work.
   *
   * The same task arriving twice is normal here, not an accident: a sheet
   * carrying yesterday's work again today is imported as a second row (the
   * importer labels it Duplicate and writes it anyway), and a task that was
   * added to Today once keeps the star that says so. Both rows are then on the
   * day's list — one dated yesterday, one dated today — and the board showed the
   * same title twice, as two cards the user has to read to tell apart.
   *
   * The copy whose *own date* is today wins, because that is the one the user
   * just wrote down and the one whose status is current; an older copy that is
   * only on the list because it was starred stays where it is (the Tasks page
   * files it under its own day), it simply does not get a second card here.
   * Titles are compared the way the importer compares them, so trailing spaces
   * and capitalisation do not smuggle a duplicate through.
   */
  private static withoutRepeats(tasks: Task[], today: string): Task[] {
    // A stable sort, so equally-dated copies keep the day's own order and the
    // first of them is the one kept.
    const byDate = tasks.toSorted(
      (a, b) => Number(TaskService.datedToday(b, today)) - Number(TaskService.datedToday(a, today)),
    );

    const seen = new Set<string>();
    const kept: Task[] = [];
    for (const task of byDate) {
      const key = normalizeTaskTitle(task.title).toLowerCase();
      // A missing title cannot be a duplicate of anything.
      if (!key) {
        kept.push(task);
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(task);
    }
    return kept;
  }

  /**
   * Every task on the day's list, one card per piece of work.
   *
   * The single door every "today" surface comes through — the dashboard's
   * counter, the timer's task picker, the Today board and the matrix rails — so
   * none of them can disagree about what today holds.
   */
  private todaysTasks(today: string): Task[] {
    const carryForward = this.settings.settings().carryForwardTasks;
    return TaskService.withoutRepeats(
      this.tasks().filter((task) => TaskService.isOnToday(task, today, carryForward)),
      today,
    );
  }

  readonly todayTasks = computed(() => {
    const today = localDayKey();
    return this.todayOrdered(this.todaysTasks(today).filter((t) => t.status !== 'done'));
  });

  /**
   * The Today board lists today's tasks in *every* status — Done included, so a
   * card dragged into the Done column stays there (and can be dragged back out)
   * instead of disappearing. `todayTasks()` keeps its "open work only" meaning
   * for the dashboard and the timer.
   */
  readonly todayBoardTasks = computed(() => {
    const today = localDayKey();
    return this.todayOrdered(this.todaysTasks(today));
  });

  /**
   * The quadrant the day's focus belongs to.
   *
   * The Eisenhower order is the rule: finish **Do First** before touching
   * **Schedule**, then **Delegate**, then **Eliminate**. This is the first
   * quadrant in that order that still has open work on today's list, and every
   * task surface reads it — the dashboard's task picker and the start-focus
   * button on the Today, Tasks, Matrix and Calendar cards — so the button is on
   * the same tasks everywhere, and moves to the next quadrant by itself once the
   * current one is finished.
   *
   * `todayTasks()` excludes Done, so a quadrant drops out the moment its last
   * task is completed. Unassigned work is not part of the ladder and gets no
   * start control.
   */
  readonly focusQuadrant = computed<TaskQuadrant | null>(() => {
    const open = this.todayTasks();
    for (const quadrant of Object.keys(QUADRANT_CONFIG) as TaskQuadrant[]) {
      if (open.some((task) => task.quadrant === quadrant)) return quadrant;
    }
    return null;
  });

  /** Daily sequence: quadrant priority first, then the order the user dragged. */
  private todayOrdered(tasks: Task[]): Task[] {
    return tasks.toSorted((a, b) => {
      const qa = TaskService.QUADRANT_PRIORITY[a.quadrant ?? ''] ?? 99;
      const qb = TaskService.QUADRANT_PRIORITY[b.quadrant ?? ''] ?? 99;
      if (qa !== qb) return qa - qb;
      return (a.todayOrder ?? 999) - (b.todayOrder ?? 999);
    });
  }

  async loadTasks(): Promise<void> {
    const all = await this.db.getTasks();
    this.tasks.set(all);
  }

  async createTask(data: Partial<Task> & { title: string }): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      id: crypto.randomUUID(),
      title: normalizeTaskTitle(data.title),
      description: data.description ?? '',
      priority: data.priority ?? 3,
      status: data.status ?? 'todo',
      quadrant: data.quadrant ?? null,
      deadline: data.deadline ?? null,
      tags: data.tags ?? [],
      recurrence: data.recurrence ?? null,
      todayOrder: data.todayOrder ?? null,
      // A star created without a day cannot mean today, so it is stamped with
      // the day it is written on.
      todayOrderDate: data.todayOrder != null ? (data.todayOrderDate ?? localDayKey()) : null,
      createdAt: now,
      completedAt: null,
      updatedAt: now,
    };
    await this.db.createTask(task);
    this.tasks.update((list) => [task, ...list]);
    return task;
  }

  /** Every user-visible change stamps the task, which drives the Tasks list order. */
  async updateTask(task: Task): Promise<void> {
    const previous = this.tasks().find((candidate) => candidate.id === task.id);
    const normalized: Task = {
      ...task,
      title: normalizeTaskTitle(task.title),
      updatedAt: new Date().toISOString(),
    };
    await this.db.updateTask(normalized);
    this.tasks.update((list) => list.map((t) => (t.id === normalized.id ? normalized : t)));
    if (previous) await this.syncRecurrenceSeries(previous, normalized);
  }

  /**
   * Keeps a series' repeat rule attached to every visible occurrence.
   *
   * An occurrence used to be copied with `recurrence: null`, so opening today's
   * copy showed "No repeat" while yesterday's hidden template kept producing a
   * new card every morning. The rule now lives on the occurrence too. Editing
   * it on either the template or an occurrence updates the rest of the series,
   * which is the behaviour a user expects from one recurring task.
   */
  private async syncRecurrenceSeries(previous: Task, normalized: Task): Promise<void> {
    if (JSON.stringify(previous.recurrence) === JSON.stringify(normalized.recurrence)) return;

    const seriesKey = TaskService.titleKey(previous.title);
    const occurrence = previous.tags.includes(RECURRING_TAG);
    const targets = new Map<string, Task>();
    const siblings = this.tasks().filter(
      (task) => task.id !== normalized.id && TaskService.titleKey(task.title) === seriesKey,
    );

    if (occurrence) {
      // The template carries the rule, so an edit on a generated card must reach
      // it as well as the other cards in the same series.
      for (const task of siblings) {
        if (!task.tags.includes(RECURRING_TAG) && task.recurrence !== null) {
          targets.set(task.id, { ...task, recurrence: normalized.recurrence });
        }
      }
      for (const task of siblings) {
        if (task.tags.includes(RECURRING_TAG)) {
          targets.set(task.id, { ...task, recurrence: normalized.recurrence });
        }
      }
    } else {
      // The template changed: every occurrence should show the new rule (or
      // stop looking recurring when the user chooses No repeat).
      for (const task of siblings) {
        if (task.tags.includes(RECURRING_TAG)) {
          targets.set(task.id, { ...task, recurrence: normalized.recurrence });
        }
      }
    }

    if (!targets.size) return;
    const updates = Array.from(targets.values());
    for (const task of updates) await this.db.updateTask(task);
    this.tasks.update((list) =>
      list.map((task) => {
        const update = targets.get(task.id);
        return update ?? task;
      }),
    );
  }

  async deleteTask(id: string): Promise<void> {
    await this.db.deleteTask(id);
    this.tasks.update((list) => list.filter((t) => t.id !== id));
  }

  async toggleStatus(task: Task): Promise<void> {
    const nextIdx = (STATUS_CYCLE.indexOf(task.status) + 1) % STATUS_CYCLE.length;
    await this.setStatus(task, STATUS_CYCLE[nextIdx]);
  }

  /**
   * Move a task straight to a status — what the board's drag & drop (and its
   * 1/2/3 keyboard shortcuts) writes. Unlike {@link toggleStatus} it does not
   * care where the task was, so a card can be dropped in any column.
   */
  async setStatus(task: Task, status: TaskStatus): Promise<void> {
    if (task.status === status) return;
    await this.updateTask({
      ...task,
      status,
      completedAt: status === 'done' ? new Date().toISOString() : null,
    });
  }

  async setQuadrant(taskId: string, quadrant: TaskQuadrant | null): Promise<void> {
    const task = this.tasks().find((t) => t.id === taskId);
    if (!task) return;
    await this.updateTask({ ...task, quadrant });
  }

  async addToToday(taskId: string): Promise<void> {
    const task = this.tasks().find((t) => t.id === taskId);
    if (!task) return;
    const today = localDayKey();
    // A star left from an earlier day does not count as "already there": this
    // click is today's instruction, and it replaces yesterday's position.
    if (isPinnedToToday(task, today)) return;
    const maxOrder = Math.max(0, ...this.todayTasks().map((t) => t.todayOrder ?? 0));
    await this.updateTask({ ...task, todayOrder: maxOrder + 1, todayOrderDate: today });
  }

  async removeFromToday(taskId: string): Promise<void> {
    const task = this.tasks().find((t) => t.id === taskId);
    if (!task) return;
    await this.updateTask({ ...task, todayOrder: null, todayOrderDate: null });
  }

  async reorderToday(reorderedIds: string[]): Promise<void> {
    const today = localDayKey();
    const updates = reorderedIds
      .map((id, idx) => {
        const task = this.tasks().find((t) => t.id === id);
        return task ? { ...task, todayOrder: idx + 1, todayOrderDate: today } : null;
      })
      .filter(Boolean) as Task[];

    for (const task of updates) {
      await this.db.updateTask(task);
    }
    this.tasks.update((list) =>
      list.map((t) => {
        const upd = updates.find((u) => u.id === t.id);
        return upd ?? t;
      }),
    );
  }

  async searchTasks(query: string): Promise<Task[]> {
    if (!query.trim()) return this.tasks();
    return this.db.searchTasks(query);
  }

  getTasksByQuadrant(quadrant: TaskQuadrant): Task[] {
    const today = localDayKey();
    return this.todaysTasks(today).filter((t) => t.quadrant === quadrant && t.status !== 'done');
  }

  getUnassignedTasks(): Task[] {
    const today = localDayKey();
    return this.todaysTasks(today).filter((t) => t.quadrant === null && t.status !== 'done');
  }

  // ==================== DAILY HOUSEKEEPING ====================

  /**
   * The day's housekeeping, in the order the day asks for it.
   *
   * Every page that can be opened first thing in the morning runs this instead
   * of picking its own subset. It does only two things: forgets yesterday's
   * "Add to Today" stars and writes today's recurring instances.
   *
   * It deliberately does not rewrite earlier days. A task keeps its own date and
   * its status (To Do, In Progress or Done) exactly as the user left it, so the
   * Tasks page's date sections remain an honest history. Carry-forward decides
   * whether unfinished work also appears on today's list — see
   * {@link isOnToday} — never whether its history is edited.
   */
  async runDailyUpkeep(): Promise<void> {
    // A star belongs to the day it was set on, so yesterday's go first: they are
    // no longer today's work, and nothing below should read them as if they were.
    await this.expireTodayPins();
    await this.repairOccurrenceRecurrence();
    await this.generateRecurringInstances();
  }

  /**
   * Repairs cards written by older builds, where an occurrence was stored with
   * no recurrence. Without this, an existing daily task would keep generating
   * while itself showing "No repeat" until the user happened to edit it.
   */
  private async repairOccurrenceRecurrence(): Promise<void> {
    const templates = new Map<string, RecurrenceConfig>();
    for (const task of this.tasks()) {
      if (task.recurrence === null || task.tags.includes(RECURRING_TAG)) continue;
      const key = TaskService.titleKey(task.title);
      if (!templates.has(key)) templates.set(key, task.recurrence);
    }

    const repaired: Task[] = [];
    for (const task of this.tasks()) {
      if (!task.tags.includes(RECURRING_TAG) || task.recurrence !== null) continue;
      const rule = templates.get(TaskService.titleKey(task.title));
      if (rule) repaired.push({ ...task, recurrence: rule });
    }
    if (!repaired.length) return;

    for (const task of repaired) await this.db.updateTask(task);
    const byId = new Map(repaired.map((task) => [task.id, task]));
    this.tasks.update((list) => list.map((task) => byId.get(task.id) ?? task));
  }

  /**
   * Clears "Add to Today" stars that belonged to an earlier day.
   *
   * The star is a one-day instruction (see `isPinnedToToday`), so a row carrying
   * one from an earlier day — or, from an older build, one with no day at all —
   * is a claim the app no longer honours. The write is quiet and bulk-written by
   * the database, because this is housekeeping applied to a whole backlog at
   * once, not the user touching each task.
   *
   * Returns how many stars were cleared, which is what the tests read.
   */
  async expireTodayPins(): Promise<number> {
    const today = localDayKey();
    const stale = this.tasks().filter(
      (task) => task.todayOrder !== null && !isPinnedToToday(task, today),
    );
    if (!stale.length) return 0;

    await this.db.clearStaleTodayPins(today);
    this.tasks.update((list) =>
      list.map((task) =>
        task.todayOrder !== null && !isPinnedToToday(task, today)
          ? { ...task, todayOrder: null, todayOrderDate: null }
          : task,
      ),
    );
    return stale.length;
  }

  // ==================== RECURRING TASKS ====================

  /**
   * Generates today's instance for every recurring task that is due today.
   *
   * A recurring task is a template: its own row is the first occurrence (and
   * stays on its own day), and each later due day gets a fresh instance dated
   * that day. Only today is generated — missed days are not backfilled.
   *
   * The series belongs to the recurrence rule, not to one occurrence's status:
   * ticking off Monday's card (or closing it by any route) must not stop
   * Tuesday's instance. Editing the task to "No repeat" or deleting it is what
   * ends the series. A task dated in the future does not start generating
   * before its own day, and a day that already holds a task with the same title
   * (including the template when it is dated today) gets no duplicate.
   */
  async generateRecurringInstances(): Promise<void> {
    const today = new Date();
    const todayStr = localDayKey(today);
    const templates = this.tasks().filter(
      (t): t is Task & { recurrence: RecurrenceConfig } =>
        t.recurrence !== null && !t.tags.includes(RECURRING_TAG),
    );

    for (const template of templates) {
      const startDay = taskDayKey(template);
      if (!startDay || !this.shouldGenerateOn(template.recurrence, today, startDay)) continue;
      if (template.recurrence.endDate && template.recurrence.endDate < todayStr) continue;

      // The template's own row counts when it is dated today, and a copy
      // generated earlier today counts too — check the tasks as they are now.
      const titleKey = TaskService.titleKey(template.title);
      const instanceExists = this.tasks().some(
        (t) => TaskService.titleKey(t.title) === titleKey && taskDayKey(t) === todayStr,
      );
      if (instanceExists) continue;

      await this.createTask({
        title: template.title,
        description: template.description,
        priority: template.priority,
        status: 'todo',
        quadrant: template.quadrant,
        deadline: todayStr,
        tags: Array.from(new Set([...template.tags, RECURRING_TAG])),
        // The rule travels with the occurrence. The RECURRING_TAG above keeps
        // this copy from also acting as a template, while the copied rule makes
        // the repeat visible and editable from the card the user actually sees.
        recurrence: TaskService.cloneRecurrence(template.recurrence),
        todayOrder: null,
      });
    }
  }

  private static cloneRecurrence(config: RecurrenceConfig): RecurrenceConfig {
    return {
      frequency: config.frequency,
      interval: config.interval,
      ...(config.days ? { days: [...config.days] } : {}),
      ...(config.endDate ? { endDate: config.endDate } : {}),
    };
  }

  private static titleKey(title: string): string {
    return normalizeTaskTitle(title).toLowerCase();
  }

  /**
   * Whether a recurrence rule falls on today, counted from the day the series
   * started (`startDay` — the task's own date when it was written).
   *
   * Daily repeats every `interval` days; weekly on `days` (or on the start
   * day's weekday when none are chosen); monthly on `days` as days of the month
   * (or on the start day's day of the month when none are chosen). `interval`
   * multiplies the period.
   */
  private shouldGenerateOn(config: RecurrenceConfig, today: Date, startDay: string): boolean {
    const start = TaskService.parseDayKey(startDay);
    if (!start) return false;

    const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
    const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const dayDiff = Math.round((todayUtc - startUtc) / 86_400_000);
    if (dayDiff < 0) return false;

    const interval = Math.max(1, Math.floor(config.interval || 1));
    const dayOfWeek = today.getDay();
    const dayOfMonth = today.getDate();

    switch (config.frequency) {
      case 'daily':
        return dayDiff % interval === 0;
      case 'weekly': {
        if (Math.floor(dayDiff / 7) % interval !== 0) return false;
        if (config.days && config.days.length > 0) {
          return config.days.includes(dayOfWeek);
        }
        return dayOfWeek === start.getDay();
      }
      case 'monthly': {
        const months =
          (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth());
        if (months < 0 || months % interval !== 0) return false;
        if (config.days && config.days.length > 0) {
          return config.days.includes(dayOfMonth);
        }
        return dayOfMonth === start.getDate();
      }
      default:
        return false;
    }
  }

  /** Reads a `YYYY-MM-DD` key as a local calendar day, or `null` if it is not one. */
  private static parseDayKey(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const date = new Date(year, month, day);
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
      return null;
    }
    return date;
  }
}
