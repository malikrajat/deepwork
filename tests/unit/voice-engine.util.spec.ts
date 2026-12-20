import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectVoiceHardware,
  estimateLatencyMs,
  formatLatency,
  latencyBudget,
  resolveVoiceRuntime,
} from '../../src/app/core/utils/voice-engine.util';
import { VOICE_MODELS } from '../../src/app/core/models/voice.model';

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
    delete (navigator as unknown as Record<string, unknown>).deviceMemory;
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

  it('auto-selects the fastest compatible local runtime under the 150 ms budget', () => {
    const mac = resolveVoiceRuntime(BASE_PREFS, MAC_HARDWARE);
    expect(mac.modelId).toBe('whisper-tiny-int8');
    expect(mac.engineId).toBe('whisper-cpp');
    expect(mac.accelerator).toBe('coreml');
    expect(mac.meetsLatencyTarget).toBe(true);
    expect(mac.offline).toBe(true);
    expect(mac.targetMs).toBe(150);

    const windows = resolveVoiceRuntime(BASE_PREFS, WINDOWS_HARDWARE);
    expect(windows.modelId).toBe('whisper-tiny-int8');
    expect(windows.accelerator).toBe('vulkan');

    const web = resolveVoiceRuntime(BASE_PREFS, WEB_HARDWARE);
    expect(web.accelerator).toBe('cpu');
    expect(web.estimatedLatencyMs).toBeLessThanOrEqual(150);

    // On Android both Vulkan and NNAPI are present; the faster runtime wins.
    const androidAuto = resolveVoiceRuntime(BASE_PREFS, ANDROID_HARDWARE);
    expect(androidAuto.modelId).toBe('whisper-tiny-int8');
    expect(androidAuto.accelerator).toBe('vulkan');

    const androidNative = resolveVoiceRuntime(
      { ...BASE_PREFS, engineId: 'native-neural' },
      ANDROID_HARDWARE,
    );
    expect(androidNative.modelId).toBe('dw-neural-int8');
    expect(androidNative.accelerator).toBe('nnapi');
  });

  it('honours explicit models, engines, quantization and accelerator preferences', () => {
    const explicit = resolveVoiceRuntime(
      { ...BASE_PREFS, modelId: 'whisper-base-fp16' },
      WINDOWS_HARDWARE,
    );
    expect(explicit.modelId).toBe('whisper-base-fp16');
    expect(explicit.quantization).toBe('fp16');

    const cpuPreferred = resolveVoiceRuntime({ ...BASE_PREFS, accelerator: 'cpu' }, MAC_HARDWARE);
    expect(cpuPreferred.modelId).toBe('whisper-tiny-int8');
    expect(cpuPreferred.accelerator).toBe('cpu');
    expect(cpuPreferred.estimatedLatencyMs).toBe(83);

    const unsupportedAccelerator = resolveVoiceRuntime(
      { ...BASE_PREFS, accelerator: 'nnapi' },
      MAC_HARDWARE,
    );
    expect(unsupportedAccelerator.accelerator).toBe('coreml');

    const vosk = resolveVoiceRuntime({ ...BASE_PREFS, engineId: 'vosk' }, WINDOWS_HARDWARE);
    expect(vosk.engineId).toBe('vosk');
    expect(vosk.modelId).toBe('vosk-small-int8');

    const voskFp32 = resolveVoiceRuntime(
      { ...BASE_PREFS, engineId: 'vosk', quantization: 'fp32', accelerator: 'auto' },
      WINDOWS_HARDWARE,
    );
    expect(voskFp32.engineId).toBe('vosk');
    expect(voskFp32.quantization).toBe('int8');
    expect(voskFp32.accelerator).toBe('cpu');

    const unknownModel = resolveVoiceRuntime(
      { ...BASE_PREFS, modelId: 'missing-model' },
      WEB_HARDWARE,
    );
    expect(unknownModel.modelId).toBe('whisper-tiny-int8');
  });

  it('falls back to a language-capable engine when the requested engine lacks the language', () => {
    const arabicVosk = resolveVoiceRuntime(
      { ...BASE_PREFS, engineId: 'vosk', language: 'ar' },
      WINDOWS_HARDWARE,
    );
    expect(arabicVosk.engineId).toBe('whisper-cpp');
    expect(arabicVosk.model.languages).toContain('ar');
  });

  it('reports latency budget levels and format', () => {
    const excellent = resolveVoiceRuntime(BASE_PREFS, MAC_HARDWARE);
    expect(latencyBudget(excellent).level).toBe('excellent');
    expect(latencyBudget(excellent).meetsTarget).toBe(true);
    expect(latencyBudget(excellent).marginMs).toBeGreaterThan(0);
    expect(latencyBudget(excellent).realTimeFactor).toBeLessThan(0.15);

    const good = resolveVoiceRuntime({ ...BASE_PREFS, modelId: 'whisper-base-fp16' }, WEB_HARDWARE);
    expect(latencyBudget(good).level).toBe('good');
    expect(latencyBudget(good).meetsTarget).toBe(true);

    const over = resolveVoiceRuntime(
      { ...BASE_PREFS, modelId: 'whisper-base-fp16' },
      { ...WEB_HARDWARE, batterySaver: true },
    );
    expect(over.estimatedLatencyMs).toBeGreaterThan(150);
    expect(over.meetsLatencyTarget).toBe(false);
    const budget = latencyBudget(over);
    expect(budget.level).toBe('over');
    expect(budget.marginMs).toBeLessThan(0);

    expect(formatLatency(92.4)).toBe('92 ms');
    expect(formatLatency(0)).toBe('0 ms');
    expect(formatLatency(Number.NaN)).toBe('—');
    expect(formatLatency(-1)).toBe('—');
  });
});
