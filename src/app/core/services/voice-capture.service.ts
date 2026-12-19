import { Injectable, signal } from '@angular/core';
import { DEFAULT_VOICE_SAMPLE_RATE, resampleLinear } from '../utils/voice-dsp.util';

export interface VoiceCaptureOptions {
  /** Called with 16 kHz mono frames ready for the local DSP/ring buffer. */
  onFrame: (samples: Float32Array, sampleRate: number) => void;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  targetSampleRate?: number;
}

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof globalThis === 'undefined') return null;
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/**
 * Local microphone capture through the WebView's audio layer.
 *
 * `getUserMedia` is the platform audio HAL delegate (WASAPI on Windows,
 * CoreAudio on macOS, PulseAudio/ALSA on Linux, AAudio on Android). Frames are
 * downsampled to 16 kHz mono in memory and pushed straight into the caller's
 * DSP pipeline — nothing is recorded to disk by this service.
 */
@Injectable({ providedIn: 'root' })
export class VoiceCaptureService {
  readonly active = signal(false);

  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sink: GainNode | null = null;

  async start(options: VoiceCaptureOptions): Promise<void> {
    this.stop();
    const media = globalThis.navigator?.mediaDevices;
    if (!media?.getUserMedia) {
      throw new DOMException(
        'Microphone capture is not available on this device.',
        'NotSupportedError',
      );
    }

    const stream = await media.getUserMedia({
      video: false,
      audio: {
        echoCancellation: options.echoCancellation,
        noiseSuppression: options.noiseSuppression,
        autoGainControl: false,
        channelCount: 1,
      },
    });

    const Constructor = audioContextConstructor();
    if (!Constructor) {
      for (const track of stream.getTracks()) track.stop();
      throw new DOMException('Local audio processing is not available here.', 'NotSupportedError');
    }

    const context = new Constructor();
    try {
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const sink = context.createGain();
      sink.gain.value = 0;
      const targetRate = options.targetSampleRate ?? DEFAULT_VOICE_SAMPLE_RATE;

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        const channel = event.inputBuffer.getChannelData(0);
        const frame = new Float32Array(channel.length);
        frame.set(channel);
        const resampled =
          context.sampleRate === targetRate
            ? frame
            : resampleLinear(frame, context.sampleRate, targetRate);
        options.onFrame(resampled, targetRate);
      };

      source.connect(processor);
      processor.connect(sink);
      sink.connect(context.destination);
      if (context.state === 'suspended') {
        await context.resume().catch(() => undefined);
      }

      this.stream = stream;
      this.context = context;
      this.source = source;
      this.processor = processor;
      this.sink = sink;
      this.active.set(true);
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      await context.close().catch(() => undefined);
      throw error;
    }
  }

  stop(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    try {
      this.source?.disconnect();
      this.sink?.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this.context) {
      void this.context.close().catch(() => undefined);
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
    }
    this.processor = null;
    this.source = null;
    this.sink = null;
    this.context = null;
    this.stream = null;
    this.active.set(false);
  }
}
