import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { IconComponent, IconName } from '../icon/icon.component';
import { CommandPaletteService } from '../../../core/services/command-palette.service';
import { TaskService } from '../../../core/services/task.service';
import { TimerService } from '../../../core/services/timer.service';
import { UiService } from '../../../core/services/ui.service';
import { QuietService } from '../../../core/services/quiet.service';
import { TaskEditorService } from '../../../core/services/task-editor.service';
import { FocusLauncherService } from '../../../core/services/focus-launcher.service';
import { SpeechService } from '../../../core/services/speech.service';

interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  group: 'Do' | 'Go to' | 'Tasks';
  icon: IconName;
  shortcut?: string;
  keywords: string;
  run: () => void | Promise<void>;
}

const PAGES: ReadonlyArray<{ path: string; label: string; hint: string; icon: IconName }> = [
  { path: '', label: 'Dashboard', hint: 'Timer, today’s goal and live sessions', icon: 'target' },
  { path: 'today', label: 'Today', hint: 'The day’s board, one list', icon: 'sun' },
  {
    path: 'matrix',
    label: 'Eisenhower Matrix',
    hint: 'Sort work by urgency and importance',
    icon: 'tasks',
  },
  { path: 'calendar', label: 'Calendar', hint: 'The day mapped onto focus blocks', icon: 'clock' },
  { path: 'tasks', label: 'Tasks', hint: 'All tasks, grouped by date', icon: 'tasks' },
  {
    path: 'goals',
    label: 'Goals',
    hint: 'Extract focus goals from tasks, notes and logs',
    icon: 'target',
  },
  {
    path: 'breakdown',
    label: 'Breakdown',
    hint: 'Schedule goal action blocks and validate timelines',
    icon: 'tasks',
  },
  {
    path: 'progress',
    label: 'Progress',
    hint: 'Velocity, projections, check-ins and adaptive rescheduling',
    icon: 'chart',
  },
  {
    path: 'voice',
    label: 'Voice & language',
    hint: 'Offline dictation, vocabulary, commands and local translation',
    icon: 'mic',
  },
  { path: 'analytics', label: 'Analytics', hint: 'What the numbers say', icon: 'chart' },
  { path: 'time', label: 'Time by Task', hint: 'Where your focus went', icon: 'clock' },
  {
    path: 'reminders',
    label: 'Reminders',
    hint: 'Promises that stand until answered',
    icon: 'sparkles',
  },
  { path: 'habits', label: 'Habits', hint: 'Streaks, consistency and check-ins', icon: 'flame' },
  { path: 'journal', label: 'Journal', hint: 'Reflect on the day', icon: 'edit' },
  {
    path: 'settings',
    label: 'Settings',
    hint: 'Timer, notifications, wellbeing',
    icon: 'settings',
  },
  { path: 'about', label: 'About', hint: 'The developer, the app and updates', icon: 'help' },
];

/**
 * Quick jump, on every page.
 *
 * Ctrl/Cmd+K (or the sidebar's row) opens one searchable list of the app's
 * destinations and its most useful actions, including today's open tasks. It is
 * the same idea as the dashboard palette, lifted out of that page so a user who
 * is deep in Habits does not have to remember which number opens Settings.
 */
@Component({
  selector: 'app-command-palette',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './command-palette.component.html',
  styleUrl: './command-palette.component.css',
})
export class CommandPaletteComponent {
  readonly palette = inject(CommandPaletteService);
  private readonly router = inject(Router);
  private readonly tasks = inject(TaskService);
  private readonly taskEditor = inject(TaskEditorService);
  private readonly focusLauncher = inject(FocusLauncherService);
  private readonly timer = inject(TimerService);
  private readonly ui = inject(UiService);
  private readonly quiet = inject(QuietService);
  private readonly speech = inject(SpeechService);

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  readonly query = signal('');
  readonly index = signal(0);

  /** All commands, in the order the empty search shows them. */
  private readonly commands = computed<PaletteCommand[]>(() => {
    const pages = PAGES.map<PaletteCommand>((page) => ({
      id: `page-${page.path || 'dashboard'}`,
      label: `Open ${page.label}`,
      hint: page.hint,
      group: 'Go to',
      icon: page.icon,
      keywords: `${page.label} ${page.path} navigate go`,
      run: () => {
        void this.router.navigate(['/' + page.path]);
      },
    }));

    const actions: PaletteCommand[] = [
      {
        id: 'action-voice-dictation',
        label: this.speech.listening() ? 'Stop offline dictation' : 'Start offline dictation',
        hint: 'Local speech-to-text — no cloud, no telemetry',
        group: 'Do',
        icon: 'mic',
        shortcut: 'Ctrl Shift V',
        keywords: 'voice dictation speech listen microphone offline transcribe',
        run: () => {
          this.palette.hide();
          void this.speech.toggle('global-voice');
        },
      },
      {
        id: 'action-add-task',
        label: 'Add a task for today',
        hint: 'Type it, or dictate it offline',
        group: 'Do',
        icon: 'plus',
        shortcut: 'Ctrl N',
        keywords: 'new task create quick add today',
        run: () => this.ui.requestQuickAdd(),
      },
      {
        id: 'action-timer',
        label: this.timer.isRunning() ? 'Pause the focus timer' : 'Start a focus session',
        hint: this.timer.isRunning()
          ? 'Hold the clock where it is'
          : 'Begin a block on the dashboard',
        group: 'Do',
        icon: this.timer.isRunning() ? 'pause' : 'play',
        shortcut: 'Space',
        keywords: 'timer focus start pause clock pomodoro',
        run: () => {
          if (this.timer.isRunning()) {
            this.timer.pause();
            return;
          }
          void this.router.navigate(['/']).then(() => this.timer.start());
        },
      },
      {
        id: 'action-focus-mode',
        label: this.ui.focusMode() ? 'Leave focus mode' : 'Enter focus mode',
        hint: 'Hide the furniture, keep the work',
        group: 'Do',
        icon: 'fullscreen',
        shortcut: 'Ctrl ⇧ F',
        keywords: 'focus mode distraction hide',
        run: () => this.ui.toggleFocusMode(),
      },
      {
        id: 'action-quiet',
        label: 'Pause, mute or focus',
        hint: 'One panel for quiet controls',
        group: 'Do',
        icon: 'moon',
        shortcut: 'Ctrl ⇧ Q',
        keywords: 'quiet pause mute notifications',
        run: () => this.quiet.togglePanel(),
      },
    ];

    const openTasks = this.tasks
      .tasks()
      .filter((task) => task.status !== 'done')
      .slice(0, 8)
      .map<PaletteCommand>((task) => {
        const startable = this.focusLauncher.canStart(task);
        return {
          id: `task-${task.id}`,
          label: task.title,
          hint: startable ? 'Start a focus session on this task' : 'Open this task in the editor',
          group: 'Tasks',
          icon: startable ? 'play' : 'edit',
          keywords: `task ${task.title} ${task.description}`,
          run: () => {
            if (startable) void this.focusLauncher.start(task);
            else this.taskEditor.openEdit(task);
          },
        };
      });

    return [...actions, ...pages, ...openTasks];
  });

  /** The commands the query keeps, in group order. */
  readonly filtered = computed(() => {
    const query = this.query().trim().toLowerCase();
    if (!query) return this.commands();
    const terms = query.split(/\s+/);
    return this.commands().filter((command) => {
      const haystack = `${command.label} ${command.hint} ${command.keywords}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  });

  /** The same list, numbered and grouped for the template. */
  readonly groups = computed(() => {
    const order: PaletteCommand['group'][] = ['Do', 'Tasks', 'Go to'];
    let flatIndex = 0;
    return order
      .map((name) => {
        const items = this.filtered()
          .filter((command) => command.group === name)
          .map((command) => ({ command, index: flatIndex++ }));
        return { name, items };
      })
      .filter((group) => group.items.length > 0);
  });

  /** The id of the row the keyboard is on, for `aria-activedescendant`. */
  readonly activeId = computed(() => {
    const command = this.filtered()[this.index()];
    return command ? `quick-jump-${command.id}` : null;
  });

  constructor() {
    effect(() => {
      if (!this.palette.open()) return;
      this.query.set('');
      this.index.set(0);
      queueMicrotask(() => this.searchInput()?.nativeElement.focus());
    });
  }

  onInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.index.set(0);
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.filtered().length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (count > 0) this.index.update((value) => (value + 1) % count);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (count > 0) this.index.update((value) => (value - 1 + count) % count);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const command = this.filtered()[this.index()];
      if (command) this.run(command);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  run(command: PaletteCommand): void {
    this.close();
    void command.run();
  }

  close(): void {
    this.palette.hide();
  }
}
