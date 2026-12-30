import { Injectable } from '@angular/core';
import type {
  NativeVoiceEvent,
  NativeVoiceSessionInfo,
  NativeVoiceStartOptions,
  NativeVoiceStatus,
  NativeVoiceTranscriptResult,
  NativeVoiceTranscribeRequest,
  VoiceCacheStats,
} from '../models/voice.model';
import { isDesktopRuntime } from '../utils/platform.util';

/** True when this page is inside the packaged Tauri desktop app. */
export function inTauriRuntime(): boolean {
  return isDesktopRuntime();
}

/**
 * Thin typed bridge to the local Tauri voice commands in `voice.rs`.
 *
 * Every command here is local IPC: status discovery, session start/stop, local
 * Whisper.cpp transcription and encrypted cache management. No method builds a
 * URL or touches the network.
 */
@Injectable({ providedIn: 'root' })
export class VoiceBridgeService {
  get isNative(): boolean {
    return inTauriRuntime();
  }

  private async call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<T>(command, args);
  }

  /** Inspect local runtime/model folders. Returns null outside Tauri. */
  async status(): Promise<NativeVoiceStatus | null> {
    if (!this.isNative) return null;
    return this.call<NativeVoiceStatus>('voice_status');
  }

  async start(options: NativeVoiceStartOptions): Promise<NativeVoiceSessionInfo | null> {
    if (!this.isNative) return null;
    return this.call<NativeVoiceSessionInfo>('voice_start', { options });
  }

  async stop(): Promise<NativeVoiceSessionInfo | null> {
    if (!this.isNative) return null;
    return this.call<NativeVoiceSessionInfo>('voice_stop');
  }

  async audioChunk(samples: number[], sampleRate: number): Promise<unknown> {
    if (!this.isNative) return null;
    return this.call('voice_audio_chunk', { samples, sampleRate });
  }

  async transcribe(request: NativeVoiceTranscribeRequest): Promise<NativeVoiceTranscriptResult> {
    return this.call<NativeVoiceTranscriptResult>('voice_transcribe', { request });
  }

  async cacheAudio(payload: {
    id?: string;
    audioBase64: string;
    sampleRate: number;
    ttlSecs?: number;
  }): Promise<VoiceCacheStats> {
    return this.call<VoiceCacheStats>('voice_cache_audio', { payload });
  }

  async cacheRead(id: string): Promise<string> {
    return this.call<string>('voice_cache_read_audio', { id });
  }

  async cacheClear(): Promise<VoiceCacheStats> {
    return this.call<VoiceCacheStats>('voice_cache_clear');
  }

  async cacheStats(ttlSecs?: number): Promise<VoiceCacheStats> {
    return this.call<VoiceCacheStats>('voice_cache_stats', { ttlSecs });
  }

  /** Mirror the custom vocabulary model cache as an encrypted local file. */
  async cacheVocabulary(
    vocabularyJson: string,
  ): Promise<{ bytes: number; encrypted: boolean; algorithm: string }> {
    return this.call('voice_cache_vocabulary', { payload: { vocabularyJson } });
  }

  /** Read the encrypted vocabulary model cache, if one exists on this device. */
  async readVocabulary(): Promise<string | null> {
    return this.call<string | null>('voice_cache_read_vocabulary');
  }

  /** Subscribe to local `deepwork:voice` engine events. Returns an unsubscribe fn. */
  async listen(handler: (event: NativeVoiceEvent) => void): Promise<() => void> {
    if (!this.isNative) return () => undefined;
    const { listen } = await import('@tauri-apps/api/event');
    return listen<NativeVoiceEvent>('deepwork:voice', (event) => handler(event.payload));
  }
}
