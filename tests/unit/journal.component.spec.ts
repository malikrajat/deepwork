import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { JournalComponent } from '../../src/app/pages/journal/journal.component';
import { DbService } from '../../src/app/core/services/db.service';
import { ThemeService } from '../../src/app/core/services/theme.service';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { ConfirmDialogService } from '../../src/app/core/services/confirm-dialog.service';
import { ExternalLinkService } from '../../src/app/core/services/external-link.service';

describe('JournalComponent (file presence)', () => {
  it('source file should exist and export class', () => {
    const p = resolve(__dirname, '../../src/app/pages/journal/journal.component.ts');
    const src = readFileSync(p, 'utf8');
    expect(src.includes('export class JournalComponent')).toBe(true);
  });
});

type JournalEntry = {
  id: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

describe('JournalComponent behavior', () => {
  let entries: JournalEntry[];
  let db: {
    init: ReturnType<typeof vi.fn>;
    getJournalEntries: ReturnType<typeof vi.fn>;
    saveJournalEntry: ReturnType<typeof vi.fn>;
    deleteJournalEntry: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let speech: { stopOwner: ReturnType<typeof vi.fn> };
  let confirmDialog: { confirm: ReturnType<typeof vi.fn> };
  let links: { isDesktopApp: boolean; open: ReturnType<typeof vi.fn> };

  function mount(): JournalComponent {
    TestBed.configureTestingModule({
      providers: [
        { provide: DbService, useValue: db },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({}) },
            paramMap: of(convertToParamMap({})),
          },
        },
        { provide: Router, useValue: router },
        { provide: ThemeService, useValue: { effective: signal('dark') } },
        {
          provide: DomSanitizer,
          useValue: { bypassSecurityTrustHtml: (html: string) => html },
        },
        { provide: SpeechService, useValue: speech },
        { provide: ConfirmDialogService, useValue: confirmDialog },
        { provide: ExternalLinkService, useValue: links },
      ],
    });
    return TestBed.runInInjectionContext(() => new JournalComponent());
  }

  beforeEach(() => {
    entries = [];
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getJournalEntries: vi.fn(async () => entries.map((entry) => ({ ...entry }))),
      saveJournalEntry: vi.fn(async (entry: JournalEntry) => {
        entries = entries.filter((candidate) => candidate.date !== entry.date);
        entries.unshift({ ...entry });
      }),
      deleteJournalEntry: vi.fn(async (date: string) => {
        entries = entries.filter((entry) => entry.date !== date);
      }),
    };
    router = { navigate: vi.fn().mockResolvedValue(true) };
    speech = { stopOwner: vi.fn() };
    confirmDialog = { confirm: vi.fn().mockResolvedValue(true) };
    links = { isDesktopApp: false, open: vi.fn().mockResolvedValue(true) };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('loads the selected day and derives words, reading time and preview from the entry', async () => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    entries = [
      {
        id: 'entry-1',
        date: key,
        content: '<p>Hello world from the journal.</p>',
        createdAt: today.toISOString(),
        updatedAt: today.toISOString(),
      },
    ];
    const component = mount();

    await component.ngOnInit();

    expect(component.selectedDate()).toBe(key);
    expect(component.entries()).toHaveLength(1);
    expect(component.plainText()).toBe('Hello world from the journal.');
    expect(component.wordCount()).toBe(5);
    expect(component.readingTime()).toBe(1);
    expect(component.hasContent()).toBe(true);
    expect(component.previewHtml()).toBe('<p>Hello world from the journal.</p>');
    expect(component.pastEntries()).toHaveLength(1);
    expect(component.reading()).toContain('last 30 days');
  });

  it('searches past entries using rendered text, not markup', async () => {
    entries = [
      {
        id: 'entry-1',
        date: '2026-12-20',
        content: '<p>Walked by the river.</p>',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'entry-2',
        date: '2026-12-19',
        content: '<p>Read a chapter.</p>',
        createdAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:00:00.000Z',
      },
    ];
    const component = mount();
    await component.ngOnInit();

    component.onSearch({ target: { value: 'river' } } as unknown as Event);
    expect(component.searchQuery()).toBe('river');
    expect(component.filteredEntries().map((entry) => entry.date)).toEqual(['2026-12-20']);

    component.clearSearch();
    expect(component.filteredEntries()).toHaveLength(2);
  });

  it('debounces editor changes and saves the sanitised entry once the pause passes', async () => {
    vi.useFakeTimers();
    const component = mount();
    await component.ngOnInit();

    component.onEditorChange('<p>Hello <strong>world</strong></p>');
    expect(component.hasContent()).toBe(true);
    expect(db.saveJournalEntry).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);

    expect(db.saveJournalEntry).toHaveBeenCalledTimes(1);
    const saved = db.saveJournalEntry.mock.calls[0][0] as JournalEntry;
    expect(saved.content).toContain('Hello');
    expect(saved.content).toContain('<strong>world</strong>');
    expect(component.lastSaved()).toBe(true);
    expect(component.saving()).toBe(false);
    component.ngOnDestroy();
  });

  it('saves immediately on manual save and clears an emptied entry to blank content', async () => {
    const component = mount();
    await component.ngOnInit();
    const preventDefault = vi.fn();

    component.onEditorChange('<p>Draft text</p>');
    component.onManualSave({ preventDefault } as unknown as Event);
    await vi.waitFor(() => expect(db.saveJournalEntry).toHaveBeenCalledTimes(1));
    expect(preventDefault).toHaveBeenCalledTimes(1);

    component.onEditorChange('<p><br></p>');
    await component.save();
    expect((db.saveJournalEntry.mock.calls.at(-1)?.[0] as JournalEntry).content).toBe('');
  });

  it('asks before deleting, keeps the entry when declined, and removes it when confirmed', async () => {
    entries = [
      {
        id: 'entry-1',
        date: '2026-12-20',
        content: '<p>Keep me.</p>',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
    ];
    const component = mount();
    await component.ngOnInit();
    component.selectedDate.set('2026-12-20');
    component.onEditorChange('<p>Updated text</p>');

    confirmDialog.confirm.mockResolvedValueOnce(false);
    await component.confirmDelete();
    expect(db.deleteJournalEntry).not.toHaveBeenCalled();
    expect(component.hasContent()).toBe(true);

    confirmDialog.confirm.mockResolvedValueOnce(true);
    await component.confirmDelete();
    expect(db.deleteJournalEntry).toHaveBeenCalledWith('2026-12-20');
    expect(component.entries()).toHaveLength(0);
    expect(component.hasContent()).toBe(false);
  });

  it('does not ask to delete an empty entry', async () => {
    const component = mount();
    await component.ngOnInit();

    await component.confirmDelete();

    expect(confirmDialog.confirm).not.toHaveBeenCalled();
    expect(db.deleteJournalEntry).not.toHaveBeenCalled();
  });

  it('navigates between days, never into the future, and back to today', async () => {
    const component = mount();
    await component.ngOnInit();
    component.selectedDate.set(component.todayDate);

    component.goToDay(10);
    expect(router.navigate).not.toHaveBeenCalled();

    component.goToDay(-1);
    expect(router.navigate).toHaveBeenCalledWith(['/journal', expect.any(String)]);

    component.selectEntry({
      id: 'entry-1',
      date: '2026-12-20',
      content: '',
      createdAt: '',
      updatedAt: '',
    });
    expect(router.navigate).toHaveBeenLastCalledWith(['/journal', '2026-12-20']);

    component.goToToday();
    expect(router.navigate).toHaveBeenLastCalledWith(['/journal']);
  });

  it('switches write/read modes and returns to writing from the header action', async () => {
    const component = mount();
    await component.ngOnInit();

    component.setMode('read');
    expect(component.mode()).toBe('read');
    expect(speech.stopOwner).toHaveBeenCalledWith('journal-entry');

    component.startToday();
    expect(component.mode()).toBe('write');
    expect(router.navigate).not.toHaveBeenCalled();

    component.selectedDate.set('2026-12-20');
    component.startToday();
    expect(router.navigate).toHaveBeenCalledWith(['/journal']);
  });

  it('opens allowed preview links outside the app but leaves editor and modified clicks alone', async () => {
    const component = mount();
    await component.ngOnInit();
    const preview = component as unknown as {
      onPreviewClick(event: MouseEvent): void;
    };
    const surface = document.createElement('div');
    surface.className = 'preview-surface';
    const anchor = document.createElement('a');
    anchor.href = 'https://example.com/read';
    surface.appendChild(anchor);
    document.body.appendChild(surface);
    const open = vi.fn();
    vi.stubGlobal('open', open);

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(click, 'target', { value: anchor });
    preview.onPreviewClick(click);
    expect(click.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.com/read', '_blank', 'noopener,noreferrer');

    const outside = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(outside, 'target', { value: document.body });
    preview.onPreviewClick(outside);
    expect(outside.defaultPrevented).toBe(false);

    links.isDesktopApp = true;
    const desktopClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(desktopClick, 'target', { value: anchor });
    preview.onPreviewClick(desktopClick);
    expect(links.open).toHaveBeenCalledWith('https://example.com/read');

    const modified = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ctrlKey: true,
    });
    Object.defineProperty(modified, 'target', { value: anchor });
    preview.onPreviewClick(modified);
    expect(modified.defaultPrevented).toBe(false);
  });

  it('inserts dictated text through the editor and ignores empty phrases', async () => {
    const component = mount();
    await component.ngOnInit();
    const execCommand = vi.fn();
    const internals = component as unknown as {
      editor: () => { execCommand: typeof execCommand } | undefined;
    };
    vi.spyOn(internals, 'editor').mockReturnValue({ execCommand });

    component.onJournalDictation('   ');
    expect(execCommand).not.toHaveBeenCalled();

    component.onJournalDictation('  hello   world  ');
    expect(execCommand).toHaveBeenCalledWith('insertText', 'hello world ');
  });
});
