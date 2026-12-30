import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { SpeechService } from '../../../core/services/speech.service';
import { I18nService } from '../../../core/services/i18n.service';
import '../../../core/i18n/packs/shared';

/**
 * The microphone that sits inside whatever field is being written.
 *
 * It is intentionally a small button rather than a full dictation panel: the
 * text appears in the field the user was already looking at, and the button is
 * the whole interface around it. The component owns no transcript of its own —
 * the service streams final phrases and this component forwards each one, once,
 * through {@link dictation}. The field decides where a phrase belongs.
 *
 * The button does not exist outside a real browser. `speech.available` is false
 * in the packaged desktop app, so the native build never grows an input it
 * cannot honour.
 */
@Component({
  selector: 'app-mic-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mic-button.component.html',
  styleUrl: './mic-button.component.css',
})
export class MicButtonComponent {
  readonly speech = inject(SpeechService);
  protected readonly i18n = inject(I18nService);

  /** The field this microphone belongs to, e.g. "task-title". */
  readonly owner = input.required<string>();

  /** Optional visible caption. With no caption the button is the mic alone. */
  readonly label = input('');

  /** Emits every finished phrase while this component's owner is listening. */
  readonly dictation = output<string>();

  private lastChunkId = 0;

  readonly active = computed(
    () =>
      this.speech.owner() === this.owner() && (this.speech.listening() || this.speech.starting()),
  );

  readonly starting = computed(
    () => this.speech.owner() === this.owner() && this.speech.starting(),
  );

  readonly listeningNow = computed(
    () => this.speech.owner() === this.owner() && this.speech.listening(),
  );

  readonly blocked = computed(() => this.speech.permission() === 'denied');

  readonly buttonLabel = computed(() => {
    if (this.starting()) return this.i18n.t('components.voice.mic.waiting');
    if (this.active()) return this.i18n.t('components.voice.mic.stop');
    if (this.blocked()) return this.i18n.t('components.voice.mic.blocked');
    return this.label()
      ? this.i18n.t('components.voice.mic.startWith', { label: this.label() })
      : this.i18n.t('components.voice.mic.start');
  });

  constructor() {
    effect(() => {
      const chunk = this.speech.finalChunk();
      if (!chunk || chunk.id === this.lastChunkId) return;
      this.lastChunkId = chunk.id;
      if (chunk.owner !== this.owner()) return;
      this.dictation.emit(chunk.text);
    });
  }

  /**
   * Keeps the caret where the user left it.
   *
   * A normal mouse press would move focus to the button, and in a textarea that
   * loses the selection the next phrase is meant to replace. `preventDefault`
   * on `mousedown` leaves focus and the caret in the field; the `click` still
   * arrives, so the microphone still starts.
   */
  keepFocus(event: MouseEvent): void {
    event.preventDefault();
  }

  toggle(): void {
    void this.speech.toggle(this.owner());
  }
}
