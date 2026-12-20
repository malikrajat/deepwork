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
import { describeVoiceIntent } from '../../../core/utils/voice-command.util';
import { voiceLanguage } from '../../../core/models/voice.model';
import { VOICE_WAVEFORM_BARS } from '../../../core/utils/voice-dsp.util';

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
  template: `
    @if (voice.overlayVisible()) {
      <aside
        class="voice-overlay"
        [class]="'voice-overlay state-' + state()"
        role="status"
        aria-live="polite"
        aria-label="Offline voice dictation overlay"
      >
        <div class="overlay-head">
          <span class="overlay-state-mark" aria-hidden="true">
            @switch (state()) {
              @case ('listening') {
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                >
                  <rect x="9" y="2" width="6" height="11" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0" />
                  <path d="M12 19v3M8 22h8" />
                </svg>
              }
              @case ('processing') {
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                >
                  <path d="M12 3a9 9 0 1 0 9 9" />
                </svg>
              }
              @case ('completed') {
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              }
              @case ('error') {
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5M12 16h.01" />
                </svg>
              }
              @default {
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                >
                  <circle cx="12" cy="12" r="9" />
                </svg>
              }
            }
          </span>
          <span class="overlay-state-copy">
            <span class="overlay-state-label">{{ descriptor().label }}</span>
            <span class="overlay-meta">On-device only · {{ engineLabel() }}</span>
          </span>
          <span class="overlay-lang">{{ languageLabel() }}</span>
          <button
            class="overlay-close"
            type="button"
            (click)="voice.dismissOverlay()"
            aria-label="Dismiss dictation overlay"
            title="Dismiss"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div class="overlay-wave" aria-hidden="true">
          @for (bar of bars(); track $index) {
            <span
              class="wave-bar"
              [style.height.%]="barHeight(bar)"
              [style.animation-delay.ms]="$index * 45"
            ></span>
          }
        </div>

        <p class="overlay-preview" [class.is-interim]="!!voice.interim()">{{ preview() }}</p>
        @if (voice.translated()) {
          <p class="overlay-translation">{{ voice.translated() }}</p>
        }
        @if (intentLabel()) {
          <p class="overlay-intent">{{ intentLabel() }}</p>
        }
        @if (state() === 'error') {
          <p class="overlay-error">{{ errorText() }}</p>
        }

        <div class="overlay-actions">
          @if (listening()) {
            <button class="overlay-btn is-primary" type="button" (click)="speech.stop()">
              Stop
            </button>
          }
          @if (state() === 'completed' && voice.transcript()) {
            <button class="overlay-btn" type="button" (click)="copy()">Copy</button>
          }
          <a class="overlay-btn" routerLink="/voice" (click)="voice.dismissOverlay()">
            Voice studio
          </a>
          @if (voice.latencyMs() !== null) {
            <span class="overlay-latency">{{ voice.latencyMs() }} ms</span>
          }
        </div>
      </aside>
    }
  `,
  styles: [
    `
      .voice-overlay {
        position: fixed;
        left: 50%;
        bottom: calc(24px + var(--safe-bottom, 0px));
        transform: translateX(-50%);
        z-index: 1150;
        width: min(640px, calc(100vw - 48px));
        padding: 12px 14px;
        border-radius: 18px;
        border: 1px solid var(--glass-border);
        background: var(--surface-float);
        backdrop-filter: blur(var(--glass-blur));
        -webkit-backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
        color: var(--color-text-primary);
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 13px;
      }
      .voice-overlay.state-listening {
        border-color: rgba(139, 92, 246, 0.65);
        box-shadow:
          var(--glass-shadow),
          0 0 0 3px rgba(139, 92, 246, 0.14);
      }
      .voice-overlay.state-processing {
        border-color: rgba(251, 191, 36, 0.55);
      }
      .voice-overlay.state-completed {
        border-color: rgba(52, 211, 153, 0.55);
      }
      .voice-overlay.state-error {
        border-color: rgba(248, 113, 113, 0.65);
      }
      .overlay-head {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .overlay-state-mark {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        flex-shrink: 0;
        background: rgba(139, 92, 246, 0.16);
        color: #c4b5fd;
      }
      .state-listening .overlay-state-mark {
        background: rgba(139, 92, 246, 0.28);
        color: #ede9fe;
        animation: overlay-pulse 1.5s ease-in-out infinite;
      }
      .state-processing .overlay-state-mark {
        background: rgba(251, 191, 36, 0.18);
        color: #fcd34d;
      }
      .state-processing .overlay-state-mark svg {
        animation: overlay-spin 1s linear infinite;
      }
      .state-completed .overlay-state-mark {
        background: rgba(52, 211, 153, 0.18);
        color: #6ee7b7;
      }
      .state-error .overlay-state-mark {
        background: rgba(248, 113, 113, 0.18);
        color: #fca5a5;
      }
      .overlay-state-copy {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
      }
      .overlay-state-label {
        font-weight: 700;
        font-size: 13px;
        line-height: 1.25;
      }
      .overlay-meta {
        color: var(--color-text-muted);
        font-size: 12px;
        line-height: 1.3;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .overlay-lang {
        flex-shrink: 0;
        padding: 4px 8px;
        border-radius: 999px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.04);
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      .overlay-close {
        flex-shrink: 0;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--color-text-muted);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .overlay-close:hover {
        color: var(--color-text-primary);
        background: var(--glass-bg-hover);
      }
      .overlay-close:focus-visible,
      .overlay-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }
      .overlay-wave {
        display: flex;
        align-items: center;
        gap: 3px;
        height: 34px;
        padding: 4px 8px;
        border-radius: 10px;
        background: rgba(139, 92, 246, 0.08);
        border: 1px solid rgba(139, 92, 246, 0.14);
        overflow: hidden;
      }
      .wave-bar {
        flex: 1;
        min-height: 4px;
        border-radius: 999px;
        background: linear-gradient(180deg, #c4b5fd, #06b6d4);
        transform-origin: center;
        transition: height 0.12s linear;
      }
      .state-listening .wave-bar {
        animation: wave-breathe 1.1s ease-in-out infinite alternate;
      }
      .state-processing .wave-bar {
        background: linear-gradient(180deg, #fde68a, #f59e0b);
        animation: wave-breathe 0.8s ease-in-out infinite alternate;
      }
      .state-completed .wave-bar {
        background: linear-gradient(180deg, #6ee7b7, #059669);
      }
      .state-error .wave-bar {
        background: linear-gradient(180deg, #fca5a5, #dc2626);
      }
      .overlay-preview {
        margin: 0;
        font-size: 14px;
        line-height: 1.45;
        color: var(--color-text-primary);
        max-height: 62px;
        overflow-y: auto;
        overflow-wrap: anywhere;
      }
      .overlay-preview.is-interim {
        color: var(--color-text-secondary);
        font-style: italic;
      }
      .overlay-translation {
        margin: 0;
        padding-top: 6px;
        border-top: 1px dashed var(--glass-border);
        color: #a5f3fc;
        font-size: 13px;
        line-height: 1.4;
        overflow-wrap: anywhere;
      }
      .overlay-intent {
        margin: 0;
        align-self: flex-start;
        padding: 3px 8px;
        border-radius: 7px;
        background: rgba(139, 92, 246, 0.16);
        color: #ddd6fe;
        font-size: 12px;
        font-weight: 600;
      }
      .overlay-error {
        margin: 0;
        color: #fca5a5;
        font-size: 13px;
        line-height: 1.4;
      }
      .overlay-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .overlay-btn {
        appearance: none;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        color: var(--color-text-primary);
        border-radius: 9px;
        padding: 6px 12px;
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
        line-height: 1.3;
      }
      .overlay-btn:hover {
        background: var(--glass-bg-hover);
        border-color: var(--glass-border-accent);
      }
      .overlay-btn.is-primary {
        background: var(--color-accent-gradient);
        border-color: transparent;
        color: #fff;
      }
      .overlay-latency {
        margin-left: auto;
        font-family: var(--font-mono, monospace);
        color: var(--color-text-muted);
        font-size: 12px;
      }
      @keyframes overlay-pulse {
        0%,
        100% {
          box-shadow: 0 0 0 0 rgba(139, 92, 246, 0.35);
        }
        50% {
          box-shadow: 0 0 0 6px rgba(139, 92, 246, 0);
        }
      }
      @keyframes overlay-spin {
        to {
          transform: rotate(360deg);
        }
      }
      @keyframes wave-breathe {
        from {
          transform: scaleY(0.72);
          opacity: 0.78;
        }
        to {
          transform: scaleY(1.05);
          opacity: 1;
        }
      }
      @media (max-width: 720px) {
        .voice-overlay {
          width: calc(100vw - 16px);
          bottom: calc(78px + var(--safe-bottom, 0px));
          padding: 10px 12px;
        }
        .overlay-lang {
          display: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .state-listening .overlay-state-mark,
        .state-processing .overlay-state-mark svg,
        .wave-bar {
          animation: none !important;
        }
      }
    `,
  ],
})
export class VoiceOverlayComponent {
  readonly voice = inject(VoiceService);
  readonly speech = inject(SpeechService);

  readonly state = computed(() => this.voice.sessionState());
  readonly descriptor = computed(() => this.voice.stateDescriptor());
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
    if (this.speech.mode() === 'native' && native?.available) {
      return `Offline · ${native.engine} · ${native.quantization.toUpperCase()}`;
    }
    const runtime = this.voice.runtime();
    return `Offline · ${runtime.engineName} · ${runtime.quantization.toUpperCase()}`;
  });
  readonly languageLabel = computed(() => {
    const source = voiceLanguage(this.voice.detectedLanguage()).name;
    if (this.voice.translated()) {
      return `${source} → ${voiceLanguage(this.voice.targetLanguage()).name}`;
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
        return 'Listening locally — speak naturally. Audio stays in the in-memory ring buffer.';
      case 'processing':
        return 'Transcribing on this device…';
      case 'error':
        return 'Dictation stopped.';
      default:
        return 'Offline dictation is ready.';
    }
  });
  readonly intentLabel = computed(() => {
    const intent = this.voice.lastIntent();
    if (!intent || intent.kind === 'dictate') return '';
    return describeVoiceIntent(intent);
  });
  readonly errorText = computed(
    () => this.speech.error()?.message ?? this.voice.errorMessage() ?? 'Something went wrong.',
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
