import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { VoiceCaptureService } from '../../src/app/core/services/voice-capture.service';

interface FakeProcessor {
  onaudioprocess: ((event: unknown) => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function installMedia(getUserMedia: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

describe('VoiceCaptureService', () => {
  let service: VoiceCaptureService;
  let trackStop: ReturnType<typeof vi.fn>;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let processor: FakeProcessor;
  let contextClose: ReturnType<typeof vi.fn>;
  let contextResume: ReturnType<typeof vi.fn>;
  let contextOptions: AudioContextOptions | undefined;
  let originalAudioContext: unknown;

  beforeEach(() => {
    TestBed.resetTestingModule();
    trackStop = vi.fn();
    getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: trackStop }],
    });
    installMedia(getUserMedia);
    originalAudioContext = (globalThis as unknown as Record<string, unknown>)['AudioContext'];
    processor = { onaudioprocess: null, connect: vi.fn(), disconnect: vi.fn() };
    contextClose = vi.fn().mockResolvedValue(undefined);
    contextResume = vi.fn().mockResolvedValue(undefined);
    contextOptions = undefined;
    class FakeAudioContext {
      sampleRate = 48_000;
      state = 'suspended';
      destination = {};
      constructor(options?: AudioContextOptions) {
        contextOptions = options;
      }
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createScriptProcessor = vi.fn(() => processor);
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
      resume = contextResume;
      close = contextClose;
    }
    (globalThis as unknown as Record<string, unknown>)['AudioContext'] = FakeAudioContext;
    service = TestBed.inject(VoiceCaptureService);
  });

  afterEach(() => {
    service.stop();
    TestBed.resetTestingModule();
    (globalThis as unknown as Record<string, unknown>)['AudioContext'] = originalAudioContext;
    delete (navigator as unknown as Record<string, unknown>)['mediaDevices'];
    vi.restoreAllMocks();
  });

  it('captures microphone audio, resamples frames and emits them to the pipeline', async () => {
    const frames: Array<{ samples: Float32Array; rate: number }> = [];
    await service.start({
      echoCancellation: true,
      noiseSuppression: true,
      onFrame: (samples, rate) => frames.push({ samples, rate }),
    });

    expect(service.active()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: false,
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    expect(contextOptions?.sampleRate).toBe(16_000);
    expect(contextResume).toHaveBeenCalled();

    const input = new Float32Array(4096).fill(0.25);
    processor.onaudioprocess?.({
      inputBuffer: { getChannelData: () => input },
    });
    expect(frames).toHaveLength(1);
    expect(frames[0].rate).toBe(16_000);
    expect(frames[0].samples.length).toBeGreaterThan(1300);
    expect(frames[0].samples[0]).toBeCloseTo(0.25, 5);

    service.stop();
    expect(service.active()).toBe(false);
    expect(trackStop).toHaveBeenCalled();
    expect(processor.disconnect).toHaveBeenCalled();
    expect(contextClose).toHaveBeenCalled();
  });

  it('passes through frames without resampling when the context is already at 16 kHz', async () => {
    class SameRateAudioContext {
      sampleRate = 16_000;
      state = 'running';
      destination = {};
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createScriptProcessor = vi.fn(() => processor);
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
    }
    (globalThis as unknown as Record<string, unknown>)['AudioContext'] = SameRateAudioContext;
    const frames: Float32Array[] = [];
    await service.start({
      echoCancellation: false,
      noiseSuppression: false,
      onFrame: (samples) => frames.push(samples),
    });
    const input = new Float32Array([0.1, 0.2, 0.3]);
    processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => input } });
    expect([...frames[0]]).toEqual([...input]);
  });

  it('prefers the built-in microphone array over a communications headset in auto mode', async () => {
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'audioinput', deviceId: 'headset', label: 'Headset (EMEET OfficeCore M0 Plus)' },
      {
        kind: 'audioinput',
        deviceId: 'builtin',
        label: 'Microphone Array (Intel Smart Sound Technology)',
      },
    ]);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });
    const requested: string[] = [];
    getUserMedia.mockImplementation(async (constraints: MediaStreamConstraints) => {
      const audio = constraints.audio as MediaTrackConstraints;
      const device = (audio.deviceId as { exact?: string } | undefined)?.exact ?? 'default';
      requested.push(device);
      return {
        getTracks: () => [{ stop: trackStop }],
        getAudioTracks: () => [
          {
            label:
              device === 'builtin' ? 'Microphone Array (Intel Smart Sound Technology)' : device,
            getSettings: () => ({ deviceId: device }),
          },
        ],
      };
    });

    await service.start({
      echoCancellation: true,
      noiseSuppression: true,
      deviceId: 'auto',
      onFrame: vi.fn(),
    });

    expect(requested).toEqual(['builtin']);
    expect(service.activeDeviceLabel()).toContain('Microphone Array');
  });

  it('honours an explicitly selected microphone', async () => {
    const requested: string[] = [];
    getUserMedia.mockImplementation(async (constraints: MediaStreamConstraints) => {
      const audio = constraints.audio as MediaTrackConstraints;
      requested.push((audio.deviceId as { exact?: string } | undefined)?.exact ?? 'default');
      return { getTracks: () => [{ stop: trackStop }] };
    });
    await service.start({
      echoCancellation: true,
      noiseSuppression: true,
      deviceId: 'headset-id',
      onFrame: vi.fn(),
    });
    expect(requested).toEqual(['headset-id']);
  });

  it('reports a missing microphone API', async () => {
    delete (navigator as unknown as Record<string, unknown>)['mediaDevices'];
    await expect(
      service.start({ echoCancellation: true, noiseSuppression: true, onFrame: vi.fn() }),
    ).rejects.toMatchObject({ name: 'NotSupportedError' });
    expect(service.active()).toBe(false);
  });

  it('stops the opened tracks when local audio processing is missing', async () => {
    delete (globalThis as unknown as Record<string, unknown>)['AudioContext'];
    delete (globalThis as unknown as Record<string, unknown>)['webkitAudioContext'];
    await expect(
      service.start({ echoCancellation: true, noiseSuppression: true, onFrame: vi.fn() }),
    ).rejects.toMatchObject({ name: 'NotSupportedError' });
    expect(trackStop).toHaveBeenCalled();
  });

  it('propagates microphone permission failures without activating', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    await expect(
      service.start({ echoCancellation: true, noiseSuppression: true, onFrame: vi.fn() }),
    ).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(service.active()).toBe(false);
  });

  it('cleans up if building the audio graph throws', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    class BrokenAudioContext {
      sampleRate = 48_000;
      state = 'running';
      destination = {};
      createMediaStreamSource = vi.fn(() => {
        throw new Error('audio graph failed');
      });
      createScriptProcessor = vi.fn(() => processor);
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
      resume = vi.fn().mockResolvedValue(undefined);
      close = close;
    }
    (globalThis as unknown as Record<string, unknown>)['AudioContext'] = BrokenAudioContext;
    await expect(
      service.start({ echoCancellation: true, noiseSuppression: true, onFrame: vi.fn() }),
    ).rejects.toThrow('audio graph failed');
    expect(trackStop).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(service.active()).toBe(false);
  });
});
