import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { VoiceService } from '../../../core/services/voice.service';
import { SpeechService } from '../../../core/services/speech.service';
import { I18nService } from '../../../core/services/i18n.service';
import { describeVoiceIntent } from '../../../core/utils/voice-command.util';
import { voiceLanguage } from '../../../core/models/voice.model';
import { VOICE_WAVEFORM_BARS } from '../../../core/utils/voice-dsp.util';
import '../../../core/i18n/packs/shared';

/**
 * Universal offline dictation overlay.
 *
 * A non-intrusive floating pill shared by every page: live waveform, state
 * chip (Listening / Processing / Completed / Error), interim and final preview,
 * translation preview, language pair and latency. It reads the same local voice
 * signals the settings page does and never initiates capture on its own.
 */
@Component({
  selector: 'app-voice-overlay',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './voice-overlay.component.html',
  styleUrl: './voice-overlay.component.css',
})
export class VoiceOverlayComponent {
  readonly voice = inject(VoiceService);
  readonly speech = inject(SpeechService);
  protected readonly i18n = inject(I18nService);

  readonly state = computed(() => this.voice.sessionState());
  readonly descriptor = computed(() => this.voice.stateDescriptor());
  readonly stateLabel = computed(() =>
    this.i18n.t(`components.voice.states.${this.state()}.label`),
  );
  readonly listening = computed(() => this.state() === 'listening');
  readonly bars = computed<number[]>(() => {
    const waveform = this.voice.waveform();
    if (waveform.some((value) => value > 0.01)) return waveform;
    return Array.from({ length: VOICE_WAVEFORM_BARS }, (_, index) => {
      const wave = Math.abs(Math.sin((index + 1) * 1.37));
      return Math.round((0.18 + wave * 0.32) * 100) / 100;
    });
  });
  readonly engineLabel = computed(() => {
    const native = this.voice.nativeStatus();
    const runtime = this.voice.runtime();
    const engine =
      this.speech.mode() === 'native' && native?.available ? native.engine : runtime.engineName;
    const quantization = (
      native?.available ? native.quantization : runtime.quantization
    ).toUpperCase();
    return this.i18n.t('components.voice.overlay.engineLine', { engine, quantization });
  });
  readonly languageLabel = computed(() => {
    const name = (code: Parameters<typeof voiceLanguage>[0]) =>
      this.i18n.t(`components.voice.languages.${code}`, voiceLanguage(code).name);
    const source = name(this.voice.detectedLanguage());
    if (this.voice.translated()) {
      return `${source} → ${name(this.voice.targetLanguage())}`;
    }
    return source;
  });
  readonly preview = computed(() => {
    const interim = this.voice.interim();
    if (interim) return interim;
    const transcript = this.voice.transcript();
    if (transcript) return transcript;
    switch (this.state()) {
      case 'listening':
        return this.i18n.t('components.voice.overlay.previewListening');
      case 'processing':
        return this.i18n.t('components.voice.overlay.previewTranscribing');
      case 'error':
        return this.i18n.t('components.voice.overlay.previewStopped');
      default:
        return this.i18n.t('components.voice.overlay.ready');
    }
  });
  readonly intentLabel = computed(() => {
    const intent = this.voice.lastIntent();
    if (!intent || intent.kind === 'dictate') return '';
    return describeVoiceIntent(intent, this.i18n.locale());
  });
  readonly errorText = computed(
    () =>
      this.speech.error()?.message ??
      this.voice.errorMessage() ??
      this.i18n.t('components.voice.overlay.errorFallback'),
  );

  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    effect(() => {
      const state = this.state();
      const visible = this.voice.overlayVisible();
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (state === 'completed' && visible) {
        // The transcript is already inserted and the overlay is informational;
        // close it on its own so finishing dictation needs no extra click.
        closeTimer = setTimeout(() => {
          closeTimer = null;
          this.voice.dismissOverlay();
        }, 1500);
      }
    });
    this.destroyRef.onDestroy(() => {
      if (closeTimer) clearTimeout(closeTimer);
    });
  }

  barHeight(bar: number): number {
    return Math.max(12, Math.min(100, Math.round(bar * 100)));
  }

  copy(): void {
    const text = this.voice.translated() || this.voice.transcript();
    if (text) void this.voice.copyToClipboard(text);
  }
}
