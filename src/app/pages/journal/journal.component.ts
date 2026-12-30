import {
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  computed,
  ElementRef,
  OnInit,
  OnDestroy,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, maxLength } from '@angular/forms/signals';
import { EditorConfig, RmNgEditor } from '@codewithrajat/rm-ng-editor';
import { DbService } from '../../core/services/db.service';
import { ThemeService } from '../../core/services/theme.service';
import { SpeechService } from '../../core/services/speech.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import {
  ExternalLinkService,
  isAllowedExternalUrl,
} from '../../core/services/external-link.service';
import { FormFieldWrapperComponent } from '../../shared/components/form-field/form-field-wrapper.component';
import { MicButtonComponent } from '../../shared/components/mic-button/mic-button.component';
import { JournalFormModel, createJournalFormDefaults } from '../../shared/models/form.models';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { VirtualWindowDirective } from '../../shared/directives/virtual-window.directive';
import { buildJournalStats } from '../../core/utils/insights.util';
import { localDayKey } from '../../core/utils/task-day.util';
import {
  countWords,
  journalHtml,
  journalText,
  sanitizeJournalHtml,
  snippet,
} from '../../core/utils/journal-content.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/journal';

interface JournalEntry {
  id: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * An entry with its plain text already worked out.
 *
 * The stored string is HTML, so every count, search and list row needs the
 * words rather than the markup. Deriving it once per entry beats running it
 * again for each of those on every keystroke.
 */
interface JournalEntryView extends JournalEntry {
  text: string;
  snippet: string;
}

const PROMPT_KEYS = ['p1', 'p2', 'p3', 'p4', 'p5'] as const;

/**
 * Highlighter colours.
 *
 * Deliberately translucent: an opaque pastel would put pale text on a pale
 * block in the dark theme. At this alpha the highlight reads as a tint behind
 * whichever text colour the theme is using.
 */
const HIGHLIGHTS = [
  { key: 'yellow', value: 'rgba(253, 230, 138, 0.45)' },
  { key: 'green', value: 'rgba(187, 247, 208, 0.45)' },
  { key: 'blue', value: 'rgba(191, 219, 254, 0.45)' },
  { key: 'rose', value: 'rgba(254, 205, 211, 0.45)' },
] as const;

function todayIso(): string {
  return localDayKey();
}

@Component({
  selector: 'app-journal',
  imports: [
    FormFieldWrapperComponent,
    MicButtonComponent,
    TooltipDirective,
    VirtualWindowDirective,
    DecimalPipe,
    RmNgEditor,
    PageHeaderComponent,
    IconComponent,
    TranslatePipe,
  ],
  // Ctrl+S saves the entry from anywhere on the page. On the host rather than
  // on the card, because a keyboard shortcut belongs to the page and the card
  // is not a focusable element.
  host: {
    '(click)': 'onPreviewClick($event)',
    '(keydown.control.s)': 'onManualSave($event)',
    '(keydown.meta.s)': 'onManualSave($event)',
  },
  templateUrl: './journal.component.html',
  styleUrl: './journal.component.css',
})
export class JournalComponent implements OnInit, OnDestroy {
  private db = inject(DbService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private theme = inject(ThemeService);
  private sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly speech = inject(SpeechService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly links = inject(ExternalLinkService);
  protected readonly i18n = inject(I18nService);
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;

  /** Fixed row height for the virtualised entry list. */
  protected readonly entryRowHeight = 56;

  readonly todayDate = todayIso();

  readonly highlights = computed(() =>
    HIGHLIGHTS.map((colour) => ({
      ...colour,
      label: this.i18n.t(`pages.journal.colors.${colour.key}`),
    })),
  );

  entries = signal<JournalEntry[]>([]);
  selectedDate = signal<string>(this.route.snapshot.paramMap.get('date') ?? this.todayDate);
  searchQuery = signal('');
  saving = signal(false);
  lastSaved = signal(false);
  /** Which half of the card is showing: the editor, or the entry read-only. */
  mode = signal<'write' | 'read'>('write');

  readonly journalModel = signal<JournalFormModel>(createJournalFormDefaults());
  readonly journalForm = form(this.journalModel, (s) => {
    maxLength(s.content, 50000, {
      message: this.i18n.t('pages.journal.validation.contentMax'),
    });
  });

  private readonly editor = viewChild(RmNgEditor);
  private readonly editorHost = viewChild<ElementRef<HTMLElement>>('journalEditorHost');

  constructor() {
    // rm-ng-editor's toolbar points aria-controls at "editor" while its editable
    // region ships without that id; attach it once rendered so the reference resolves.
    effect(() => {
      const content =
        this.editorHost()?.nativeElement.querySelector<HTMLElement>('.editor-content');
      if (content && !content.id) content.id = 'editor';
    });
  }

  placeholder = computed(() => {
    const key = PROMPT_KEYS[this.hashDate(this.selectedDate()) % PROMPT_KEYS.length];
    return this.i18n.t(`pages.journal.prompts.${key}`);
  });

  isToday = computed(() => this.selectedDate() === this.todayDate);

  selectedDateFormatted = computed(() => {
    const d = new Date(this.selectedDate() + 'T00:00:00');
    return this.i18n.formatDate(d, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  });

  /** The entry as words: what counts, searches and the empty state look at. */
  readonly plainText = computed(() => journalText(this.journalModel().content));

  hasContent = computed(() => this.plainText().length > 0);

  /**
   * The entry as markup, for both read surfaces.
   *
   * Marked trusted rather than left to Angular's sanitiser, because that
   * sanitiser drops every `style` attribute — which is exactly how the editor
   * writes colour and highlighting, so an entry would lose the formatting it
   * was given. `sanitizeJournalHtml` is the boundary instead: it removes the
   * elements that can carry script, every inline handler, `javascript:` URLs
   * (entities and odd spacing included) and the CSS that fetches or executes.
   * What it keeps is the prose and the emphasis.
   */
  previewHtml = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(journalHtml(this.journalModel().content)),
  );

  wordCount = computed(() => countWords(this.plainText()));

  readingTime = computed(() => Math.max(1, Math.round(this.wordCount() / 200)));

  /**
   * Every entry with its text worked out, then the ones that say something.
   * The old filter asked whether the stored string was blank; with markup that
   * question is wrong, because "<p><br></p>" is not blank and never said a word.
   */
  private readonly views = computed<JournalEntryView[]>(() =>
    this.entries().map((entry) => {
      const text = journalText(entry.content);
      return { ...entry, text, snippet: snippet(text) };
    }),
  );

  pastEntries = computed(() => this.views().filter((entry) => entry.text.length > 0));

  /** Same engine the Analytics page uses, so the numbers always agree. */
  readonly stats = computed(() =>
    buildJournalStats(
      this.pastEntries().map((entry) => ({ date: entry.date, content: entry.text })),
      new Date(),
      12,
      this.i18n.locale(),
    ),
  );

  private readonly rhythmMax = computed(() =>
    Math.max(1, ...this.stats().weeks.map((week) => week.words)),
  );

  /** One line that says what the journaling pattern actually is. */
  readonly reading = computed(() => {
    const stats = this.stats();
    const parts: string[] = [];
    if (stats.consistencyPercent >= 60) {
      parts.push(
        this.i18n.t('pages.journal.reading.consistencyHigh', {
          percent: stats.consistencyPercent,
        }),
      );
    } else if (stats.consistencyPercent > 0) {
      parts.push(
        this.i18n.t('pages.journal.reading.consistencySome', {
          percent: stats.consistencyPercent,
        }),
      );
    }
    if (stats.bestWeekday) {
      parts.push(
        this.i18n.t('pages.journal.reading.bestWeekday', {
          weekday: stats.bestWeekday.label,
          words: stats.bestWeekday.averageWords,
        }),
      );
    }
    if (stats.longestStreak > 1) {
      parts.push(this.i18n.t('pages.journal.reading.longestStreak', { days: stats.longestStreak }));
    }
    return parts.join(' ');
  });

  /**
   * The editor's configuration.
   *
   * Recomputed when the day changes (the prompt is part of the placeholder) and
   * when the theme does: the editor keeps its own light and dark palettes and
   * cannot see the `theme-light` class this app puts on `<html>`.
   *
   * The journaling toolbar is deliberately short — emphasis, headings, lists,
   * alignment, colour, links, undo — because a journal is prose. Tables, media
   * embeds and the HTML source view are not offered, and neither is the
   * library's own word counter, which would sit under a footer that already
   * states the same numbers.
   */
  readonly editorConfig = computed<EditorConfig>(() => ({
    placeholder: this.placeholder(),
    height: 'clamp(300px, 46vh, 640px)',
    maxHeight: 'clamp(360px, 60vh, 760px)',
    showToolbar: true,
    theme: { mode: this.theme.effective() },
    validation: {
      showWordCount: false,
      showCharacterCount: false,
      showReadingTime: false,
    },
    fullScreen: {
      enabled: true,
      hideToolbarInFullScreen: false,
      exitOnEscape: true,
      distractionFree: false,
    },
    toolbarConfig: {
      showTextFormatting: true,
      showBold: true,
      showItalic: true,
      showUnderline: true,
      showStrikethrough: true,
      showScriptFormatting: false,
      showFontControls: false,
      showColorControls: true,
      showTextColor: true,
      showHeadings: true,
      showBlockFormatting: false,
      showAlignment: true,
      showLists: true,
      showIndent: true,
      showUndoRedo: true,
      showClearFormatting: true,
      showPageBreak: false,
      showSectionDivider: false,
      showLinkMedia: true,
      showInsertLink: true,
      showEditLink: false,
      showRemoveLink: false,
      showLinkTarget: false,
      showInsertImage: false,
      showInsertVideo: false,
      showInsertAudio: false,
      showMediaEmbed: false,
      showSpellCheck: false,
      showValidation: false,
      showViewMode: true,
      showThemeToggle: false,
      showFullScreen: true,
      showDistractionFree: true,
      showTable: false,
      showAccessibility: true,
      showHtmlEdit: false,
      showKeyboardShortcuts: true,
    },
  }));

  protected weekPercent(words: number): number {
    return (words / this.rhythmMax()) * 100;
  }

  filteredEntries = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return this.pastEntries();
    return this.pastEntries().filter((e) => e.text.toLowerCase().includes(q));
  });

  streak = computed(() => {
    const dates = new Set(this.pastEntries().map((e) => e.date));
    let count = 0;
    const cursor = new Date();
    for (;;) {
      const iso = cursor.toISOString().slice(0, 10);
      if (!dates.has(iso)) break;
      count++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  });

  async ngOnInit(): Promise<void> {
    await this.db.init();
    const all = await this.db.getJournalEntries();
    this.entries.set(all);
    this.loadEntryForSelectedDate();
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const date = params.get('date') ?? this.todayDate;
      if (date !== this.selectedDate()) {
        if (this.saveTimeout) {
          clearTimeout(this.saveTimeout);
          this.save();
        }
        this.selectedDate.set(date);
        this.loadEntryForSelectedDate();
      }
    });
  }

  ngOnDestroy(): void {
    this.speech.stopOwner('journal-entry');
    // A save that is still waiting out its debounce is written rather than
    // dropped: the entry was typed, so it is an entry.
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.save();
    }
  }

  /** The editor reports every keystroke; the model is what everything reads. */
  onEditorChange(html: string): void {
    this.journalModel.set({ content: html });
    this.onContentChange();
  }

  /**
   * Opens links inside rendered journal entries outside the app instead of
   * letting the webview navigate away from DeepWork. The URL is resolved and
   * checked against the same scheme allowlist the Rust opener uses.
   */
  protected onPreviewClick(event: MouseEvent): void {
    const element = event.target instanceof Element ? event.target : null;
    if (!element?.closest('.preview-surface')) return;
    const anchor = element.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    if (event.defaultPrevented || event.button !== 0) return;
    // Modified clicks keep their browser meaning (new tab/window).
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    const raw = anchor.getAttribute('href') ?? '';
    if (!raw || raw.startsWith('#')) return;
    let resolved: string;
    try {
      resolved = new URL(raw, document.baseURI).href;
    } catch {
      return;
    }
    if (!isAllowedExternalUrl(resolved)) return;
    if (this.links.isDesktopApp) {
      void this.links.open(resolved);
      return;
    }
    if (resolved.startsWith('mailto:')) {
      globalThis.location?.assign(resolved);
      return;
    }
    globalThis.open?.(resolved, '_blank', 'noopener,noreferrer');
  }

  /** Marks the field touched so the length error, if any, can be shown. */
  onEditorBlur(): void {
    this.journalForm.content().markAsTouched();
  }

  /**
   * Paints the selection.
   *
   * `hiliteColor` is the command that sets a background — `foreColor` is the
   * one the toolbar's colour picker already uses for the text itself. The
   * editor re-reads its own DOM after any command, so the model (and therefore
   * the preview and the next save) sees the highlight without anything else
   * being wired up. The swatches cancel `mousedown` so the selection the user
   * made is still there when the command runs.
   */
  highlight(colour: string): void {
    this.editor()?.execCommand('hiliteColor', colour);
  }

  /**
   * Inserts one finished phrase at the editor's caret.
   *
   * The journal's editor is a contenteditable surface, not an input, so the
   * field helper used by the task form does not apply. The microphone's
   * `mousedown` is prevented, which is what keeps the editor's focus and
   * selection while the button is pressed. The fallback below covers the one
   * other case — a user who presses the mic before ever clicking into the
   * entry — by placing the caret at the end so the words still land somewhere
   * visible.
   */
  onJournalDictation(text: string): void {
    const phrase = text.replace(/\s+/g, ' ').trim();
    if (!phrase) return;
    this.focusEditorForDictation();
    this.editor()?.execCommand('insertText', `${phrase} `);
  }

  private focusEditorForDictation(): void {
    const host = this.editorHost()?.nativeElement;
    const content = host?.querySelector<HTMLElement>('.editor-content');
    if (!content || document.activeElement === content) return;

    content.focus();
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && content.contains(selection.anchorNode)) return;

    const range = document.createRange();
    range.selectNodeContents(content);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  private loadEntryForSelectedDate(): void {
    // A microphone still listening against the previous day's entry would write
    // into the wrong entry, so changing the day ends the session first.
    this.speech.stopOwner('journal-entry');
    const entry = this.entries().find((e) => e.date === this.selectedDate());
    // Stored entries are markup, except the ones written before the editor.
    this.journalModel.set({ content: entry ? journalHtml(entry.content) : '' });
    this.lastSaved.set(false);
  }

  setMode(mode: 'write' | 'read'): void {
    if (mode === 'read') this.speech.stopOwner('journal-entry');
    this.mode.set(mode);
  }

  onContentChange(): void {
    this.lastSaved.set(false);
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(() => this.save(), 1000);
  }

  onManualSave(event: Event): void {
    event.preventDefault();
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.save();
  }

  async save(): Promise<void> {
    this.saving.set(true);
    const date = this.selectedDate();
    const html = sanitizeJournalHtml(this.journalModel().content);
    // Nothing written is nothing stored: an emptied editor must not leave an
    // entry behind that counts a day and previews as a blank paragraph.
    const content = journalText(html).length > 0 ? html : '';
    const existing = this.entries().find((e) => e.date === date);
    const entry: JournalEntry = {
      id: existing?.id ?? crypto.randomUUID(),
      date,
      content,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.db.saveJournalEntry(entry);
    // Update local state
    const all = this.entries().filter((e) => e.date !== date);
    all.unshift(entry);
    all.sort((a, b) => b.date.localeCompare(a.date));
    this.entries.set(all);
    this.saving.set(false);
    this.lastSaved.set(true);
  }

  selectEntry(entry: JournalEntry): void {
    this.router.navigate(['/journal', entry.date]);
  }

  goToDay(offset: number): void {
    const d = new Date(this.selectedDate() + 'T00:00:00');
    d.setDate(d.getDate() + offset);
    const iso = localDayKey(d);
    if (iso > this.todayDate) return;
    this.router.navigate(['/journal', iso]);
  }

  goToToday(): void {
    this.router.navigate(['/journal']);
  }

  /**
   * The header's one-tap way into writing: today, in write mode, scrolled to
   * the editor. When today is already the day on screen, the click still puts
   * the carets where the action promised instead of doing nothing.
   */
  startToday(): void {
    this.setMode('write');
    if (!this.isToday()) {
      this.goToToday();
      return;
    }
    this.editorHost()?.nativeElement.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
    queueMicrotask(() => {
      const editor = this.editorHost()?.nativeElement.querySelector(
        '[contenteditable="true"]',
      ) as HTMLElement | null;
      editor?.focus();
    });
  }

  onSearch(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  clearSearch(): void {
    this.searchQuery.set('');
  }

  async confirmDelete(): Promise<void> {
    if (!this.hasContent()) return;
    const confirmed = await this.confirmDialog.confirm({
      tone: 'danger',
      title: this.i18n.t('pages.journal.deleteDialog.title'),
      message: this.i18n.t('pages.journal.deleteDialog.message'),
      confirmLabel: this.i18n.t('pages.journal.deleteDialog.confirm'),
      cancelLabel: this.i18n.t('pages.journal.deleteDialog.cancel'),
    });
    if (!confirmed) return;
    const date = this.selectedDate();
    await this.db.deleteJournalEntry(date);
    this.entries.set(this.entries().filter((e) => e.date !== date));
    this.journalModel.set({ content: '' });
    this.lastSaved.set(false);
  }

  formatEntryDate(date: string): string {
    const d = new Date(date + 'T00:00:00');
    return new Intl.DateTimeFormat(this.i18n.locale(), {
      month: 'short',
      day: 'numeric',
    }).format(d);
  }

  private hashDate(date: string): number {
    let hash = 0;
    for (let i = 0; i < date.length; i++) hash = (hash * 31 + date.charCodeAt(i)) >>> 0;
    return hash;
  }
}
