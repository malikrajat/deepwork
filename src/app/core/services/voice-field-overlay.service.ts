import { DestroyRef, Injectable, computed, effect, inject } from '@angular/core';
import { I18nService } from './i18n.service';
import { SpeechService } from './speech.service';
import { insertDictationIntoField } from '../utils/dictation.util';
import '../i18n/packs/shared';

type TextField = HTMLInputElement | HTMLTextAreaElement;

interface FieldEntry {
  readonly input: TextField;
  readonly button: HTMLButtonElement;
  readonly owner: string;
  readonly host: HTMLElement;
}

const OWNER_PREFIX = 'inline-voice-';
const BUTTON_CLASS = 'voice-field-mic';
const HOST_CLASS = 'voice-field-host';
const HOST_MIC_SELECTOR = '.mic, app-mic-button';
const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel']);

/**
 * Puts the same voice-typing microphone in every text field in the app.
 *
 * The task, journal and quick-add forms already had a hand-written microphone.
 * Every other editable text field did not, so the feature disappeared the
 * moment a user moved to Goals, Notes, Contact or a settings field. This
 * coordinator watches the rendered page and adds the identical microphone to
 * any eligible input or textarea that does not already own one.
 *
 * The button is painted inside the field's existing parent rather than wrapping
 * or moving the input. That is deliberate: no form layout, Angular binding or
 * signal-form listener has to change, and the field keeps its own DOM identity.
 * A small listener puts the dictated phrase at the field's caret using the same
 * helper as the hand-written microphones.
 */
@Injectable({ providedIn: 'root' })
export class VoiceFieldOverlayService {
  private readonly speech = inject(SpeechService);
  private readonly i18n = inject(I18nService);

  /** Reactive because `SpeechService.available` reads the loaded voice prefs. */
  private readonly canDictate = computed(() => this.speech.available);

  private readonly entries = new Map<TextField, FieldEntry>();
  private readonly byOwner = new Map<string, FieldEntry>();
  private readonly hostCounts = new Map<HTMLElement, number>();
  private readonly positionedHosts = new Set<HTMLElement>();
  private readonly documentRef = typeof document === 'undefined' ? null : document;
  private readonly windowRef = typeof window === 'undefined' ? null : window;

  private observer: MutationObserver | null = null;
  private layoutObserver: ResizeObserver | null = null;
  private started = false;
  private sequence = 0;
  private scanQueued = false;
  private readonly listeners = new AbortController();

  constructor() {
    effect(() => {
      this.canDictate();
      this.scheduleScan();
    });

    effect(() => {
      const chunk = this.speech.finalChunk();
      if (!chunk) return;
      const entry = this.byOwner.get(chunk.owner);
      if (!entry) return;
      insertDictationIntoField(
        entry.input,
        chunk.text,
        entry.input.maxLength > 0 ? entry.input.maxLength : Number.MAX_SAFE_INTEGER,
      );
    });

    effect(() => {
      this.speech.owner();
      this.speech.listening();
      this.speech.starting();
      this.speech.permission();
      this.i18n.locale();
      this.updateStates();
      this.updateLabels();
    });

    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Begins watching the rendered app. Safe to call more than once. */
  start(): void {
    const documentRef = this.documentRef;
    const windowRef = this.windowRef;
    if (this.started || !documentRef?.body || !windowRef) return;
    this.started = true;

    this.observer = new MutationObserver(() => this.scheduleScan());
    this.observer.observe(documentRef.body, { childList: true, subtree: true });

    if (typeof ResizeObserver !== 'undefined') {
      this.layoutObserver = new ResizeObserver(() => this.positionAll());
    }

    const options = { capture: true, passive: true, signal: this.listeners.signal };
    windowRef.addEventListener('resize', () => this.positionAll(), options);
    documentRef.addEventListener('scroll', () => this.positionAll(), options);
    // Opening a <details> or moving to a field does not always add a node, so
    // rescan and recompute positions for those state changes as well.
    documentRef.addEventListener('toggle', () => this.refresh(), options);
    documentRef.addEventListener('focusin', () => this.refresh(), options);
    this.scheduleScan();
  }

  private stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.layoutObserver?.disconnect();
    this.layoutObserver = null;
    this.listeners.abort();
    this.removeAll();
    this.started = false;
  }

  private refresh(): void {
    this.scheduleScan();
    this.positionAll();
  }

  private scheduleScan(): void {
    if (this.scanQueued || !this.started) return;
    this.scanQueued = true;
    const run = () => {
      this.scanQueued = false;
      this.scan();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      setTimeout(run, 0);
    }
  }

  private scan(): void {
    const documentRef = this.documentRef;
    if (!documentRef || !this.started) return;
    if (!this.canDictate()) {
      this.removeAll();
      return;
    }

    const fields = Array.from(documentRef.querySelectorAll<TextField>('input, textarea'));
    const current = new Set(fields);
    for (const input of Array.from(this.entries.keys())) {
      if (!current.has(input) || !input.isConnected || !this.isEligible(input)) {
        this.removeField(input);
      }
    }
    for (const input of fields) {
      if (!this.entries.has(input) && this.isEligible(input)) this.addField(input);
    }
    this.updateStates();
    this.updateLabels();
    this.positionAll();
  }

  private isEligible(input: TextField): boolean {
    if (!input.isConnected || input.disabled || input.readOnly) return false;
    if (input.dataset['noDictation'] !== undefined) return false;
    if (input.closest('[data-no-dictation]')) return false;
    const id = input.id.toLowerCase();
    if (id.startsWith('g-recaptcha-response') || id.startsWith('h-captcha-response')) return false;
    if (
      input.closest(
        '[hidden], [aria-hidden="true"], .g-recaptcha, .h-captcha, .grecaptcha-badge, .h-captcha-response',
      )
    ) {
      return false;
    }

    if (input instanceof HTMLTextAreaElement) return true;
    if (!TEXT_TYPES.has((input.type || 'text').toLowerCase())) return false;

    const host = input.parentElement;
    if (!host) return false;
    // The hand-written microphones already look after their fields. Don't paint
    // a second one beside them.
    return !Array.from(host.children).some(
      (child) => child !== input && child.matches(HOST_MIC_SELECTOR),
    );
  }

  private addField(input: TextField): void {
    const documentRef = this.documentRef;
    const host = input.parentElement;
    const windowRef = this.windowRef;
    if (!documentRef || !host || !windowRef) return;

    const owner = `${OWNER_PREFIX}${++this.sequence}`;
    const button = documentRef.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.dataset['voiceFieldMic'] = owner;
    button.innerHTML = [
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"',
      ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '<rect x="9" y="2" width="6" height="11" rx="3"></rect>',
      '<path d="M5 10a7 7 0 0 0 14 0"></path>',
      '<line x1="12" y1="19" x2="12" y2="22"></line>',
      '<line x1="8" y1="22" x2="16" y2="22"></line>',
      '</svg><span class="voice-field-pulse" aria-hidden="true"></span>',
    ].join('');
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // If the user pressed the microphone before focusing the field, put the
      // caret at the end of the existing text. A field that already has focus
      // keeps the selection the user made.
      if (this.documentRef?.activeElement !== input) {
        input.focus();
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }
      void this.speech.toggle(owner);
    });

    const hostWasStatic = windowRef.getComputedStyle(host).position === 'static';
    const count = this.hostCounts.get(host) ?? 0;
    if (count === 0) {
      host.classList.add(HOST_CLASS);
      if (hostWasStatic) {
        host.style.setProperty('position', 'relative');
        this.positionedHosts.add(host);
      }
    }
    this.hostCounts.set(host, count + 1);

    input.style.setProperty('padding-inline-end', '40px');
    input.classList.add('voice-field-input');
    host.appendChild(button);
    this.layoutObserver?.observe(input);

    const entry: FieldEntry = { input, button, owner, host };
    this.entries.set(input, entry);
    this.byOwner.set(owner, entry);
    this.updateButtonState(entry);
  }

  private removeField(input: TextField): void {
    const entry = this.entries.get(input);
    if (!entry) return;
    this.entries.delete(input);
    this.byOwner.delete(entry.owner);
    entry.button.remove();
    this.layoutObserver?.unobserve(input);
    entry.input.style.removeProperty('padding-inline-end');
    entry.input.classList.remove('voice-field-input');

    const count = this.hostCounts.get(entry.host) ?? 1;
    if (count <= 1) {
      this.hostCounts.delete(entry.host);
      entry.host.classList.remove(HOST_CLASS);
      if (this.positionedHosts.delete(entry.host)) {
        entry.host.style.removeProperty('position');
      }
    } else {
      this.hostCounts.set(entry.host, count - 1);
    }
  }

  private removeAll(): void {
    for (const input of Array.from(this.entries.keys())) this.removeField(input);
    this.hostCounts.clear();
    this.positionedHosts.clear();
  }

  private positionAll(): void {
    for (const entry of this.entries.values()) this.position(entry);
  }

  private position(entry: FieldEntry): void {
    if (!entry.input.isConnected || !entry.button.isConnected) return;
    const hostRect = entry.host.getBoundingClientRect();
    const inputRect = entry.input.getBoundingClientRect();
    if (hostRect.width <= 0 || inputRect.width <= 0 || inputRect.height <= 0) return;

    const buttonSize = 32;
    const rawTop =
      entry.input instanceof HTMLTextAreaElement
        ? inputRect.top - hostRect.top + 6
        : inputRect.top - hostRect.top + (inputRect.height - buttonSize) / 2;
    const top = Math.max(2, Math.min(rawTop, hostRect.height - buttonSize - 2));
    const right = Math.max(4, hostRect.right - inputRect.right + 4);
    entry.button.style.setProperty('top', `${top}px`);
    entry.button.style.setProperty('right', `${right}px`);
  }

  private updateStates(): void {
    for (const entry of this.entries.values()) this.updateButtonState(entry);
  }

  private updateButtonState(entry: FieldEntry): void {
    const mine = this.speech.owner() === entry.owner;
    entry.button.classList.toggle('is-active', mine && this.speech.listening());
    entry.button.classList.toggle('is-starting', mine && this.speech.starting());
    entry.button.classList.toggle('is-blocked', this.speech.permission() === 'denied');
    entry.button.setAttribute(
      'aria-pressed',
      mine && (this.speech.listening() || this.speech.starting()) ? 'true' : 'false',
    );
  }

  private updateLabels(): void {
    for (const entry of this.entries.values()) {
      const mine = this.speech.owner() === entry.owner;
      let key = 'components.voice.mic.start';
      if (this.speech.permission() === 'denied') key = 'components.voice.mic.blocked';
      else if (mine && this.speech.starting()) key = 'components.voice.mic.waiting';
      else if (mine && this.speech.listening()) key = 'components.voice.mic.stop';
      const label = this.i18n.t(key);
      entry.button.setAttribute('aria-label', label);
      entry.button.title = label;
    }
  }
}
