import type {
  VoiceDspSettings,
  VoiceFrameReport,
  VoicePreferences,
  VoiceVadSensitivity,
} from '../models/voice.model';

/**
 * Pure local Digital Signal Processing and in-memory buffering.
 *
 * The processor is deliberately free of DOM and Tauri dependencies so the same
 * arithmetic can be unit-tested and mirrored by the Rust voice module. Nothing
 * here performs I/O: a frame enters, a processed frame leaves, and the fixed
 * ring buffer overwrites the oldest audio when it is full.
 */

export const DEFAULT_VOICE_SAMPLE_RATE = 16000;
export const VOICE_WAVEFORM_BARS = 24;

const VAD_START_FRAMES: Record<VoiceVadSensitivity, number> = { low: 3, balanced: 2, high: 1 };
const VAD_END_FRAMES: Record<VoiceVadSensitivity, number> = { low: 16, balanced: 12, high: 8 };
const VAD_THRESHOLD_MULTIPLIER: Record<VoiceVadSensitivity, number> = {
  low: 3.2,
  balanced: 2.2,
  high: 1.5,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Convert preference flags into the flat DSP configuration. */
export function buildVoiceDspSettings(preferences: VoicePreferences): VoiceDspSettings {
  return {
    sampleRate: DEFAULT_VOICE_SAMPLE_RATE,
    noiseSuppression: preferences.noiseSuppression,
    echoCancellation: preferences.echoCancellation,
    voiceActivityDetection: preferences.voiceActivityDetection,
    sensitivity: preferences.vadSensitivity,
    ringCapacitySeconds: 12,
  };
}

/**
 * Fixed-capacity in-memory ring buffer for audio frames.
 *
 * Writing past capacity overwrites the oldest samples — no allocation grows,
 * no temporary file is created and no copy is sent anywhere.
 */
export class AudioRingBuffer {
  readonly capacity: number;
  private readonly data: Float32Array;
  private writeIndex = 0;
  private length = 0;
  private overwritten = 0;

  constructor(capacity: number) {
    this.capacity = Number.isFinite(capacity) ? Math.max(1, Math.floor(capacity)) : 1;
    this.data = new Float32Array(this.capacity);
  }

  get size(): number {
    return this.length;
  }

  push(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      this.data[this.writeIndex] = Number.isFinite(samples[i]) ? samples[i] : 0;
      this.writeIndex = (this.writeIndex + 1) % this.capacity;
      if (this.length < this.capacity) {
        this.length++;
      } else {
        this.overwritten++;
      }
    }
  }

  /** All buffered samples, oldest first. */
  snapshot(): Float32Array {
    const output = new Float32Array(this.length);
    if (this.length < this.capacity) {
      output.set(this.data.subarray(0, this.length));
      return output;
    }
    const tail = this.capacity - this.writeIndex;
    output.set(this.data.subarray(this.writeIndex, this.capacity), 0);
    output.set(this.data.subarray(0, this.writeIndex), tail);
    return output;
  }

  /** The newest `count` samples in chronological order. */
  recent(count: number): Float32Array {
    const snapshot = this.snapshot();
    if (!Number.isFinite(count) || count <= 0) return new Float32Array(0);
    return snapshot.slice(Math.max(0, snapshot.length - Math.floor(count)));
  }

  clear(): void {
    this.data.fill(0);
    this.writeIndex = 0;
    this.length = 0;
    this.overwritten = 0;
  }

  stats(): { capacity: number; length: number; filledPercent: number; overwritten: number } {
    return {
      capacity: this.capacity,
      length: this.length,
      filledPercent: round((this.length / this.capacity) * 100, 1),
      overwritten: this.overwritten,
    };
  }
}

/** Clamp float samples (-1…1) into signed 16-bit PCM. */
export function float32ToPcm16(samples: ArrayLike<number>): Int16Array {
  const output = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const sample = Number.isFinite(samples[i]) ? clamp(samples[i], -1, 1) : 0;
    output[i] = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
  }
  return output;
}

/** Convert signed 16-bit PCM back to floats in the -1…1 range. */
export function pcm16ToFloat32(samples: Int16Array): Float32Array {
  const output = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    output[i] = samples[i] < 0 ? samples[i] / 0x8000 : samples[i] / 0x7fff;
  }
  return output;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Base64-encode little-endian PCM16 for the Tauri IPC bridge. */
export function pcm16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i], true);
  return bytesToBase64(bytes);
}

/** Decode base64 little-endian PCM16 (used by tests and local diagnostics). */
export function base64ToPcm16(base64: string): Int16Array {
  const bytes = base64ToBytes(base64);
  const count = Math.floor(bytes.length / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const output = new Int16Array(count);
  for (let i = 0; i < count; i++) output[i] = view.getInt16(i * 2, true);
  return output;
}

/** Linear resampling between audio rates, deterministic and allocation-only. */
export function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  if (!Number.isFinite(fromRate) || !Number.isFinite(toRate) || fromRate <= 0 || toRate <= 0) {
    return new Float32Array(samples);
  }
  if (fromRate === toRate) return new Float32Array(samples);
  const outputLength = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  const output = new Float32Array(outputLength);
  const step = fromRate / toRate;
  for (let i = 0; i < outputLength; i++) {
    const position = i * step;
    const left = Math.floor(position);
    const frac = position - left;
    const a = samples[Math.min(left, samples.length - 1)] ?? 0;
    const b = samples[Math.min(left + 1, samples.length - 1)] ?? a;
    output[i] = a + (b - a) * frac;
  }
  return output;
}

export function computeRms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = Number.isFinite(samples[i]) ? samples[i] : 0;
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples.length);
}

export function rmsToDb(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0.000001) return -120;
  return round(20 * Math.log10(rms), 1);
}

/** Normalised peak bars for the overlay waveform. */
export function buildWaveform(samples: ArrayLike<number>, bars = VOICE_WAVEFORM_BARS): number[] {
  const count = Math.max(1, Math.floor(bars));
  const output = new Array<number>(count).fill(0);
  if (samples.length === 0) return output;
  for (let bar = 0; bar < count; bar++) {
    const start = Math.floor((bar * samples.length) / count);
    const end = Math.max(start + 1, Math.floor(((bar + 1) * samples.length) / count));
    let peak = 0;
    for (let i = start; i < end && i < samples.length; i++) {
      const value = Math.abs(samples[i]);
      if (Number.isFinite(value) && value > peak) peak = value;
    }
    output[bar] = round(Math.min(1, peak * 4), 2);
  }
  return output;
}

export interface VoiceDspFrameOptions {
  /** RMS of the playback reference for echo cancellation, if one is playing. */
  echoReference?: number;
}

/**
 * Local DSP pipeline: adaptive noise suppression, echo gating, automatic gain
 * control and hysteresis-based voice activity detection.
 */
export class VoiceDspProcessor {
  readonly settings: VoiceDspSettings;
  readonly ring: AudioRingBuffer;
  private noiseFloor = 0.0015;
  private agcGain = 1;
  private speechActive = false;
  private startRun = 0;
  private silenceRun = 0;
  private speechFrames = 0;
  private totalFrames = 0;
  private processed = new Float32Array(0);

  constructor(settings: VoiceDspSettings) {
    this.settings = { ...settings };
    this.ring = new AudioRingBuffer(
      Math.max(1, Math.round(settings.sampleRate * settings.ringCapacitySeconds)),
    );
  }

  get lastProcessed(): Float32Array {
    return this.processed;
  }

  get isSpeaking(): boolean {
    return this.speechActive;
  }

  get speechRatio(): number {
    return this.totalFrames > 0 ? round(this.speechFrames / this.totalFrames, 3) : 0;
  }

  reset(): void {
    this.noiseFloor = 0.0015;
    this.agcGain = 1;
    this.speechActive = false;
    this.startRun = 0;
    this.silenceRun = 0;
    this.speechFrames = 0;
    this.totalFrames = 0;
    this.processed = new Float32Array(0);
    this.ring.clear();
  }

  processFrame(frame: ArrayLike<number>, options: VoiceDspFrameOptions = {}): VoiceFrameReport {
    const sampleRate = this.settings.sampleRate;
    const rawRms = computeRms(frame);
    this.totalFrames++;

    // Adaptive noise floor: it follows quiet background sounds and ignores
    // loud speech so a voice never raises the threshold it has to clear.
    if (rawRms <= 0) {
      this.noiseFloor = Math.max(0.0005, this.noiseFloor * 0.98);
    } else if (!this.speechActive && rawRms < this.noiseFloor * 2.5) {
      this.noiseFloor = clamp(this.noiseFloor * 0.9 + rawRms * 0.1, 0.0005, 0.25);
    } else if (rawRms < this.noiseFloor) {
      this.noiseFloor = clamp(this.noiseFloor * 0.95 + rawRms * 0.05, 0.0005, 0.25);
    }

    const reference = Math.max(
      0,
      Number.isFinite(options.echoReference) ? (options.echoReference ?? 0) : 0,
    );
    const echoActive = this.settings.echoCancellation && reference > 0.02;
    const echoGain = echoActive ? clamp(1 - reference * 2.5, 0.2, 0.95) : 1;
    const echoSuppressed = echoActive && rawRms <= reference * 1.1;

    const threshold = this.noiseFloor * VAD_THRESHOLD_MULTIPLIER[this.settings.sensitivity];
    let noiseGain = 1;
    if (this.settings.noiseSuppression) {
      const gateThreshold = Math.max(this.noiseFloor * 1.4, 0.001);
      const ratio = rawRms / gateThreshold;
      noiseGain = ratio >= 1.5 ? 1 : 0.12 + 0.88 * clamp((ratio - 0.5) / 1.0, 0, 1);
    }

    let speechStart = false;
    let speechEnd = false;
    let voiced = rawRms > 0.0005 && !echoSuppressed;
    if (this.settings.voiceActivityDetection) {
      voiced = voiced && rawRms >= threshold;
      const startFrames = VAD_START_FRAMES[this.settings.sensitivity];
      const endFrames = VAD_END_FRAMES[this.settings.sensitivity];
      if (!this.speechActive) {
        this.startRun = voiced ? this.startRun + 1 : 0;
        if (this.startRun >= startFrames) {
          this.speechActive = true;
          speechStart = true;
          this.silenceRun = 0;
          this.startRun = 0;
        }
      } else if (voiced) {
        this.silenceRun = 0;
      } else {
        this.silenceRun++;
        if (this.silenceRun >= endFrames) {
          this.speechActive = false;
          speechEnd = true;
          this.silenceRun = 0;
        }
      }
    } else {
      const endFrames = VAD_END_FRAMES[this.settings.sensitivity];
      if (!this.speechActive && rawRms > 0.008) {
        this.speechActive = true;
        speechStart = true;
      } else if (this.speechActive && rawRms < 0.005) {
        this.silenceRun++;
        if (this.silenceRun >= endFrames) {
          this.speechActive = false;
          speechEnd = true;
          this.silenceRun = 0;
        }
      } else if (this.speechActive) {
        this.silenceRun = 0;
      }
    }
    if (this.speechActive) this.speechFrames++;

    // Automatic gain control: lift quiet speech toward a comfortable level
    // without pumping on silence.
    if (this.speechActive || voiced) {
      const perceived = rawRms * noiseGain * echoGain;
      const desired = clamp(0.08 / Math.max(perceived, 0.0005), 0.5, 4);
      this.agcGain = clamp(this.agcGain * 0.85 + desired * 0.15, 0.5, 4);
    } else {
      this.agcGain = clamp(this.agcGain * 0.98, 0.5, 4);
    }

    const gain = this.agcGain * noiseGain * echoGain;
    const processed = new Float32Array(frame.length);
    // Keep the ring buffer raw for speech recognition: gating and AGC are for
    // the waveform/level display, and the aggressive noise gate clips word
    // tails into artifacts Whisper misreads. The engine trims silence and
    // normalises the utterance itself.
    const captured = new Float32Array(frame.length);
    for (let i = 0; i < frame.length; i++) {
      const sample = Number.isFinite(frame[i]) ? frame[i] : 0;
      captured[i] = clamp(sample, -1, 1);
      processed[i] = clamp(sample * gain, -1, 1);
    }
    this.processed = processed;
    this.ring.push(captured);

    return {
      rms: round(rawRms, 4),
      db: rmsToDb(rawRms),
      noiseFloorDb: rmsToDb(this.noiseFloor),
      snrDb: round(rmsToDb(rawRms) - rmsToDb(this.noiseFloor), 1),
      gain: round(gain, 2),
      suppressionDb: round(-20 * Math.log10(Math.max(0.0001, noiseGain * echoGain)), 1),
      echoSuppressed,
      vadActive: this.speechActive,
      speechDetected: voiced || this.speechActive,
      speechStart,
      speechEnd,
      speechRatio: this.speechRatio,
      bufferedSamples: this.ring.size,
      bufferedMs: Math.round((this.ring.size / sampleRate) * 1000),
      waveform: buildWaveform(processed, VOICE_WAVEFORM_BARS),
    };
  }
}
