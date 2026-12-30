import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { setActiveLocale } from '../../src/app/core/i18n/i18n-state';
import { signal } from '@angular/core';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { VoiceService } from '../../src/app/core/services/voice.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { DbService } from '../../src/app/core/services/db.service';
import { VoiceBridgeService } from '../../src/app/core/services/voice-bridge.service';
import { VoiceCaptureService } from '../../src/app/core/services/voice-capture.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import type {
  NativeVoiceEvent,
  NativeVoiceStatus,
  NativeVoiceTranscriptResult,
} from '../../src/app/core/models/voice.model';
import type { VoiceCaptureOptions } from '../../src/app/core/services/voice-capture.service';

const AVAILABLE_STATUS: NativeVoiceStatus = {
  available: true,
  engineId: 'whisper-cpp',
  engine: 'Whisper.cpp (local)',
  modelId: 'local:ggml-tiny-int8.bin',
  model: 'ggml-tiny-int8.bin',
  quantization: 'int8',
  accelerator: 'vulkan',
  reason: null,
  languages: ['en'],
  runtimeDir: 'C:/voice/runtime',
  modelsDir: 'C:/voice/models',
  cacheDir: 'C:/voice/cache',
  installSteps: [],
  telemetry: 'disabled',
  network: 'disabled',
};

const UNAVAILABLE_STATUS: NativeVoiceStatus = {
  ...AVAILABLE_STATUS,
  available: false,
  modelId: null,
  model: null,
  reason: 'No local speech model pack is installed yet.',
  installSteps: [
    'Place whisper-cli in C:/voice/runtime.',
    'Place ggml-tiny-int8.bin in C:/voice/models.',
  ],
};

function transcript(
  text: string,
  overrides: Partial<NativeVoiceTranscriptResult> = {},
): NativeVoiceTranscriptResult {
  return {
    text,
    latencyMs: 42,
    engine: 'Whisper.cpp (local)',
    model: 'ggml-tiny-int8.bin',
    language: 'en',
    audioMs: 640,
    ...overrides,
  };
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SpeechService (offline native desktop path)', () => {
  let service: SpeechService;
  let voice: VoiceService;
  let notifications: { showToastMessage: ReturnType<typeof vi.fn> };
  let bridge: ReturnType<typeof makeBridge>;
  let capture: ReturnType<typeof makeCapture>;
  let db: ReturnType<typeof makeDb>;
  let tasks: ReturnType<typeof makeTasks>;
  let goals: ReturnType<typeof makeGoals>;
  let capturedOptions: VoiceCaptureOptions | null;
  let captureListener: ((event: NativeVoiceEvent) => void) | null;
  let unlisten: ReturnType<typeof vi.fn>;

  function makeBridge() {
    return {
      isNative: true,
      status: vi.fn().mockResolvedValue(AVAILABLE_STATUS),
      start: vi
        .fn()
        .mockResolvedValue({ active: true, owner: 'owner', language: 'en', startedAtMs: 1 }),
      stop: vi
        .fn()
        .mockResolvedValue({ active: false, owner: null, language: 'en', startedAtMs: 1 }),
      audioChunk: vi.fn().mockResolvedValue(null),
      transcribe: vi.fn().mockResolvedValue(transcript('buy milk')),
      listen: vi.fn(async (handler: (event: NativeVoiceEvent) => void) => {
        captureListener = handler;
        return unlisten;
      }),
      cacheAudio: vi.fn(),
      cacheRead: vi.fn(),
      cacheClear: vi.fn(),
      cacheStats: vi.fn().mockResolvedValue({
        files: 0,
        bytes: 0,
        encrypted: true,
        algorithm: 'XChaCha20 + HMAC-SHA256',
        ttlSecs: 300,
      }),
    };
  }

  function makeCapture() {
    return {
      active: signal(false),
      start: vi.fn(async (options: VoiceCaptureOptions) => {
        capturedOptions = options;
        capture.active.set(true);
      }),
      stop: vi.fn(() => {
        capture.active.set(false);
      }),
    };
  }

  function makeDb() {
    return {
      getAppState: vi.fn().mockResolvedValue(null),
      setAppState: vi.fn().mockResolvedValue(undefined),
      replaceVoiceVocabulary: vi.fn().mockResolvedValue(undefined),
      seedVoiceDictionaryCache: vi.fn(async (rows: unknown[]) => rows.length),
      countVoiceDictionaryCache: vi.fn().mockResolvedValue(0),
      clearVoiceDictionaryCache: vi.fn().mockResolvedValue(undefined),
    };
  }

  function makeTasks() {
    return {
      tasks: signal([]),
      loadTasks: vi.fn().mockResolvedValue(undefined),
      createTask: vi.fn(async (data: Record<string, unknown>) => ({
        id: 'task-1',
        title: data['title'],
        priority: data['priority'],
        quadrant: data['quadrant'],
        deadline: data['deadline'],
        tags: data['tags'],
      })),
      addToToday: vi.fn().mockResolvedValue(undefined),
    };
  }

  function makeGoals() {
    return {
      goals: signal([]),
      loadGoals: vi.fn().mockResolvedValue(undefined),
      createGoal: vi.fn(async (goal: Record<string, unknown>) => goal),
    };
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
    capturedOptions = null;
    captureListener = null;
    unlisten = vi.fn();
    notifications = { showToastMessage: vi.fn() };
    bridge = makeBridge();
    db = makeDb();
    tasks = makeTasks();
    goals = makeGoals();
    capture = makeCapture();

    TestBed.configureTestingModule({
      providers: [
        SpeechService,
        VoiceService,
        { provide: NotificationService, useValue: notifications },
        { provide: DbService, useValue: db },
        { provide: VoiceBridgeService, useValue: bridge },
        { provide: VoiceCaptureService, useValue: capture },
        { provide: TaskService, useValue: tasks },
        { provide: GoalService, useValue: goals },
      ],
    });
    service = TestBed.inject(SpeechService);
    voice = TestBed.inject(VoiceService);
  });

  afterEach(() => {
    service.stop();
    TestBed.resetTestingModule();
    setActiveLocale('en-US');
    delete (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'];
    delete (navigator as unknown as Record<string, unknown>)['vibrate'];
    vi.restoreAllMocks();
  });

  function loudFrame(): Float32Array {
    return new Float32Array(320).fill(0.2);
  }

  function silentFrame(): Float32Array {
    return new Float32Array(320);
  }

  function speak(frames = 2): void {
    for (let index = 0; index < frames; index++) capturedOptions?.onFrame(loudFrame(), 16_000);
  }

  function endSpeech(): void {
    for (let index = 0; index < 12; index++) capturedOptions?.onFrame(silentFrame(), 16_000);
  }

  it('offers the microphone in the desktop app instead of hiding it', () => {
    expect(service.isBrowser).toBe(false);
    expect(service.available).toBe(true);
    expect(service.engineLabel()).toBe('Offline voice ready');
  });

  it('localises the engine label and failure copy in bundled languages', async () => {
    setActiveLocale('de-DE');
    expect(service.engineLabel()).toBe('Offline-Sprache bereit');
    setActiveLocale('fr-FR');
    expect(service.engineLabel()).toBe('Voix hors ligne prête');
    setActiveLocale('de-DE');
    bridge.status.mockResolvedValue(UNAVAILABLE_STATUS);
    await service.start('task-title');
    expect(service.error()?.title).toBe('Offline-Sprachmodell nicht installiert');
    expect(service.error()?.message).toContain('nichts an einen Cloud-Dienst');
  });

  it('explains a missing local model pack without opening the microphone or a cloud engine', async () => {
    bridge.status.mockResolvedValue(UNAVAILABLE_STATUS);
    await service.start('task-title');

    expect(service.listening()).toBe(false);
    expect(service.error()?.code).toBe('model-missing');
    expect(service.error()?.title).toBe('Offline speech model not installed');
    expect(service.error()?.message).toContain('No local speech model pack');
    expect(service.error()?.message).toContain('Nothing was sent to a cloud service');
    expect(service.error()?.remedyRoute).toBe('/voice');
    expect(capture.start).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
    expect(voice.sessionState()).toBe('error');
    expect(notifications.showToastMessage).toHaveBeenCalledWith(
      'Offline speech model not installed',
      expect.any(String),
      'work',
      null,
      [],
    );
  });

  it('explains an unreachable local bridge and respects the voice-enabled switch', async () => {
    bridge.status.mockRejectedValue(new Error('ipc missing'));
    await service.start('task-title');
    expect(service.error()?.code).toBe('model-missing');
    expect(service.error()?.message).toContain('ipc missing');

    bridge.status.mockResolvedValue(AVAILABLE_STATUS);
    await voice.ensureLoaded();
    await voice.updatePreferences({ enabled: false });
    expect(service.available).toBe(false);
    await service.start('task-title');
    expect(service.error()?.code).toBe('unsupported');
    expect(service.error()?.title).toBe('Offline voice is turned off');
    expect(capture.start).not.toHaveBeenCalled();
  });

  it('starts the local capture pipeline once the offline runtime is ready', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    await service.start('task-title', { lang: 'en-US' });

    expect(bridge.listen).toHaveBeenCalled();
    expect(bridge.start).toHaveBeenCalledWith({
      owner: 'task-title',
      language: 'en',
      sampleRate: 16_000,
      cacheAudio: false,
      cacheTtlSecs: 300,
    });
    expect(capture.start).toHaveBeenCalled();
    expect(capturedOptions?.echoCancellation).toBe(true);
    expect(capturedOptions?.noiseSuppression).toBe(true);
    expect(service.listening()).toBe(true);
    expect(service.starting()).toBe(false);
    expect(service.owner()).toBe('task-title');
    expect(service.mode()).toBe('native');
    expect(service.permission()).toBe('granted');
    expect(voice.sessionState()).toBe('listening');
    expect(service.engineLabel()).toContain('Offline · Whisper.cpp (local) · INT8');
    expect(vibrate).toHaveBeenCalled();
  });

  it('maps an unsupported requested language back to the saved voice language', async () => {
    await voice.ensureLoaded();
    await voice.updatePreferences({ language: 'hi' });
    await service.start('task-title', { lang: 'xx-YY' });
    expect(bridge.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'hi' }));
  });

  it('does not run Whisper previews while speech is active', async () => {
    await service.start('task-title');
    speak(2);
    speak(1);
    await flushAsync();
    expect(bridge.transcribe).not.toHaveBeenCalled();
    expect(voice.interim()).toBe('');
  });

  it('streams partial previews with the custom vocabulary prompt after the interval', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await voice.ensureLoaded();
    await voice.addVocabularyTerm({ term: 'Kubernetes', weight: 10 });
    bridge.transcribe.mockImplementation(async (request: { partial?: boolean }) =>
      request.partial ? transcript('review Kubernetes') : transcript('review Kubernetes now'),
    );
    await service.start('task-title');
    speak(2);
    now.mockReturnValue(1_000_800);
    speak(1);
    await flushAsync();

    expect(bridge.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({
        partial: true,
        language: 'en',
        prompt: expect.stringContaining('Kubernetes'),
      }),
    );
    expect(voice.interim()).toBe('review Kubernetes');
    expect(service.interim()).toBe('review Kubernetes');

    now.mockReturnValue(1_001_700);
    await flushAsync();
    speak(1);
    await flushAsync();
    expect(bridge.transcribe).toHaveBeenCalledTimes(2);
  });

  it('mirrors captured frames into the Rust DSP ring buffer and handles its events', async () => {
    await service.start('task-title');
    for (let index = 0; index < 14; index++) speak(1);
    expect(bridge.audioChunk).toHaveBeenCalledWith(
      expect.arrayContaining([expect.any(Number)]),
      16_000,
    );
    expect((bridge.audioChunk.mock.calls[0][0] as number[]).length).toBeGreaterThanOrEqual(4096);
    captureListener?.({ kind: 'speechStart', atMs: 1 });
    captureListener?.({ kind: 'speechEnd', atMs: 2 });
    captureListener?.({ kind: 'state', state: 'listening' });
    expect(service.listening()).toBe(true);
  });

  it('finalises a spoken phrase on VAD end and keeps listening for the next one', async () => {
    bridge.transcribe.mockResolvedValue(transcript('buy milk'));
    await service.start('task-description');
    speak(2);
    endSpeech();
    expect(bridge.transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ partial: false, language: 'en' }),
    );
    expect(voice.sessionState()).toBe('processing');
    await flushAsync();

    expect(service.finalChunk()).toMatchObject({ text: 'buy milk', owner: 'task-description' });
    expect(service.transcript()).toBe('buy milk');
    expect(service.listening()).toBe(true);
    expect(voice.sessionState()).toBe('listening');
    expect(voice.history()).toHaveLength(1);
  });

  it('caches the utterance when encrypted audio caching is enabled', async () => {
    await voice.ensureLoaded();
    await voice.updatePreferences({ cacheAudioEnabled: true });
    bridge.cacheAudio.mockResolvedValue({
      files: 1,
      bytes: 420,
      encrypted: true,
      algorithm: 'XChaCha20 + HMAC-SHA256',
      ttlSecs: 300,
    });
    bridge.transcribe.mockResolvedValue(transcript('cached words'));
    await service.start('task-title');
    speak(2);
    endSpeech();
    await flushAsync();
    expect(bridge.cacheAudio).toHaveBeenCalledWith(
      expect.objectContaining({ sampleRate: 16_000, ttlSecs: 300 }),
    );
    expect(voice.cacheStats().files).toBe(1);
  });

  it('handles command, translation and hands-free intents from native transcripts', async () => {
    bridge.transcribe.mockResolvedValue(transcript('new task buy milk by tomorrow high priority'));
    await service.start('global-voice');
    speak(2);
    endSpeech();
    await flushAsync();
    expect(tasks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Buy milk', priority: 1, tags: [] }),
    );
    expect(service.finalChunk()).toBeNull();
    expect(voice.lastIntent()?.kind).toBe('create-task');
    expect(service.listening()).toBe(true);
  });

  it('flushes the in-memory ring buffer when stopped and completes the session', async () => {
    bridge.transcribe.mockResolvedValue(transcript('dictated while stopping'));
    await service.start('quick-add-title');
    speak(1);

    service.stop();
    expect(capture.stop).toHaveBeenCalled();
    expect(service.listening()).toBe(false);
    await flushAsync();

    expect(service.finalChunk()).toMatchObject({
      text: 'dictated while stopping',
      owner: 'quick-add-title',
    });
    expect(bridge.stop).toHaveBeenCalled();
    expect(service.owner()).toBeNull();
    expect(voice.sessionState()).toBe('completed');
    expect(unlisten).toHaveBeenCalled();
  });

  it('finishes cleanly when stopped with nothing buffered', async () => {
    await service.start('task-title');
    service.stop();
    expect(bridge.stop).toHaveBeenCalled();
    expect(service.owner()).toBeNull();
    expect(service.listening()).toBe(false);
    expect(voice.sessionState()).toBe('idle');
    expect(bridge.transcribe).not.toHaveBeenCalled();
  });

  it('releases capture, listener and native session exactly once when destroyed', async () => {
    await service.start('task-title');
    expect(service.listening()).toBe(true);

    service.ngOnDestroy();

    expect(service.listening()).toBe(false);
    expect(service.owner()).toBeNull();
    expect(capture.stop).toHaveBeenCalledTimes(1);
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    expect(unlisten).toHaveBeenCalledTimes(1);

    // Angular teardown or the software-GC scope may call disposal again; it
    // must be idempotent rather than stopping a new session or double-closing.
    service.ngOnDestroy();
    expect(capture.stop).toHaveBeenCalledTimes(1);
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('skips the engine when stopped after only silence', async () => {
    await service.start('task-title');
    for (let index = 0; index < 6; index++) capturedOptions?.onFrame(silentFrame(), 16_000);
    service.stop();
    expect(bridge.transcribe).not.toHaveBeenCalled();
    expect(bridge.stop).toHaveBeenCalled();
    expect(service.owner()).toBeNull();
    expect(voice.sessionState()).toBe('idle');
  });

  it('stops the session after a spoken stop command', async () => {
    bridge.transcribe.mockResolvedValue(transcript('stop listening'));
    await service.start('global-voice');
    speak(2);
    endSpeech();
    await flushAsync();
    expect(service.listening()).toBe(false);
    expect(service.owner()).toBeNull();
    expect(service.finalChunk()).toBeNull();
    expect(bridge.stop).toHaveBeenCalled();
  });

  it('reports a local transcription error without pretending words arrived', async () => {
    bridge.transcribe.mockRejectedValue(new Error('whisper-cli missing'));
    await service.start('task-title');
    speak(2);
    endSpeech();
    await flushAsync();
    expect(service.error()).toMatchObject({
      code: 'unknown',
      title: 'Local transcription stopped',
      message: 'whisper-cli missing',
    });
    expect(voice.sessionState()).toBe('error');
    expect(notifications.showToastMessage).toHaveBeenCalled();
  });

  it('finishes with an error state when the final flush fails during stop', async () => {
    bridge.transcribe.mockRejectedValue(new Error('model unreadable'));
    await service.start('task-title');
    speak(1);
    service.stop();
    await flushAsync();
    expect(service.error()?.message).toBe('model unreadable');
    expect(service.owner()).toBeNull();
    expect(voice.sessionState()).toBe('error');
    expect(bridge.stop).toHaveBeenCalled();
  });

  it('queues a stop requested while a transcription is already in flight', async () => {
    const pending: { resolve?: (value: NativeVoiceTranscriptResult) => void } = {};
    bridge.transcribe.mockImplementation(
      () =>
        new Promise<NativeVoiceTranscriptResult>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    await service.start('task-title');
    speak(2);
    endSpeech();
    expect(service.listening()).toBe(true);
    service.stop();
    expect(bridge.stop).not.toHaveBeenCalled();
    pending.resolve?.(transcript('late phrase'));
    await flushAsync();
    expect(service.finalChunk()?.text).toBe('late phrase');
    expect(service.owner()).toBeNull();
    expect(bridge.stop).toHaveBeenCalled();
    expect(voice.sessionState()).toBe('completed');
  });

  it('flushes buffered audio when stopped while a partial transcription is pending', async () => {
    bridge.transcribe.mockImplementation(async (request: { partial?: boolean }) => {
      if (request.partial) return transcript('partial', { latencyMs: 10 });
      return transcript('final phrase', { latencyMs: 55 });
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await service.start('task-title');
    speak(2);
    now.mockReturnValue(1_001_000);
    speak(1); // triggers partial
    service.stop();
    await flushAsync();
    await flushAsync();
    expect(bridge.transcribe).toHaveBeenCalledWith(expect.objectContaining({ partial: false }));
    expect(service.finalChunk()?.text).toBe('final phrase');
    expect(service.owner()).toBeNull();
  });

  it('reports microphone permission and capture failures from the native path', async () => {
    capture.start.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await service.start('task-title');
    expect(service.error()?.code).toBe('permission-denied');
    expect(service.listening()).toBe(false);
    expect(bridge.stop).toHaveBeenCalled();
    expect(voice.sessionState()).toBe('error');

    capture.start.mockRejectedValueOnce(new DOMException('nope', 'NotSupportedError'));
    await service.start('task-title');
    expect(service.error()?.code).toBe('unsupported');

    capture.start.mockRejectedValueOnce(new DOMException('gone', 'NotFoundError'));
    await service.start('task-title');
    expect(service.error()?.code).toBe('no-microphone');
  });

  it('reports native bridge start failures cleanly', async () => {
    bridge.start.mockRejectedValueOnce(new Error('session refused'));
    await service.start('task-title');
    expect(service.error()?.code).toBe('unknown');
    expect(service.error()?.message).toContain('session refused');
    expect(capture.start).not.toHaveBeenCalled();
  });

  it('answers engine events from the local bridge', async () => {
    await service.start('task-title');
    await flushAsync();
    captureListener?.({ kind: 'speechStart', atMs: 1 });
    captureListener?.({ kind: 'speechEnd', atMs: 2 });
    captureListener?.({ kind: 'state', state: 'listening' });
    expect(service.listening()).toBe(true);
    expect(service.error()).toBeNull();
  });

  it('refreshes runtime status through refreshStatus', async () => {
    await service.refreshStatus();
    expect(bridge.status).toHaveBeenCalled();
  });

  it('releases the previous native capture when another field takes over the microphone', async () => {
    await service.start('task-title');
    expect(service.listening()).toBe(true);
    capture.stop.mockClear();
    bridge.stop.mockClear();

    await service.start('task-description');
    expect(capture.stop).toHaveBeenCalled();
    expect(bridge.stop).toHaveBeenCalled();
    expect(service.owner()).toBe('task-description');
    expect(service.listening()).toBe(true);
  });

  it('stops cleanly if the session is cancelled while capture is still starting', async () => {
    const pending: { finish?: () => void } = {};
    capture.start.mockImplementationOnce(
      (options: VoiceCaptureOptions) =>
        new Promise<void>((resolve) => {
          capturedOptions = options;
          pending.finish = resolve;
        }),
    );
    const starting = service.start('task-title');
    await flushAsync();
    service.stop();
    pending.finish?.();
    await starting;
    await flushAsync();
    expect(service.owner()).toBeNull();
    expect(service.listening()).toBe(false);
    expect(bridge.stop).toHaveBeenCalled();
  });
});
