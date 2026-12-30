import { Injectable, computed, inject, signal } from '@angular/core';
import { DbService } from './db.service';
import { VoiceBridgeService } from './voice-bridge.service';
import { TaskService } from './task.service';
import { GoalService } from './goal.service';
import {
  DEFAULT_VOICE_PREFERENCES,
  EMPTY_VOICE_CACHE_STATS,
  VOICE_BUNDLED_MODEL,
  VOICE_CACHE_RETENTION_OPTIONS,
  VOICE_ENGINES,
  VOICE_HISTORY_LIMIT,
  VOICE_LANGUAGE_CODES,
  VOICE_LATENCY_TARGET_MS,
  VOICE_MODELS,
  VOICE_PRIVACY_GUARANTEES,
  VOICE_STATE_KEY,
  VOICE_STATE_DESCRIPTORS,
  VOICE_VOCABULARY_KINDS,
  type NativeVoiceStatus,
  type StoredVoiceState,
  type VoiceAccelerator,
  type VoiceCacheStats,
  type VoiceDictionaryCacheRow,
  type VoiceEnginePreference,
  type VoiceFrameReport,
  type VoiceHistoryEntry,
  type VoiceIntent,
  type VoiceLanguageCode,
  type VoiceModelInfo,
  type VoicePipelineResult,
  type VoicePreferences,
  type VoicePrivacyReport,
  type VoiceQuantization,
  type VoiceSessionState,
  type VoiceTaskDraft,
  type VoiceTranslationResult,
  type VoiceVadSensitivity,
  type VoiceVocabularyEntry,
  type VoiceVocabularyKind,
} from '../models/voice.model';
import type { Goal } from '../models/goal.model';
import { VOICE_DICTIONARY } from '../utils/voice-dictionary.data';
import { dictionaryCoverageFor, translateLocally } from '../utils/voice-translation.util';
import {
  allVocabularyEntries,
  builtInVocabularyEntries,
  extractVocabularySuggestions,
  sanitizeVocabulary,
  sanitizeVocabularyEntry,
} from '../utils/voice-vocabulary.util';
import {
  DEFAULT_VOICE_SAMPLE_RATE,
  VOICE_WAVEFORM_BARS,
  VoiceDspProcessor,
  buildVoiceDspSettings,
  float32ToPcm16,
  pcm16ToBase64,
  resampleLinear,
} from '../utils/voice-dsp.util';
import {
  detectVoiceHardware,
  estimateLatencyMs,
  latencyBudget,
  resolveVoiceRuntime,
  type ResolvedVoiceRuntime,
  type VoiceLatencyBudget,
} from '../utils/voice-engine.util';
import { runVoicePipeline } from '../utils/voice-pipeline.util';
import { describeVoiceIntent } from '../utils/voice-command.util';
import { BoundedCache } from '../utils/bounded-cache.util';
import { SoftwareGcService, type GcCleanupResult } from './software-gc.service';
import { tActive } from '../i18n/i18n-state';
import '../i18n/packs/shared';

const ENGINE_PREFERENCES = new Set<VoiceEnginePreference>([
  'auto',
  ...VOICE_ENGINES.filter((e) => e.availability === 'available').map((e) => e.id),
]);
const MODEL_PREFERENCES = new Set(
  VOICE_MODELS.filter((model) => model.availability === 'bundled').map((model) => model.id),
);
const QUANTIZATIONS = new Set<VoiceQuantization>(['int8', 'fp16', 'fp32']);
const ACCELERATORS = new Set<VoiceAccelerator>(['coreml', 'nnapi', 'vulkan', 'cpu']);
const VAD_SENSITIVITIES = new Set<VoiceVadSensitivity>(['low', 'balanced', 'high']);
const VOCABULARY_KINDS = new Set<VoiceVocabularyKind>(
  VOICE_VOCABULARY_KINDS.map((entry) => entry.kind),
);

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clampRetention(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return DEFAULT_VOICE_PREFERENCES.cacheRetentionMinutes;
  const rounded = Math.round(value);
  return VOICE_CACHE_RETENTION_OPTIONS.includes(rounded)
    ? rounded
    : Math.min(60, Math.max(1, rounded));
}

/** Validate persisted preferences and fill missing or malformed fields with defaults. */
export function sanitizeVoicePreferences(raw: unknown): VoicePreferences {
  const defaults = DEFAULT_VOICE_PREFERENCES;
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const candidate = raw as Partial<VoicePreferences>;
  const language = VOICE_LANGUAGE_CODES.includes(candidate.language as VoiceLanguageCode)
    ? (candidate.language as VoiceLanguageCode)
    : defaults.language;
  const translationTarget = VOICE_LANGUAGE_CODES.includes(
    candidate.translationTarget as VoiceLanguageCode,
  )
    ? (candidate.translationTarget as VoiceLanguageCode)
    : defaults.translationTarget;
  const modelId =
    typeof candidate.modelId === 'string' &&
    (candidate.modelId === 'auto' || MODEL_PREFERENCES.has(candidate.modelId))
      ? candidate.modelId
      : 'auto';
  return {
    enabled: bool(candidate.enabled, defaults.enabled),
    engineId: ENGINE_PREFERENCES.has(candidate.engineId as VoiceEnginePreference)
      ? (candidate.engineId as VoiceEnginePreference)
      : defaults.engineId,
    modelId,
    accelerator: ACCELERATORS.has(candidate.accelerator as VoiceAccelerator)
      ? (candidate.accelerator as VoiceAccelerator)
      : defaults.accelerator,
    quantization: QUANTIZATIONS.has(candidate.quantization as VoiceQuantization)
      ? (candidate.quantization as VoiceQuantization)
      : defaults.quantization,
    language,
    microphoneId:
      typeof candidate.microphoneId === 'string' && candidate.microphoneId.trim()
        ? candidate.microphoneId.trim().slice(0, 512)
        : defaults.microphoneId,
    autoDetectLanguage: bool(candidate.autoDetectLanguage, defaults.autoDetectLanguage),
    translationEnabled: bool(candidate.translationEnabled, defaults.translationEnabled),
    translationTarget,
    overlayEnabled: bool(candidate.overlayEnabled, defaults.overlayEnabled),
    hapticsEnabled: bool(candidate.hapticsEnabled, defaults.hapticsEnabled),
    noiseSuppression: bool(candidate.noiseSuppression, defaults.noiseSuppression),
    echoCancellation: bool(candidate.echoCancellation, defaults.echoCancellation),
    voiceActivityDetection: bool(candidate.voiceActivityDetection, defaults.voiceActivityDetection),
    vadSensitivity: VAD_SENSITIVITIES.has(candidate.vadSensitivity as VoiceVadSensitivity)
      ? (candidate.vadSensitivity as VoiceVadSensitivity)
      : defaults.vadSensitivity,
    punctuationCommands: bool(candidate.punctuationCommands, defaults.punctuationCommands),
    formattingCommands: bool(candidate.formattingCommands, defaults.formattingCommands),
    handsFreeCommands: bool(candidate.handsFreeCommands, defaults.handsFreeCommands),
    customVocabularyEnabled: bool(
      candidate.customVocabularyEnabled,
      defaults.customVocabularyEnabled,
    ),
    smartFormatting: bool(candidate.smartFormatting, defaults.smartFormatting),
    streamingPreview: bool(candidate.streamingPreview, defaults.streamingPreview),
    cacheAudioEnabled: bool(candidate.cacheAudioEnabled, defaults.cacheAudioEnabled),
    cacheRetentionMinutes: clampRetention(candidate.cacheRetentionMinutes),
    saveHistory: bool(candidate.saveHistory, defaults.saveHistory),
    shortcut:
      typeof candidate.shortcut === 'string' && candidate.shortcut.trim()
        ? candidate.shortcut.trim().slice(0, 32)
        : defaults.shortcut,
  };
}

/** Sanitise stored voice history (no audio is ever part of it). */
export function sanitizeVoiceHistory(raw: unknown): VoiceHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: VoiceHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || result.length >= VOICE_HISTORY_LIMIT) continue;
    const candidate = item as Partial<VoiceHistoryEntry>;
    const text = typeof candidate.text === 'string' ? candidate.text.trim() : '';
    const rawText = typeof candidate.raw === 'string' ? candidate.raw.trim() : text;
    if (!text && !rawText) continue;
    const sourceLanguage = VOICE_LANGUAGE_CODES.includes(
      candidate.sourceLanguage as VoiceLanguageCode,
    )
      ? (candidate.sourceLanguage as VoiceLanguageCode)
      : 'en';
    const targetLanguage = VOICE_LANGUAGE_CODES.includes(
      candidate.targetLanguage as VoiceLanguageCode,
    )
      ? (candidate.targetLanguage as VoiceLanguageCode)
      : null;
    result.push({
      id:
        typeof candidate.id === 'string' && candidate.id ? candidate.id : `voice-${result.length}`,
      raw: rawText,
      text: text || rawText,
      translated: typeof candidate.translated === 'string' ? candidate.translated : null,
      sourceLanguage,
      targetLanguage,
      owner: typeof candidate.owner === 'string' && candidate.owner ? candidate.owner : 'voice-pad',
      engine: typeof candidate.engine === 'string' ? candidate.engine : 'offline',
      model: typeof candidate.model === 'string' ? candidate.model : 'auto',
      quantization: QUANTIZATIONS.has(candidate.quantization as VoiceQuantization)
        ? (candidate.quantization as VoiceQuantization)
        : 'int8',
      latencyMs:
        typeof candidate.latencyMs === 'number' && Number.isFinite(candidate.latencyMs)
          ? Math.max(0, Math.round(candidate.latencyMs))
          : 0,
      commands: Array.isArray(candidate.commands)
        ? candidate.commands
            .filter((command): command is string => typeof command === 'string')
            .slice(0, 20)
        : [],
      intentKind:
        typeof candidate.intentKind === 'string'
          ? (candidate.intentKind as VoiceHistoryEntry['intentKind'])
          : null,
      createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : '',
    });
  }
  return result;
}

/** Build SQLite-ready dictionary cache rows for one language pair. */
export function buildDictionaryCacheRows(
  sourceLang: VoiceLanguageCode,
  targetLang: VoiceLanguageCode,
  updatedAt = new Date().toISOString(),
): VoiceDictionaryCacheRow[] {
  if (sourceLang === targetLang) return [];
  const rows: VoiceDictionaryCacheRow[] = [];
  for (const entry of VOICE_DICTIONARY) {
    const phrase = entry.translations[sourceLang]?.trim();
    const translation = entry.translations[targetLang]?.trim();
    if (!phrase || !translation) continue;
    rows.push({
      id: `${sourceLang}:${targetLang}:${entry.id}`,
      sourceLang,
      targetLang,
      phrase,
      translation,
      category: entry.category,
      updatedAt,
    });
  }
  return rows;
}

function localTodayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Offline voice state and orchestration.
 *
 * Owns preferences, custom vocabulary, translation, dictionary cache mirror,
 * encrypted audio cache controls, privacy status, the local DSP pipeline and
 * hands-free intent execution. The session facade fields used by field
 * microphones live in `SpeechService`; both share this one local state.
 */
@Injectable({ providedIn: 'root' })
export class VoiceService {
  private readonly db = inject(DbService);
  private readonly bridge = inject(VoiceBridgeService);
  private readonly tasks = inject(TaskService);
  private readonly goals = inject(GoalService);
  private readonly hardware = detectVoiceHardware();
  private readonly gc = inject(SoftwareGcService, { optional: true });

  /** True inside the packaged Tauri desktop app (local native runtime available). */
  get isDesktop(): boolean {
    return this.bridge.isNative;
  }

  readonly preferences = signal<VoicePreferences>({ ...DEFAULT_VOICE_PREFERENCES });
  readonly userVocabulary = signal<VoiceVocabularyEntry[]>([]);
  readonly history = signal<VoiceHistoryEntry[]>([]);
  readonly builtInVocabulary = signal<VoiceVocabularyEntry[]>(builtInVocabularyEntries());

  readonly nativeStatus = signal<NativeVoiceStatus | null>(null);
  readonly nativeChecked = signal(false);
  readonly loaded = signal(false);

  readonly sessionState = signal<VoiceSessionState>('idle');
  readonly waveform = signal<number[]>(new Array<number>(VOICE_WAVEFORM_BARS).fill(0));
  readonly level = signal(0);
  readonly vadActive = signal(false);
  readonly dspReport = signal<VoiceFrameReport | null>(null);
  readonly interim = signal('');
  readonly transcript = signal('');
  readonly translated = signal('');
  readonly detectedLanguage = signal<VoiceLanguageCode>('en');
  readonly activeLanguage = signal<VoiceLanguageCode>('en');
  readonly targetLanguage = signal<VoiceLanguageCode>('es');
  readonly commandsApplied = signal<string[]>([]);
  readonly lastIntent = signal<VoiceIntent | null>(null);
  readonly latencyMs = signal<number | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly notice = signal('');
  readonly translating = signal(false);
  readonly overlayDismissed = signal(false);
  readonly cacheStats = signal<VoiceCacheStats>({ ...EMPTY_VOICE_CACHE_STATS });
  readonly dictionaryCacheCount = signal(0);
  readonly dictionaryCached = signal(false);

  private loadPromise: Promise<void> | null = null;
  private dsp: VoiceDspProcessor | null = null;

  /**
   * Browser-fallback temporary audio cache.
   *
   * The desktop build writes an encrypted, TTL- and size-pruned cache in Rust
   * (`voice.rs`, 64 MB ceiling). The browser fallback lives in JS memory, where
   * a plain `Map<string, string>` used to grow with every utterance until the
   * user pressed Clear. It now uses the same two guardrails as a software-GC
   * managed cache: at most 64 MB of decoded audio and at most 128 clips, with
   * each clip expiring after the configured retention window.
   */
  private readonly browserCache = new BoundedCache<string, string>({
    maxEntries: 128,
    maxWeight: 64 * 1024 * 1024,
    weight: (value) => Math.ceil((value.length * 3) / 4),
  });

  readonly vocabulary = computed(() => allVocabularyEntries(this.userVocabulary()));
  readonly runtime = computed<ResolvedVoiceRuntime>(() => {
    const prefs = this.preferences();
    const catalog = resolveVoiceRuntime(prefs, this.hardware);
    const status = this.nativeStatus();
    if (!status?.available || !status.engineId) return catalog;
    const engine = VOICE_ENGINES.find((item) => item.id === status.engineId) ?? catalog.engine;
    const direct = VOICE_MODELS.find((item) => item.id === status.modelId);
    const reported = `${status.model ?? ''} ${status.modelId ?? ''}`.toLowerCase();
    const isBundled = direct?.availability === 'bundled' || reported.includes('ggml-small-q5_1');
    const model: VoiceModelInfo =
      direct ??
      (isBundled
        ? VOICE_BUNDLED_MODEL
        : {
            ...VOICE_BUNDLED_MODEL,
            id: status.modelId ?? 'local:custom-model',
            name: status.model ?? tActive('components.voice.runtime.customModel'),
            engineId: status.engineId,
            quantization: status.quantization,
            availability: 'reference',
          });
    const accelerator = ACCELERATORS.has(status.accelerator)
      ? status.accelerator
      : catalog.accelerator;
    const estimatedLatencyMs = estimateLatencyMs(model, accelerator, this.hardware.batterySaver);
    return {
      engineId: engine.id,
      engineName: status.engine || engine.name,
      modelId: model.id,
      modelName: status.model ?? model.name,
      quantization: status.quantization,
      accelerator,
      estimatedLatencyMs,
      meetsLatencyTarget: estimatedLatencyMs <= VOICE_LATENCY_TARGET_MS,
      targetMs: VOICE_LATENCY_TARGET_MS,
      model,
      engine,
      offline: true,
    };
  });
  readonly latency = computed<VoiceLatencyBudget>(() => latencyBudget(this.runtime()));
  readonly overlayVisible = computed(
    () =>
      this.preferences().overlayEnabled &&
      this.sessionState() !== 'idle' &&
      !this.overlayDismissed(),
  );
  readonly stateDescriptor = computed(
    () =>
      VOICE_STATE_DESCRIPTORS.find((descriptor) => descriptor.state === this.sessionState()) ??
      VOICE_STATE_DESCRIPTORS[0],
  );
  readonly dictionaryCoverage = computed(() =>
    dictionaryCoverageFor(this.preferences().translationTarget),
  );
  readonly biasTokenCount = computed(() => this.vocabulary().length);
  readonly privacy = computed<VoicePrivacyReport>(() => {
    const prefs = this.preferences();
    return {
      networkRequests: 0,
      telemetry: false,
      audioLeavesDevice: false,
      cloudFallback: false,
      localInference: true,
      encryptedCache: true,
      cacheTtlMinutes: prefs.cacheRetentionMinutes,
      historySaved: prefs.saveHistory,
      guarantees: VOICE_PRIVACY_GUARANTEES,
    };
  });
  readonly localReady = computed(() => {
    const status = this.nativeStatus();
    if (!this.bridge.isNative) return false;
    return this.nativeChecked() && status?.available === true;
  });

  constructor() {
    this.gc?.registerTask({
      id: 'voice.browser-audio-cache',
      label: tActive('components.voice.cache.gcLabel'),
      run: () => this.pruneBrowserAudioCache(),
    });
  }

  /** Drop expired browser-cache clips; called by software-GC maintenance. */
  private pruneBrowserAudioCache(): GcCleanupResult {
    if (this.bridge.isNative) return {};
    const { removed, releasedWeight } = this.browserCache.prune();
    if (removed > 0) this.cacheStats.set(this.browserCacheStats());
    return { releasedItems: removed, releasedBytes: releasedWeight };
  }

  async ensureLoaded(force = false): Promise<void> {
    if (this.loaded() && !force) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.load().finally(() => {
      this.loadPromise = null;
    });
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    let stored: Partial<StoredVoiceState> | null = null;
    try {
      stored = await this.db.getAppState<Partial<StoredVoiceState> | null>(VOICE_STATE_KEY, null);
    } catch {
      /* fall through with defaults when local state is unreadable */
    }
    const prefs = sanitizeVoicePreferences(stored?.preferences);
    let vocabulary = sanitizeVocabulary(stored?.vocabulary);
    if (
      stored?.vocabulary === undefined &&
      this.bridge.isNative &&
      typeof this.bridge.readVocabulary === 'function'
    ) {
      try {
        const encrypted = await this.bridge.readVocabulary();
        if (encrypted) vocabulary = sanitizeVocabulary(JSON.parse(encrypted));
      } catch {
        /* no encrypted vocabulary cache yet, or it belongs to another device key */
      }
    }
    const history = sanitizeVoiceHistory(stored?.history);
    this.preferences.set(prefs);
    this.userVocabulary.set(vocabulary);
    this.history.set(history);
    this.activeLanguage.set(prefs.language);
    this.detectedLanguage.set(prefs.language);
    this.targetLanguage.set(prefs.translationTarget);
    this.loaded.set(true);

    try {
      if (typeof this.db.replaceVoiceVocabulary === 'function') {
        await this.db.replaceVoiceVocabulary(vocabulary);
      }
    } catch {
      /* the app-state copy remains the source of truth if the SQL mirror is unavailable */
    }
    void this.ensureDictionaryCached('en', prefs.translationTarget);
    void this.refreshNativeStatus();
    void this.refreshCacheStats();
  }

  private async persist(): Promise<void> {
    const payload: StoredVoiceState = {
      preferences: this.preferences(),
      vocabulary: this.userVocabulary(),
      history: this.history(),
    };
    try {
      await this.db.setAppState(VOICE_STATE_KEY, payload);
      if (typeof this.db.replaceVoiceVocabulary === 'function') {
        await this.db.replaceVoiceVocabulary(payload.vocabulary);
      }
    } catch {
      this.notice.set(tActive('components.voice.notices.saveFailed'));
    }
    if (this.bridge.isNative && typeof this.bridge.cacheVocabulary === 'function') {
      void this.bridge.cacheVocabulary(JSON.stringify(payload.vocabulary)).catch(() => undefined);
    }
  }

  // ── Preferences ───────────────────────────────────────────────────────────

  async updatePreferences(patch: Partial<VoicePreferences>): Promise<void> {
    const previousTarget = this.preferences().translationTarget;
    const next = sanitizeVoicePreferences({ ...this.preferences(), ...patch });
    this.preferences.set(next);
    this.activeLanguage.set(next.language);
    this.targetLanguage.set(next.translationTarget);
    await this.persist();
    if (next.translationTarget !== previousTarget) {
      void this.ensureDictionaryCached('en', next.translationTarget);
    }
  }

  async resetPreferences(): Promise<void> {
    await this.updatePreferences({ ...DEFAULT_VOICE_PREFERENCES });
  }

  // ── Native status and cache controls ──────────────────────────────────────

  async refreshNativeStatus(): Promise<NativeVoiceStatus | null> {
    if (!this.bridge.isNative) {
      this.nativeStatus.set(null);
      this.nativeChecked.set(true);
      return null;
    }
    try {
      const status = await this.bridge.status();
      this.nativeStatus.set(status);
    } catch (error) {
      const prefs = this.preferences();
      this.nativeStatus.set({
        available: false,
        engineId: 'whisper-cpp',
        engine: 'Whisper.cpp (local)',
        modelId: null,
        model: null,
        quantization: prefs.quantization,
        accelerator: 'cpu',
        reason: tActive('components.voice.notices.bridgeUnreachable', {
          message: error instanceof Error ? error.message : String(error),
        }),
        languages: [...VOICE_LANGUAGE_CODES],
        runtimeDir: '',
        modelsDir: '',
        cacheDir: '',
        installSteps: [],
        telemetry: 'disabled',
        network: 'disabled',
      });
    }
    this.nativeChecked.set(true);
    return this.nativeStatus();
  }

  private ttlSecs(): number {
    return this.preferences().cacheRetentionMinutes * 60;
  }

  async refreshCacheStats(): Promise<VoiceCacheStats> {
    if (this.bridge.isNative) {
      try {
        const stats = await this.bridge.cacheStats(this.ttlSecs());
        this.cacheStats.set(stats);
        return stats;
      } catch {
        /* keep the last known stats when the native bridge is unavailable */
      }
    } else {
      this.browserCache.prune();
      const stats = this.browserCacheStats();
      this.cacheStats.set(stats);
      return stats;
    }
    return this.cacheStats();
  }

  private browserCacheStats(): VoiceCacheStats {
    return {
      files: this.browserCache.size,
      bytes: this.browserCache.weight,
      encrypted: false,
      algorithm: tActive('components.voice.cache.memoryAlgorithm'),
      ttlSecs: this.ttlSecs(),
    };
  }

  /** Store one temporary audio payload. Desktop encrypts it before writing to disk. */
  async cacheAudioPayload(audioBase64: string, id = 'utterance'): Promise<VoiceCacheStats> {
    if (!audioBase64) return this.cacheStats();
    let stats: VoiceCacheStats;
    if (this.bridge.isNative) {
      stats = await this.bridge.cacheAudio({
        id,
        audioBase64,
        sampleRate: DEFAULT_VOICE_SAMPLE_RATE,
        ttlSecs: this.ttlSecs(),
      });
    } else {
      this.browserCache.set(id, audioBase64, this.ttlSecs() * 1000);
      stats = this.browserCacheStats();
    }
    this.cacheStats.set(stats);
    return stats;
  }

  async clearAudioCache(): Promise<void> {
    if (this.bridge.isNative) {
      try {
        const stats = await this.bridge.cacheClear();
        this.cacheStats.set(stats);
      } catch {
        this.notice.set(tActive('components.voice.notices.cacheClearFailed'));
        return;
      }
    } else {
      this.browserCache.clear();
      this.cacheStats.set(this.browserCacheStats());
    }
    this.notice.set(tActive('components.voice.notices.cacheCleared'));
  }

  // ── Offline dictionary cache ──────────────────────────────────────────────

  async ensureDictionaryCached(
    sourceLang: VoiceLanguageCode,
    targetLang: VoiceLanguageCode,
  ): Promise<number> {
    const rows = buildDictionaryCacheRows(sourceLang, targetLang);
    if (rows.length === 0) return this.dictionaryCacheCount();
    try {
      if (typeof this.db.seedVoiceDictionaryCache === 'function') {
        const count = await this.db.seedVoiceDictionaryCache(rows);
        this.dictionaryCacheCount.set(count);
      }
    } catch {
      /* dictionary cache mirror is optional; the embedded dictionary still works */
    }
    this.dictionaryCached.set(true);
    return this.dictionaryCacheCount();
  }

  async refreshDictionaryCacheCount(): Promise<number> {
    try {
      if (typeof this.db.countVoiceDictionaryCache === 'function') {
        const count = await this.db.countVoiceDictionaryCache();
        this.dictionaryCacheCount.set(count);
        return count;
      }
    } catch {
      /* ignore */
    }
    return this.dictionaryCacheCount();
  }

  /** Cache every primary language pair (both directions with English). */
  async seedAllDictionaryPacks(): Promise<number> {
    const updatedAt = new Date().toISOString();
    const rows: VoiceDictionaryCacheRow[] = [];
    for (const language of VOICE_LANGUAGE_CODES) {
      if (language === 'en') continue;
      rows.push(...buildDictionaryCacheRows('en', language, updatedAt));
      rows.push(...buildDictionaryCacheRows(language, 'en', updatedAt));
    }
    try {
      if (typeof this.db.seedVoiceDictionaryCache === 'function') {
        const count = await this.db.seedVoiceDictionaryCache(rows);
        this.dictionaryCacheCount.set(count);
        this.dictionaryCached.set(true);
        this.notice.set(tActive('components.voice.notices.dictionariesCached', { count }));
        return count;
      }
    } catch {
      this.notice.set(tActive('components.voice.notices.dictionaryCacheFailed'));
    }
    return this.dictionaryCacheCount();
  }

  async clearDictionaryCache(): Promise<void> {
    try {
      if (typeof this.db.clearVoiceDictionaryCache === 'function') {
        await this.db.clearVoiceDictionaryCache();
      }
    } catch {
      /* ignore */
    }
    this.dictionaryCacheCount.set(0);
    this.notice.set(tActive('components.voice.notices.dictionaryCacheCleared'));
  }

  // ── Translation ───────────────────────────────────────────────────────────

  translateText(
    text: string,
    target?: VoiceLanguageCode,
    source: VoiceLanguageCode | 'auto' = 'auto',
  ): VoiceTranslationResult {
    const prefs = this.preferences();
    const targetLanguage = target ?? prefs.translationTarget;
    this.translating.set(true);
    try {
      const result = translateLocally(text, source, targetLanguage, {
        preserve: this.vocabulary().map((entry) => entry.term),
        fallbackLanguage: prefs.language,
      });
      void this.ensureDictionaryCached(result.sourceLanguage, targetLanguage);
      return result;
    } finally {
      this.translating.set(false);
    }
  }

  // ── Custom vocabulary ─────────────────────────────────────────────────────

  async addVocabularyTerm(input: {
    term: string;
    weight?: number;
    kind?: VoiceVocabularyKind;
    language?: VoiceLanguageCode;
    variants?: string[] | string;
  }): Promise<VoiceVocabularyEntry | null> {
    const variants = Array.isArray(input.variants)
      ? input.variants
      : typeof input.variants === 'string'
        ? input.variants.split(',').map((variant) => variant.trim())
        : [];
    const entry = sanitizeVocabularyEntry(
      {
        term: input.term,
        weight: input.weight ?? 6,
        kind: input.kind && VOCABULARY_KINDS.has(input.kind) ? input.kind : 'custom',
        language: input.language ?? 'en',
        variants,
        id: `vocab:${crypto.randomUUID()}`,
      },
      this.userVocabulary().length,
      false,
    );
    if (!entry) return null;
    const existing = this.userVocabulary();
    const key = entry.term.toLowerCase();
    const previous = existing.find((item) => item.term.toLowerCase() === key);
    const saved = previous ? { ...entry, id: previous.id, term: previous.term } : entry;
    const next = previous
      ? existing.map((item) => (item.term.toLowerCase() === key ? saved : item))
      : [...existing, saved];
    this.userVocabulary.set(next);
    await this.persist();
    this.notice.set(tActive('components.voice.notices.vocabularyUpdated', { term: saved.term }));
    return saved;
  }

  async updateVocabularyEntry(
    id: string,
    patch: Partial<
      Pick<VoiceVocabularyEntry, 'term' | 'weight' | 'kind' | 'language' | 'variants'>
    >,
  ): Promise<void> {
    const next = this.userVocabulary().map((entry) => {
      if (entry.id !== id) return entry;
      return sanitizeVocabularyEntry({ ...entry, ...patch, builtIn: false }, 0, false) ?? entry;
    });
    this.userVocabulary.set(next);
    await this.persist();
  }

  async removeVocabularyEntry(id: string): Promise<void> {
    this.userVocabulary.update((entries) => entries.filter((entry) => entry.id !== id));
    await this.persist();
  }

  async clearUserVocabulary(): Promise<void> {
    this.userVocabulary.set([]);
    await this.persist();
    this.notice.set(tActive('components.voice.notices.vocabularyCleared'));
  }

  /** Suggest and add project/technical terms found in tasks and goals. */
  async learnVocabularyFromWorkspace(): Promise<VoiceVocabularyEntry[]> {
    try {
      await Promise.all([this.tasks.loadTasks(), this.goals.loadGoals()]);
    } catch {
      /* use whatever lists are already in memory */
    }
    const existing = [
      ...builtInVocabularyEntries().map((entry) => entry.term),
      ...this.userVocabulary().map((entry) => entry.term),
    ];
    const suggestions = extractVocabularySuggestions(
      this.tasks.tasks(),
      this.goals.goals(),
      existing,
      12,
    );
    if (suggestions.length === 0) {
      this.notice.set(tActive('components.voice.notices.noVocabularyFound'));
      return [];
    }
    this.userVocabulary.update((entries) => [...entries, ...suggestions]);
    await this.persist();
    this.notice.set(
      tActive('components.voice.notices.vocabularyLearned', { count: suggestions.length }),
    );
    return suggestions;
  }

  // ── Local audio pipeline ──────────────────────────────────────────────────

  beginSession(language?: VoiceLanguageCode): void {
    const prefs = this.preferences();
    const active = language ?? prefs.language;
    this.activeLanguage.set(active);
    this.detectedLanguage.set(active);
    this.targetLanguage.set(prefs.translationTarget);
    this.interim.set('');
    this.transcript.set('');
    this.translated.set('');
    this.commandsApplied.set([]);
    this.lastIntent.set(null);
    this.latencyMs.set(null);
    this.errorMessage.set(null);
    this.notice.set('');
    this.overlayDismissed.set(false);
    this.waveform.set(new Array<number>(VOICE_WAVEFORM_BARS).fill(0));
    this.level.set(0);
    this.vadActive.set(false);
    this.dspReport.set(null);
    this.dsp = new VoiceDspProcessor(buildVoiceDspSettings(prefs));
    this.sessionState.set('listening');
  }

  /** Feed a 16 kHz (or native-rate) mono frame through DSP and the ring buffer. */
  feedAudio(samples: Float32Array, sampleRate = DEFAULT_VOICE_SAMPLE_RATE): VoiceFrameReport {
    if (!this.dsp) this.beginSession();
    const processor = this.dsp as VoiceDspProcessor;
    const targetRate = processor.settings.sampleRate;
    const frame =
      sampleRate === targetRate ? samples : resampleLinear(samples, sampleRate, targetRate);
    const report = processor.processFrame(frame);
    this.dspReport.set(report);
    this.waveform.set(report.waveform);
    this.vadActive.set(report.vadActive);
    this.level.set(Math.min(1, report.rms * 5));
    return report;
  }

  /** PCM16 base64 of the newest buffered speech, ready for local transcription. */
  captureUtteranceBase64(maxSeconds = 10): string {
    if (!this.dsp) return '';
    const processor = this.dsp;
    const maxSamples = Math.max(1, Math.round(processor.settings.sampleRate * maxSeconds));
    const samples = processor.ring.recent(maxSamples);
    if (samples.length === 0) return '';
    return pcm16ToBase64(float32ToPcm16(samples));
  }

  /** Consume the utterance: snapshot the ring buffer and clear it for the next phrase. */
  takeUtteranceBase64(maxSeconds = 10): string {
    const value = this.captureUtteranceBase64(maxSeconds);
    this.dsp?.ring.clear();
    return value;
  }

  resetPipeline(): void {
    this.dsp = null;
  }

  setInterim(text: string): void {
    this.interim.set(text);
  }

  clearInterim(): void {
    this.interim.set('');
  }

  setSessionState(state: VoiceSessionState): void {
    this.sessionState.set(state);
  }

  failSession(message: string): void {
    this.sessionState.set('error');
    this.errorMessage.set(message);
    this.interim.set('');
    this.haptic('error');
  }

  dismissOverlay(): void {
    this.overlayDismissed.set(true);
    if (this.sessionState() === 'completed' || this.sessionState() === 'error') {
      this.sessionState.set('idle');
    }
  }

  /** Run the deterministic pipeline without touching session history. */
  previewPipeline(rawText: string, override?: Partial<VoicePreferences>): VoicePipelineResult {
    const preferences = override
      ? sanitizeVoicePreferences({ ...this.preferences(), ...override })
      : this.preferences();
    return runVoicePipeline(rawText, {
      preferences,
      vocabulary: this.vocabulary(),
      activeLanguage: this.activeLanguage(),
    });
  }

  /** Run the pipeline for a finished engine transcript and update live state. */
  processFinalText(
    rawText: string,
    meta: {
      owner?: string;
      latencyMs?: number;
      engine?: string;
      model?: string;
      quantization?: VoiceQuantization;
    } = {},
  ): VoicePipelineResult {
    const prefs = this.preferences();
    const result = runVoicePipeline(rawText, {
      preferences: prefs,
      vocabulary: this.vocabulary(),
      activeLanguage: this.activeLanguage(),
      latencyMs: meta.latencyMs ?? 0,
    });

    this.sessionState.set('completed');
    this.interim.set('');
    this.transcript.set(result.text);
    this.translated.set(result.translated ?? '');
    this.commandsApplied.set(result.commands);
    this.lastIntent.set(result.intent);
    this.latencyMs.set(result.latencyMs);
    this.errorMessage.set(null);
    if (prefs.autoDetectLanguage && result.detectedLanguage !== this.activeLanguage()) {
      this.activeLanguage.set(result.detectedLanguage);
    }
    this.detectedLanguage.set(result.detectedLanguage);
    this.targetLanguage.set(result.targetLanguage ?? prefs.translationTarget);

    if (prefs.saveHistory && result.raw.trim()) {
      const runtime = this.runtime();
      const entry: VoiceHistoryEntry = {
        id: crypto.randomUUID(),
        raw: result.raw,
        text: result.text,
        translated: result.translated,
        sourceLanguage: result.sourceLanguage,
        targetLanguage: result.targetLanguage,
        owner: meta.owner ?? 'voice-pad',
        engine: meta.engine ?? runtime.engineId,
        model: meta.model ?? runtime.modelId,
        quantization: meta.quantization ?? runtime.quantization,
        latencyMs: result.latencyMs,
        commands: result.commands,
        intentKind: result.intent.kind,
        createdAt: new Date().toISOString(),
      };
      this.history.update((entries) => [entry, ...entries].slice(0, VOICE_HISTORY_LIMIT));
      void this.persist();
    }
    this.haptic('completed');
    return result;
  }

  // ── Intent execution ──────────────────────────────────────────────────────

  /** Carry out a hands-free intent using the app's own local services. */
  async executeIntent(intent: VoiceIntent): Promise<string> {
    switch (intent.kind) {
      case 'create-task':
        return this.createTaskFromVoice(intent.draft);
      case 'create-goal':
        return this.createGoalFromVoice(intent.draft);
      case 'translate': {
        await this.updatePreferences({
          translationEnabled: true,
          translationTarget: intent.targetLanguage,
        });
        const label = tActive('components.voice.notices.translationTarget', {
          language: intent.targetLanguage,
        });
        this.notice.set(label);
        return label;
      }
      case 'set-language': {
        await this.updatePreferences({ language: intent.language });
        const label = tActive('components.voice.notices.dictationLanguage', {
          language: intent.language,
        });
        this.notice.set(label);
        return label;
      }
      case 'start-focus': {
        const label = intent.title
          ? tActive('components.voice.notices.focusOn', { title: intent.title })
          : tActive('components.voice.notices.focusReady');
        this.notice.set(label);
        return label;
      }
      case 'stop': {
        return tActive('components.voice.notices.stopListening');
      }
      default:
        return describeVoiceIntent(intent);
    }
  }

  private async createTaskFromVoice(draft: VoiceTaskDraft): Promise<string> {
    try {
      const created = await this.tasks.createTask({
        title: draft.title,
        priority: draft.priority,
        quadrant: draft.quadrant,
        deadline: draft.deadline,
        tags: draft.tags,
      });
      if (draft.deadline && draft.deadline === localTodayKey()) {
        await this.tasks.addToToday(created.id).catch(() => undefined);
      }
      const label = tActive('components.voice.notices.taskCreated', { title: created.title });
      this.notice.set(label);
      this.haptic('completed');
      return label;
    } catch (error) {
      const label = tActive('components.voice.notices.taskFailed', {
        message: error instanceof Error ? error.message : String(error),
      });
      this.notice.set(label);
      return label;
    }
  }

  private async createGoalFromVoice(draft: {
    name: string;
    startDate: string;
    endDate: string;
    domain: 'professional' | 'personal';
  }): Promise<string> {
    try {
      const now = new Date().toISOString();
      const goal: Goal = {
        id: crypto.randomUUID(),
        name: draft.name,
        why: tActive('components.voice.goalDefaults.why'),
        domain: draft.domain,
        startDate: draft.startDate,
        endDate: draft.endDate,
        frequency: {
          cadence: 'weekly',
          interval: 1,
          days: [1, 3, 5],
          sessionsPerWeek: 3,
          note: tActive('components.voice.goalDefaults.note'),
        },
        breakdownMethod: 'milestones',
        breakdownNote: '',
        milestones: [],
        parentId: null,
        linkedTaskIds: [],
        focusAlignment: 60,
        origin: 'manual',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      const created = await this.goals.createGoal(goal);
      const label = tActive('components.voice.notices.goalCreated', { name: created.name });
      this.notice.set(label);
      this.haptic('completed');
      return label;
    } catch (error) {
      const label = tActive('components.voice.notices.goalFailed', {
        message: error instanceof Error ? error.message : String(error),
      });
      this.notice.set(label);
      return label;
    }
  }

  // ── History, haptics, clipboard ───────────────────────────────────────────

  async removeHistoryEntry(id: string): Promise<void> {
    this.history.update((entries) => entries.filter((entry) => entry.id !== id));
    await this.persist();
  }

  async clearHistory(): Promise<void> {
    this.history.set([]);
    await this.persist();
    this.notice.set(tActive('components.voice.notices.historyCleared'));
  }

  /** Optional haptic cue; silently ignored where the platform has no vibrator. */
  haptic(kind: 'start' | 'speech' | 'completed' | 'error'): void {
    if (!this.preferences().hapticsEnabled) return;
    const nav = globalThis.navigator as
      (Navigator & { vibrate?: (pattern: number | number[]) => boolean }) | undefined;
    if (!nav || typeof nav.vibrate !== 'function') return;
    const patterns: Record<typeof kind, number | number[]> = {
      start: 16,
      speech: 10,
      completed: [14, 36, 18],
      error: [28, 36, 28],
    };
    try {
      nav.vibrate(patterns[kind]);
    } catch {
      /* haptics are best-effort */
    }
  }

  async copyToClipboard(text: string): Promise<boolean> {
    const clipboard = globalThis.navigator?.clipboard;
    if (!clipboard?.writeText) return false;
    try {
      await clipboard.writeText(text);
      this.notice.set(tActive('components.voice.notices.copied'));
      return true;
    } catch {
      return false;
    }
  }
}
