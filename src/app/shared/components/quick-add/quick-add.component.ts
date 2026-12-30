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
import { TaskService } from '../../../core/services/task.service';
import { NotificationService } from '../../../core/services/notification.service';
import { SpeechService } from '../../../core/services/speech.service';
import { UiService } from '../../../core/services/ui.service';
import { insertDictationIntoField } from '../../../core/utils/dictation.util';
import {
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  TaskQuadrant,
} from '../../../core/models/task.model';
import { createTaskFormDefaults } from '../../models/form.models';
import { TooltipDirective } from '../../directives/tooltip.directive';
import { MicButtonComponent } from '../mic-button/mic-button.component';

/**
 * The floating "add a task for today" button, on every page.
 *
 * One button, one way to add a task: type a title. Everything else — deadline
 * (today), priority, quadrant, repeat — is filled in with defaults and stated
 * plainly in the dialog, so nobody has to guess what gets saved.
 */
@Component({
  selector: 'app-quick-add',
  imports: [TooltipDirective, MicButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:keydown)': 'onKeydown($event)' },
  templateUrl: './quick-add.component.html',
  styleUrl: './quick-add.component.css',
})
export class QuickAddComponent {
  private readonly tasks = inject(TaskService);
  private readonly notifications = inject(NotificationService);
  readonly ui = inject(UiService);
  readonly speech = inject(SpeechService);

  readonly titleMax = TASK_TITLE_MAX_LENGTH;
  readonly descriptionMax = TASK_DESCRIPTION_MAX_LENGTH;

  readonly open = signal(false);
  readonly advancedOpen = signal(false);

  // The task being added — the two fields the user can correct before saving.
  readonly title = signal('');
  readonly description = signal('');
  readonly priority = signal('3');
  readonly deadline = signal(createTaskFormDefaults().deadline);
  readonly quadrant = signal('');

  /** The button promises today's list — unless the user moved the deadline. */
  readonly addLabel = computed(() =>
    !this.deadline() || this.deadline() === createTaskFormDefaults().deadline
      ? 'Add to Today'
      : 'Add task',
  );

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly descriptionInput =
    viewChild<ElementRef<HTMLTextAreaElement>>('descriptionInput');

  /** The last tray request this component has answered. */
  private answeredRequest = 0;

  constructor() {
    // The title is the only thing that is always asked for, so it takes focus.
    effect(() => {
      if (!this.open()) return;
      this.titleInput()?.nativeElement.focus();
    });

    // The system tray's **New task**, which cannot open a dialog from Rust. A
    // request that arrives while the dialog is already open focuses the title
    // instead of wiping a half-typed task, exactly as Ctrl+N does.
    effect(() => {
      const request = this.ui.quickAddRequested();
      if (request === this.answeredRequest) return;
      this.answeredRequest = request;
      if (this.open()) this.titleInput()?.nativeElement.focus();
      else this.openDialog();
    });

    // The description field lives behind "Advanced options". Collapsing it must
    // also end its microphone: a hidden session would keep the device open with
    // no button left to stop it.
    effect(() => {
      if (!this.advancedOpen()) this.speech.stopOwner('quick-add-description');
    });
  }

  // ── Dialog ────────────────────────────────────────────────────────────────

  /**
   * `Ctrl+N` opens the quick add from any page. In a browser the browser takes
   * that key for a new window, but the desktop app does not.
   */
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.close();
      return;
    }
    if (!event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.key.toLowerCase() !== 'n') return;
    event.preventDefault();
    // Pressing it again should not wipe a half-typed task.
    if (this.open()) this.titleInput()?.nativeElement.focus();
    else this.openDialog();
  }

  openDialog(): void {
    this.reset();
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
    this.speech.stopOwner('quick-add-title');
    this.speech.stopOwner('quick-add-description');
  }

  /** One finished phrase, placed where the caret was in the title. */
  insertIntoTitle(text: string): void {
    const field = this.titleInput()?.nativeElement;
    if (field) insertDictationIntoField(field, text, TASK_TITLE_MAX_LENGTH);
  }

  /** One finished phrase, placed where the caret was in the description. */
  insertIntoDescription(text: string): void {
    const field = this.descriptionInput()?.nativeElement;
    if (field) insertDictationIntoField(field, text, TASK_DESCRIPTION_MAX_LENGTH);
  }

  private reset(): void {
    this.advancedOpen.set(false);
    this.title.set('');
    this.description.set('');
    this.priority.set('3');
    this.deadline.set(createTaskFormDefaults().deadline);
    this.quadrant.set('');
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  onTitleInput(event: Event): void {
    this.title.set(this.inputValue(event));
  }

  onDescriptionInput(event: Event): void {
    this.description.set((event.target as HTMLTextAreaElement).value);
  }

  /** One line telling the user what the hidden defaults will be. */
  advancedSummary(): string {
    const priorityLabel =
      { '1': 'P1 Critical', '2': 'P2 High', '3': 'P3 Medium', '4': 'P4 Low' }[this.priority()] ??
      'P3 Medium';
    const due = this.deadline() ? this.deadlineLabel(this.deadline()) : 'no deadline';
    const quadrant = this.quadrant() ? 'in a quadrant' : 'no quadrant';
    return `${priorityLabel} · ${due} · ${quadrant} · no repeat`;
  }

  private deadlineLabel(iso: string): string {
    const today = createTaskFormDefaults().deadline;
    if (iso === today) return 'due today';
    return `due ${new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  }

  // ── Saving ────────────────────────────────────────────────────────────────

  async addTask(): Promise<void> {
    const title = this.title().trim();
    if (!title) return;

    const deadline = this.deadline();
    const created = await this.tasks.createTask({
      title,
      description: this.description().trim(),
      priority: Number(this.priority()) as 1 | 2 | 3 | 4,
      quadrant: (this.quadrant() || null) as TaskQuadrant | null,
      deadline: deadline || null,
      recurrence: null,
      todayOrder: null,
    });

    // “For today” is the point of this dialog, so the task lands on the Today
    // list — including when the user cleared the deadline in the advanced
    // fields. A deadline the user moved to another day is left alone.
    const today = createTaskFormDefaults().deadline;
    if (!deadline || deadline === today) await this.tasks.addToToday(created.id);

    this.notifications.showToastMessage(
      'Task added to Today',
      created.title,
      'work',
      this.notifications.nextQuote('taskAdded'),
    );
    this.close();
  }
}
