import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  VoiceBridgeService,
  inTauriRuntime,
} from '../../src/app/core/services/voice-bridge.service';

const { invokeMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

describe('VoiceBridgeService', () => {
  let service: VoiceBridgeService;

  beforeEach(() => {
    TestBed.resetTestingModule();
    invokeMock.mockReset();
    listenMock.mockReset();
    service = TestBed.inject(VoiceBridgeService);
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'];
    TestBed.resetTestingModule();
  });

  it('is inert outside the packaged desktop app', async () => {
    expect(inTauriRuntime()).toBe(false);
    expect(service.isNative).toBe(false);
    expect(await service.status()).toBeNull();
    expect(
      await service.start({
        owner: 'x',
        language: 'en',
        sampleRate: 16_000,
        cacheAudio: false,
        cacheTtlSecs: 300,
      }),
    ).toBeNull();
    expect(await service.stop()).toBeNull();
    expect(await service.audioChunk([0.1], 16_000)).toBeNull();
    const unlisten = await service.listen(() => undefined);
    expect(typeof unlisten).toBe('function');
    expect(invokeMock).not.toHaveBeenCalled();
    expect(listenMock).not.toHaveBeenCalled();
  });

  it('forwards each local command to Tauri IPC with its typed payload', async () => {
    (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
    expect(service.isNative).toBe(true);
    invokeMock.mockResolvedValue('ok');

    await service.status();
    await service.start({
      owner: 'task-title',
      language: 'en',
      sampleRate: 16_000,
      cacheAudio: true,
      cacheTtlSecs: 300,
    });
    await service.stop();
    await service.audioChunk([0.1, 0.2], 16_000);
    await service.transcribe({
      pcmBase64: 'AAAA',
      sampleRate: 16_000,
      language: 'en',
      partial: false,
      prompt: 'DeepWork',
    });
    await service.cacheAudio({ id: 'clip', audioBase64: 'AAAA', sampleRate: 16_000, ttlSecs: 300 });
    await service.cacheRead('clip');
    await service.cacheClear();
    await service.cacheStats(300);
    await service.cacheVocabulary('[{"term":"DeepWork"}]');
    await service.readVocabulary();

    expect(invokeMock.mock.calls.map((call) => call[0])).toEqual([
      'voice_status',
      'voice_start',
      'voice_stop',
      'voice_audio_chunk',
      'voice_transcribe',
      'voice_cache_audio',
      'voice_cache_read_audio',
      'voice_cache_clear',
      'voice_cache_stats',
      'voice_cache_vocabulary',
      'voice_cache_read_vocabulary',
    ]);
    expect(invokeMock).toHaveBeenCalledWith('voice_start', {
      options: {
        owner: 'task-title',
        language: 'en',
        sampleRate: 16_000,
        cacheAudio: true,
        cacheTtlSecs: 300,
      },
    });
    expect(invokeMock).toHaveBeenCalledWith('voice_transcribe', {
      request: {
        pcmBase64: 'AAAA',
        sampleRate: 16_000,
        language: 'en',
        partial: false,
        prompt: 'DeepWork',
      },
    });
    expect(invokeMock).toHaveBeenCalledWith('voice_cache_read_audio', { id: 'clip' });
    expect(invokeMock).toHaveBeenCalledWith('voice_cache_stats', { ttlSecs: 300 });
    expect(invokeMock).toHaveBeenCalledWith('voice_cache_vocabulary', {
      payload: { vocabularyJson: '[{"term":"DeepWork"}]' },
    });
    expect(invokeMock).toHaveBeenCalledWith('voice_cache_read_vocabulary', undefined);
  });

  it('subscribes to local engine events and returns the unlisten callback', async () => {
    (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
    const unlisten = vi.fn();
    const registration: { handler?: (event: { payload: unknown }) => void } = {};
    listenMock.mockImplementation(
      async (_event: string, callback: (event: { payload: unknown }) => void) => {
        registration.handler = callback;
        return unlisten;
      },
    );
    const received: unknown[] = [];
    const stop = await service.listen((event) => received.push(event));
    expect(listenMock).toHaveBeenCalledWith('deepwork:voice', expect.any(Function));
    registration.handler?.({ payload: { kind: 'speechStart', atMs: 10 } });
    expect(received).toEqual([{ kind: 'speechStart', atMs: 10 }]);
    stop();
    expect(unlisten).toHaveBeenCalled();
  });
});
