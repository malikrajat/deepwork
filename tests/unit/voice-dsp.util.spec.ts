import { describe, expect, it } from 'vitest';
import {
  AudioRingBuffer,
  DEFAULT_VOICE_SAMPLE_RATE,
  VOICE_WAVEFORM_BARS,
  VoiceDspProcessor,
  base64ToPcm16,
  buildVoiceDspSettings,
  buildWaveform,
  clamp,
  computeRms,
  float32ToPcm16,
  pcm16ToBase64,
  pcm16ToFloat32,
  resampleLinear,
  rmsToDb,
} from '../../src/app/core/utils/voice-dsp.util';
import { DEFAULT_VOICE_PREFERENCES } from '../../src/app/core/models/voice.model';

function constantFrame(length: number, value: number): Float32Array {
  return new Float32Array(length).fill(value);
}

describe('AudioRingBuffer', () => {
  it('keeps samples in order and overwrites the oldest once full', () => {
    const ring = new AudioRingBuffer(4);
    expect(ring.size).toBe(0);
    ring.push([1, 2, 3]);
    expect(ring.snapshot()).toEqual(new Float32Array([1, 2, 3]));
    expect(ring.stats()).toEqual({ capacity: 4, length: 3, filledPercent: 75, overwritten: 0 });

    ring.push([4, 5, 6]);
    expect(ring.size).toBe(4);
    expect(ring.stats().overwritten).toBe(2);
    expect([...ring.snapshot()]).toEqual([3, 4, 5, 6]);
    expect([...ring.recent(2)]).toEqual([5, 6]);
    expect(ring.recent(99)).toEqual(ring.snapshot());
    expect(ring.recent(0).length).toBe(0);
    expect(ring.recent(-1).length).toBe(0);
    expect(ring.stats().filledPercent).toBe(100);

    ring.clear();
    expect(ring.size).toBe(0);
    expect(ring.stats().overwritten).toBe(0);
  });

  it('sanitises capacity and non-finite samples', () => {
    const ring = new AudioRingBuffer(Number.NaN);
    expect(ring.capacity).toBe(1);
    ring.push([Number.NaN]);
    expect(ring.snapshot()[0]).toBe(0);
    const zero = new AudioRingBuffer(0);
    expect(zero.capacity).toBe(1);
  });
});

describe('PCM and float helpers', () => {
  it('clamps and converts float samples to signed 16-bit PCM and back', () => {
    const pcm = float32ToPcm16([0, 1, -1, 2, -2, Number.NaN, 0.5]);
    expect(pcm[0]).toBe(0);
    expect(pcm[1]).toBe(32767);
    expect(pcm[2]).toBe(-32768);
    expect(pcm[3]).toBe(32767);
    expect(pcm[4]).toBe(-32768);
    expect(pcm[5]).toBe(0);
    expect(pcm[6]).toBe(16384);

    const floats = pcm16ToFloat32(new Int16Array([0, 32767, -32768]));
    expect(floats[0]).toBe(0);
    expect(floats[1]).toBeCloseTo(1, 3);
    expect(floats[2]).toBe(-1);
  });

  it('base64 round-trips PCM16 payloads', () => {
    const samples = new Int16Array([0, 1, -1, 32767, -32768, 1234, -4321]);
    const encoded = pcm16ToBase64(samples);
    expect(encoded.length).toBeGreaterThan(0);
    expect([...base64ToPcm16(encoded)]).toEqual([...samples]);

    // Exercise the chunked encoder path with more than one 32k chunk.
    const large = new Int16Array(40_000).map((_, index) => (index % 2000) - 1000);
    expect([...base64ToPcm16(pcm16ToBase64(large))]).toEqual([...large]);
  });

  it('resamples linearly, including no-op and invalid inputs', () => {
    const source = new Float32Array(48_000).map((_, index) => index / 48_000);
    const down = resampleLinear(source, 48_000, 16_000);
    expect(down.length).toBe(16_000);
    expect(down[0]).toBe(0);
    expect(down[1]).toBeCloseTo(3 / 48_000, 5);

    const copy = resampleLinear(source, 16_000, 16_000);
    expect(copy).not.toBe(source);
    expect(copy.length).toBe(source.length);

    expect(resampleLinear(new Float32Array(0), 48_000, 16_000).length).toBe(0);
    expect([...resampleLinear(new Float32Array([1, 2]), 0, 16_000)]).toEqual([1, 2]);
    expect([...resampleLinear(new Float32Array([1, 2]), 48_000, 0)]).toEqual([1, 2]);
    const up = resampleLinear(new Float32Array([0, 1]), 16_000, 32_000);
    expect(up.length).toBe(4);
    expect(up[up.length - 1]).toBe(1);
  });

  it('computes RMS, dB and waveform bars deterministically', () => {
    expect(computeRms([])).toBe(0);
    expect(computeRms([0.3, -0.4])).toBeCloseTo(Math.sqrt((0.09 + 0.16) / 2), 6);
    expect(computeRms([Number.NaN, 0.5])).toBeCloseTo(0.3536, 3);
    expect(rmsToDb(0)).toBe(-120);
    expect(rmsToDb(Number.NaN)).toBe(-120);
    expect(rmsToDb(0.1)).toBe(-20);

    expect(buildWaveform([]).every((value) => value === 0)).toBe(true);
    expect(buildWaveform([]).length).toBe(VOICE_WAVEFORM_BARS);
    const bars = buildWaveform([0, 0, 1, 0.25, -0.5], 5);
    expect(bars).toHaveLength(5);
    expect(Math.max(...bars)).toBe(1);
    expect(bars.every((value) => value >= 0 && value <= 1)).toBe(true);
    expect(buildWaveform([1], 0).length).toBe(1);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
  });

  it('maps preferences into DSP settings', () => {
    const settings = buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES);
    expect(settings).toEqual({
      sampleRate: DEFAULT_VOICE_SAMPLE_RATE,
      noiseSuppression: true,
      echoCancellation: true,
      voiceActivityDetection: true,
      sensitivity: 'balanced',
      ringCapacitySeconds: 12,
    });
  });
});

describe('VoiceDspProcessor', () => {
  it('starts and ends speech through hysteresis and tracks the ring buffer', () => {
    const processor = new VoiceDspProcessor(buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES));
    const speech = constantFrame(320, 0.2);

    const first = processor.processFrame(speech);
    expect(first.speechStart).toBe(false);
    expect(first.vadActive).toBe(false);
    const second = processor.processFrame(speech);
    expect(second.speechStart).toBe(true);
    expect(second.vadActive).toBe(true);
    expect(second.speechDetected).toBe(true);
    expect(second.waveform).toHaveLength(VOICE_WAVEFORM_BARS);
    expect(second.bufferedSamples).toBe(640);
    expect(second.bufferedMs).toBe(40);
    expect(processor.isSpeaking).toBe(true);
    expect(processor.lastProcessed.length).toBe(320);
    expect(processor.speechRatio).toBeGreaterThan(0);

    const silence = constantFrame(320, 0);
    let ended = false;
    for (let index = 0; index < 12; index++) {
      const report = processor.processFrame(silence);
      ended = ended || report.speechEnd;
    }
    expect(ended).toBe(true);
    expect(processor.isSpeaking).toBe(false);
    expect(processor.speechRatio).toBeLessThan(1);
    expect(processor.ring.stats().capacity).toBe(16_000 * 12);

    processor.reset();
    expect(processor.isSpeaking).toBe(false);
    expect(processor.ring.size).toBe(0);
    expect(processor.speechRatio).toBe(0);
  });

  it('picks up quiet laptop-microphone speech from a little distance', () => {
    const processor = new VoiceDspProcessor(buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES));
    const quietSpeech = constantFrame(320, 0.006);
    let started = false;
    for (let index = 0; index < 12; index++) {
      started = started || processor.processFrame(quietSpeech).speechStart;
    }
    expect(started).toBe(true);
    expect(processor.isSpeaking).toBe(true);
    expect(processor.ring.recent(320)[0]).toBeCloseTo(0.006, 4);
    let ended = false;
    for (let index = 0; index < 12; index++) {
      ended = ended || processor.processFrame(constantFrame(320, 0)).speechEnd;
    }
    expect(ended).toBe(true);
  });

  it('suppresses low-level noise and echo while leaving loud speech intact', () => {
    const processor = new VoiceDspProcessor(buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES));
    const quiet = processor.processFrame(constantFrame(320, 0.0005));
    expect(quiet.suppressionDb).toBeGreaterThan(0);
    expect(quiet.gain).toBeGreaterThan(0);
    expect(quiet.snrDb).toBeGreaterThan(-120);
    // The ring buffer keeps raw microphone audio for the recognizer; the gate
    // only shapes the waveform shown in the UI.
    expect(processor.ring.recent(320)[0]).toBeCloseTo(0.0005, 5);
    expect(processor.lastProcessed[0]).toBeLessThan(0.0005);

    const echo = processor.processFrame(constantFrame(320, 0.02), { echoReference: 0.06 });
    expect(echo.echoSuppressed).toBe(true);
    expect(echo.speechDetected).toBe(false);

    const doubleTalk = processor.processFrame(constantFrame(320, 0.2), { echoReference: 0.025 });
    expect(doubleTalk.echoSuppressed).toBe(false);
    expect(doubleTalk.suppressionDb).toBeGreaterThan(0);
  });

  it('handles decaying noise floors, zero frames, non-finite input and VAD disabled', () => {
    const prefs = { ...DEFAULT_VOICE_PREFERENCES, voiceActivityDetection: false };
    const processor = new VoiceDspProcessor(buildVoiceDspSettings(prefs));
    const zero = processor.processFrame(constantFrame(320, 0));
    expect(zero.db).toBe(-120);
    expect(zero.vadActive).toBe(false);

    // Non-finite and very quiet frames follow the noise-floor adaptation paths.
    processor.processFrame([Number.NaN, 0.0005, 0.0002]);
    processor.processFrame(constantFrame(320, 0.0001));
    processor.processFrame(constantFrame(320, 0.0002));

    const loud = processor.processFrame(constantFrame(320, 0.2));
    expect(loud.speechStart).toBe(true);
    expect(loud.vadActive).toBe(true);
    const loudAgain = processor.processFrame(constantFrame(320, 0.2));
    expect(loudAgain.speechStart).toBe(false);
    expect(loudAgain.vadActive).toBe(true);

    let ended = false;
    for (let index = 0; index < 12; index++) {
      const report = processor.processFrame(constantFrame(320, 0));
      ended = ended || report.speechEnd;
    }
    expect(ended).toBe(true);
  });

  it('honours sensitivity: high starts immediately, low needs more evidence', () => {
    const high = new VoiceDspProcessor({
      ...buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES),
      sensitivity: 'high',
    });
    expect(high.processFrame(constantFrame(320, 0.2)).speechStart).toBe(true);
    let highEnd = false;
    for (let index = 0; index < 8; index++) {
      highEnd = highEnd || high.processFrame(constantFrame(320, 0)).speechEnd;
    }
    expect(highEnd).toBe(true);

    const low = new VoiceDspProcessor({
      ...buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES),
      sensitivity: 'low',
    });
    expect(low.processFrame(constantFrame(320, 0.2)).speechStart).toBe(false);
    expect(low.processFrame(constantFrame(320, 0.2)).speechStart).toBe(false);
    expect(low.processFrame(constantFrame(320, 0.2)).speechStart).toBe(true);
  });

  it('treats invalid echo references safely', () => {
    const processor = new VoiceDspProcessor(buildVoiceDspSettings(DEFAULT_VOICE_PREFERENCES));
    const report = processor.processFrame(constantFrame(160, 0.1), { echoReference: Number.NaN });
    expect(report.echoSuppressed).toBe(false);
    expect(report.rms).toBeCloseTo(0.1, 3);
  });
});
