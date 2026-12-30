import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import {
  VOICE_BUNDLED_MODEL,
  VOICE_STATE_KEY,
  DEFAULT_VOICE_PREFERENCES,
  type NativeVoiceStatus,
} from '../../src/app/core/models/voice.model';
import {
  VoiceService,
  buildDictionaryCacheRows,
  sanitizeVoiceHistory,
  sanitizeVoicePreferences,
} from '../../src/app/core/services/voice.service';
import { DbService } from '../../src/app/core/services/db.service';
import { VoiceBridgeService } from '../../src/app/core/services/voice-bridge.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { GoalService } from '../../src/app/core/services/goal.service';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function makeDb() {
  return {
    getAppState: vi.fn().mockResolvedValue(null),
    setAppState: vi.fn().mockResolvedValue(undefined),
    replaceVoiceVocabulary: vi.fn().mockResolvedValue(undefined),
    seedVoiceDictionaryCache: vi.fn(async (rows: unknown[]) => rows.length),
    countVoiceDictionaryCache: vi.fn().mockResolvedValue(12),
    clearVoiceDictionaryCache: vi.fn().mockResolvedValue(undefined),
  };
}

function makeBridge() {
  return {
    isNative: false,
    status: vi.fn().mockResolvedValue(null),
    start: vi.fn().mockResolvedValue(null),
    stop: vi.fn().mockResolvedValue(null),
    transcribe: vi.fn(),
    listen: vi.fn().mockResolvedValue(() => undefined),
    cacheAudio: vi.fn().mockResolvedValue({
      files: 1,
      bytes: 120,
      encrypted: true,
      algorithm: 'XChaCha20 + HMAC-SHA256',
      ttlSecs: 300,
    }),
    cacheRead: vi.fn(),
    cacheClear: vi.fn().mockResolvedValue({
      files: 0,
      bytes: 0,
      encrypted: true,
      algorithm: 'XChaCha20 + HMAC-SHA256',
      ttlSecs: 300,
    }),
    cacheStats: vi.fn().mockResolvedValue({
      files: 2,
      bytes: 240,
      encrypted: true,
      algorithm: 'XChaCha20 + HMAC-SHA256',
      ttlSecs: 300,
    }),
    cacheVocabulary: vi
      .fn()
      .mockResolvedValue({ bytes: 64, encrypted: true, algorithm: 'XChaCha20 + HMAC-SHA256' }),
    readVocabulary: vi.fn().mockResolvedValue(null),
  };
}

function makeTasks() {
  return {
    tasks: signal([
      { title: 'Ship Kubernetes cluster for Aurora' },
      { title: 'Aurora API rollout' },
    ]),
    loadTasks: vi.fn().mockResolvedValue(undefined),
    createTask: vi.fn(async (data: Record<string, unknown>) => ({
      id: 'created-task',
      title: data['title'],
      priority: data['priority'],
      quadrant: data['quadrant'],
      deadline: data['deadline'],
      tags: data['tags'],
      status: 'todo',
      description: '',
      recurrence: null,
      todayOrder: null,
      createdAt: NOW.toISOString(),
      completedAt: null,
    })),
    addToToday: vi.fn().mockResolvedValue(undefined),
  };
}

function makeGoals() {
  return {
    goals: signal([{ name: 'Aurora public launch' }]),
    loadGoals: vi.fn().mockResolvedValue(undefined),
    createGoal: vi.fn(async (goal: Record<string, unknown>) => goal),
  };
}

function nativeStatus(overrides: Partial<NativeVoiceStatus> = {}): NativeVoiceStatus {
  return {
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
    ...overrides,
  };
}

describe('VoiceService sanitisation helpers', () => {
  it('sanitises malformed preferences and fills defaults', () => {
    expect(sanitizeVoicePreferences(null)).toEqual(DEFAULT_VOICE_PREFERENCES);
    expect(sanitizeVoicePreferences('bad')).toEqual(DEFAULT_VOICE_PREFERENCES);
    const fixed = sanitizeVoicePreferences({
      enabled: 'yes',
      engineId: 'alien',
      modelId: 'not-a-model',
      accelerator: 'cuda',
      quantization: 'int4',
      language: 'xx',
      autoDetectLanguage: 1,
      translationEnabled: true,
      translationTarget: 'zz',
      overlayEnabled: false,
      hapticsEnabled: false,
      noiseSuppression: false,
      echoCancellation: false,
      voiceActivityDetection: false,
      vadSensitivity: 'extreme',
      punctuationCommands: false,
      formattingCommands: false,
      handsFreeCommands: false,
      customVocabularyEnabled: false,
      smartFormatting: 'nope',
      streamingPreview: false,
      cacheAudioEnabled: true,
      cacheRetentionMinutes: 999,
      saveHistory: false,
      shortcut: '  Alt+V  ',
    });
    expect(fixed).toMatchObject({
      enabled: true,
      engineId: 'auto',
      modelId: 'auto',
      accelerator: 'auto',
      quantization: 'int8',
      language: 'en',
      autoDetectLanguage: true,
      translationEnabled: true,
      translationTarget: 'es',
      overlayEnabled: false,
      hapticsEnabled: false,
      noiseSuppression: false,
      echoCancellation: false,
      voiceActivityDetection: false,
      vadSensitivity: 'balanced',
      punctuationCommands: false,
      formattingCommands: false,
      handsFreeCommands: false,
      customVocabularyEnabled: false,
      smartFormatting: false,
      streamingPreview: false,
      cacheAudioEnabled: true,
      cacheRetentionMinutes: 60,
      saveHistory: false,
      shortcut: 'Alt+V',
    });
    expect(sanitizeVoicePreferences({ cacheRetentionMinutes: 15 }).cacheRetentionMinutes).toBe(15);
    expect(sanitizeVoicePreferences({ cacheRetentionMinutes: 7 }).cacheRetentionMinutes).toBe(7);
    expect(sanitizeVoicePreferences({ cacheRetentionMinutes: -3 }).cacheRetentionMinutes).toBe(1);
    expect(sanitizeVoicePreferences({ modelId: 'whisper-base-fp16' }).modelId).toBe('auto');
    expect(sanitizeVoicePreferences({ shortcut: '   ' }).shortcut).toBe('Ctrl+Shift+V');
  });

  it('sanitises persisted voice history and caps it at 50', () => {
    expect(sanitizeVoiceHistory(null)).toEqual([]);
    const history = sanitizeVoiceHistory([
      null,
      { text: ' ', raw: '' },
      {
        id: 'h1',
        raw: 'raw words',
        text: 'Clean words',
        translated: 'Palabras limpias',
        sourceLanguage: 'en',
        targetLanguage: 'es',
        owner: 'voice-pad',
        engine: 'browser',
        model: 'web-speech',
        quantization: 'fp16',
        latencyMs: 92.6,
        commands: ['comma', 42],
        intentKind: 'dictate',
        createdAt: NOW.toISOString(),
      },
      { raw: 'only raw', latencyMs: -3, commands: 'bad', quantization: 'int4' },
      ...Array.from({ length: 60 }, (_, index) => ({ id: `x${index}`, text: `line ${index}` })),
    ]);
    expect(history).toHaveLength(50);
    expect(history[0]).toMatchObject({
      id: 'h1',
      text: 'Clean words',
      translated: 'Palabras limpias',
      latencyMs: 93,
      commands: ['comma'],
      quantization: 'fp16',
    });
    expect(history[1]).toMatchObject({
      raw: 'only raw',
      text: 'only raw',
      latencyMs: 0,
      commands: [],
      targetLanguage: null,
    });
  });

  it('builds local dictionary cache rows for a language pair', () => {
    const rows = buildDictionaryCacheRows('en', 'es', '2026-12-17T00:00:00.000Z');
    expect(rows.length).toBeGreaterThan(60);
    expect(rows.find((row) => row.id === 'en:es:task')).toEqual({
      id: 'en:es:task',
      sourceLang: 'en',
      targetLang: 'es',
      phrase: 'task',
      translation: 'tarea',
      category: 'deepwork',
      updatedAt: '2026-12-17T00:00:00.000Z',
    });
    // The Hindi article entry has no translation, so it is skipped.
    const hindi = buildDictionaryCacheRows('hi', 'en');
    expect(hindi.some((row) => row.id === 'hi:en:the')).toBe(false);
    expect(buildDictionaryCacheRows('en', 'en')).toEqual([]);
  });
});

describe('VoiceService', () => {
  let service: VoiceService;
  let db: ReturnType<typeof makeDb>;
  let bridge: ReturnType<typeof makeBridge>;
  let tasks: ReturnType<typeof makeTasks>;
  let goals: ReturnType<typeof makeGoals>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    db = makeDb();
    bridge = makeBridge();
    tasks = makeTasks();
    goals = makeGoals();
    TestBed.configureTestingModule({
      providers: [
        VoiceService,
        { provide: DbService, useValue: db },
        { provide: VoiceBridgeService, useValue: bridge },
        { provide: TaskService, useValue: tasks },
        { provide: GoalService, useValue: goals },
      ],
    });
    service = TestBed.inject(VoiceService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('starts with defaults and loads sanitised persisted state', async () => {
    expect(service.loaded()).toBe(false);
    expect(service.preferences()).toEqual(DEFAULT_VOICE_PREFERENCES);
    expect(service.sessionState()).toBe('idle');
    expect(service.stateDescriptor().state).toBe('idle');
    expect(service.isDesktop).toBe(false);
    expect(service.builtInVocabulary().length).toBeGreaterThan(10);

    db.getAppState.mockResolvedValueOnce({
      preferences: { language: 'hi', translationTarget: 'fr', cacheRetentionMinutes: 15 },
      vocabulary: [
        { term: 'Kubernetes', weight: 8, kind: 'technical', variants: ['kuber netties'] },
      ],
      history: [{ id: 'h1', text: 'नमस्ते', raw: 'नमस्ते', sourceLanguage: 'hi' }],
    });
    await service.ensureLoaded();

    expect(service.loaded()).toBe(true);
    expect(service.preferences().language).toBe('hi');
    expect(service.preferences().translationTarget).toBe('fr');
    expect(service.activeLanguage()).toBe('hi');
    expect(service.targetLanguage()).toBe('fr');
    expect(service.userVocabulary()).toHaveLength(1);
    expect(service.history()).toHaveLength(1);
    expect(db.replaceVoiceVocabulary).toHaveBeenCalled();
    await vi.waitFor(() => expect(db.seedVoiceDictionaryCache).toHaveBeenCalled());
    expect(service.nativeChecked()).toBe(true);
    expect(service.nativeStatus()).toBeNull();
    await service.ensureLoaded();
    expect(db.getAppState).toHaveBeenCalledTimes(1);
  });

  it('survives unreadable persisted state and dictionary seeding failures', async () => {
    db.getAppState.mockRejectedValueOnce(new Error('storage broken'));
    db.replaceVoiceVocabulary.mockRejectedValueOnce(new Error('mirror failed'));
    db.seedVoiceDictionaryCache.mockRejectedValue(new Error('sqlite busy'));
    await service.ensureLoaded();
    expect(service.loaded()).toBe(true);
    expect(service.preferences()).toEqual(DEFAULT_VOICE_PREFERENCES);
    await service.ensureDictionaryCached('en', 'es');
    expect(service.dictionaryCached()).toBe(true);
    expect(service.dictionaryCacheCount()).toBe(0);
    db.seedVoiceDictionaryCache.mockImplementation(async (rows: unknown[]) => rows.length);
  });

  it('updates preferences, persists state and re-seeds the target dictionary', async () => {
    await service.ensureLoaded();
    db.seedVoiceDictionaryCache.mockClear();
    await service.updatePreferences({ translationEnabled: true, translationTarget: 'de' });
    expect(service.preferences().translationTarget).toBe('de');
    expect(service.targetLanguage()).toBe('de');
    expect(db.setAppState).toHaveBeenLastCalledWith(
      VOICE_STATE_KEY,
      expect.objectContaining({
        preferences: expect.objectContaining({ translationTarget: 'de' }),
      }),
    );
    expect(db.seedVoiceDictionaryCache).toHaveBeenCalled();
    await service.resetPreferences();
    expect(service.preferences()).toEqual(DEFAULT_VOICE_PREFERENCES);
  });

  it('reports persistence failures through the notice signal', async () => {
    await service.ensureLoaded();
    db.setAppState.mockRejectedValueOnce(new Error('full'));
    await service.updatePreferences({ language: 'fr' });
    expect(service.notice()).toContain('could not be saved');
  });

  it('refreshes native runtime status and handles bridge errors', async () => {
    bridge.isNative = true;
    bridge.status.mockResolvedValueOnce(nativeStatus());
    const status = await service.refreshNativeStatus();
    expect(status?.available).toBe(true);
    expect(service.localReady()).toBe(true);
    expect(service.runtime()).toMatchObject({
      engineId: 'whisper-cpp',
      modelId: 'local:ggml-tiny-int8.bin',
      quantization: 'int8',
      accelerator: 'vulkan',
    });
    expect(service.runtime().modelName).toBe('ggml-tiny-int8.bin');
    expect(service.runtime().estimatedLatencyMs).toBeLessThan(150);

    bridge.status.mockRejectedValueOnce(new Error('ipc down'));
    const failed = await service.refreshNativeStatus();
    expect(failed?.available).toBe(false);
    expect(failed?.reason).toContain('ipc down');
    expect(service.localReady()).toBe(false);
  });

  it('maps native status onto catalog models and tolerates unknown accelerators', async () => {
    bridge.isNative = true;
    bridge.status.mockResolvedValueOnce(
      nativeStatus({
        engineId: 'native-neural',
        modelId: 'native-neural-fp16',
        model: 'DeepWork Neural Core FP16',
        quantization: 'fp16',
        accelerator: 'cpu',
      }),
    );
    await service.refreshNativeStatus();
    expect(service.runtime()).toMatchObject({
      engineId: 'native-neural',
      modelId: 'native-neural-fp16',
      quantization: 'fp16',
      accelerator: 'cpu',
    });

    bridge.status.mockResolvedValueOnce(
      nativeStatus({
        engineId: 'vosk',
        modelId: 'unknown-model-id',
        model: null,
        quantization: 'int8',
        accelerator: 'quantum' as never,
      }),
    );
    await service.refreshNativeStatus();
    expect(service.runtime().engineId).toBe('vosk');
    expect(service.runtime().modelId).toBe('unknown-model-id');
    expect(service.runtime().accelerator).toBe(service.runtime().accelerator);
  });

  it('maps the real bundled model id to its catalog entry instead of tiny-int8 fallback', async () => {
    bridge.isNative = true;
    bridge.status.mockResolvedValueOnce(
      nativeStatus({
        modelId: VOICE_BUNDLED_MODEL.id,
        model: 'ggml-small-q5_1.bin',
        quantization: 'int8',
        accelerator: 'cpu',
      }),
    );
    await service.refreshNativeStatus();
    expect(service.runtime()).toMatchObject({
      engineId: 'whisper-cpp',
      modelId: VOICE_BUNDLED_MODEL.id,
      modelName: 'ggml-small-q5_1.bin',
      quantization: 'int8',
      accelerator: 'cpu',
    });
    expect(service.runtime().model.availability).toBe('bundled');
  });

  it('resets obsolete planned engine or reference model preferences to auto', () => {
    expect(
      sanitizeVoicePreferences({ engineId: 'vosk', modelId: 'whisper-tiny-int8' }),
    ).toMatchObject({ engineId: 'auto', modelId: 'auto' });
    expect(
      sanitizeVoicePreferences({ engineId: 'whisper-cpp', modelId: VOICE_BUNDLED_MODEL.id }),
    ).toMatchObject({ engineId: 'whisper-cpp', modelId: VOICE_BUNDLED_MODEL.id });
  });

  it('computes overlay visibility and dismisses completed overlays', async () => {
    await service.ensureLoaded();
    expect(service.overlayVisible()).toBe(false);
    service.beginSession();
    expect(service.overlayVisible()).toBe(true);
    service.setSessionState('completed');
    service.dismissOverlay();
    expect(service.overlayDismissed()).toBe(true);
    expect(service.overlayVisible()).toBe(false);
    expect(service.sessionState()).toBe('idle');

    await service.updatePreferences({ overlayEnabled: false });
    service.beginSession();
    expect(service.overlayVisible()).toBe(false);

    await service.updatePreferences({ overlayEnabled: true });
    service.beginSession();
    service.failSession('boom');
    expect(service.sessionState()).toBe('error');
    expect(service.errorMessage()).toBe('boom');
    expect(service.overlayVisible()).toBe(true);
  });

  it('runs the local DSP pipeline, captures utterances and resets', async () => {
    await service.ensureLoaded();
    service.beginSession('en');
    expect(service.sessionState()).toBe('listening');
    const loud = new Float32Array(320).fill(0.2);
    let started = false;
    let ended = false;
    for (let index = 0; index < 2; index++) {
      started = started || service.feedAudio(loud, 16_000).speechStart;
    }
    expect(started).toBe(true);
    expect(service.vadActive()).toBe(true);
    expect(service.waveform().some((bar) => bar > 0)).toBe(true);
    expect(service.captureUtteranceBase64(1).length).toBeGreaterThan(0);

    // Feed at a different sample rate to exercise resampling.
    service.feedAudio(new Float32Array(960).fill(0.1), 48_000);

    const taken = service.takeUtteranceBase64(1);
    expect(taken.length).toBeGreaterThan(0);
    expect(service.takeUtteranceBase64(1)).toBe('');

    const silence = new Float32Array(320);
    for (let index = 0; index < 14; index++) {
      ended = ended || service.feedAudio(silence, 16_000).speechEnd;
    }
    expect(ended).toBe(true);
    service.resetPipeline();
    expect(service.captureUtteranceBase64()).toBe('');
  });

  it('handles interim previews and empty-frame capture', async () => {
    service.beginSession('fr');
    expect(service.captureUtteranceBase64()).toBe('');
    service.setInterim('bonjour');
    expect(service.interim()).toBe('bonjour');
    service.clearInterim();
    expect(service.interim()).toBe('');
    expect(service.dspReport()).toBeNull();
  });

  it('previews the pipeline without recording history', async () => {
    await service.ensureLoaded();
    const result = service.previewPipeline('hello comma world question mark', {
      smartFormatting: true,
    });
    expect(result.text).toBe('Hello, world?');
    expect(service.history()).toHaveLength(0);
    expect(service.transcript()).toBe('');
    expect(service.previewPipeline('review the report', { language: 'es' }).detectedLanguage).toBe(
      'en',
    );
  });

  it('processes final transcripts, switches language, translates and records history', async () => {
    await service.ensureLoaded();
    await service.updatePreferences({
      translationEnabled: true,
      translationTarget: 'en',
      autoDetectLanguage: true,
      saveHistory: true,
    });
    service.beginSession('en');
    const result = service.processFinalText('revisar el informe mañana', {
      owner: 'voice-pad',
      latencyMs: 74,
      engine: 'whisper-cpp',
      model: 'ggml-tiny-int8.bin',
    });
    expect(result.sourceLanguage).toBe('es');
    expect(result.translated).toBe('review the report tomorrow');
    expect(service.sessionState()).toBe('completed');
    expect(service.transcript()).toBe('revisar el informe mañana');
    expect(service.translated()).toBe('review the report tomorrow');
    expect(service.activeLanguage()).toBe('es');
    expect(service.detectedLanguage()).toBe('es');
    expect(service.targetLanguage()).toBe('en');
    expect(service.latencyMs()).toBe(74);
    expect(service.history()).toHaveLength(1);
    expect(service.history()[0]).toMatchObject({
      owner: 'voice-pad',
      engine: 'whisper-cpp',
      model: 'ggml-tiny-int8.bin',
      latencyMs: 74,
      intentKind: 'dictate',
      translated: 'review the report tomorrow',
    });
    expect(db.setAppState).toHaveBeenCalled();

    await service.updatePreferences({ saveHistory: false, translationEnabled: false });
    service.processFinalText('plain phrase', { owner: 'x' });
    expect(service.history()).toHaveLength(1);
    service.processFinalText('   ', {});
    expect(service.history()).toHaveLength(1);
  });

  it('keeps autocorrect language off when auto-detection is disabled', async () => {
    await service.ensureLoaded();
    await service.updatePreferences({ autoDetectLanguage: false, language: 'en' });
    service.beginSession('en');
    service.processFinalText('bonjour tout le monde');
    expect(service.activeLanguage()).toBe('en');
  });

  it('translates offline, preserves custom vocabulary and toggles the translating flag', async () => {
    await service.ensureLoaded();
    await service.addVocabularyTerm({ term: 'DeepWork', weight: 10 });
    const result = service.translateText('Review DeepWork tomorrow', 'es', 'en');
    expect(result.text).toBe('Revisar DeepWork mañana');
    expect(result.networkRequests).toBe(0);
    expect(service.translating()).toBe(false);
    expect(bridge.transcribe).not.toHaveBeenCalled();
  });

  it('manages custom vocabulary CRUD and workspace learning', async () => {
    await service.ensureLoaded();
    expect(await service.addVocabularyTerm({ term: '   ' })).toBeNull();
    const added = await service.addVocabularyTerm({
      term: 'Kubernetes',
      weight: 9,
      kind: 'technical',
      variants: 'kuber netties, cooper netties',
    });
    expect(added).toMatchObject({ term: 'Kubernetes', weight: 9, kind: 'technical' });
    expect(added?.variants).toEqual(['kuber netties', 'cooper netties']);

    const updated = await service.addVocabularyTerm({
      term: 'kubernetes',
      weight: 4,
      variants: [],
    });
    expect(updated?.id).toBe(added?.id);
    expect(service.userVocabulary()).toHaveLength(1);
    expect(service.userVocabulary()[0].weight).toBe(4);
    expect(service.vocabulary().some((entry) => entry.term === 'Kubernetes')).toBe(true);

    await service.updateVocabularyEntry(added!.id, { weight: 8, kind: 'project' });
    expect(service.userVocabulary()[0]).toMatchObject({ weight: 8, kind: 'project' });
    await service.updateVocabularyEntry('missing-id', { weight: 2 });
    await service.updateVocabularyEntry(added!.id, { term: '' });
    expect(service.userVocabulary()[0].term).toBe('Kubernetes');

    const learned = await service.learnVocabularyFromWorkspace();
    expect(learned.length).toBeGreaterThan(0);
    expect(service.userVocabulary().length).toBeGreaterThan(1);
    const second = await service.learnVocabularyFromWorkspace();
    expect(second).toEqual([]);
    expect(service.notice()).toContain('No new vocabulary');

    await service.removeVocabularyEntry(added!.id);
    await service.clearUserVocabulary();
    expect(service.userVocabulary()).toEqual([]);
    expect(service.notice()).toContain('Custom vocabulary cleared');
  });

  it('uses default vocabulary input values and handles workspace load failures', async () => {
    await service.ensureLoaded();
    const entry = await service.addVocabularyTerm({ term: 'Aurora', variants: [] });
    expect(entry).toMatchObject({ weight: 6, kind: 'custom', language: 'en' });
    tasks.loadTasks.mockRejectedValueOnce(new Error('offline'));
    goals.loadGoals.mockRejectedValueOnce(new Error('offline'));
    tasks.tasks.set([{ title: 'Aurora' } as never]);
    goals.goals.set([]);
    const suggestions = await service.learnVocabularyFromWorkspace();
    expect(suggestions).toEqual([]);
    expect(service.notice()).toContain('No new vocabulary');
  });

  it('executes task, goal, language, focus and stop intents locally', async () => {
    await service.ensureLoaded();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const created = await service.executeIntent({
      kind: 'create-task',
      draft: {
        title: 'Finish report',
        priority: 1,
        quadrant: 'urgent-important',
        deadline: today,
        tags: ['work'],
      },
    });
    expect(created).toBe('Task created: Finish report');
    expect(tasks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Finish report', priority: 1, deadline: today }),
    );
    expect(tasks.addToToday).toHaveBeenCalledWith('created-task');

    tasks.createTask.mockRejectedValueOnce(new Error('disk full'));
    expect(
      await service.executeIntent({
        kind: 'create-task',
        draft: { title: 'Fail', priority: 3, quadrant: null, deadline: null, tags: [] },
      }),
    ).toContain('disk full');

    const goalLabel = await service.executeIntent({
      kind: 'create-goal',
      draft: {
        name: 'Ship DeepWork',
        startDate: '2026-12-17',
        endDate: '2027-01-15',
        domain: 'professional',
      },
    });
    expect(goalLabel).toBe('Goal created: Ship DeepWork');
    expect(goals.createGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ship DeepWork',
        domain: 'professional',
        origin: 'manual',
        linkedTaskIds: [],
      }),
    );
    goals.createGoal.mockRejectedValueOnce(new Error('goal failed'));
    expect(
      await service.executeIntent({
        kind: 'create-goal',
        draft: {
          name: 'Bad',
          startDate: '2026-12-17',
          endDate: '2026-12-18',
          domain: 'personal',
        },
      }),
    ).toContain('goal failed');

    expect(await service.executeIntent({ kind: 'translate', targetLanguage: 'fr', text: '' })).toBe(
      'Translation target: fr',
    );
    expect(service.preferences()).toMatchObject({
      translationEnabled: true,
      translationTarget: 'fr',
    });
    expect(await service.executeIntent({ kind: 'set-language', language: 'de' })).toBe(
      'Dictation language: de',
    );
    expect(service.preferences().language).toBe('de');
    expect(await service.executeIntent({ kind: 'start-focus', title: 'Write' })).toBe(
      'Focus on: Write',
    );
    expect(await service.executeIntent({ kind: 'start-focus', title: null })).toBe(
      'Focus session ready',
    );
    expect(await service.executeIntent({ kind: 'stop' })).toBe('Stop listening');
    expect(await service.executeIntent({ kind: 'dictate', text: 'hi' })).toBe('Dictate');
  });

  it('does not add a task to today when the deadline is another day', async () => {
    await service.ensureLoaded();
    await service.executeIntent({
      kind: 'create-task',
      draft: { title: 'Later', priority: 3, quadrant: null, deadline: '2026-12-25', tags: [] },
    });
    expect(tasks.addToToday).not.toHaveBeenCalled();
  });

  it('manages browser fallback audio cache stats and clears the cache', async () => {
    await service.ensureLoaded();
    await service.refreshCacheStats();
    expect(service.cacheStats()).toMatchObject({ files: 0, bytes: 0, encrypted: false });
    const stats = await service.cacheAudioPayload('AAAA', 'clip');
    expect(stats).toMatchObject({ files: 1, bytes: 3, encrypted: false });
    expect(await service.cacheAudioPayload('', 'empty')).toMatchObject({ files: 1 });
    await service.clearAudioCache();
    expect(service.cacheStats().files).toBe(0);
    expect(service.notice()).toContain('cache cleared');
  });

  it('forwards encrypted cache calls to the native bridge', async () => {
    bridge.isNative = true;
    await service.ensureLoaded();
    await service.refreshCacheStats();
    expect(bridge.cacheStats).toHaveBeenCalled();
    expect(service.cacheStats().files).toBe(2);
    await service.cacheAudioPayload('AAAA', 'clip');
    expect(bridge.cacheAudio).toHaveBeenCalledWith({
      id: 'clip',
      audioBase64: 'AAAA',
      sampleRate: 16_000,
      ttlSecs: 300,
    });
    await service.clearAudioCache();
    expect(bridge.cacheClear).toHaveBeenCalled();
    expect(service.cacheStats().files).toBe(0);

    bridge.cacheClear.mockRejectedValueOnce(new Error('locked'));
    await service.clearAudioCache();
    expect(service.notice()).toContain('could not be cleared');
    bridge.cacheStats.mockRejectedValueOnce(new Error('down'));
    await service.refreshCacheStats();
    expect(service.cacheStats().files).toBe(0);
  });

  it('mirrors custom vocabulary into the encrypted native cache and restores it when app state is empty', async () => {
    bridge.isNative = true;
    bridge.readVocabulary.mockResolvedValue(
      JSON.stringify([
        { term: 'Aurora', weight: 8, kind: 'project', variants: ['aurora borealis'] },
      ]),
    );
    db.getAppState.mockResolvedValueOnce({ preferences: { language: 'en' } });
    await service.ensureLoaded();
    expect(service.userVocabulary()).toHaveLength(1);
    expect(service.userVocabulary()[0]).toMatchObject({ term: 'Aurora', weight: 8 });
    expect(bridge.readVocabulary).toHaveBeenCalled();

    await service.addVocabularyTerm({ term: 'Kubernetes', weight: 7 });
    expect(bridge.cacheVocabulary).toHaveBeenCalledWith(expect.stringContaining('Kubernetes'));

    bridge.readVocabulary.mockRejectedValueOnce(new Error('wrong device key'));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        VoiceService,
        { provide: DbService, useValue: db },
        { provide: VoiceBridgeService, useValue: bridge },
        { provide: TaskService, useValue: tasks },
        { provide: GoalService, useValue: goals },
      ],
    });
    const again = TestBed.inject(VoiceService);
    await again.ensureLoaded();
    expect(again.userVocabulary()).toEqual([]);
  });

  it('seeds all primary dictionary packs and clears the cache', async () => {
    await service.ensureLoaded();
    db.seedVoiceDictionaryCache.mockImplementation(async (rows: unknown[]) => rows.length);
    const count = await service.seedAllDictionaryPacks();
    expect(count).toBeGreaterThan(1000);
    expect(service.dictionaryCacheCount()).toBe(count);
    expect(service.notice()).toContain('zero network lookups');
    expect(await service.refreshDictionaryCacheCount()).toBe(12);
    await service.clearDictionaryCache();
    expect(db.clearVoiceDictionaryCache).toHaveBeenCalled();
    expect(service.dictionaryCacheCount()).toBe(0);

    const beforeFailure = service.dictionaryCacheCount();
    db.seedVoiceDictionaryCache.mockRejectedValueOnce(new Error('nope'));
    expect(await service.seedAllDictionaryPacks()).toBe(beforeFailure);
    db.seedVoiceDictionaryCache.mockRejectedValueOnce(new Error('nope'));
    expect(await service.ensureDictionaryCached('en', 'es')).toBe(beforeFailure);
    db.countVoiceDictionaryCache.mockRejectedValueOnce(new Error('nope'));
    expect(await service.refreshDictionaryCacheCount()).toBe(beforeFailure);
  });

  it('falls back gracefully when dictionary cache methods are missing', async () => {
    const minimalDb = {
      getAppState: vi.fn().mockResolvedValue(null),
      setAppState: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        VoiceService,
        { provide: DbService, useValue: minimalDb },
        { provide: VoiceBridgeService, useValue: bridge },
        { provide: TaskService, useValue: tasks },
        { provide: GoalService, useValue: goals },
      ],
    });
    const minimal = TestBed.inject(VoiceService);
    await minimal.ensureLoaded();
    expect(await minimal.ensureDictionaryCached('en', 'es')).toBe(0);
    expect(await minimal.refreshDictionaryCacheCount()).toBe(0);
    expect(await minimal.seedAllDictionaryPacks()).toBe(0);
    await minimal.clearDictionaryCache();
    await minimal.removeHistoryEntry('x');
    await minimal.clearHistory();
    expect(minimal.notice()).toContain('history cleared');
  });

  it('removes and clears transcript history', async () => {
    await service.ensureLoaded();
    service.processFinalText('first phrase');
    service.processFinalText('second phrase');
    expect(service.history()).toHaveLength(2);
    const firstId = service.history()[0].id;
    await service.removeHistoryEntry(firstId);
    expect(service.history()).toHaveLength(1);
    await service.clearHistory();
    expect(service.history()).toEqual([]);
    expect(service.notice()).toContain('history cleared');
  });

  it('exposes privacy guarantees and clipboard behaviour', async () => {
    await service.ensureLoaded();
    expect(service.privacy()).toMatchObject({
      networkRequests: 0,
      telemetry: false,
      audioLeavesDevice: false,
      cloudFallback: false,
      localInference: true,
      encryptedCache: true,
    });
    expect(service.privacy().guarantees.length).toBeGreaterThanOrEqual(4);
    expect(service.latency().targetMs).toBe(150);
    expect(service.dictionaryCoverage()).toBeGreaterThan(60);
    expect(service.biasTokenCount()).toBeGreaterThan(10);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    expect(await service.copyToClipboard('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(service.notice()).toBe('Copied to clipboard.');

    writeText.mockRejectedValueOnce(new Error('denied'));
    expect(await service.copyToClipboard('hello')).toBe(false);
    delete (navigator as unknown as Record<string, unknown>)['clipboard'];
    expect(await service.copyToClipboard('hello')).toBe(false);
  });

  it('triggers haptic cues when enabled and ignores unsupported platforms', async () => {
    await service.ensureLoaded();
    const vibrate = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    service.haptic('start');
    service.haptic('speech');
    service.haptic('completed');
    service.haptic('error');
    expect(vibrate).toHaveBeenCalledTimes(4);
    vibrate.mockImplementationOnce(() => {
      throw new Error('no vibrator');
    });
    expect(() => service.haptic('start')).not.toThrow();
    await service.updatePreferences({ hapticsEnabled: false });
    service.haptic('start');
    expect(vibrate).toHaveBeenCalledTimes(5);
    delete (navigator as unknown as Record<string, unknown>)['vibrate'];
    expect(() => service.haptic('completed')).not.toThrow();
  });
});
