import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TaskImportPanelComponent } from '../../src/app/shared/components/task-import-panel/task-import-panel.component';
import { TaskImportService } from '../../src/app/core/services/task-import.service';
import { DownloadService } from '../../src/app/core/services/download.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { ImportPreview, ImportRow } from '../../src/app/core/models/task-import.model';
import { readComponent } from './component-source.helper';

const SOURCE = () =>
  readComponent('src/app/shared/components/task-import-panel/task-import-panel.component.ts');

const row = (title: string, status: ImportRow['status'], rowNumber: number): ImportRow => ({
  rowNumber,
  status,
  title,
  task:
    status === 'error'
      ? null
      : {
          title,
          description: '',
          priority: 3,
          status: 'todo',
          quadrant: null,
          deadline: '2026-09-20',
          tags: ['task'],
          recurrence: null,
          addToToday: true,
        },
  errors: status === 'error' ? ['Broken value'] : [],
  warnings: [],
  cells: { title },
});

const previewWith = (rows: ImportRow[]): ImportPreview => ({
  fileName: 'tasks.csv',
  sheetName: 'CSV file',
  format: 'csv',
  rowsExamined: rows.length,
  rowsWithoutTitle: 0,
  rows,
  mapping: [],
  unknownHeaders: [],
  readyCount: rows.filter((entry) => entry.status === 'ready').length,
  warningCount: rows.filter((entry) => entry.status === 'warning').length,
  duplicateCount: rows.filter((entry) => entry.status === 'duplicate').length,
  errorCount: rows.filter((entry) => entry.status === 'error').length,
  importableCount: rows.filter((entry) => entry.task !== null).length,
  fatalError: null,
});

/**
 * The preview is the final say on what imports: every importable row is ticked
 * by default, unticking leaves that row out, and Priority / Quadrant / Repeat
 * can be changed row by row before confirming.
 *
 * NOTE: the template is not rendered here (see `desktop-prefs-panel.component.spec.ts`
 * for the JIT/signal-input constraint), so the panel is built inside an injection
 * context and the template's affordances are asserted against the source.
 */
describe('TaskImportPanelComponent', () => {
  let panel: TaskImportPanelComponent;
  let importService: {
    parseFile: ReturnType<typeof vi.fn>;
    importRows: ReturnType<typeof vi.fn>;
    templateFileName: ReturnType<typeof vi.fn>;
    downloadTemplate: ReturnType<typeof vi.fn>;
  };

  const setup = () => {
    TestBed.resetTestingModule();
    importService = {
      parseFile: vi.fn(async () => previewWith([])),
      importRows: vi.fn(async () => ({ created: 0, skipped: 0 })),
      templateFileName: vi.fn(() => '2026-09-20.xlsx'),
      downloadTemplate: vi.fn(async () => ({
        fileName: '2026-09-20.xlsx',
        folder: 'Downloads',
        location: 'C:\\Users\\Ada\\Downloads\\2026-09-20.xlsx',
      })),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskImportService, useValue: importService },
        { provide: DownloadService, useValue: { describe: vi.fn(() => 'Downloads') } },
        {
          provide: NotificationService,
          useValue: { showToastMessage: vi.fn(), nextQuote: vi.fn(() => 'a line') },
        },
      ],
    });
    panel = TestBed.runInInjectionContext(() => new TaskImportPanelComponent());
  };

  const load = async (rows: ImportRow[]) => {
    importService.parseFile.mockResolvedValue(previewWith(rows));
    await panel.readFile({ name: 'tasks.csv' } as File);
    return panel.preview()!.rows;
  };

  beforeEach(() => setup());
  afterEach(() => TestBed.resetTestingModule());

  it('ticks every importable row by default and leaves broken rows out', async () => {
    await load([
      row('Fresh task', 'ready', 2),
      row('Repeat me', 'duplicate', 3),
      row('Broken value', 'error', 4),
    ]);

    expect(panel.selectedCount()).toBe(2);
    expect(panel.importableCount()).toBe(2);
    expect(panel.allRowsSelected()).toBe(true);
  });

  it('unticking a row excludes it from the import commit and the count', async () => {
    const rows = await load([
      row('Fresh task', 'ready', 2),
      row('Repeat me', 'duplicate', 3),
      row('Broken value', 'error', 4),
    ]);

    panel.onRowSelected(rows[1], { target: { checked: false } } as unknown as Event);

    expect(panel.selectedCount()).toBe(1);
    expect(panel.allRowsSelected()).toBe(false);
    await panel.startImport();
    expect(importService.importRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ selectedRowNumbers: [2] }),
    );
  });

  it('select-all toggles every importable row, never the broken ones', async () => {
    await load([row('Fresh task', 'ready', 2), row('Broken value', 'error', 3)]);

    panel.onToggleAllRows({ target: { checked: false } } as unknown as Event);
    expect(panel.selectedCount()).toBe(0);

    panel.onToggleAllRows({ target: { checked: true } } as unknown as Event);
    expect(panel.selectedCount()).toBe(1);
    expect(panel.importableCount()).toBe(1);
  });

  it('applies Priority, Quadrant and Repeat changes to the imported task', async () => {
    const rows = await load([row('Fresh task', 'ready', 2)]);

    panel.onRowPriorityChange(rows[0], { target: { value: '1' } } as unknown as Event);
    panel.onRowQuadrantChange(rows[0], {
      target: { value: 'urgent-important' },
    } as unknown as Event);
    panel.onRowRepeatChange(rows[0], { target: { value: 'weekly' } } as unknown as Event);

    const updated = panel.preview()!.rows[0].task!;
    expect(updated.priority).toBe(1);
    expect(updated.quadrant).toBe('urgent-important');
    expect(updated.recurrence).toMatchObject({ frequency: 'weekly', interval: 1 });
  });

  it('can turn repeat off again without changing the row selection', async () => {
    const rows = await load([
      {
        ...row('Repeating', 'ready', 2),
        task: {
          ...row('Repeating', 'ready', 2).task!,
          recurrence: { frequency: 'daily', interval: 1 },
        },
      },
    ]);

    panel.onRowRepeatChange(rows[0], { target: { value: '' } } as unknown as Event);

    expect(panel.preview()!.rows[0].task!.recurrence).toBeNull();
    expect(panel.selectedCount()).toBe(1);
  });

  it('starts a new file with every importable row ticked again', async () => {
    const rows = await load([row('Repeat me', 'duplicate', 2)]);
    panel.onRowSelected(rows[0], { target: { checked: false } } as unknown as Event);
    expect(panel.selectedCount()).toBe(0);

    await load([row('Repeat me', 'duplicate', 2), row('Fresh task', 'ready', 3)]);
    expect(panel.selectedCount()).toBe(2);
  });

  it('unticks every duplicate row when "Skip duplicates" is ticked and restores them when cleared', async () => {
    const rows = await load([
      row('Fresh task', 'ready', 2),
      row('Repeat me', 'duplicate', 3),
      row('Repeat me too', 'duplicate', 4),
    ]);

    expect(panel.skipDuplicates()).toBe(false);
    expect(panel.selectedCount()).toBe(3);

    panel.onSkipDuplicates({ target: { checked: true } } as unknown as Event);

    expect(panel.skipDuplicates()).toBe(true);
    expect(panel.selectedCount()).toBe(1);
    expect(panel.isRowSelected(rows[1])).toBe(false);
    expect(panel.isRowSelected(rows[2])).toBe(false);

    panel.onSkipDuplicates({ target: { checked: false } } as unknown as Event);

    expect(panel.skipDuplicates()).toBe(false);
    expect(panel.selectedCount()).toBe(3);
    expect(panel.isRowSelected(rows[1])).toBe(true);
    expect(panel.isRowSelected(rows[2])).toBe(true);
  });

  it('passes skipDuplicates and the remaining rows to the import commit', async () => {
    await load([row('Fresh task', 'ready', 2), row('Repeat me', 'duplicate', 3)]);
    panel.onSkipDuplicates({ target: { checked: true } } as unknown as Event);

    await panel.startImport();

    expect(importService.importRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ skipDuplicates: true, selectedRowNumbers: [2] }),
    );
  });

  it('reflects individually unticked duplicates in the skip option', async () => {
    const rows = await load([
      row('Repeat me', 'duplicate', 2),
      row('Repeat me too', 'duplicate', 3),
    ]);

    panel.onRowSelected(rows[0], { target: { checked: false } } as unknown as Event);
    expect(panel.skipDuplicates()).toBe(false);

    panel.onRowSelected(rows[1], { target: { checked: false } } as unknown as Event);
    expect(panel.skipDuplicates()).toBe(true);
  });

  it('offers row checkboxes, the skip duplicates option and compact checkboxes in the preview', () => {
    const source = SOURCE();

    expect(source).toContain('selectedRows = signal<ReadonlySet<number>>');
    expect(source).toContain('(change)="onRowSelected(row, $event)"');
    expect(source).toContain('(change)="onToggleAllRows($event)"');
    expect(source).toContain('(change)="onSkipDuplicates($event)"');
    expect(source).toContain('(change)="onRowPriorityChange(row, $event)"');
    expect(source).toContain('(change)="onRowQuadrantChange(row, $event)"');
    expect(source).toContain('(change)="onRowRepeatChange(row, $event)"');
    expect(source).toContain('selectedRowNumbers: [...this.selectedRows()]');
    expect(source).toContain('skipDuplicates: this.skipDuplicates()');
    expect(source.replace(/\s+/g, ' ')).toContain('Untick its checkbox to leave it out.');
    expect(source.replace(/\s+/g, ' ')).toContain(
      'Skip these {{ data.duplicateCount }} duplicate row(s) instead of importing them',
    );
    expect(source).toMatch(/\.row-checkbox\s*{\s*width:\s*16px;\s*height:\s*16px;/);
    expect(source).not.toMatch(/\.row-checkbox\s*{\s*width:\s*18px;/);
  });
});
