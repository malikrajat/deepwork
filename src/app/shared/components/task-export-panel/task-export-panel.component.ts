import {
  Component,
  ChangeDetectionStrategy,
  computed,
  inject,
  output,
  signal,
  ElementRef,
  viewChild,
  afterNextRender,
} from '@angular/core';
import { TaskExportService } from '../../../core/services/task-export.service';
import { DownloadService } from '../../../core/services/download.service';
import { NotificationService } from '../../../core/services/notification.service';
import {
  ExportDateField,
  ExportPriorityFilter,
  ExportRangeKey,
  ExportStatusFilter,
  TaskExportOptions,
  TaskExportPlan,
  TaskExportRow,
} from '../../../core/models/task-export.model';
import { EXPORT_RANGE_PRESETS } from '../../../core/utils/task-export.util';

/** Rows shown in the on-screen preview (the CSV gets everything). */
const PREVIEW_ROWS = 8;

/**
 * Modal that exports the task list to CSV.
 *
 * The user picks a quick date range (today, yesterday, this week, this month,
 * a custom span, …), which date the range applies to, and optional filters; the
 * panel then shows exactly how many tasks and which columns will be written
 * before the file is produced.
 */
@Component({
  selector: 'app-task-export-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
  },
  templateUrl: './task-export-panel.component.html',
  styleUrl: './task-export-panel.component.css',
})
export class TaskExportPanelComponent {
  private readonly exportService = inject(TaskExportService);
  private readonly downloads = inject(DownloadService);
  private readonly notifications = inject(NotificationService);
  private readonly modal = viewChild<ElementRef<HTMLElement>>('modal');

  /** Emitted when the user dismisses the panel. */
  readonly closed = output<void>();

  readonly presets = EXPORT_RANGE_PRESETS;
  /** Columns shown in the on-screen preview (the CSV always gets all of them). */
  readonly previewColumns = [
    { key: 'date', label: 'Date' },
    { key: 'day', label: 'Day' },
    { key: 'title', label: 'Task' },
    { key: 'status', label: 'Status' },
    { key: 'priority', label: 'Priority' },
    { key: 'quadrant', label: 'Quadrant' },
    { key: 'deadline', label: 'Deadline' },
    { key: 'tags', label: 'Tags' },
    { key: 'focusMinutes', label: 'Focus Min' },
  ];

  readonly options = signal<TaskExportOptions>({
    range: 'today',
    customFrom: '',
    customTo: '',
    dateField: 'deadline',
    status: 'all',
    priority: 'all',
    includeUndated: false,
    includeSummary: false,
  });
  readonly plan = signal<TaskExportPlan | null>(null);
  readonly busy = signal(false);
  readonly message = signal<string | null>(null);

  readonly activeRange = computed(() =>
    this.presets.find((preset) => preset.key === this.options().range),
  );
  readonly previewRows = computed<TaskExportRow[]>(() =>
    (this.plan()?.rows ?? []).slice(0, PREVIEW_ROWS),
  );
  readonly dateFieldName = computed(() => {
    switch (this.options().dateField) {
      case 'created':
        return 'created date';
      case 'completed':
        return 'completion date';
      default:
        return 'deadline';
    }
  });

  constructor() {
    void this.refresh();
    afterNextRender(() => this.modal()?.nativeElement.focus());
  }

  // ── Option changes ─────────────────────────────────────────────────────────

  setRange(range: ExportRangeKey): void {
    this.message.set(null);
    this.options.update((current) => ({ ...current, range }));
    void this.refresh();
  }

  setCustomFrom(event: Event): void {
    this.options.update((current) => ({
      ...current,
      customFrom: (event.target as HTMLInputElement).value,
    }));
    void this.refresh();
  }

  setCustomTo(event: Event): void {
    this.options.update((current) => ({
      ...current,
      customTo: (event.target as HTMLInputElement).value,
    }));
    void this.refresh();
  }

  setDateField(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as ExportDateField;
    this.options.update((current) => ({ ...current, dateField: value }));
    void this.refresh();
  }

  setStatus(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as ExportStatusFilter;
    this.options.update((current) => ({ ...current, status: value }));
    void this.refresh();
  }

  setPriority(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as ExportPriorityFilter;
    this.options.update((current) => ({ ...current, priority: value }));
    void this.refresh();
  }

  toggleUndated(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.options.update((current) => ({ ...current, includeUndated: checked }));
    void this.refresh();
  }

  toggleSummary(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.options.update((current) => ({ ...current, includeSummary: checked }));
    void this.refresh();
  }

  // ── Actions ────────────────────────────────────────────────────────────────

  private async refresh(): Promise<void> {
    this.plan.set(await this.exportService.prepare(this.options()));
  }

  async runExport(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      const result = await this.exportService.exportTasks(this.options());
      if (!result) {
        this.message.set('Nothing to export for this range.');
        return;
      }

      const where = this.downloads.describe(result.download);
      this.message.set(`Exported ${result.rowCount} task(s) to ${result.fileName}. ${where}`);
      // The panel is usually closed the second the export finishes, so the
      // location also goes to the app-wide toast: a downloaded file the user
      // cannot find again is the same as no export at all.
      this.notifications.showToastMessage(
        'Tasks exported',
        `${result.fileName} — ${where}`,
        'work',
        this.notifications.nextQuote('taskRecord'),
      );
    } catch (error) {
      this.message.set(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.busy.set(false);
    }
  }

  cellText(row: TaskExportRow, key: string): string {
    const value = row[key];
    return value === undefined || value === null || value === '' ? '—' : String(value);
  }

  close(): void {
    this.closed.emit();
  }
}
