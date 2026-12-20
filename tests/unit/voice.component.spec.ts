import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const read = (relative: string): string => readFileSync(resolve(root, relative), 'utf8');

describe('Offline voice & multi-language dictation feature', () => {
  const component = read('src/app/pages/voice/voice.component.ts');
  const overlay = read('src/app/shared/components/voice-overlay/voice-overlay.component.ts');
  const speech = read('src/app/core/services/speech.service.ts');
  const voiceService = read('src/app/core/services/voice.service.ts');
  const bridge = read('src/app/core/services/voice-bridge.service.ts');
  const capture = read('src/app/core/services/voice-capture.service.ts');
  const rust = read('src-tauri/src/voice.rs');
  const lib = read('src-tauri/src/lib.rs');
  const migration = read('src-tauri/migrations/016_add_voice_tables.sql');
  const spec = read('specs/022-offline-voice-dictation/spec.md');

  it('exposes the voice studio page with every requested surface', () => {
    expect(component).toContain('export class VoiceComponent');
    expect(component).not.toContain('standalone: true');
    for (const marker of [
      'Offline voice &amp; multi-language dictation',
      'Local runtime status',
      'Live dictation pad',
      'Offline pipeline tester',
      'Local multi-language translation',
      'Custom vocabulary &amp; domain adaptation',
      'Local speech engines, quantization &amp; DSP',
      'Zero-cloud privacy, cache &amp; history',
      'Accessibility, commands &amp; hands-free triggers',
      'voice-status',
      'voice-dictation',
      'voice-pipeline',
      'voice-translation',
      'voice-vocabulary',
      'voice-engine',
      'voice-privacy',
      'voice-accessibility',
      'Ctrl/Cmd+Shift+V',
      'INT8',
      'FP16',
      'CoreML',
      'NNAPI',
      'Vulkan',
      'Whisper.cpp',
      'Vosk',
      'air-gapped',
      'XChaCha20',
      'DWF1',
      'Haptic cues',
      'Floating waveform overlay',
      'Hands-free task',
      'voice-activated',
      'model pack',
    ]) {
      expect(component, marker).toContain(marker);
    }
    expect(component).toContain('<app-mic-button owner="voice-pad"');
    expect(component).not.toContain('processAudioFrame');
    expect(component).toContain('runStudio()');
    expect(component).toContain('runTranslation()');
  });

  it('renders a universal overlay with waveform, live preview, translation and states', () => {
    expect(overlay).toContain('export class VoiceOverlayComponent');
    for (const marker of [
      'app-voice-overlay',
      'voice-overlay',
      'overlay-wave',
      'overlay-preview',
      'overlay-translation',
      'overlay-intent',
      'overlay-error',
      'On-device only',
      'Listening',
      'Processing',
      'Completed',
      'Error',
      'aria-live="polite"',
      'role="status"',
      'prefers-reduced-motion',
      'voice.dismissOverlay()',
      'speech.stop()',
      'Copy',
      'Voice studio',
    ]) {
      expect(overlay, marker).toContain(marker);
    }
    expect(overlay).toContain('state-listening');
    expect(overlay).toContain('state-completed');
    expect(overlay).toContain('state-error');
  });

  it('wires the page, overlay, shortcut and command palette into the shell', () => {
    const routes = read('src/app/app.routes.ts');
    const sidebar = read('src/app/shared/components/sidebar/sidebar.component.ts');
    const palette = read('src/app/shared/components/command-palette/command-palette.component.ts');
    const appTs = read('src/app/app.ts');
    const appHtml = read('src/app/app.html');
    const appConfig = read('src/app/app.config.ts');

    expect(routes).toContain("path: 'voice'");
    expect(sidebar).toContain("path: 'voice'");
    expect(sidebar).toContain('Voice & language');
    expect(palette).toContain("path: 'voice'");
    expect(palette).toContain('Start offline dictation');
    expect(appTs).toContain('VoiceOverlayComponent');
    expect(appTs).toContain('handleVoiceShortcut');
    expect(appTs).toContain("event.key.toLowerCase() === 'v'");
    expect(appTs).toContain("toggle('global-voice')");
    expect(appHtml).toContain('<app-voice-overlay />');
    expect(appConfig).toContain('voice.ensureLoaded()');
  });

  it('keeps the desktop session wired to the local offline engine and never to cloud speech', () => {
    expect(speech).toContain('startNative');
    expect(speech).toContain('voiceBridge');
    expect(speech).toContain('.transcribe(');
    expect(speech).toContain('capture.start');
    expect(speech).toContain('modelMissingFailure');
    expect(speech).toContain('Nothing was sent to a cloud service');
    expect(voiceService).toContain('refreshNativeStatus');
    expect(voiceService).toContain('cacheAudioPayload');
    expect(voiceService).toContain('seedAllDictionaryPacks');
    expect(voiceService).toContain('executeIntent');
    expect(bridge).toContain("'voice_status'");
    expect(bridge).toContain("'voice_transcribe'");
    expect(bridge).toContain("'voice_cache_audio'");
    expect(capture).toContain('getUserMedia');
    expect(capture).toContain('echoCancellation');
    expect(capture).toContain('noiseSuppression');

    const voiceSources = [
      'src/app/core/models/voice.model.ts',
      'src/app/core/services/voice.service.ts',
      'src/app/core/services/voice-bridge.service.ts',
      'src/app/core/services/voice-capture.service.ts',
      'src/app/core/utils/voice-command.util.ts',
      'src/app/core/utils/voice-dsp.util.ts',
      'src/app/core/utils/voice-engine.util.ts',
      'src/app/core/utils/voice-pipeline.util.ts',
      'src/app/core/utils/voice-translation.util.ts',
      'src/app/core/utils/voice-vocabulary.util.ts',
      'src/app/pages/voice/voice.component.ts',
      'src/app/shared/components/voice-overlay/voice-overlay.component.ts',
    ].map(read);
    for (const source of voiceSources) {
      expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|new WebSocket|axios/);
      expect(source).not.toMatch(/https?:\/\//);
    }
  });

  it('implements and registers the Tauri voice runtime, DSP, cache and migrations', () => {
    for (const command of [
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
    ]) {
      expect(rust, command).toContain(`fn ${command}`);
      expect(lib, command).toContain(`voice::${command}`);
    }
    expect(lib).toContain('mod voice;');
    expect(lib).toContain('voice::VoiceRuntimeState::default()');
    expect(rust).toContain('RingBuffer');
    expect(rust).toContain('DspProcessor');
    expect(rust).toContain('encrypt_audio');
    expect(rust).toContain('decrypt_audio');
    expect(rust).toContain('XChaCha20');
    expect(rust).toContain('whisper_rs');
    expect(rust).toContain('BUNDLED_MODEL_FILE');
    expect(rust).toContain('CACHE_MAGIC');
    expect(rust).toContain('TARGET_SAMPLE_RATE');

    const cargo = read('src-tauri/Cargo.toml');
    expect(cargo).toContain('chacha20');
    expect(cargo).toContain('base64');
    expect(cargo).toContain('getrandom');
    expect(cargo).toContain('whisper-rs');
    const tauriConfig = read('src-tauri/tauri.conf.json');
    expect(tauriConfig).toContain('resources/voice/models/ggml-small-q5_1.bin');
    const migrations = read('src-tauri/src/db_migrations.rs');
    expect(migrations).toContain('../migrations/016_add_voice_tables.sql');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS voice_vocabulary');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS voice_dictionary_cache');
    expect(read('src-tauri/Info.plist')).toContain('NSMicrophoneUsageDescription');
  });

  it('documents the complete offline blueprint in spec 022', () => {
    for (const marker of [
      'Offline voice recognition & multi-language dictation',
      'On-device data processing & architecture',
      'Local speech-to-text (STT) engines',
      'Local multi-language translation dictionaries',
      'Zero-cloud dependency & privacy guarantees',
      'Native UI/UX integration',
      'Desktop architecture & stack',
      'noise suppression',
      'echo cancellation',
      'voice activity detection',
      'ring buffer',
      'XChaCha20',
      'Whisper.cpp',
      'Vosk',
      'CoreML',
      'NNAPI',
      'Vulkan',
      'INT8',
      'FP16',
      '150 ms',
      'SQLite',
      'FlatBuffers',
      'dynamic language switching',
      'Complete air-gapped operation',
      'Data sovereignty',
      'No telemetry',
      'Listening',
      'Processing',
      'Completed',
      'Error',
      'Haptic',
      'Ctrl/Cmd+Shift+V',
      'Voice-activated punctuation',
      'Hands-free task/goal creation',
      'Angular',
      'Tauri',
      'voice_transcribe',
      'voice_cache_audio',
    ]) {
      expect(spec, marker).toContain(marker);
    }
  });
});
