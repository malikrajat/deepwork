import {
  VOICE_ENGINES,
  VOICE_LATENCY_TARGET_MS,
  VOICE_MODELS,
  type VoiceAccelerator,
  type VoiceEngineId,
  type VoiceEngineInfo,
  type VoiceLanguageCode,
  type VoiceModelInfo,
  type VoicePlatform,
  type VoicePreferences,
  type VoiceQuantization,
} from '../models/voice.model';

/**
 * Offline runtime selection: pick a local engine, model, quantization and
 * accelerator, then report whether the estimated latency stays under the
 * 150 ms transcription target. Pure arithmetic — no network, no probing.
 */

export interface VoiceHardwareProfile {
  platform: VoicePlatform;
  accelerators: VoiceAccelerator[];
  memoryMb: number;
  batterySaver: boolean;
}

export interface ResolvedVoiceRuntime {
  engineId: VoiceEngineId;
  engineName: string;
  modelId: string;
  modelName: string;
  quantization: VoiceQuantization;
  accelerator: VoiceAccelerator;
  estimatedLatencyMs: number;
  meetsLatencyTarget: boolean;
  targetMs: number;
  model: VoiceModelInfo;
  engine: VoiceEngineInfo;
  offline: true;
}

export interface VoiceLatencyBudget {
  targetMs: number;
  estimatedMs: number;
  marginMs: number;
  meetsTarget: boolean;
  realTimeFactor: number;
  level: 'excellent' | 'good' | 'over';
}

const ACCELERATOR_MULTIPLIER: Record<VoiceAccelerator, number> = {
  coreml: 0.65,
  nnapi: 0.75,
  vulkan: 0.8,
  cpu: 1,
};

const QUANTIZATION_MULTIPLIER: Record<VoiceQuantization, number> = {
  int8: 0.85,
  fp16: 1,
  fp32: 1.15,
};

const ACCELERATOR_ORDER: ReadonlyArray<VoiceAccelerator> = ['coreml', 'nnapi', 'vulkan', 'cpu'];

/** Infer the local hardware profile from the runtime environment. */
export function detectVoiceHardware(
  override: Partial<VoiceHardwareProfile> = {},
): VoiceHardwareProfile {
  const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
    (Navigator & { deviceMemory?: number; userAgentData?: { platform?: string } }) | undefined;
  const hint = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`;
  let platform: VoicePlatform = 'web';
  if (/android/i.test(hint)) platform = 'android';
  else if (/iphone|ipad|ipod/i.test(hint)) platform = 'ios';
  else if (/mac/i.test(hint)) platform = 'macos';
  else if (/win/i.test(hint)) platform = 'windows';
  else if (/linux|x11/i.test(hint)) platform = 'linux';

  const accelerators: VoiceAccelerator[] =
    platform === 'macos' || platform === 'ios'
      ? ['coreml', 'cpu']
      : platform === 'android'
        ? ['nnapi', 'vulkan', 'cpu']
        : platform === 'windows' || platform === 'linux'
          ? ['vulkan', 'cpu']
          : ['cpu'];
  const memoryMb =
    typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
      ? Math.round(nav.deviceMemory * 1024)
      : 8192;
  return {
    platform: override.platform ?? platform,
    accelerators: override.accelerators ? [...override.accelerators] : accelerators,
    memoryMb: override.memoryMb ?? memoryMb,
    batterySaver: override.batterySaver ?? false,
  };
}

/** Estimate local inference latency for a model on an accelerator. */
export function estimateLatencyMs(
  model: VoiceModelInfo,
  accelerator: VoiceAccelerator,
  batterySaver = false,
): number {
  const base =
    model.latencyMs *
    ACCELERATOR_MULTIPLIER[accelerator] *
    QUANTIZATION_MULTIPLIER[model.quantization];
  return Math.max(1, Math.round(base * (batterySaver ? 1.3 : 1)));
}

function acceleratorFor(
  engine: VoiceEngineInfo,
  preference: VoicePreferences['accelerator'],
  hardware: VoiceHardwareProfile,
): VoiceAccelerator {
  const usable = ACCELERATOR_ORDER.filter(
    (accelerator) =>
      hardware.accelerators.includes(accelerator) && engine.accelerators.includes(accelerator),
  );
  if (preference !== 'auto' && usable.includes(preference)) return preference;
  return usable[0] ?? 'cpu';
}

function quantizationFallback(preferred: VoiceQuantization): VoiceQuantization[] {
  const order: VoiceQuantization[] =
    preferred === 'int8'
      ? ['int8', 'fp16', 'fp32']
      : preferred === 'fp16'
        ? ['fp16', 'int8', 'fp32']
        : ['fp32', 'fp16', 'int8'];
  return order;
}

function toRuntime(
  model: VoiceModelInfo,
  engine: VoiceEngineInfo,
  accelerator: VoiceAccelerator,
  hardware: VoiceHardwareProfile,
): ResolvedVoiceRuntime {
  const estimatedLatencyMs = estimateLatencyMs(model, accelerator, hardware.batterySaver);
  return {
    engineId: engine.id,
    engineName: engine.name,
    modelId: model.id,
    modelName: model.name,
    quantization: model.quantization,
    accelerator,
    estimatedLatencyMs,
    meetsLatencyTarget: estimatedLatencyMs <= VOICE_LATENCY_TARGET_MS,
    targetMs: VOICE_LATENCY_TARGET_MS,
    model,
    engine,
    offline: true,
  };
}

/**
 * Choose the best local runtime for the user's preferences and language.
 *
 * Auto mode prefers the fastest compatible model, which keeps INT8 tiny models
 * under the 150 ms budget on a CPU alone. Explicit engines and models are
 * honoured (with a language-compatible fallback rather than an engine that
 * cannot hear the chosen language).
 */
export function resolveVoiceRuntime(
  preferences: Pick<
    VoicePreferences,
    'engineId' | 'modelId' | 'quantization' | 'accelerator' | 'language'
  >,
  hardware: VoiceHardwareProfile = detectVoiceHardware(),
): ResolvedVoiceRuntime {
  const supportedEngines = VOICE_ENGINES.filter((engine) => engine.availability === 'available');
  const supportedModels = VOICE_MODELS.filter(
    (model) =>
      model.availability === 'bundled' &&
      supportedEngines.some((engine) => engine.id === model.engineId),
  );
  const engines = new Map(supportedEngines.map((engine) => [engine.id, engine]));
  const language: VoiceLanguageCode = preferences.language;

  const buildCandidate = (model: VoiceModelInfo): ResolvedVoiceRuntime => {
    const engine = engines.get(model.engineId) ?? supportedEngines[0] ?? VOICE_ENGINES[0];
    return toRuntime(
      model,
      engine,
      acceleratorFor(engine, preferences.accelerator, hardware),
      hardware,
    );
  };

  // 1. An explicit model is honoured only when it is actually shipped; reference
  // and planned catalog entries do not change the running engine.
  if (preferences.modelId && preferences.modelId !== 'auto') {
    const explicit = supportedModels.find((model) => model.id === preferences.modelId);
    if (explicit) return buildCandidate(explicit);
  }

  // 2. Available engine + quantization + language, with graceful fallbacks.
  const languageModels = supportedModels.filter((model) => model.languages.includes(language));
  const requestedEngine = supportedEngines.some((engine) => engine.id === preferences.engineId)
    ? preferences.engineId
    : 'auto';
  const engineModels =
    requestedEngine === 'auto'
      ? supportedModels
      : supportedModels.filter((model) => model.engineId === requestedEngine);

  const attempts: VoiceModelInfo[][] = [];
  for (const quantization of quantizationFallback(preferences.quantization)) {
    attempts.push(
      engineModels.filter(
        (model) => model.quantization === quantization && model.languages.includes(language),
      ),
    );
  }
  attempts.push(engineModels.filter((model) => model.languages.includes(language)));
  attempts.push(languageModels);
  attempts.push([...supportedModels]);

  for (const candidates of attempts) {
    if (candidates.length === 0) continue;
    const ranked = candidates
      .map((model) => buildCandidate(model))
      .toSorted(
        (a, b) =>
          a.estimatedLatencyMs - b.estimatedLatencyMs ||
          a.model.sizeMb - b.model.sizeMb ||
          a.modelId.localeCompare(b.modelId),
      );
    const withinBudget = ranked.find((runtime) => runtime.meetsLatencyTarget);
    return withinBudget ?? ranked[0];
  }

  return buildCandidate(supportedModels[0] ?? VOICE_MODELS[0]);
}

/** Latency headroom summary for the overlay and the voice studio. */
export function latencyBudget(runtime: ResolvedVoiceRuntime): VoiceLatencyBudget {
  const marginMs = runtime.targetMs - runtime.estimatedLatencyMs;
  return {
    targetMs: runtime.targetMs,
    estimatedMs: runtime.estimatedLatencyMs,
    marginMs,
    meetsTarget: runtime.meetsLatencyTarget,
    realTimeFactor: Math.round((runtime.estimatedLatencyMs / 1000) * 1000) / 1000,
    level:
      runtime.estimatedLatencyMs <= 90 ? 'excellent' : runtime.meetsLatencyTarget ? 'good' : 'over',
  };
}

/** Human-friendly latency text, e.g. "92 ms". */
export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  return `${Math.round(ms)} ms`;
}
