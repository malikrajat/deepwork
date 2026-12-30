# Feature Specification: Offline voice recognition & multi-language dictation

**Status**: Implemented
**Created**: 2026-12-17

## Summary

DeepWork's voice stack turns speech into structured work without sending a single byte off the machine. It covers the whole path from microphone to task or goal: local audio capture from the operating system's audio layer, a local DSP chain (noise suppression, echo cancellation, voice activity detection), an in-memory ring buffer, a local speech-to-text runtime bridge (bundled Whisper.cpp on CPU; Vosk and native neural accelerators are planned, not available), custom vocabulary and domain biasing for DeepWork terminology, an embedded lightweight NMT-style multi-language dictionary translator with script-aware language detection, encrypted temporary audio cache, and a non-intrusive overlay with real-time preview, state feedback, haptics and hands-free commands.

The desktop app is built with Angular and Tauri and has **zero external backend, zero remote database and zero cloud speech or translation service**. Speech recognition, translation, dictionaries, custom vocabulary and audio caching all run inside the Angular + Tauri process on the local device. In the browser build the existing Web Speech dictation remains available for fields, while the voice studio, offline pipeline, translation, vocabulary and command systems work identically without any network access.

## On-device data processing & architecture

| Stage | Implementation | Notes |
| --- | --- | --- |
| Audio capture | `VoiceCaptureService` (`voice-capture.service.ts`) | Opens the platform microphone through `getUserMedia` (the WebView delegate for WASAPI / CoreAudio / ALSA / PulseAudio / AAudio). Requests echo cancellation and noise suppression from the OS and downsamples frames to 16 kHz mono PCM. |
| Local DSP | `VoiceDspProcessor` (`core/utils/voice-dsp.util.ts`) + `voice.rs` `Dsp` | Noise-floor tracking and adaptive suppression, energy-based echo gating with a reference level, automatic gain control, and hysteresis-based voice activity detection with configurable start/hangover windows. |
| In-memory ring buffer | `AudioRingBuffer` | Fixed-capacity ring buffer; audio frames are overwritten in place, never written to disk unless encrypted caching is explicitly enabled. No telemetry, no external logging. |
| Speech pipeline | `runVoicePipeline()` (`voice-pipeline.util.ts`) | Raw engine text → custom vocabulary correction → spoken punctuation & formatting commands → smart sentence casing → language detection → local translation → hands-free intent parsing → history. |
| Encrypted audio & vocabulary cache | `voice.rs` (`voice_cache_audio`, `voice_cache_read_audio`, `voice_cache_clear`, `voice_cache_stats`, `voice_cache_vocabulary`, `voice_cache_read_vocabulary`) | Temporary audio payloads and the custom vocabulary model cache are encrypted with XChaCha20 using a locally generated 256-bit key (`voice/cache.key`) and authenticated with HMAC-SHA256 (encrypt-then-MAC, cache magic `DWVA2`). Files live under the app data directory, are pruned by TTL (default 5 minutes) and are never synced. |
| Local persistence | SQLite tables `voice_vocabulary`, `voice_dictionary_cache` + app state `voice_state` | Custom vocabulary, preferences, history and dictionary cache live in the existing local SQLite store in Tauri, or in `localStorage` in the browser fallback. |

## Local speech-to-text (STT) engines

| Engine | Runtime | Accelerators | Quantization | Streaming |
| --- | --- | --- | --- | --- |
| Whisper.cpp | GGML / ggml-backend, embedded in-app via `whisper-rs` | CPU (bundled portable backend) | INT8, FP16, FP32 | Rolling-window partial previews |
| Vosk | Kaldi / Vosk local model directories | CPU (NNAPI where available) | INT8, FP16 | Native streaming |
| Native neural | CoreML (macOS/iOS), NNAPI (Android), Vulkan (Windows/Linux) | CoreML, NNAPI, Vulkan | INT8, FP16 | Streaming |

- **Engine resolution** (`resolveVoiceRuntime()`): auto-selects the lowest-latency engine/model that supports the active language and requested quantization. Latency estimates account for the accelerator multiplier (CoreML ×0.65, NNAPI ×0.75, Vulkan ×0.8, CPU ×1.0), quantization (INT8 ×0.85, FP16 ×1.0, FP32 ×1.15), battery-saver mode (×1.3) and model size. The stated target is **< 150 ms** transcription delay; the selected runtime reports its budget and whether it meets the target.
- **Model catalog**: `VOICE_MODELS` lists compact INT8 models (Whisper Tiny INT8 42 MB, 83 ms on CPU / 67 ms on Vulkan / 54 ms on CoreML; DeepWork Neural INT8 28 MB, 94 ms on CPU / 70 ms on NNAPI; Vosk Small INT8 46 MB, 90 ms on CPU) and balanced FP16/FP32 accuracy tiers, each with RAM, battery profile, supported languages and quantization. The desktop Rust bridge runs the embedded Whisper.cpp engine on CPU with the bundled multilingual `ggml-small-q5_1.bin` model only. Vosk and native-neural entries are catalogued as planned and are not runnable or selectable in this build: the listener ignores engine/model/quantization/accelerator preferences and always uses the bundled (or local override) GGML file on CPU. The bundled model is represented in the model catalog, and synthetic entries are never shown as installed.
- **Native bridge** (`src-tauri/src/voice.rs`): `voice_status` finds the bundled GGML model under the Tauri resource folder (`voice/models/ggml-small-q5_1.bin`) with an optional override in the app data `voice/models` folder, and reports whether a real local model is installed, which precision it carries, the CPU accelerator and clear recovery steps when the model is missing. `voice_start` pre-warms the engine in the background; the desktop capture path batches frames through `voice_audio_chunk`, which feeds the Rust DSP/ring buffer and emits `deepwork:voice` state/speech events; `voice_transcribe` runs whisper.cpp in-process through `whisper-rs` with no child process, no shell and no network. While speech is active the frontend sends throttled `partial: true` requests for rolling interim previews; the final request bumps the partial epoch so whisper.cpp aborts any in-flight preview before returning the final transcript. Audio is trimmed, silence-gated and peak-normalised before inference; non-speech captions such as `[Music]` are suppressed. PCM samples go straight to the engine; no temporary WAV is staged for transcription.
- **Custom vocabulary & domain adaptation**: built-in DeepWork vocabulary (DeepWork, Pomodoro, Eisenhower Matrix, do first / schedule / delegate / eliminate, breakdown, milestone, reschedule, focus session, etc.) plus user terms, project names and technical jargon. Each entry has a weight 1–10, language, kind and optional mis-recognition variants. `buildVocabularyBiasTokens()` emits weighted tokens, `buildVocabularyBiasPrompt()` compacts the strongest terms into the bounded initial prompt sent with each native `voice_transcribe` request (and sanitised in Rust before `set_initial_prompt`), and `applyVocabularyCorrections()` applies deterministic post-corrections.
- **Learn from workspace**: extracts recurring project/technical terms from task titles and goal names, excluding stop words, numbers and terms already known.

## Local multi-language translation dictionaries

- **Supported languages**: English (`en`), Hindi (`hi`), Spanish (`es`), French (`fr`), German (`de`), Portuguese (`pt`), Japanese (`ja`), Chinese Simplified (`zh`) and Arabic (`ar`). Each language record carries its native name, script (`Latin`, `Devanagari`, `CJK`, `Arabic`), direction (Arabic is RTL), STT/translation support and a sample.
- **Offline translator** (`translateLocally()`): a lightweight NMT-style local phrase engine using longest-phrase-first lookup over the embedded canonical dictionary (`VOICE_DICTIONARY`) supporting any-to-any pair among the nine languages via canonical phrase ids, with word-by-word fallback for unknown phrases, punctuation preservation, sentence-case adaptation, CJK spacing rules, numbers and proper-noun preservation, and coverage/confidence reporting. Zero network lookups.
- **Automatic language detection** (`detectLanguage()`): Unicode script detection (Devanagari → Hindi, Arabic → Arabic, Kana/Han → Japanese/Chinese, Latin → stop-word and diacritic scoring for English, Spanish, French, German and Portuguese) with ranked scores. Multilingual voice input switches language automatically when `autoDetectLanguage` is on (`dynamic language switching`); translation can target any other supported language.
- **Dictionary cache**: `VOICE_DICTIONARY` packs are seeded into SQLite table `voice_dictionary_cache` (`source_lang`, `target_lang`, `phrase`, `translation`, `category`, `updated_at`, unique per language pair + phrase). Packs can also be encoded to a compact length-prefixed binary buffer (`encodeDictionaryBuffer` / `decodeDictionaryBuffer`, magic `DWF1`) for FlatBuffers-style local exchange with zero network dependency.
- **Spoken translation commands**: “translate to Spanish”, “switch language to Hindi”, “speak in French” etc. are recognised in multiple languages and update the active target/language without leaving dictation.

## Zero-cloud dependency & privacy guarantees

- **Complete air-gapped operation**: no fetch/XHR/WebSocket calls in the voice pipeline; no cloud STT, NMT or TTS endpoints; translation uses the embedded dictionary; the engine bridge only talks to Tauri IPC and local files in the app data directory.
- **Data sovereignty**: audio frames stay in the in-memory ring buffer; only processed text reaches history (when the user keeps history on); encrypted cache files, keys, dictionaries and custom vocabulary remain inside the device's local app data folder.
- **No telemetry**: third-party analytics, speech telemetry and crash uploads are disabled for voice. The privacy panel reports `network requests: 0`, `telemetry: off`, `audio leaves device: no`, `cloud fallback: none`, `dictionary source: embedded SQLite/binary cache` and the list of guarantees.
- **Compliance posture**: microphone access is explicit (`getUserMedia`), caching is opt-in and TTL-bound, the user can clear the encrypted cache, history and custom vocabulary at any time, and backup export/import includes only preferences/vocabulary/history — never audio payloads or the cache key.
- **Browser boundary**: the browser build's existing field microphones use the browser's Web Speech API and are explicitly labelled as a browser path; the desktop packaged app uses the local offline runtime only. Nothing in the new offline stack calls a remote service.

## Native UI/UX integration

- **Global dictation overlay** (`app-voice-overlay`): non-intrusive floating glass pill in the app shell. Shows a live waveform (24 bars), state chip, real-time interim + final transcript preview, translated preview, detected→target language, local engine/quantization badge, latency and an “On-device only” lock. Buttons: Stop while listening, Copy / Open voice studio / Dismiss when finished. Mobile safe-area aware, reduced-motion aware, `role="status"` + `aria-live="polite"`.
- **Visual states**: Listening (violet pulse), Processing (amber waveform), Completed (green check), Error (red message); also Idle. Each state has a text label and distinct shape/icon, not colour alone.
- **Haptics**: `navigator.vibrate` cues on start, speech detected, completed and error, controlled by the `Haptics` preference and disabled cleanly where unsupported; reduced-motion CSS mirrors the visual calm-down.
- **Keyboard & global shortcut**: `Ctrl/Cmd+Shift+V` starts/stops hands-free dictation from any page; `Escape` dismisses the overlay after the command palette/quiet panel; every field microphone keeps `mousedown` focus so the caret is never lost. The `/voice` page and command palette list are reachable from the sidebar and command palette.
- **Voice-activated punctuation, formatting & commands**: comma, period/full stop, question mark, exclamation mark, colon, semicolon, dash, ellipsis, quotes, parentheses, slash, percent, new line, new paragraph, tab, “delete that / scratch that / undo”, “capitalize next”, plus multilingual command words (Hindi, Spanish, French, German, Portuguese, Japanese, Chinese, Arabic).
- **Hands-free task/goal creation triggers**: “new task …”, “add task …”, “remind me to …”, “new goal …”, “create goal …”, with multilingual triggers. Metadata parsed from the phrase: priority (`high/low/medium priority`, `p1`–`p4`), Eisenhower quadrant (`do first`, `urgent and important`, `schedule`, `delegate`, `eliminate`), deadline (`today`, `tomorrow`, weekdays, `next week`, ISO dates, “in N days”), tags (`#tag`). Spoken intents create real tasks/goals through `TaskService` / `GoalService`. Other intents: start focus, translate to language, switch language, stop listening.
- **Voice studio page** (`/voice`): runtime status and setup guidance, dictation pad with microphone, offline pipeline tester, offline translation workbench, custom vocabulary manager, engine/quantization/accelerator/DSP settings, latency budget, privacy and encrypted-cache controls, history, accessibility settings and a command cheat sheet.

## Desktop architecture & stack

- **Angular 22 standalone components + signals**, lazy-loaded `/voice` route, `OnPush` change detection, `inject()` services.
- **Tauri 2 Rust backend** (`src-tauri/src/voice.rs`), registered commands: `voice_status`, `voice_start`, `voice_stop`, `voice_audio_chunk`, `voice_transcribe`, `voice_cache_audio`, `voice_cache_read_audio`, `voice_cache_clear`, `voice_cache_stats`, `voice_cache_vocabulary`, `voice_cache_read_vocabulary`. Managed `VoiceRuntimeState` holds the session DSP/ring buffer, cache key and the in-memory loaded whisper.cpp context. Events are emitted on `deepwork:voice`. Audio payloads and the custom vocabulary model cache are encrypted with the same device-local XChaCha20 key.
- **No external backend, no remote database**: SQLite through `tauri-plugin-sql` holds local tables; encryption uses pure-Rust `chacha20` + existing `sha2`; the only filesystem writes are under the app data `voice/` directory and the existing local database.
- **Embedded local STT policy**: the desktop engine never calls a cloud recognizer and never downloads a model. Whisper.cpp is compiled directly into the app; release builds only run local inference through the bundled model resources.

## Structured fields

| Field | Stored as | Notes |
| --- | --- | --- |
| Preferences | `voice_state.preferences` | Engine, model, accelerator, quantization, source/target language, auto-detect, translation, overlay, haptics, DSP toggles, VAD sensitivity, command toggles, cache TTL, history. Sanitised on load. |
| Custom vocabulary | `voice_state.vocabulary` / `voice_vocabulary` | `term`, `weight` 1–10, `kind` (`deepwork`, `project`, `technical`, `person`, `custom`), `language`, `variants[]`. Built-in terms are merged, user edits stored. |
| Dictionary cache | `voice_dictionary_cache` | Source/target language, phrase, translation, category, updated timestamp. Also exportable as a `DWF1` binary buffer. |
| Voice history | `voice_state.history` | Raw text, processed text, translation, source/target language, owner, engine/model/quantization, latency, commands, intent, timestamp. Capped at 50; optional. |
| Overlay / session state | Signals | `idle`, `listening`, `processing`, `completed`, `error`; interim, transcript, translated, waveform, VAD, DSP report, detected language, latency, error, notice. |
| Engine status | `NativeVoiceStatus` | Availability, engine/model, quantization, accelerator, language list, runtime/model directories, install steps, reason. |

## Where it lives

| Piece | File |
| --- | --- |
| Model, defaults, constants | `src/app/core/models/voice.model.ts` |
| Embedded dictionaries, languages, stop words | `src/app/core/utils/voice-dictionary.data.ts` |
| Offline translation & language detection | `src/app/core/utils/voice-translation.util.ts` |
| Dictionary binary cache | `src/app/core/utils/voice-dictionary-codec.util.ts` |
| DSP, ring buffer, PCM helpers | `src/app/core/utils/voice-dsp.util.ts` |
| Punctuation, formatting, commands & intents | `src/app/core/utils/voice-command.util.ts` |
| Custom vocabulary & bias tokens | `src/app/core/utils/voice-vocabulary.util.ts` |
| Engine/model selection & latency budget | `src/app/core/utils/voice-engine.util.ts` |
| Combined pipeline | `src/app/core/utils/voice-pipeline.util.ts` |
| Native bridge | `src/app/core/services/voice-bridge.service.ts` |
| Microphone capture | `src/app/core/services/voice-capture.service.ts` |
| Voice state, settings, translation, vocabulary, cache, intent execution | `src/app/core/services/voice.service.ts` |
| Dictation session (browser + native offline) | `src/app/core/services/speech.service.ts` |
| Global overlay | `src/app/shared/components/voice-overlay/voice-overlay.component.ts` |
| Voice studio page | `src/app/pages/voice/voice.component.ts` |
| Rust runtime, DSP, ring buffer, cache, whisper.cpp integration | `src-tauri/src/voice.rs` |
| Schema migration / backup / restore / clear | `src-tauri/migrations/016_add_voice_tables.sql`, `src-tauri/src/db_migrations.rs`, `src/app/core/services/db.service.ts` |
| Route, navigation, palette, shortcuts, shell | `app.routes.ts`, `sidebar.component.ts`, `command-palette.component.ts`, `app.ts`, `app.html`, `app.config.ts`, `icon.component.ts` |
| Unit tests | `tests/unit/voice-*.spec.ts` (DSP, translation, commands, vocabulary, engine, codec, pipeline, capture, service, native speech, component/source checks), `speech-web.service.spec.ts`, `db.service.spec.ts`, `migrations.spec.ts`, `migrations-upgrade.spec.ts` |
| End-to-end test | `tests/e2e/voice.spec.ts` |
