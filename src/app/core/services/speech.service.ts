import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { NotificationService, type ToastAction } from './notification.service';
import { VoiceService } from './voice.service';
import { SoftwareGcService } from './software-gc.service';
import { VoiceBridgeService } from './voice-bridge.service';
import { VoiceCaptureService } from './voice-capture.service';
import { normalizeDictation } from '../utils/dictation.util';
import { DEFAULT_VOICE_SAMPLE_RATE } from '../utils/voice-dsp.util';
import {
  VOICE_LANGUAGE_CODES,
  type NativeVoiceEvent,
  type NativeVoiceTranscriptResult,
  type VoiceLanguageCode,
  type VoicePipelineResult,
  type VoiceQuantization,
} from '../models/voice.model';

/**
 * Browser-only voice typing.
 *
 * The feature is deliberately absent from the packaged desktop app. The desktop
 * build is a Tauri webview, and every native code path that used to exist for
 * speech has been removed from the repository; what is left here is the Web
 * Speech API a real browser exposes. {@link available} is therefore the gate the
 * UI reads, and it is false in Tauri even when the webview happens to expose the
 * API, so a native user never sees a microphone they cannot use.
 *
 * The service owns the session, not the field. It raises small final chunks —
 * one per phrase the recognizer finished — and whoever has a microphone on
 * screen decides where that phrase belongs. The chunk carries an id because
 * Angular effects may run more than once for the same signal value; a consumer
 * that remembers the last id inserts each phrase exactly once.
 *
 * Permission is asked for explicitly with `getUserMedia` before the recognizer
 * starts. That is what lets a refusal become a real message instead of a silent
 * wait: the browser reports `NotAllowedError`, the service keeps the permission
 * state, shows a card that names the site-settings fix, and leaves the mic
 * button in place for when the user comes back. Once a browser has a denial, it
 * will not ask again, so "press the mic again" is only useful after the setting
 * has been changed — the card says that too.
 */

export type SpeechPermission = 'unknown' | 'granted' | 'denied' | 'unsupported';

export type SpeechFailureCode =
  | 'unsupported'
  | 'model-missing'
  | 'permission-denied'
  | 'no-microphone'
  | 'microphone-busy'
  | 'no-speech'
  | 'network'
  | 'language-not-supported'
  | 'service-not-allowed'
  | 'unknown';

/** One thing that stopped voice typing, with the words the user should read. */
export interface SpeechFailure {
  code: SpeechFailureCode;
  title: string;
  message: string;
  /** True when the browser's site settings are the way back. */
  permissionBlocked?: boolean;
  /** Optional in-app route that explains how to fix the problem. */
  remedyRoute?: string;
}

/** A finished phrase from the recognizer, numbered so consumers apply it once. */
export interface SpeechChunk {
  id: number;
  text: string;
  /** The field that was listening when the phrase arrived. */
  owner: string;
}

/** Options for one dictation session. */
export interface SpeechStartOptions {
  /** BCP-47 language tag. Defaults to the browser's own language. */
  lang?: string;
}

/** True when the page is inside the packaged Tauri app. */
function inTauri(): boolean {
  return typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis;
}

/* ── The very small shape of the Web Speech API we need ─────────────────────
 *
 * TypeScript's DOM library ships the result and error event types but not the
 * `SpeechRecognition` constructor itself, because it is still a vendor-prefixed
 * API in most browsers. These are the members the service actually touches —
 * enough to compile without pretending the standard is finished.
 */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

/** How long the browser is given to wind a session down after `stop()`. */
const RESTART_DELAY_MS = 300;

/**
 * A limit on the automatic restarts.
 *
 * Chrome ends a continuous session when it hears nothing for a while. Starting
 * it again is what makes dictation feel continuous, but a broken engine that
 * ends immediately must not become an infinite loop.
 */
const MAX_RESTARTS = 20;

/** The vendor-prefixed constructor, read each time so tests can install one. */
function recognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof globalThis === 'undefined') return null;
  const scope = globalThis as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function unsupportedFailure(): SpeechFailure {
  return {
    code: 'unsupported',
    title: 'Voice typing is not available here',
    message:
      'This browser does not provide a speech engine, so the microphone cannot turn words into text. Chrome, Edge and Safari do; Firefox and some private browsing modes do not. Typing works as always.',
  };
}

function permissionDeniedFailure(): SpeechFailure {
  return {
    code: 'permission-denied',
    title: 'Microphone permission is blocked',
    message:
      'Microphone access is blocked, so voice typing will not work. If you declined the permission by mistake, open this site’s permissions (the padlock or site controls beside the address), set Microphone to Allow, then press the mic again. The browser will not ask a second time by itself.',
    permissionBlocked: true,
  };
}

function noMicrophoneFailure(): SpeechFailure {
  return {
    code: 'no-microphone',
    title: 'No microphone found',
    message:
      'The browser could not open a microphone. Plug one in, choose an input device in your system settings, then press the mic again.',
  };
}

function microphoneBusyFailure(): SpeechFailure {
  return {
    code: 'microphone-busy',
    title: 'The microphone is busy',
    message:
      'Another app or tab is using the microphone. Close it, or choose a different input device, then press the mic again.',
  };
}

function noSpeechFailure(): SpeechFailure {
  return {
    code: 'no-speech',
    title: 'Nothing was heard',
    message:
      'The microphone opened, but no words were recognised. Check that the right microphone is selected, then press the mic and speak a little closer.',
  };
}

function networkFailure(): SpeechFailure {
  return {
    code: 'network',
    title: 'The speech service could not be reached',
    message:
      'Your browser’s speech recognition service needs a connection on this browser. Check your connection, or keep typing — what you already wrote is safe.',
  };
}

function languageFailure(): SpeechFailure {
  return {
    code: 'language-not-supported',
    title: 'This language is not supported',
    message:
      'The browser could not recognise the language it was asked to use. Change the browser’s language or type instead.',
  };
}

function serviceNotAllowedFailure(): SpeechFailure {
  return {
    code: 'service-not-allowed',
    title: 'Voice typing was refused',
    message:
      'The browser’s speech service refused this session. Check that this site is allowed to use the microphone, then press the mic again. If it still refuses, Chrome or Edge may have the service available where this browser does not.',
    permissionBlocked: true,
  };
}

function unknownFailure(detail: string): SpeechFailure {
  const detailText = (detail ?? '').trim();
  const suffix = detailText ? ` The browser said: ${detailText}` : '';
  return {
    code: 'unknown',
    title: 'Voice typing stopped',
    message: `The recognizer ended before it could finish. Press the mic to try again.${suffix}`,
  };
}

/** Maps a `SpeechRecognitionErrorEvent.error` into something readable. */
function engineFailure(code: string, detail: string, permission: SpeechPermission): SpeechFailure {
  switch (code) {
    case 'not-allowed':
    case 'permission-denied':
      return permissionDeniedFailure();
    case 'service-not-allowed':
      return permission === 'denied' ? permissionDeniedFailure() : serviceNotAllowedFailure();
    case 'no-speech':
      return noSpeechFailure();
    case 'audio-capture':
      return noMicrophoneFailure();
    case 'network':
      return networkFailure();
    case 'language-not-supported':
      return languageFailure();
    default:
      return unknownFailure(detail || code);
  }
}

/**
 * The desktop engine has no local model pack yet. There is deliberately no
 * cloud fallback: the message names the local folder setup instead.
 */
function modelMissingFailure(reason: string | null, installSteps: string[] = []): SpeechFailure {
  const steps = installSteps.length > 0 ? ` ${installSteps.join(' ')}` : '';
  return {
    code: 'model-missing',
    title: 'Offline speech model not installed',
    message: `${reason ?? 'DeepWork could not find a local speech model on this machine.'}${steps} Open Voice & language → Local runtime status for the speech engine details. Nothing was sent to a cloud service.`,
    remedyRoute: '/voice',
  };
}

/** Microphone failures for the native offline capture path. */
function nativeCaptureFailure(error: unknown): SpeechFailure {
  const name = (error as { name?: string } | null)?.name ?? '';
  const detail = (error as { message?: string } | null)?.message ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        ...permissionDeniedFailure(),
        title: 'Microphone permission is blocked',
        message:
          'Microphone access was refused, so offline dictation cannot start. Allow microphone access for DeepWork in your system privacy settings, then press the microphone again. Audio only ever reaches the local engine.',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return noMicrophoneFailure();
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return microphoneBusyFailure();
    case 'NotSupportedError':
      return {
        code: 'unsupported',
        title: 'Microphone capture is not available here',
        message:
          detail ||
          'This system WebView did not expose a local audio input. Check that microphone access is enabled for DeepWork, or type instead — nothing was recorded.',
      };
    default:
      return unknownFailure(detail || name);
  }
}

/** Maps a `getUserMedia`/`start()` DOMException into the same vocabulary. */
function microphoneFailure(error: unknown): SpeechFailure {
  const name = (error as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return permissionDeniedFailure();
    case 'SecurityError':
      return {
        ...permissionDeniedFailure(),
        message:
          'The browser blocked the microphone on this page. Voice typing needs microphone permission and a secure page (HTTPS or localhost). Allow the microphone in this site’s settings, then press the mic again.',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return noMicrophoneFailure();
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return microphoneBusyFailure();
    case 'NotSupportedError':
      return unsupportedFailure();
    default:
      return unknownFailure((error as { message?: string } | null)?.message ?? '');
  }
}

@Injectable({ providedIn: 'root' })
export class SpeechService implements OnDestroy {
  private readonly notifications = inject(NotificationService);
  private readonly voice = inject(VoiceService);
  private readonly voiceBridge = inject(VoiceBridgeService);
  private readonly capture = inject(VoiceCaptureService);
  private readonly gc = inject(SoftwareGcService, { optional: true });
  private readonly gcScope = this.gc?.createScope('speech') ?? null;

  /** True in a real browser tab; false inside the Tauri desktop app. */
  get isBrowser(): boolean {
    return !inTauri();
  }

  /**
   * Whether the mic should exist at all.
   *
   * Browser: the Web Speech API constructor must exist. Desktop: the offline
   * voice pipeline is always offered, and a missing local model pack is
   * explained when the mic is pressed rather than silently hiding the feature.
   */
  get available(): boolean {
    if (this.isBrowser) return recognitionConstructor() !== null;
    return this.voice.preferences().enabled;
  }

  readonly listening = signal(false);
  readonly starting = signal(false);
  readonly permission = signal<SpeechPermission>('unknown');
  readonly owner = signal<string | null>(null);
  readonly interim = signal('');
  readonly transcript = signal('');
  readonly finalChunk = signal<SpeechChunk | null>(null);
  readonly error = signal<SpeechFailure | null>(null);
  /** Which engine is driving the current/last session. */
  readonly mode = signal<'browser' | 'native' | null>(null);
  readonly engineLabel = computed(() => {
    if (this.mode() === 'native') {
      const runtime = this.voice.runtime();
      return `Offline · ${runtime.engineName} · ${runtime.quantization.toUpperCase()}`;
    }
    return this.mode() === 'browser' ? 'Browser speech engine' : 'Offline voice ready';
  });

  private recognition: SpeechRecognitionLike | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private restartCount = 0;
  private shouldListen = false;
  private activeLanguage = 'en-US';
  private activeVoiceLanguage: VoiceLanguageCode = 'en';
  private chunkCounter = 0;
  private epoch = 0;
  private nativeActive = false;
  private unlisten: (() => void) | null = null;
  private utteranceInFlight = false;
  private pendingStopAfterUtterance = false;
  private nativeSpeechDetected = false;
  private permissionStatus: PermissionStatus | null = null;
  private permissionListener: (() => void) | null = null;
  private resourcesReleased = false;

  constructor() {
    this.gcScope?.add(() => this.releaseResources(), 'speech resources');
    if (!this.isBrowser) {
      // Offline desktop engine: microphone permission is requested by the
      // system/WebView when local capture starts, not through the browser
      // Permissions API.
      return;
    }
    void this.readPermission();
  }

  ngOnDestroy(): void {
    this.gcScope?.dispose();
    this.releaseResources();
  }

  /**
   * Deterministic disposal for the unmanaged resources this service owns:
   * the recognizer, media stream, audio graph, permission listener, native
   * event subscription, restart timer and Rust capture session. A second call
   * is a no-op, so the software-GC scope and Angular's destroy hook cannot
   * release anything twice.
   */
  private releaseResources(): void {
    if (this.resourcesReleased) return;
    this.resourcesReleased = true;
    this.shouldListen = false;
    this.clearRestart();
    this.abortRecognition();
    this.clearPermissionWatch();
    const hadNative =
      this.nativeActive ||
      this.mode() === 'native' ||
      this.utteranceInFlight ||
      this.unlisten !== null;
    this.nativeActive = false;
    this.utteranceInFlight = false;
    this.pendingStopAfterUtterance = false;
    this.detachNativeListener();
    this.capture.stop();
    if (hadNative) void this.voiceBridge.stop().catch(() => undefined);
    this.starting.set(false);
    this.listening.set(false);
    this.owner.set(null);
    this.interim.set('');
  }

  private clearPermissionWatch(): void {
    if (this.permissionStatus && this.permissionListener) {
      try {
        this.permissionStatus.onchange = null;
      } catch {
        /* the browser has already dropped the status object */
      }
    }
    this.permissionStatus = null;
    this.permissionListener = null;
  }

  /**
   * Starts a dictation session for one owner, or stops the one already running.
   *
   * `owner` is the field's own name ("task-title", "journal-entry"). Only one
   * session can be open at a time: pressing a second microphone ends the first,
   * because two recognizers competing for one device is not a feature.
   */
  async start(owner: string, options: SpeechStartOptions = {}): Promise<void> {
    const resolvedOwner = owner.trim() || 'voice-typing';
    const epoch = ++this.epoch;

    this.clearRestart();
    this.abortRecognition();
    // A new microphone takes over the one device: release any local native
    // capture/session from the previous field before starting the new one.
    if (this.nativeActive || this.mode() === 'native') {
      this.capture.stop();
      void this.voiceBridge.stop().catch(() => undefined);
      this.detachNativeListener();
      this.nativeActive = false;
    }
    this.resetSession(resolvedOwner);

    if (!this.isBrowser) {
      await this.startNative(resolvedOwner, options, epoch);
      return;
    }
    if (!this.available) {
      this.report(unsupportedFailure(), resolvedOwner);
      return;
    }

    await this.voice.ensureLoaded();
    if (epoch !== this.epoch) return;
    const permissionFailure = await this.ensureMicrophonePermission();
    // A second press, or a close, may have replaced this request while the
    // permission prompt was open. The newest request owns the microphone.
    if (epoch !== this.epoch) return;
    if (permissionFailure) {
      this.report(permissionFailure, resolvedOwner);
      return;
    }

    this.mode.set('browser');
    this.activeLanguage = options.lang?.trim() || this.preferredLanguage();
    this.activeVoiceLanguage = this.toVoiceLanguage(this.activeLanguage);
    this.voice.beginSession(this.activeVoiceLanguage);
    this.beginRecognition(resolvedOwner, this.activeLanguage, epoch);
  }

  /** Presses the same microphone: start when idle, stop when this owner is live. */
  async toggle(owner: string, options: SpeechStartOptions = {}): Promise<void> {
    if (this.owner() === owner && (this.listening() || this.starting())) {
      this.stop();
      return;
    }
    await this.start(owner, options);
  }

  /** Ends the current session and forgets everything about it but the words. */
  stop(): void {
    this.shouldListen = false;
    this.clearRestart();
    if (this.mode() === 'native' && this.nativeActive) {
      this.capture.stop();
      this.voice.clearInterim();
      this.starting.set(false);
      this.listening.set(false);
      const epoch = this.epoch;
      if (this.utteranceInFlight) {
        this.pendingStopAfterUtterance = true;
        return;
      }
      if (!this.nativeSpeechDetected) {
        // Nothing but silence went into the ring buffer. Skipping the engine
        // avoids Whisper inventing "[Music]" or a phantom sentence on a stop.
        this.finishNativeSession();
        return;
      }
      this.flushNativeUtterance(epoch, true);
      return;
    }
    this.epoch++;
    this.abortRecognition();
    this.finishSession();
  }

  /** Stops only when the given field owns the microphone. */
  stopOwner(owner: string): void {
    if (this.owner() === owner) this.stop();
  }

  /** Clears a message the user has already read. */
  clearError(): void {
    this.error.set(null);
    this.voice.errorMessage.set(null);
  }

  /** Asks the browser for its microphone permission state without prompting. */
  async refreshPermission(): Promise<SpeechPermission> {
    return this.readPermission();
  }

  /** Re-reads the local offline runtime status (refreshes the voice studio card too). */
  async refreshStatus(): Promise<void> {
    if (!this.isBrowser) await this.voice.refreshNativeStatus();
  }

  private toVoiceLanguage(tag?: string): VoiceLanguageCode {
    const code = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0];
    return VOICE_LANGUAGE_CODES.includes(code as VoiceLanguageCode)
      ? (code as VoiceLanguageCode)
      : this.voice.preferences().language;
  }

  private async startNative(
    owner: string,
    options: SpeechStartOptions,
    epoch: number,
  ): Promise<void> {
    this.mode.set('native');
    await this.voice.ensureLoaded();
    if (epoch !== this.epoch) return;
    const prefs = this.voice.preferences();
    if (!prefs.enabled) {
      this.report(
        {
          code: 'unsupported',
          title: 'Offline voice is turned off',
          message:
            'Voice input is disabled in Voice & language settings. Turn it on to dictate offline, or type instead.',
          remedyRoute: '/voice',
        },
        owner,
      );
      return;
    }

    const status = await this.voice.refreshNativeStatus();
    if (epoch !== this.epoch) return;
    if (!status?.available) {
      this.report(modelMissingFailure(status?.reason ?? null, status?.installSteps ?? []), owner);
      return;
    }

    this.activeLanguage = options.lang?.trim() || prefs.language;
    this.activeVoiceLanguage = this.toVoiceLanguage(this.activeLanguage);
    try {
      this.unlisten = await this.voiceBridge.listen((event) =>
        this.handleNativeEvent(event, epoch),
      );
    } catch {
      this.unlisten = null;
    }
    if (epoch !== this.epoch) {
      this.detachNativeListener();
      return;
    }
    try {
      await this.voiceBridge.start({
        owner,
        language: this.activeVoiceLanguage,
        sampleRate: DEFAULT_VOICE_SAMPLE_RATE,
        cacheAudio: prefs.cacheAudioEnabled,
        cacheTtlSecs: prefs.cacheRetentionMinutes * 60,
      });
    } catch (error) {
      this.detachNativeListener();
      this.report(unknownFailure(error instanceof Error ? error.message : String(error)), owner);
      return;
    }
    if (epoch !== this.epoch) {
      this.detachNativeListener();
      void this.voiceBridge.stop().catch(() => undefined);
      return;
    }

    this.nativeActive = true;
    this.shouldListen = true;
    this.utteranceInFlight = false;
    this.pendingStopAfterUtterance = false;
    this.nativeSpeechDetected = false;
    this.voice.beginSession(this.activeVoiceLanguage);
    try {
      await this.capture.start({
        echoCancellation: prefs.echoCancellation,
        noiseSuppression: prefs.noiseSuppression,
        deviceId: prefs.microphoneId === 'auto' ? undefined : prefs.microphoneId,
        targetSampleRate: DEFAULT_VOICE_SAMPLE_RATE,
        onFrame: (samples, rate) => this.handleCapturedFrame(samples, rate, epoch),
      });
    } catch (error) {
      this.nativeActive = false;
      this.shouldListen = false;
      this.detachNativeListener();
      void this.voiceBridge.stop().catch(() => undefined);
      this.report(nativeCaptureFailure(error), owner);
      return;
    }
    if (epoch !== this.epoch) {
      this.capture.stop();
      this.nativeActive = false;
      this.detachNativeListener();
      void this.voiceBridge.stop().catch(() => undefined);
      return;
    }
    this.permission.set('granted');
    this.starting.set(false);
    this.listening.set(true);
    this.voice.setSessionState('listening');
    this.voice.haptic('start');
  }

  private handleCapturedFrame(samples: Float32Array, sampleRate: number, epoch: number): void {
    if (epoch !== this.epoch || !this.shouldListen) return;
    const report = this.voice.feedAudio(samples, sampleRate);
    if (report.speechDetected || report.vadActive) this.nativeSpeechDetected = true;
    if (report.speechStart) this.voice.haptic('speech');
    if (report.speechEnd) {
      this.voice.clearInterim();
      if (this.voice.preferences().cacheAudioEnabled) {
        const pcm = this.voice.captureUtteranceBase64(10);
        if (pcm) {
          void this.voice.cacheAudioPayload(pcm, `utterance-${Date.now()}`).catch(() => undefined);
        }
      }
      this.flushNativeUtterance(epoch, false);
      return;
    }
    // Native interim previews intentionally do not call Whisper while the
    // microphone is recording: a second inference alongside capture steals CPU
    // from the WebView audio callback and garbles the very utterance it is
    // previewing. The phrase is transcribed once, when speech ends or on Stop.
  }

  private flushNativeUtterance(epoch: number, fromStop: boolean): void {
    if (this.utteranceInFlight) {
      if (fromStop) this.pendingStopAfterUtterance = true;
      return;
    }
    const pcmBase64 = this.voice.takeUtteranceBase64(10);
    this.nativeSpeechDetected = false;
    if (!pcmBase64) {
      if (fromStop) this.finishNativeSession();
      return;
    }
    this.utteranceInFlight = true;
    this.voice.clearInterim();
    this.voice.setSessionState('processing');
    const started = Date.now();
    void this.voiceBridge
      .transcribe({
        pcmBase64,
        sampleRate: DEFAULT_VOICE_SAMPLE_RATE,
        language: this.activeVoiceLanguage,
        partial: false,
      })
      .then((result) => {
        this.utteranceInFlight = false;
        if (epoch !== this.epoch) return;
        this.handleNativeFinal(result, Date.now() - started);
        if (fromStop || this.pendingStopAfterUtterance) {
          this.pendingStopAfterUtterance = false;
          this.finishNativeSession();
        } else if (this.nativeActive && this.shouldListen && epoch === this.epoch) {
          this.voice.setSessionState('listening');
        }
      })
      .catch((error: unknown) => {
        this.utteranceInFlight = false;
        if (epoch !== this.epoch) return;
        const message =
          (error instanceof Error ? error.message : String(error)) ||
          'The local engine could not transcribe this phrase.';
        this.voice.failSession(message);
        this.error.set({
          code: 'unknown',
          title: 'Local transcription stopped',
          message,
          remedyRoute: '/voice',
        });
        this.notifications.showToastMessage('Local transcription stopped', message, 'work');
        // Keep the Error state visible in the overlay until the user stops or
        // speaks again; do not silently flip back to Listening after a failure.
        if (fromStop) this.finishNativeSession();
      });
  }

  private handleNativeFinal(result: NativeVoiceTranscriptResult, fallbackLatencyMs: number): void {
    const raw = normalizeDictation(result.text);
    if (!raw) {
      this.voice.clearInterim();
      return;
    }
    const processed = this.voice.processFinalText(raw, {
      owner: this.owner() ?? 'voice-typing',
      latencyMs: result.latencyMs || fallbackLatencyMs,
      engine: 'whisper-cpp',
      model: result.model,
      quantization: this.voice.runtime().quantization as VoiceQuantization,
    });
    this.applyPipelineResult(processed, this.owner() ?? 'voice-typing');
  }

  private handleNativeEvent(event: NativeVoiceEvent, epoch: number): void {
    if (epoch !== this.epoch) return;
    switch (event.kind) {
      case 'partial': {
        const text = normalizeDictation(event.text);
        if (text && this.listening()) this.voice.setInterim(text);
        break;
      }
      case 'final': {
        const runtime = this.voice.runtime();
        this.handleNativeFinal(
          {
            text: event.text,
            latencyMs: event.latencyMs ?? 0,
            engine: 'whisper-cpp',
            model: runtime.modelName,
            language: this.activeVoiceLanguage,
            audioMs: 0,
          },
          event.latencyMs ?? 0,
        );
        if (this.nativeActive && this.shouldListen && epoch === this.epoch) {
          this.voice.setSessionState('listening');
        }
        break;
      }
      case 'error': {
        const failure: SpeechFailure = {
          code: 'unknown',
          title: 'Local voice engine stopped',
          message: event.message,
          remedyRoute: '/voice',
        };
        this.error.set(failure);
        this.voice.failSession(event.message);
        this.notifications.showToastMessage(failure.title, failure.message, 'work');
        break;
      }
      case 'stopped': {
        if (!this.shouldListen && this.nativeActive) this.finishNativeSession();
        break;
      }
      default:
        break;
    }
  }

  private applyPipelineResult(result: VoicePipelineResult, owner: string): void {
    this.transcript.update((current) => (current ? `${current} ${result.text}` : result.text));
    this.interim.set('');
    this.voice.clearInterim();
    this.activeVoiceLanguage = this.voice.activeLanguage();
    if (result.intent.kind === 'stop') {
      this.stop();
      return;
    }
    if (result.intent.kind !== 'dictate') {
      void this.voice.executeIntent(result.intent).then(() => {
        this.activeVoiceLanguage = this.voice.activeLanguage();
      });
      return;
    }
    this.finalChunk.set({ id: ++this.chunkCounter, text: result.text, owner });
  }

  private detachNativeListener(): void {
    const unlisten = this.unlisten;
    this.unlisten = null;
    if (!unlisten) return;
    try {
      unlisten();
    } catch {
      /* already detached */
    }
  }

  private finishNativeSession(): void {
    const hadError = this.voice.sessionState() === 'error';
    this.nativeActive = false;
    this.shouldListen = false;
    this.nativeSpeechDetected = false;
    this.pendingStopAfterUtterance = false;
    this.utteranceInFlight = false;
    this.detachNativeListener();
    this.capture.stop();
    void this.voiceBridge.stop().catch(() => undefined);
    this.epoch++;
    this.starting.set(false);
    this.listening.set(false);
    this.owner.set(null);
    this.interim.set('');
    this.voice.clearInterim();
    if (!hadError && this.voice.sessionState() !== 'error') {
      this.voice.setSessionState(this.voice.transcript() ? 'completed' : 'idle');
    }
  }

  private resetSession(owner: string): void {
    this.owner.set(owner);
    this.listening.set(false);
    this.starting.set(true);
    this.interim.set('');
    this.transcript.set('');
    this.finalChunk.set(null);
    this.error.set(null);
    this.restartCount = 0;
    this.shouldListen = false;
    this.nativeActive = false;
    this.nativeSpeechDetected = false;
    this.utteranceInFlight = false;
    this.pendingStopAfterUtterance = false;
    this.mode.set(null);
  }

  private beginRecognition(owner: string, language: string, epoch: number): void {
    if (epoch !== this.epoch) return;
    const Constructor = recognitionConstructor();
    if (!Constructor) {
      this.report(unsupportedFailure(), owner);
      return;
    }

    let recognition: SpeechRecognitionLike;
    try {
      recognition = new Constructor();
    } catch {
      this.report(unsupportedFailure(), owner);
      return;
    }

    this.recognition = recognition;
    this.shouldListen = true;
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (epoch !== this.epoch) return;
      this.starting.set(false);
      this.listening.set(true);
      if (this.voice.sessionState() !== 'processing') this.voice.setSessionState('listening');
    };
    recognition.onresult = (event) => {
      if (epoch !== this.epoch) return;
      this.handleResult(event, owner);
    };
    recognition.onerror = (event) => {
      if (epoch !== this.epoch) return;
      this.handleError(event, owner);
    };
    recognition.onend = () => {
      if (epoch !== this.epoch) return;
      this.handleEnd(owner, epoch);
    };

    try {
      recognition.start();
      this.starting.set(false);
      this.listening.set(true);
      if (this.voice.sessionState() !== 'processing') this.voice.setSessionState('listening');
    } catch (error) {
      this.recognition = null;
      this.shouldListen = false;
      try {
        recognition.abort();
      } catch {
        /* already gone */
      }
      this.report(microphoneFailure(error), owner);
    }
  }

  private handleResult(event: SpeechRecognitionEventLike, owner: string): void {
    let interim = '';
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      if (!result) continue;
      const text = result[0]?.transcript ?? '';

      if (result.isFinal) {
        const phrase = normalizeDictation(text);
        if (!phrase) continue;
        const processed = this.voice.processFinalText(phrase, {
          owner,
          latencyMs: 0,
          engine: 'browser',
          model: 'web-speech',
        });
        this.applyPipelineResult(processed, owner);
      } else {
        interim += ` ${text}`;
      }
    }
    const pending = normalizeDictation(interim);
    this.interim.set(pending);
    if (pending) this.voice.setInterim(pending);
    else if (this.voice.interim()) this.voice.clearInterim();
    if (this.listening() && this.voice.sessionState() === 'completed') {
      this.voice.setSessionState('listening');
    }
  }

  private handleError(event: SpeechRecognitionErrorEventLike, owner: string): void {
    this.shouldListen = false;
    this.clearRestart();

    // An abort is how the app itself ends a session — either a press on Stop or
    // a new microphone taking over. It is not a failure to report.
    if (event.error === 'aborted') {
      this.finishSession();
      return;
    }

    const failure = engineFailure(event.error, event.message, this.permission());
    if (failure.code === 'permission-denied') this.permission.set('denied');

    const recognition = this.recognition;
    this.recognition = null;
    try {
      recognition?.abort();
    } catch {
      /* already gone */
    }
    this.report(failure, owner);
  }

  private handleEnd(owner: string, epoch: number): void {
    if (epoch !== this.epoch) return;

    if (this.shouldListen && !this.error()) {
      if (this.restartCount >= MAX_RESTARTS) {
        this.shouldListen = false;
        this.finishSession();
        return;
      }
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        if (epoch !== this.epoch || !this.shouldListen) return;
        this.restartCount++;
        this.beginRecognition(owner, this.activeLanguage, epoch);
      }, RESTART_DELAY_MS);
      return;
    }

    this.finishSession();
  }

  private finishSession(): void {
    this.recognition = null;
    this.shouldListen = false;
    this.starting.set(false);
    this.listening.set(false);
    this.interim.set('');
    this.owner.set(null);
    this.voice.clearInterim();
    this.voice.resetPipeline();
    if (this.voice.sessionState() !== 'error') {
      this.voice.setSessionState(this.voice.transcript() ? 'completed' : 'idle');
    }
  }

  private abortRecognition(): void {
    const recognition = this.recognition;
    this.recognition = null;
    if (!recognition) return;
    try {
      recognition.abort();
    } catch {
      /* already gone */
    }
  }

  private clearRestart(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private preferredLanguage(): string {
    try {
      return globalThis.navigator?.language || 'en-US';
    } catch {
      return 'en-US';
    }
  }

  private async readPermission(): Promise<SpeechPermission> {
    if (!this.isBrowser) {
      this.permission.set('unsupported');
      return 'unsupported';
    }

    const permissions = globalThis.navigator?.permissions;
    if (!permissions?.query) return this.permission();

    try {
      const status = await permissions.query({ name: 'microphone' });
      const state = this.toPermission(status.state);
      this.permission.set(state);
      if (this.permissionStatus !== status) {
        this.clearPermissionWatch();
        this.permissionStatus = status;
        this.permissionListener = () => this.permission.set(this.toPermission(status.state));
        status.onchange = this.permissionListener;
      }
      return state;
    } catch {
      // Firefox, some embedded browsers and older Safari do not expose the
      // microphone permission here. Asking `getUserMedia` is the fallback.
      return this.permission();
    }
  }

  private toPermission(state: PermissionState): SpeechPermission {
    if (state === 'granted' || state === 'denied') return state;
    return 'unknown';
  }

  private async ensureMicrophonePermission(): Promise<SpeechFailure | null> {
    const permission = await this.readPermission();
    if (permission === 'denied') return permissionDeniedFailure();

    // Already allowed: go straight to the recognizer. This matters in Safari,
    // where `start()` must stay close to the user's press.
    if (permission === 'granted') return null;

    const media = globalThis.navigator?.mediaDevices;
    if (!media?.getUserMedia) {
      // No explicit permission API: let the recognizer ask in its own way. A
      // refusal still arrives as a `not-allowed` error and is reported there.
      return null;
    }

    try {
      const stream = await media.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      this.permission.set('granted');
      return null;
    } catch (error) {
      return microphoneFailure(error);
    }
  }

  private report(failure: SpeechFailure, owner: string): void {
    if (failure.code === 'permission-denied') this.permission.set('denied');
    this.error.set(failure);
    this.starting.set(false);
    this.listening.set(false);
    this.interim.set('');
    this.owner.set(null);
    this.shouldListen = false;
    this.clearRestart();
    this.voice.failSession(failure.message);

    this.notifications.showToastMessage(
      failure.title,
      failure.message,
      'work',
      null,
      this.retryActions(failure, owner),
    );
  }

  private retryActions(failure: SpeechFailure, owner: string): ToastAction[] {
    if (failure.code === 'unsupported' || failure.code === 'model-missing') return [];
    return [
      {
        label: 'Try again',
        primary: true,
        run: () => this.start(owner),
      },
    ];
  }
}
