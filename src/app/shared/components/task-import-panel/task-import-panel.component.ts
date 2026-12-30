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
import { TaskImportService } from '../../../core/services/task-import.service';
import { DownloadService } from '../../../core/services/download.service';
import { NotificationService } from '../../../core/services/notification.service';
import {
  ImportCommitResult,
  ImportPreview,
  ImportRow,
} from '../../../core/models/task-import.model';
import { TaskQuadrant } from '../../../core/models/task.model';
import {
  PRIORITY_LABELS,
  PRIORITY_VALUES,
  QUADRANT_LABELS,
  QUADRANT_VALUES,
  REPEAT_LABELS,
  REPEAT_VALUES,
  setRowPriority,
  setRowQuadrant,
  setRowRepeat,
} from '../../../core/utils/task-import.mapper';

type Stage = 'idle' | 'reading' | 'preview' | 'importing' | 'done';
type RowFilter = 'all' | 'problems';

interface SelectOption {
  value: string;
  label: string;
}

/** Rows rendered in the preview table (keeps large imports responsive). */
const MAX_PREVIEW_ROWS = 300;

const PRIORITY_OPTIONS: readonly SelectOption[] = PRIORITY_VALUES.map((value, index) => ({
  value: String(value),
  label: PRIORITY_LABELS[index],
}));
const QUADRANT_OPTIONS: readonly SelectOption[] = QUADRANT_VALUES.map((value, index) => ({
  value: value ?? '',
  label: QUADRANT_LABELS[index],
}));
const REPEAT_OPTIONS: readonly SelectOption[] = REPEAT_VALUES.map((value, index) => ({
  value: value ?? '',
  label: REPEAT_LABELS[index],
}));

/**
 * Modal that imports tasks from an Excel/CSV sheet.
 *
 * Two-step by design: the file is parsed and validated into a preview first, and
 * rows are only written to the database once the user confirms — so a mistyped
 * spreadsheet never silently pollutes the task list.
 */
@Component({
  selector: 'app-task-import-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
  },
  templateUrl: './task-import-panel.component.html',
  styleUrl: './task-import-panel.component.css',
})
export class TaskImportPanelComponent {
  private readonly importService = inject(TaskImportService);
  private readonly downloads = inject(DownloadService);
  private readonly notifications = inject(NotificationService);

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  private readonly modal = viewChild<ElementRef<HTMLElement>>('modal');

  /** Emitted when the user dismisses the panel. */
  readonly closed = output<void>();
  /** Emitted after tasks were written to the database. */
  readonly imported = output<ImportCommitResult>();

  readonly stage = signal<Stage>('idle');
  readonly preview = signal<ImportPreview | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly fileName = signal('');
  readonly dragActive = signal(false);
  readonly rowFilter = signal<RowFilter>('all');
  /** Excel row numbers the user has ticked for import. Importable rows start ticked. */
  readonly selectedRows = signal<ReadonlySet<number>>(new Set<number>());
  readonly result = signal<ImportCommitResult | null>(null);
  readonly progress = signal<{ done: number; total: number }>({ done: 0, total: 0 });

  readonly priorityOptions = PRIORITY_OPTIONS;
  readonly quadrantOptions = QUADRANT_OPTIONS;
  readonly repeatOptions = REPEAT_OPTIONS;

  /** True while the template is being built and written. */
  readonly templateBusy = signal(false);

  /** "Saved in the Downloads folder — C:\Users\…" after a template download. */
  readonly templateMessage = signal<string | null>(null);

  readonly maxPreviewRows = MAX_PREVIEW_ROWS;

  /** Name the template downloads as — the current date, e.g. `2026-09-13.xlsx`. */
  readonly templateFileName = this.importService.templateFileName();

  readonly problemCount = computed(
    () =>
      (this.preview()?.rows ?? []).filter(
        (row) => row.status === 'error' || row.status === 'warning' || row.status === 'duplicate',
      ).length,
  );

  readonly visibleRows = computed<ImportRow[]>(() => {
    const rows = this.preview()?.rows ?? [];
    const filtered =
      this.rowFilter() === 'problems' ? rows.filter((row) => row.status !== 'ready') : rows;
    return filtered.slice(0, MAX_PREVIEW_ROWS);
  });

  readonly hiddenRowCount = computed(() => {
    const rows = this.preview()?.rows ?? [];
    const filtered =
      this.rowFilter() === 'problems' ? rows.filter((row) => row.status !== 'ready') : rows;
    return Math.max(0, filtered.length - MAX_PREVIEW_ROWS);
  });

  /** Rows that can actually be imported (errors have no task payload). */
  readonly importableRows = computed(() =>
    (this.preview()?.rows ?? []).filter((row) => row.task !== null),
  );

  readonly importableCount = computed(() => this.importableRows().length);

  /** Importable rows whose title already exists in the task list. */
  readonly duplicateRows = computed(() =>
    this.importableRows().filter((row) => row.status === 'duplicate'),
  );

  /** True when every duplicate row is unticked (the "Skip duplicates" option). */
  readonly skipDuplicates = computed(() => {
    const duplicates = this.duplicateRows();
    const selected = this.selectedRows();
    return duplicates.length > 0 && duplicates.every((row) => !selected.has(row.rowNumber));
  });

  readonly allRowsSelected = computed(() => {
    const rows = this.importableRows();
    const selected = this.selectedRows();
    return rows.length > 0 && rows.every((row) => selected.has(row.rowNumber));
  });

  /** How many tasks the current row ticks would create. */
  readonly selectedCount = computed(() => {
    const selected = this.selectedRows();
    return (this.preview()?.rows ?? []).filter(
      (row) => row.task !== null && selected.has(row.rowNumber),
    ).length;
  });

  readonly progressDone = computed(() => this.progress().done);
  readonly progressTotal = computed(() => this.progress().total);
  readonly progressPercent = computed(() => {
    const { done, total } = this.progress();
    return total === 0 ? 0 : Math.round((done / total) * 100);
  });

  constructor() {
    afterNextRender(() => this.modal()?.nativeElement.focus());
  }

  // ── File selection ─────────────────────────────────────────────────────────

  browse(): void {
    this.fileInput()?.nativeElement.click();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) void this.readFile(file);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow re-selecting the same file
    if (file) void this.readFile(file);
  }

  async readFile(file: File): Promise<void> {
    this.errorMessage.set(null);
    this.fileName.set(file.name);
    this.stage.set('reading');

    const preview = await this.importService.parseFile(file);
    if (preview.fatalError) {
      this.errorMessage.set(preview.fatalError);
      this.stage.set('idle');
      return;
    }
    if (preview.rows.length === 0) {
      this.errorMessage.set(
        preview.rowsWithoutTitle > 0
          ? `Found ${preview.rowsWithoutTitle} row(s) in "${preview.sheetName}", but none of them have a Title. Type a task in the Title column and try again.`
          : `No tasks were found in "${preview.sheetName}". Add your tasks below the header row and try again.`,
      );
      this.stage.set('idle');
      return;
    }

    this.preview.set(preview);
    this.rowFilter.set('all');
    this.selectedRows.set(
      new Set(preview.rows.filter((row) => row.task !== null).map((row) => row.rowNumber)),
    );
    this.stage.set('preview');
  }

  /**
   * Writes the Excel template out and says where it landed.
   *
   * The location is shown twice on purpose: inline where the button is (so it is
   * still there when the user looks back at the panel) and in the app-wide toast
   * (so it is caught even if they close the panel straight away).
   */
  async downloadTemplate(): Promise<void> {
    if (this.templateBusy()) return;
    this.templateBusy.set(true);
    this.templateMessage.set(null);
    try {
      const saved = await this.importService.downloadTemplate();
      const where = this.downloads.describe(saved);
      this.templateMessage.set(`Template ${saved.fileName} downloaded. ${where}`);
      this.notifications.showToastMessage(
        'Task template downloaded',
        `${saved.fileName} — ${where}`,
        'work',
        this.notifications.nextQuote('taskRecord'),
      );
    } catch (error) {
      this.errorMessage.set(
        `Could not download the template: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.templateBusy.set(false);
    }
  }

  // ── Preview row edits & selection ─────────────────────────────────────────

  isRowSelected(row: ImportRow): boolean {
    return row.task !== null && this.selectedRows().has(row.rowNumber);
  }

  rowClass(row: ImportRow): string {
    const excluded = row.task !== null && !this.isRowSelected(row);
    return excluded ? `${row.status} excluded` : row.status;
  }

  private setRowSelected(rowNumber: number, selected: boolean): void {
    this.selectedRows.update((current) => {
      const next = new Set(current);
      if (selected) next.add(rowNumber);
      else next.delete(rowNumber);
      return next;
    });
  }

  onRowSelected(row: ImportRow, event: Event): void {
    if (row.task === null) return;
    this.setRowSelected(row.rowNumber, (event.target as HTMLInputElement).checked);
  }

  onToggleAllRows(event: Event): void {
    if ((event.target as HTMLInputElement).checked) {
      this.selectedRows.set(new Set(this.importableRows().map((row) => row.rowNumber)));
    } else {
      this.selectedRows.set(new Set<number>());
    }
  }

  /**
   * Ticks or unticks every duplicate row, keeping the footer option in sync with
   * the per-row checkboxes.
   */
  onSkipDuplicates(event: Event): void {
    const skip = (event.target as HTMLInputElement).checked;
    const duplicates = this.duplicateRows();
    this.selectedRows.update((current) => {
      const next = new Set(current);
      for (const row of duplicates) {
        if (skip) next.delete(row.rowNumber);
        else next.add(row.rowNumber);
      }
      return next;
    });
  }

  priorityValue(row: ImportRow): string {
    return row.task ? String(row.task.priority) : '';
  }

  quadrantValue(row: ImportRow): string {
    return row.task?.quadrant ?? '';
  }

  repeatValue(row: ImportRow): string {
    return row.task?.recurrence?.frequency ?? '';
  }

  private updateRow(rowNumber: number, update: (row: ImportRow) => ImportRow): void {
    this.preview.update((preview) =>
      preview
        ? {
            ...preview,
            rows: preview.rows.map((row) => (row.rowNumber === rowNumber ? update(row) : row)),
          }
        : preview,
    );
  }

  onRowPriorityChange(row: ImportRow, event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    if (value !== 1 && value !== 2 && value !== 3 && value !== 4) return;
    this.updateRow(row.rowNumber, (current) => setRowPriority(current, value));
  }

  onRowQuadrantChange(row: ImportRow, event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    const quadrant = raw === '' ? null : (raw as TaskQuadrant);
    this.updateRow(row.rowNumber, (current) => setRowQuadrant(current, quadrant));
  }

  onRowRepeatChange(row: ImportRow, event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    const frequency = raw === '' ? null : (raw as 'daily' | 'weekly' | 'monthly');
    this.updateRow(row.rowNumber, (current) => setRowRepeat(current, frequency));
  }

  async startImport(): Promise<void> {
    const preview = this.preview();
    if (!preview) return;

    const total = this.selectedCount();
    this.progress.set({ done: 0, total });
    this.stage.set('importing');

    const result = await this.importService.importRows(preview, {
      skipDuplicates: this.skipDuplicates(),
      selectedRowNumbers: [...this.selectedRows()],
      onProgress: (done, count) => this.progress.set({ done, total: count }),
    });

    this.result.set(result);
    this.stage.set('done');
    this.imported.emit(result);
  }

  reset(): void {
    this.preview.set(null);
    this.result.set(null);
    this.errorMessage.set(null);
    this.selectedRows.set(new Set<number>());
    this.progress.set({ done: 0, total: 0 });
    this.stage.set('idle');
  }

  close(): void {
    // Never abandon a running import half-way through.
    if (this.stage() === 'importing') return;
    this.closed.emit();
  }

  statusLabel(status: ImportRow['status']): string {
    switch (status) {
      case 'ready':
        return 'Ready';
      case 'warning':
        return 'Warning';
      case 'duplicate':
        return 'Duplicate';
      default:
        return 'Skipped';
    }
  }
}
