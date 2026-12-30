import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form, FormField, required, validate, maxLength, submit } from '@angular/forms/signals';
import { TaskService } from '../../../core/services/task.service';
import { TaskEditorRequest, TaskEditorService } from '../../../core/services/task-editor.service';
import { SpeechService } from '../../../core/services/speech.service';
import { insertDictationIntoField } from '../../../core/utils/dictation.util';
import {
  RecurrenceConfig,
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
  Task,
  TaskQuadrant,
} from '../../../core/models/task.model';
import { QUADRANT_CONFIG } from '../../../core/constants/theme.constants';
import { TaskFormModel, createTaskFormDefaults } from '../../models/form.models';
import { futureDate, noXss, trimmedRequired } from '../../validators/form-validators';
import { FormFieldWrapperComponent } from '../form-field/form-field-wrapper.component';
import { MicButtonComponent } from '../mic-button/mic-button.component';

/** Readable names for the priority options, used in the defaults summary. */
const PRIORITY_LABELS: Record<string, string> = {
  '1': 'P1 Critical',
  '2': 'P2 High',
  '3': 'P3 Medium',
  '4': 'P4 Low',
};

/**
 * The app's one task form: the slide-in panel that opens over the page you are
 * already on.
 *
 * It is mounted once, in the app shell, rather than in the Tasks page. That is
 * the whole difference from the way this used to work: every Edit control in the
 * app links here through {@link TaskEditorService}, the panel opens over whatever
 * page the user was reading, and the page — its route, its scroll position, its
 * filter — is never touched. Saving closes the panel and leaves the user exactly
 * where they started, one correction richer.
 *
 * The form is deliberately the same one the Tasks page always had: a title is
 * the only required field, everything else lives behind "Advanced options", and
 * what those folded-away fields will be is stated plainly above them.
 */
@Component({
  selector: 'app-task-editor-panel',
  imports: [FormField, FormFieldWrapperComponent, MicButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-editor-panel.component.html',
  styleUrl: './task-editor-panel.component.css',
})
export class TaskEditorPanelComponent {
  private readonly tasks = inject(TaskService);
  readonly editor = inject(TaskEditorService);
  readonly speech = inject(SpeechService);

  readonly titleMax = TASK_TITLE_MAX_LENGTH;
  readonly descriptionMax = TASK_DESCRIPTION_MAX_LENGTH;

  /** The rest of the form, folded away behind "Advanced options". */
  readonly advancedOpen = signal(false);

  // Task add/edit form with validation schema
  readonly taskFormModel = signal<TaskFormModel>(createTaskFormDefaults());
  readonly taskForm = form(this.taskFormModel, (s) => {
    // Title is required and must be safe
    required(s.title, { message: 'Task title is required' });
    validate(s.title, trimmedRequired);
    validate(s.title, noXss);
    maxLength(s.title, TASK_TITLE_MAX_LENGTH, {
      message: `Title must be ${TASK_TITLE_MAX_LENGTH} characters or fewer`,
    });

    // Description security
    validate(s.description, noXss);
    maxLength(s.description, TASK_DESCRIPTION_MAX_LENGTH, {
      message: `Description must be ${TASK_DESCRIPTION_MAX_LENGTH} characters or fewer`,
    });

    // Priority is required
    required(s.priority, { message: 'Priority is required' });

    // Deadline must be future if set
    validate(s.deadline, futureDate);
  });
  formRecurDays: number[] = [];

  /**
   * Shared task limits. `maxLength()` on the form schema also writes the native
   * `maxlength` attribute, so the input stops at the cap while typing; these
   * hints just make the cap visible.
   */
  readonly titleHint = computed(
    () => `${this.taskFormModel().title.trim().length}/${TASK_TITLE_MAX_LENGTH} characters`,
  );
  readonly descriptionHint = computed(
    () =>
      `${this.taskFormModel().description.trim().length}/${TASK_DESCRIPTION_MAX_LENGTH} characters`,
  );

  /**
   * What the folded-away fields will be, in plain words — so the Add form can be
   * a single title field without anyone having to guess what gets saved.
   */
  readonly advancedSummary = computed(() => {
    const model = this.taskFormModel();
    const priority = PRIORITY_LABELS[model.priority] ?? 'P3 Medium';
    const today = createTaskFormDefaults().deadline;
    const due = !model.deadline
      ? 'no deadline'
      : model.deadline === today
        ? 'due today'
        : `due ${new Date(`${model.deadline}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
    const quadrant = model.quadrant
      ? QUADRANT_CONFIG[model.quadrant as TaskQuadrant].label
      : 'no quadrant';
    const repeat = model.recurFrequency ? `repeats ${model.recurFrequency}` : 'no repeat';
    return `${priority} · ${due} · ${quadrant} · ${repeat}`;
  });

  readonly weekDays = [
    { label: 'Sun', value: 0 },
    { label: 'Mon', value: 1 },
    { label: 'Tue', value: 2 },
    { label: 'Wed', value: 3 },
    { label: 'Thu', value: 4 },
    { label: 'Fri', value: 5 },
    { label: 'Sat', value: 6 },
  ];

  /** The panel's title field — focused as soon as the panel opens. */
  private readonly taskTitleInput = viewChild<ElementRef<HTMLInputElement>>('taskTitleInput');
  private readonly taskDescriptionInput =
    viewChild<ElementRef<HTMLTextAreaElement>>('taskDescriptionInput');

  constructor() {
    // Every request fills the form, so one panel can answer all of them: `Cancel`
    // and the pencil again reopens the same task, and the add form is back to
    // its defaults after a task was saved. `reset` also clears touched/dirty on
    // the whole field tree, so a previously submitted form cannot reopen with
    // its validation messages already shown.
    effect(() => {
      const request = this.editor.request();
      if (!request) return;
      untracked(() => this.fillForm(request));
    });

    // `autofocus` does nothing for markup the browser first sees when the panel
    // is opened, so the title is focused here — the same way the quick-add
    // dialog does it. Adding a task asks for a title, so that is where the
    // cursor belongs; editing starts there too.
    effect(() => {
      if (!this.editor.isOpen()) return;
      this.taskTitleInput()?.nativeElement.focus();
    });

    // Closing the form ends its microphones. The describer may still have words
    // in flight; leaving them attached to a panel nobody can see is worse than
    // stopping the session.
    effect(() => {
      if (this.editor.isOpen()) return;
      this.speech.stopOwner('task-title');
      this.speech.stopOwner('task-description');
    });

    // Collapsing the advanced section takes the description field — and its
    // microphone — off screen. A session with no visible button is a session
    // the user cannot stop.
    effect(() => {
      if (!this.advancedOpen()) this.speech.stopOwner('task-description');
    });
  }

  /** Puts a request's values on screen — the task's own, or a new task's pre-fill. */
  private fillForm(request: TaskEditorRequest): void {
    const task = request.task;

    if (task) {
      this.taskForm().reset({
        title: task.title,
        description: task.description,
        priority: String(task.priority),
        quadrant: task.quadrant ?? '',
        deadline: task.deadline ?? '',
        recurFrequency: task.recurrence?.frequency ?? '',
        recurEndDate: task.recurrence?.endDate ?? '',
      });
      this.formRecurDays = task.recurrence?.days ? [...task.recurrence.days] : [];
      // Editing shows the whole form: the values are the point of the edit.
      this.advancedOpen.set(true);
      return;
    }

    const defaults = createTaskFormDefaults();
    // An empty pre-fill is not a choice — it is a control that had no date to
    // promise — so the deadline falls back to today rather than to "no
    // deadline".
    this.taskForm().reset({
      ...defaults,
      deadline: request.deadline || defaults.deadline,
      quadrant: request.quadrant ?? '',
    });
    this.formRecurDays = [];
    // Adding a task asks for a title; a pre-filled day or quadrant is one of the
    // values the user came here to set, so the fields holding it are shown.
    const decided = Boolean(request.deadline) || Boolean(request.quadrant) || request.addToToday;
    this.advancedOpen.set(decided);
  }

  close(): void {
    this.editor.close();
  }

  /** One finished phrase, placed where the caret was in the title. */
  insertIntoTitle(text: string): void {
    const field = this.taskTitleInput()?.nativeElement;
    if (field) insertDictationIntoField(field, text, TASK_TITLE_MAX_LENGTH);
  }

  /** One finished phrase, placed where the caret was in the description. */
  insertIntoDescription(text: string): void {
    const field = this.taskDescriptionInput()?.nativeElement;
    if (field) insertDictationIntoField(field, text, TASK_DESCRIPTION_MAX_LENGTH);
  }

  submitForm(event: Event): void {
    event.preventDefault();
    // The request is read before the save so the form that is being written is
    // the one that was asked for, even if the panel is closed mid-save.
    const request = this.editor.request();
    if (!request) return;

    submit(this.taskForm, async () => {
      const formData = this.taskFormModel();
      const recurrence: RecurrenceConfig | null = formData.recurFrequency
        ? {
            frequency: formData.recurFrequency as 'daily' | 'weekly' | 'monthly',
            interval: 1,
            days: this.formRecurDays.length > 0 ? this.formRecurDays : undefined,
            endDate: formData.recurEndDate || undefined,
          }
        : null;
      const existing = request.task;

      if (existing) {
        const updated: Task = {
          ...existing,
          title: formData.title.trim(),
          description: formData.description.trim(),
          priority: Number(formData.priority) as 1 | 2 | 3 | 4,
          quadrant: (formData.quadrant || null) as TaskQuadrant | null,
          deadline: formData.deadline || null,
          recurrence,
        };
        await this.tasks.updateTask(updated);
        this.editor.reportSave(updated, false, request.id);
      } else {
        const created = await this.tasks.createTask({
          title: formData.title.trim(),
          description: formData.description.trim(),
          priority: Number(formData.priority) as 1 | 2 | 3 | 4,
          quadrant: (formData.quadrant || null) as TaskQuadrant | null,
          deadline: formData.deadline || null,
          recurrence,
        });
        // A form opened by the Today page's button promised today's list, not
        // only today's date: a task dated today is on the list anyway, but one
        // whose date the user moved is not — and the button that opened the form
        // said it would be.
        if (request.addToToday) await this.tasks.addToToday(created.id);
        this.editor.reportSave(created, true, request.id);
      }

      // Saving is the end of the request. The page underneath was never left, so
      // closing the panel is all that is needed to be back where the user was.
      this.editor.close();
    });
  }

  toggleDay(day: number): void {
    const idx = this.formRecurDays.indexOf(day);
    if (idx >= 0) {
      this.formRecurDays.splice(idx, 1);
    } else {
      this.formRecurDays.push(day);
    }
  }
}
