import { Injectable, signal } from '@angular/core';
import type { VoiceAudioInput } from '../models/voice.model';
import { DEFAULT_VOICE_SAMPLE_RATE, resampleLinear } from '../utils/voice-dsp.util';

export interface VoiceCaptureOptions {
  /** Called with 16 kHz mono frames ready for the local DSP/ring buffer. */
  onFrame: (samples: Float32Array, sampleRate: number) => void;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  /** `'auto'` or omitted prefers the laptop's built-in microphone array. */
  deviceId?: string;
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

const BUILT_IN_MICROPHONE_LABEL = /microphone array|mic array|built-?in|internal|integrated/i;
const EXTERNAL_MICROPHONE_LABEL =
  /headset|headphone|hands-?free|bluetooth|wireless|usb|webcam|virtual|cable|stereo mix|speakerphone|conference/i;

/** Whether a device label looks like the laptop's own microphone array. */
export function isBuiltInMicrophoneLabel(label: string): boolean {
  return BUILT_IN_MICROPHONE_LABEL.test(label) && !EXTERNAL_MICROPHONE_LABEL.test(label);
}

/** Pick the built-in microphone array from a device list, if one is visible. */
export function pickPreferredMicrophone(
  inputs: ReadonlyArray<VoiceAudioInput>,
): VoiceAudioInput | null {
  return inputs.find((input) => isBuiltInMicrophoneLabel(input.label)) ?? null;
}

async function listAudioInputs(media: MediaDevices | undefined): Promise<VoiceAudioInput[]> {
  if (!media || typeof media.enumerateDevices !== 'function') return [];
  try {
    const devices = await media.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({
        id: device.deviceId,
        label: (device.label || '').trim() || `Microphone ${index + 1}`,
      }));
  } catch {
    return [];
  }
}

function trackLabel(track: MediaStreamTrack | undefined): string {
  return (track?.label || '').trim();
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
  /** Label of the microphone currently being captured, for the studio UI. */
  readonly activeDeviceLabel = signal('');

  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sink: GainNode | null = null;

  /** Enumerate local microphones (labels appear after microphone permission). */
  async listInputs(): Promise<VoiceAudioInput[]> {
    return listAudioInputs(globalThis.navigator?.mediaDevices);
  }

  async start(options: VoiceCaptureOptions): Promise<void> {
    this.stop();
    this.activeDeviceLabel.set('');
    const media = globalThis.navigator?.mediaDevices;
    if (!media?.getUserMedia) {
      throw new DOMException(
        'Microphone capture is not available on this device.',
        'NotSupportedError',
      );
    }

    const openStream = (deviceId?: string): Promise<MediaStream> => {
      const audio: MediaTrackConstraints = {
        echoCancellation: options.echoCancellation,
        noiseSuppression: options.noiseSuppression,
        // Laptop microphones at arm's length are quiet; let the browser lift
        // speech into a useful range instead of forcing the user onto the lid.
        autoGainControl: true,
        channelCount: 1,
      };
      if (deviceId) audio.deviceId = { exact: deviceId };
      return media.getUserMedia({ video: false, audio });
    };

    const requested = options.deviceId && options.deviceId !== 'auto' ? options.deviceId : null;
    let stream: MediaStream | null = null;
    if (requested) {
      try {
        stream = await openStream(requested);
      } catch {
        stream = null;
      }
    }
    if (!stream) {
      const before = await listAudioInputs(media);
      const preferred = pickPreferredMicrophone(before);
      if (preferred) {
        try {
          stream = await openStream(preferred.id);
        } catch {
          stream = null;
        }
      }
      if (!stream) {
        stream = await openStream();
        // Device labels are usually hidden until the first permission grant.
        // Once the default stream is open, labels are visible: if the default
        // was a headset/virtual device, switch to the laptop's microphone array.
        const after = await listAudioInputs(media);
        const preferredAfter = pickPreferredMicrophone(after);
        if (preferredAfter) {
          const tracks = typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
          const activeTrack = tracks[0];
          const currentId = activeTrack?.getSettings?.().deviceId ?? '';
          const currentLabel =
            after.find((input) => input.id && input.id === currentId)?.label ??
            trackLabel(activeTrack);
          if (currentId !== preferredAfter.id && !isBuiltInMicrophoneLabel(currentLabel)) {
            try {
              const switched = await openStream(preferredAfter.id);
              for (const track of stream.getTracks()) track.stop();
              stream = switched;
            } catch {
              /* keep the system default stream */
            }
          }
        }
      }
    }
    if (!stream) {
      throw new DOMException('No microphone stream could be opened.', 'NotReadableError');
    }

    const activeTrack =
      typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks()[0] : undefined;
    this.activeDeviceLabel.set(trackLabel(activeTrack) || 'Default microphone');

    const Constructor = audioContextConstructor();
    if (!Constructor) {
      for (const track of stream.getTracks()) track.stop();
      throw new DOMException('Local audio processing is not available here.', 'NotSupportedError');
    }

    const targetRate = options.targetSampleRate ?? DEFAULT_VOICE_SAMPLE_RATE;
    // Ask the WebView's audio graph for the speech rate directly. The browser
    // resamples with a proper anti-aliasing filter; the old 48 kHz -> 16 kHz
    // linear resample aliased sibilants and made dictation mishear words.
    let context: AudioContext;
    try {
      context = new Constructor({ sampleRate: targetRate, latencyHint: 'interactive' });
    } catch {
      context = new Constructor();
    }
    try {
      const source = context.createMediaStreamSource(stream);
      const frameSize = context.sampleRate === targetRate ? 1024 : 4096;
      const processor = context.createScriptProcessor(frameSize, 1, 1);
      const sink = context.createGain();
      sink.gain.value = 0;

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
