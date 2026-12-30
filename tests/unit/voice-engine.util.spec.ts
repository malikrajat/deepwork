import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectVoiceHardware,
  estimateLatencyMs,
  formatLatency,
  latencyBudget,
  resolveVoiceRuntime,
} from '../../src/app/core/utils/voice-engine.util';
import {
  VOICE_BUNDLED_MODEL,
  VOICE_BUNDLED_MODEL_ID,
  VOICE_ENGINES,
  VOICE_MODELS,
} from '../../src/app/core/models/voice.model';

const MAC_HARDWARE = {
  platform: 'macos' as const,
  accelerators: ['coreml' as const, 'cpu' as const],
  memoryMb: 16_384,
  batterySaver: false,
};
const WINDOWS_HARDWARE = {
  platform: 'windows' as const,
  accelerators: ['vulkan' as const, 'cpu' as const],
  memoryMb: 16_384,
  batterySaver: false,
};
const ANDROID_HARDWARE = {
  platform: 'android' as const,
  accelerators: ['nnapi' as const, 'vulkan' as const, 'cpu' as const],
  memoryMb: 8_192,
  batterySaver: false,
};
const WEB_HARDWARE = {
  platform: 'web' as const,
  accelerators: ['cpu' as const],
  memoryMb: 8_192,
  batterySaver: false,
};

const BASE_PREFS = {
  engineId: 'auto' as const,
  modelId: 'auto',
  quantization: 'int8' as const,
  accelerator: 'auto' as const,
  language: 'en' as const,
};

describe('offline voice engine resolution', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects a hardware profile from the runtime navigator', () => {
    const hardware = detectVoiceHardware();
    expect(['windows', 'macos', 'linux', 'android', 'ios', 'web']).toContain(hardware.platform);
    expect(hardware.accelerators).toContain('cpu');
    expect(hardware.memoryMb).toBeGreaterThan(0);
    expect(hardware.batterySaver).toBe(false);

    const override = detectVoiceHardware({ platform: 'linux', batterySaver: true, memoryMb: 2048 });
    expect(override).toMatchObject({ platform: 'linux', batterySaver: true, memoryMb: 2048 });
    expect(detectVoiceHardware({ accelerators: ['coreml', 'cpu'] }).accelerators).toEqual([
      'coreml',
      'cpu',
    ]);
  });

  it('maps platform hints onto accelerators and device memory', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const userAgent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('');
    expect(detectVoiceHardware().platform).toBe('macos');
    expect(detectVoiceHardware().accelerators).toEqual(['coreml', 'cpu']);
    platform.mockReturnValue('Win32');
    expect(detectVoiceHardware().platform).toBe('windows');
    expect(detectVoiceHardware().accelerators).toEqual(['vulkan', 'cpu']);
    platform.mockReturnValue('Linux x86_64');
    expect(detectVoiceHardware().platform).toBe('linux');
    platform.mockReturnValue('');
    userAgent.mockReturnValue('Mozilla/5.0 Android 14');
    expect(detectVoiceHardware().platform).toBe('android');
    expect(detectVoiceHardware().accelerators).toEqual(['nnapi', 'vulkan', 'cpu']);
    userAgent.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    expect(detectVoiceHardware().platform).toBe('ios');
    userAgent.mockReturnValue('Mozilla/5.0 (Unknown)');
    expect(detectVoiceHardware().platform).toBe('web');
    expect(detectVoiceHardware().accelerators).toEqual(['cpu']);

    Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: 16 });
    expect(detectVoiceHardware().memoryMb).toBe(16_384);
    delete (navigator as unknown as Record<string, unknown>)['deviceMemory'];
  });

  it('estimates latency with accelerator, quantization and battery multipliers', () => {
    const model = VOICE_MODELS.find((entry) => entry.id === 'whisper-tiny-int8')!;
    expect(estimateLatencyMs(model, 'cpu')).toBe(83);
    expect(estimateLatencyMs(model, 'vulkan')).toBe(67);
    expect(estimateLatencyMs(model, 'coreml')).toBe(54);
    expect(estimateLatencyMs(model, 'nnapi', true)).toBe(81);
    const fp32 = VOICE_MODELS.find((entry) => entry.id === 'whisper-tiny-fp32')!;
    expect(estimateLatencyMs(fp32, 'cpu')).toBeGreaterThan(model.latencyMs);
  });

  it('catalogues only Whisper.cpp and the bundled model as available', () => {
    expect(VOICE_ENGINES.find((entry) => entry.id === 'whisper-cpp')?.availability).toBe(
      'available',
    );
    expect(VOICE_ENGINES.find((entry) => entry.id === 'whisper-cpp')?.accelerators).toEqual([
      'cpu',
    ]);
    expect(VOICE_ENGINES.find((entry) => entry.id === 'vosk')?.availability).toBe('planned');
    expect(VOICE_ENGINES.find((entry) => entry.id === 'native-neural')?.availability).toBe(
      'planned',
    );
    expect(VOICE_MODELS.filter((entry) => entry.availability === 'bundled')).toEqual([
      VOICE_BUNDLED_MODEL,
    ]);
    expect(VOICE_BUNDLED_MODEL.id).toBe('local:ggml-small-q5_1.bin');
    expect(VOICE_BUNDLED_MODEL.sizeMb).toBeGreaterThan(150);
    expect(VOICE_MODELS.find((entry) => entry.id === 'whisper-tiny-int8')?.availability).toBe(
      'reference',
    );
    expect(VOICE_MODELS.find((entry) => entry.id === 'vosk-small-int8')?.availability).toBe(
      'planned',
    );
  });

  it('always resolves to the bundled CPU runtime across platforms', () => {
    for (const hardware of [MAC_HARDWARE, WINDOWS_HARDWARE, ANDROID_HARDWARE, WEB_HARDWARE]) {
      const runtime = resolveVoiceRuntime(BASE_PREFS, hardware);
      expect(runtime.engineId).toBe('whisper-cpp');
      expect(runtime.modelId).toBe(VOICE_BUNDLED_MODEL_ID);
      expect(runtime.accelerator).toBe('cpu');
      expect(runtime.offline).toBe(true);
      expect(runtime.targetMs).toBe(150);
      expect(runtime.model.availability).toBe('bundled');
    }
  });

  it('ignores planned engines and reference models instead of pretending they run', () => {
    for (const engineId of ['vosk', 'native-neural'] as const) {
      const runtime = resolveVoiceRuntime({ ...BASE_PREFS, engineId }, WINDOWS_HARDWARE);
      expect(runtime.engineId).toBe('whisper-cpp');
      expect(runtime.modelId).toBe(VOICE_BUNDLED_MODEL_ID);
    }

    const reference = resolveVoiceRuntime(
      { ...BASE_PREFS, modelId: 'whisper-base-fp16' },
      WINDOWS_HARDWARE,
    );
    expect(reference.modelId).toBe(VOICE_BUNDLED_MODEL_ID);
    expect(reference.quantization).toBe('int8');

    const bundled = resolveVoiceRuntime(
      { ...BASE_PREFS, modelId: VOICE_BUNDLED_MODEL_ID },
      WINDOWS_HARDWARE,
    );
    expect(bundled.modelId).toBe(VOICE_BUNDLED_MODEL_ID);

    const quantization = resolveVoiceRuntime({ ...BASE_PREFS, quantization: 'fp16' }, WEB_HARDWARE);
    expect(quantization.quantization).toBe('int8');
    expect(quantization.accelerator).toBe('cpu');

    const arabic = resolveVoiceRuntime({ ...BASE_PREFS, language: 'ar' }, WINDOWS_HARDWARE);
    expect(arabic.model.languages).toContain('ar');
  });

  it('reports latency budget levels and format', () => {
    const bundled = resolveVoiceRuntime(BASE_PREFS, WEB_HARDWARE);
    const over = latencyBudget(bundled);
    expect(over.level).toBe('over');
    expect(over.meetsTarget).toBe(false);
    expect(over.marginMs).toBeLessThan(0);
    expect(over.estimatedMs).toBeGreaterThan(150);

    expect(latencyBudget({ ...bundled, estimatedLatencyMs: 80 }).level).toBe('excellent');
    const good = latencyBudget({
      ...bundled,
      estimatedLatencyMs: 120,
      meetsLatencyTarget: true,
    });
    expect(good.level).toBe('good');
    expect(good.meetsTarget).toBe(true);
    expect(good.marginMs).toBeGreaterThan(0);
    expect(good.realTimeFactor).toBe(0.12);

    const batterySaver = resolveVoiceRuntime(BASE_PREFS, { ...WEB_HARDWARE, batterySaver: true });
    expect(batterySaver.estimatedLatencyMs).toBeGreaterThan(bundled.estimatedLatencyMs);

    expect(formatLatency(92.4)).toBe('92 ms');
    expect(formatLatency(0)).toBe('0 ms');
    expect(formatLatency(Number.NaN)).toBe('\u2014');
    expect(formatLatency(-1)).toBe('\u2014');
  });
});
