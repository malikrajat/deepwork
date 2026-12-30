import type { TaskQuadrant } from './task.model';

/**
 * Offline voice recognition and multi-language dictation model.
 *
 * Everything in this file describes a local-only pipeline: audio frames live in
 * an in-memory ring buffer, speech inference runs against a local engine
 * (Whisper.cpp, Vosk or a native neural accelerator), dictionaries are embedded
 * or cached locally, and no structure here carries a remote endpoint or cloud
 * credential.
 */

export type VoiceLanguageCode = 'en' | 'hi' | 'es' | 'fr' | 'de' | 'pt' | 'ja' | 'zh' | 'ar';
export type VoiceLanguageSource = VoiceLanguageCode | 'auto';

export type VoiceScript = 'Latin' | 'Devanagari' | 'CJK' | 'Arabic';
export type VoiceTextDirection = 'ltr' | 'rtl';

export interface VoiceLanguage {
  code: VoiceLanguageCode;
  /** English display name. */
  name: string;
  /** The language's own name, shown in the picker. */
  nativeName: string;
  script: VoiceScript;
  dir: VoiceTextDirection;
  stt: boolean;
  translation: boolean;
  /** Primary target languages have complete dictionary packs and script handling. */
  primary: boolean;
  /** Short sample phrase used in the language picker. */
  sample: string;
}

/** Nine primary languages with full offline dictionaries and script support. */
export const VOICE_LANGUAGES: ReadonlyArray<VoiceLanguage> = [
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    script: 'Latin',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'New task: review the quarterly report tomorrow.',
  },
  {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'Devanagari',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'नया कार्य: कल रिपोर्ट की समीक्षा करें।',
  },
  {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    script: 'Latin',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'Nueva tarea: revisar el informe mañana.',
  },
  {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    script: 'Latin',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'Nouvelle tâche : réviser le rapport demain.',
  },
  {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    script: 'Latin',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'Neue Aufgabe: morgen den Bericht prüfen.',
  },
  {
    code: 'pt',
    name: 'Portuguese',
    nativeName: 'Português',
    script: 'Latin',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: 'Nova tarefa: revisar o relatório amanhã.',
  },
  {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    script: 'CJK',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: '新しいタスク：明日レポートを確認する。',
  },
  {
    code: 'zh',
    name: 'Chinese (Simplified)',
    nativeName: '简体中文',
    script: 'CJK',
    dir: 'ltr',
    stt: true,
    translation: true,
    primary: true,
    sample: '新任务：明天审阅季度报告。',
  },
  {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    script: 'Arabic',
    dir: 'rtl',
    stt: true,
    translation: true,
    primary: true,
    sample: 'مهمة جديدة: مراجعة التقرير غدًا.',
  },
];

export const VOICE_LANGUAGE_CODES: ReadonlyArray<VoiceLanguageCode> = VOICE_LANGUAGES.map(
  (language) => language.code,
);

export function voiceLanguage(code: VoiceLanguageCode): VoiceLanguage {
  return VOICE_LANGUAGES.find((language) => language.code === code) ?? VOICE_LANGUAGES[0];
}

export function isRtlLanguage(code: VoiceLanguageCode): boolean {
  return voiceLanguage(code).dir === 'rtl';
}

// ── Embedded dictionaries ───────────────────────────────────────────────────

export type VoiceDictionaryCategory = 'core' | 'deepwork' | 'phrases' | 'dates' | 'commands';

/** One canonical concept with a translation in every primary language. */
export interface VoiceDictionaryEntry {
  id: string;
  category: VoiceDictionaryCategory;
  translations: Record<VoiceLanguageCode, string>;
}

export interface VoiceDictionaryCacheRow {
  id: string;
  sourceLang: VoiceLanguageCode;
  targetLang: VoiceLanguageCode;
  phrase: string;
  translation: string;
  category: VoiceDictionaryCategory;
  updatedAt: string;
}

export interface VoiceDictionaryPack {
  sourceLang: VoiceLanguageCode;
  targetLang: VoiceLanguageCode;
  entries: number;
  bytes: number;
  codec: 'sqlite' | 'flat-binary';
  offline: true;
}

// ── Engines, models and quantization ────────────────────────────────────────

export type VoiceEngineId = 'whisper-cpp' | 'vosk' | 'native-neural';
export type VoiceEnginePreference = VoiceEngineId | 'auto';
/** Whether a catalogued engine is actually wired or only announced as planned. */
export type VoiceEngineAvailability = 'available' | 'planned';
/** Whether a catalogued model is shipped, a reference footprint, or only planned. */
export type VoiceModelAvailability = 'bundled' | 'reference' | 'planned';
export type VoiceQuantization = 'int8' | 'fp16' | 'fp32';
export type VoiceAccelerator = 'coreml' | 'nnapi' | 'vulkan' | 'cpu';
export type VoiceAcceleratorPreference = VoiceAccelerator | 'auto';
export type VoicePlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'web';

export interface VoiceEngineInfo {
  id: VoiceEngineId;
  name: string;
  runtime: string;
  description: string;
  accelerators: ReadonlyArray<VoiceAccelerator>;
  quantization: ReadonlyArray<VoiceQuantization>;
  streaming: boolean;
  offline: true;
  availability: VoiceEngineAvailability;
}

export const VOICE_ENGINES: ReadonlyArray<VoiceEngineInfo> = [
  {
    id: 'whisper-cpp',
    name: 'Whisper.cpp',
    runtime: 'GGML / ggml-backend embedded Whisper.cpp (CPU)',
    description:
      'Runs the bundled quantized Whisper model inside the desktop app on the portable CPU backend, with no external sidecar process.',
    accelerators: ['cpu'],
    quantization: ['int8', 'fp16', 'fp32'],
    streaming: false,
    offline: true,
    availability: 'available',
  },
  {
    id: 'vosk',
    name: 'Vosk',
    runtime: 'Kaldi / Vosk local model',
    description:
      'Planned local engine. Vosk is listed for the roadmap only; this build does not run it.',
    accelerators: ['cpu', 'nnapi'],
    quantization: ['int8', 'fp16'],
    streaming: true,
    offline: true,
    availability: 'planned',
  },
  {
    id: 'native-neural',
    name: 'Native neural accelerator',
    runtime: 'CoreML / NNAPI / Vulkan',
    description:
      'Planned accelerated runtime for CoreML, NNAPI and Vulkan. This build runs Whisper.cpp on CPU instead.',
    accelerators: ['coreml', 'nnapi', 'vulkan', 'cpu'],
    quantization: ['int8', 'fp16'],
    streaming: true,
    offline: true,
    availability: 'planned',
  },
];

export type VoiceModelTier = 'compact' | 'balanced' | 'accurate';
export type VoiceBatteryProfile = 'low' | 'medium' | 'high';

export interface VoiceModelInfo {
  id: string;
  name: string;
  engineId: VoiceEngineId;
  quantization: VoiceQuantization;
  sizeMb: number;
  ramMb: number;
  /** Baseline latency on a CPU before accelerator and battery adjustments. */
  latencyMs: number;
  tier: VoiceModelTier;
  battery: VoiceBatteryProfile;
  languages: ReadonlyArray<VoiceLanguageCode>;
  description: string;
  availability: VoiceModelAvailability;
}

/** The exact model id Rust reports for the model shipped with the installer. */
export const VOICE_BUNDLED_MODEL_ID = 'local:ggml-small-q5_1.bin';

/** The one model present on a fresh desktop install, used for estimates and display. */
export const VOICE_BUNDLED_MODEL: VoiceModelInfo = {
  id: VOICE_BUNDLED_MODEL_ID,
  name: 'Whisper Small Q5_1 (bundled)',
  engineId: 'whisper-cpp',
  quantization: 'int8',
  sizeMb: 190,
  ramMb: 512,
  latencyMs: 210,
  tier: 'accurate',
  battery: 'high',
  languages: VOICE_LANGUAGE_CODES,
  description:
    'The multilingual GGML model shipped inside the desktop installer (ggml-small-q5_1.bin), run locally on CPU. A model placed in the local voice/models folder overrides it.',
  availability: 'bundled',
};

/**
 * Local model catalog. Sizes are footprints, never downloads.
 *
 * Only the bundled entry is installed and selectable today. The other entries
 * are reference or planned footprints kept for comparison and for future
 * runtimes; selecting them would not change the running engine.
 */
export const VOICE_MODELS: ReadonlyArray<VoiceModelInfo> = [
  VOICE_BUNDLED_MODEL,
  {
    id: 'dw-neural-int8',
    name: 'DeepWork Neural Tiny INT8',
    engineId: 'native-neural',
    quantization: 'int8',
    sizeMb: 28,
    ramMb: 96,
    latencyMs: 110,
    tier: 'compact',
    battery: 'low',
    languages: VOICE_LANGUAGE_CODES,
    description: 'Planned native-runtime model; not available in this build.',
    availability: 'planned',
  },
  {
    id: 'whisper-tiny-int8',
    name: 'Whisper Tiny INT8',
    engineId: 'whisper-cpp',
    quantization: 'int8',
    sizeMb: 42,
    ramMb: 140,
    latencyMs: 98,
    tier: 'compact',
    battery: 'low',
    languages: VOICE_LANGUAGE_CODES,
    description: 'Reference Whisper footprint; not bundled. Override with a custom GGML file.',
    availability: 'reference',
  },
  {
    id: 'vosk-small-int8',
    name: 'Vosk Small INT8',
    engineId: 'vosk',
    quantization: 'int8',
    sizeMb: 46,
    ramMb: 128,
    latencyMs: 106,
    tier: 'compact',
    battery: 'low',
    languages: ['en', 'hi', 'es', 'fr', 'de', 'pt'],
    description: 'Planned Vosk-runtime model; not available in this build.',
    availability: 'planned',
  },
  {
    id: 'whisper-base-fp16',
    name: 'Whisper Base FP16',
    engineId: 'whisper-cpp',
    quantization: 'fp16',
    sizeMb: 148,
    ramMb: 320,
    latencyMs: 124,
    tier: 'accurate',
    battery: 'medium',
    languages: VOICE_LANGUAGE_CODES,
    description: 'Reference FP16 Whisper footprint; not bundled. Override with a custom GGML file.',
    availability: 'reference',
  },
  {
    id: 'native-neural-fp16',
    name: 'DeepWork Neural Core FP16',
    engineId: 'native-neural',
    quantization: 'fp16',
    sizeMb: 76,
    ramMb: 190,
    latencyMs: 102,
    tier: 'balanced',
    battery: 'medium',
    languages: VOICE_LANGUAGE_CODES,
    description: 'Planned native-runtime model; not available in this build.',
    availability: 'planned',
  },
  {
    id: 'whisper-tiny-fp32',
    name: 'Whisper Tiny FP32',
    engineId: 'whisper-cpp',
    quantization: 'fp32',
    sizeMb: 75,
    ramMb: 210,
    latencyMs: 118,
    tier: 'balanced',
    battery: 'high',
    languages: VOICE_LANGUAGE_CODES,
    description: 'Reference FP32 Whisper footprint; not bundled. Override with a custom GGML file.',
    availability: 'reference',
  },
];

export const VOICE_LATENCY_TARGET_MS = 150;

// ── Preferences and persisted state ─────────────────────────────────────────

export type VoiceVadSensitivity = 'low' | 'balanced' | 'high';

/** One local microphone reported by the WebView's media-device list. */
export interface VoiceAudioInput {
  id: string;
  label: string;
}

export interface VoicePreferences {
  enabled: boolean;
  engineId: VoiceEnginePreference;
  modelId: string;
  accelerator: VoiceAcceleratorPreference;
  quantization: VoiceQuantization;
  language: VoiceLanguageCode;
  /** `'auto'` prefers the laptop's built-in microphone array; otherwise a deviceId. */
  microphoneId: string;
  autoDetectLanguage: boolean;
  translationEnabled: boolean;
  translationTarget: VoiceLanguageCode;
  overlayEnabled: boolean;
  hapticsEnabled: boolean;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  voiceActivityDetection: boolean;
  vadSensitivity: VoiceVadSensitivity;
  punctuationCommands: boolean;
  formattingCommands: boolean;
  handsFreeCommands: boolean;
  customVocabularyEnabled: boolean;
  smartFormatting: boolean;
  streamingPreview: boolean;
  cacheAudioEnabled: boolean;
  cacheRetentionMinutes: number;
  saveHistory: boolean;
  shortcut: string;
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  enabled: true,
  engineId: 'auto',
  modelId: 'auto',
  accelerator: 'auto',
  quantization: 'int8',
  language: 'en',
  microphoneId: 'auto',
  autoDetectLanguage: true,
  translationEnabled: false,
  translationTarget: 'es',
  overlayEnabled: true,
  hapticsEnabled: true,
  noiseSuppression: true,
  echoCancellation: true,
  voiceActivityDetection: true,
  vadSensitivity: 'balanced',
  punctuationCommands: true,
  formattingCommands: true,
  handsFreeCommands: true,
  customVocabularyEnabled: true,
  smartFormatting: false,
  streamingPreview: true,
  cacheAudioEnabled: false,
  cacheRetentionMinutes: 5,
  saveHistory: true,
  shortcut: 'Ctrl+Shift+V',
};

export const VOICE_CACHE_RETENTION_OPTIONS: ReadonlyArray<number> = [1, 5, 15, 30, 60];

export type VoiceVocabularyKind = 'deepwork' | 'project' | 'technical' | 'person' | 'custom';

export const VOICE_VOCABULARY_KINDS: ReadonlyArray<{
  kind: VoiceVocabularyKind;
  label: string;
  description: string;
}> = [
  {
    kind: 'deepwork',
    label: 'DeepWork term',
    description: 'Built-in method and product vocabulary.',
  },
  {
    kind: 'project',
    label: 'Project',
    description: 'Project, product or client names used in task titles.',
  },
  {
    kind: 'technical',
    label: 'Technical jargon',
    description: 'Framework, API, acronym and domain terms.',
  },
  { kind: 'person', label: 'Person', description: 'Names of people you work with.' },
  {
    kind: 'custom',
    label: 'Custom',
    description: 'Anything else the recognizer should bias toward.',
  },
];

export interface VoiceVocabularyEntry {
  id: string;
  term: string;
  /** Language-model bias weight, 1 (light) to 10 (strong). */
  weight: number;
  kind: VoiceVocabularyKind;
  language: VoiceLanguageCode;
  /** Common mis-recognitions that should resolve to the term. */
  variants: string[];
  builtIn: boolean;
}

export interface VoiceHistoryEntry {
  id: string;
  raw: string;
  text: string;
  translated: string | null;
  sourceLanguage: VoiceLanguageCode;
  targetLanguage: VoiceLanguageCode | null;
  owner: string;
  engine: string;
  model: string;
  quantization: VoiceQuantization;
  latencyMs: number;
  commands: string[];
  intentKind: VoiceIntentKind | null;
  createdAt: string;
}

export interface StoredVoiceState {
  preferences: VoicePreferences;
  vocabulary: VoiceVocabularyEntry[];
  history: VoiceHistoryEntry[];
}

export const VOICE_STATE_KEY = 'voice_state';
export const VOICE_HISTORY_LIMIT = 50;

// ── Session, overlay, DSP ───────────────────────────────────────────────────

export type VoiceSessionState = 'idle' | 'listening' | 'processing' | 'completed' | 'error';

export interface VoiceStateDescriptor {
  state: VoiceSessionState;
  label: string;
  description: string;
}

export const VOICE_STATE_DESCRIPTORS: ReadonlyArray<VoiceStateDescriptor> = [
  { state: 'idle', label: 'Idle', description: 'Microphone is closed; no audio is buffered.' },
  {
    state: 'listening',
    label: 'Listening',
    description: 'Audio is streaming into the local ring buffer and voice activity detection.',
  },
  {
    state: 'processing',
    label: 'Processing',
    description: 'Local speech inference, vocabulary and translation are finishing.',
  },
  {
    state: 'completed',
    label: 'Completed',
    description: 'The local transcript is ready and nothing left the device.',
  },
  {
    state: 'error',
    label: 'Error',
    description: 'A local engine or microphone step needs attention.',
  },
];

export interface VoiceFrameReport {
  rms: number;
  db: number;
  noiseFloorDb: number;
  snrDb: number;
  gain: number;
  suppressionDb: number;
  echoSuppressed: boolean;
  vadActive: boolean;
  speechDetected: boolean;
  speechStart: boolean;
  speechEnd: boolean;
  speechRatio: number;
  bufferedSamples: number;
  bufferedMs: number;
  waveform: number[];
}

export interface VoiceDspSettings {
  sampleRate: number;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  voiceActivityDetection: boolean;
  sensitivity: VoiceVadSensitivity;
  ringCapacitySeconds: number;
}

// ── Translation, commands, intents and pipeline ─────────────────────────────

export interface VoiceTranslationResult {
  text: string;
  sourceLanguage: VoiceLanguageCode;
  targetLanguage: VoiceLanguageCode;
  detectedLanguage: VoiceLanguageCode;
  confidence: number;
  coverage: number;
  matchedPhrases: string[];
  untranslated: string[];
  engine: 'offline-dictionary';
  networkRequests: 0;
}

export interface VoiceCommandApplication {
  command: string;
  replacement: string;
  kind: 'punctuation' | 'formatting' | 'edit';
}

export type VoiceIntentKind =
  'dictate' | 'create-task' | 'create-goal' | 'start-focus' | 'translate' | 'set-language' | 'stop';

export type VoiceTaskPriority = 1 | 2 | 3 | 4;

export interface VoiceTaskDraft {
  title: string;
  priority: VoiceTaskPriority;
  quadrant: TaskQuadrant | null;
  deadline: string | null;
  tags: string[];
}

export interface VoiceGoalDraft {
  name: string;
  startDate: string;
  endDate: string;
  domain: 'professional' | 'personal';
}

export type VoiceIntent =
  | { kind: 'dictate'; text: string }
  | { kind: 'create-task'; draft: VoiceTaskDraft }
  | { kind: 'create-goal'; draft: VoiceGoalDraft }
  | { kind: 'start-focus'; title: string | null }
  | { kind: 'translate'; targetLanguage: VoiceLanguageCode; text: string }
  | { kind: 'set-language'; language: VoiceLanguageCode }
  | { kind: 'stop' };

export interface VoicePipelineContext {
  preferences: VoicePreferences;
  vocabulary: ReadonlyArray<VoiceVocabularyEntry>;
  activeLanguage?: VoiceLanguageCode;
  now?: Date;
  latencyMs?: number;
}

export interface VoicePipelineResult {
  raw: string;
  text: string;
  translated: string | null;
  sourceLanguage: VoiceLanguageCode;
  targetLanguage: VoiceLanguageCode | null;
  detectedLanguage: VoiceLanguageCode;
  translation: VoiceTranslationResult | null;
  commands: string[];
  commandApplications: VoiceCommandApplication[];
  vocabularyCorrections: string[];
  intent: VoiceIntent;
  latencyMs: number;
  untranslated: string[];
}

// ── Native bridge payloads (Tauri IPC) ──────────────────────────────────────

export interface NativeVoiceStatus {
  available: boolean;
  engineId: VoiceEngineId | null;
  engine: string;
  modelId: string | null;
  model: string | null;
  quantization: VoiceQuantization;
  accelerator: VoiceAccelerator;
  reason: string | null;
  languages: string[];
  runtimeDir: string;
  modelsDir: string;
  cacheDir: string;
  installSteps: string[];
  telemetry: 'disabled';
  network: 'disabled';
}

export interface NativeVoiceStartOptions {
  owner: string;
  language: string;
  sampleRate: number;
  cacheAudio: boolean;
  cacheTtlSecs: number;
}

export interface NativeVoiceSessionInfo {
  active: boolean;
  owner: string | null;
  language: string;
  startedAtMs: number;
}

export interface NativeVoiceTranscribeRequest {
  sessionId?: string | null;
  pcmBase64: string;
  sampleRate: number;
  language: string;
  partial?: boolean;
  /** Optional vocabulary bias prompt passed to Whisper's initial decoder context. */
  prompt?: string;
}

export interface NativeVoiceTranscriptResult {
  text: string;
  latencyMs: number;
  engine: string;
  model: string;
  language: string;
  audioMs: number;
}

export type NativeVoiceEvent =
  | { kind: 'state'; state: string }
  | { kind: 'speechStart'; atMs: number }
  | { kind: 'speechEnd'; atMs: number };

export interface VoiceCacheStats {
  files: number;
  bytes: number;
  encrypted: boolean;
  algorithm: string;
  ttlSecs: number;
}

export const EMPTY_VOICE_CACHE_STATS: VoiceCacheStats = {
  files: 0,
  bytes: 0,
  encrypted: true,
  algorithm: 'XChaCha20 + HMAC-SHA256',
  ttlSecs: 300,
};

export interface VoicePrivacyReport {
  networkRequests: 0;
  telemetry: false;
  audioLeavesDevice: false;
  cloudFallback: false;
  localInference: true;
  encryptedCache: boolean;
  cacheTtlMinutes: number;
  historySaved: boolean;
  guarantees: ReadonlyArray<{ title: string; detail: string }>;
}

export const VOICE_PRIVACY_GUARANTEES: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: 'Complete air-gapped operation',
    detail:
      'No cloud speech, translation or model endpoint is contacted — dictation works with networking off.',
  },
  {
    title: 'Data sovereignty',
    detail:
      'Audio features, ring buffers and transcripts stay in local memory and local storage on this device.',
  },
  {
    title: 'Encrypted temporary cache',
    detail:
      'Optional audio cache files and the custom vocabulary model cache use XChaCha20 encryption with a device-local key and a short TTL.',
  },
  {
    title: 'Zero telemetry',
    detail:
      'No analytics, crash uploads, voice fingerprints or third-party logging are attached to voice sessions.',
  },
  {
    title: 'Local dictionaries only',
    detail:
      'Translation and custom vocabulary come from embedded packs and the local SQLite cache.',
  },
];

export const VOICE_MODEL_STATUS_LABEL = {
  installed: 'Installed locally',
  missing: 'Model pack needed',
} as const;

export type VoiceModelStatus = keyof typeof VOICE_MODEL_STATUS_LABEL;
