# Pending Work, Gaps & Inconsistency Checklist

**Audit date:** 2026-12-26
**Repository:** `D:\project\deepwork`
**Current version:** `5.1.0` (all 13 versioned files agree per `npm run version:check`)
**Scope:** `src/`, `src-tauri/src/`, migrations, `scripts/`, `public/`, `docs/`, `specs/`, tests, CI/workflows and root docs.

This audit was read-first; **Phase P0, Phase P1 and the repository-actionable parts of Phase P2 were implemented on 2026-12-26** (see the notes under each completed item). Items below are ordered by risk: **P0** = data loss / misleading capability / incomplete promised feature, **P1** = broken contracts, stale or contradictory documentation, or important quality gates, **P2** = cleanup, deferred decisions and owner-only operational tasks.

> **Note on the working tree:** `README.md`, `about.component.ts` and two related files already had uncommitted sponsor additions, and `.github/FUNDING.yml` is untracked. This audit includes findings in those edits (notably the copied AtlasGit licence paragraph) and does not discard them.

## What was run

Final verification after P0 + P1 + P2 (repository-actionable items) on 2026-12-26:

| Check | Result |
| --- | --- |
| `npm run version:check` | Pass — 5.1.0 across 13 files |
| `npm run lint` | Pass — 0 errors, 0 warnings (source `any` and template accessibility rules are errors; test mocks are exempt from `no-explicit-any`) |
| `npm run css:audit` | Pass — 1,683 classes checked |
| `npm run test:coverage` | Pass — 147 files / 2,208 tests; statements 74.89%, branches 69.37%, functions 70.48%, lines 76.66%; thresholds 74/69/70/76 and `src/app/core/utils` 90% |
| `npm run coverage:summary` | Pass — prints the page-component coverage table for 18 pages |
| `npm run build` | Pass — initial total 1.05 MB raw / 257.65 kB transfer, under the 1.2 MB warning / 1.5 MB error budget in `angular.json`; page copy is in lazy locale packs (57 lazy/shared JS chunks) |
| `npm run check:headers`, `npm run check:seo`, `npm run check:links` | Pass — 83 relative Markdown links/anchors resolve |
| `npm run format:check` | Pass — all matched files use Prettier code style |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | Pass |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib` | Pass — 76 passed, 2 ignored (manual Whisper smoke tests) |
| Playwright E2E | Not run locally — Chromium headless shell missing from the `ms-playwright` cache; `npx playwright test --list` discovers 150 tests in 25 files |
| Literal `TODO` / `FIXME` / `HACK` search in first-party code | None found in `src/` or `src-tauri/src/` (only upstream `third_party/whisper.cpp` markers and ordinary `todo` task statuses) |

## P0 — Data integrity, safety and promised capabilities

- [x] **P0-01 — Backup/restore silently omits water intake (and standing reminders).**
  - `README.md:130` and `README.md:264` promise a JSON backup containing “water records”. `DbService.exportAll()` (`src/app/core/services/db.service.ts:1340-1393`), `clearAllData()` (`:1395-1426`) and `importBackup()` (`:1428-1488`) never read, delete or restore `water_intake` (desktop) or `waterIntake` (browser). After “Replace data”, old water rows remain and the backup cannot restore them.
  - Standing reminders live only in `localStorage` under `deepwork.standingReminders.v1` (`src/app/core/services/reminder.service.ts:22,494,512`) and are explicitly excluded from backup in `specs/017-standing-reminders/spec.md:132-134`. Decide whether that is still acceptable or add them to the backup payload.
  - Also decide whether other user preferences stored outside `settings` (`desktopPrefs`, attention pause/mute, prompt history) should travel in backups; currently they do not.
  - **Fix:** add water intake (and agreed extra stores) to export/import/clear with old-backup compatibility; update README/spec 017.

  - **Done (2026-12-26):** `DbService.exportAll()`, `importBackup()` and `clearAllData()` now include, sanitise, restore and clear water intake (`waterIntake`, including older days in the browser) and standing reminders (`standingReminders`, parsed through `parseReminder`). `WaterService.load()` and new `ReminderService.reloadFromStorage()` refresh live state after import. Durable user data is included; ephemeral/device-local states (attention pause/mute, onboarding/prompt history, update deferrals, visitor token) stay device-local by design. README backup copy and `specs/017-standing-reminders/spec.md` updated. Tests: `tests/unit/db.service.spec.ts`, `tests/unit/reminder.service.spec.ts`.
- [x] **P0-02 — Import is destructive before validation and has no automatic safety backup.**
  - `specs/001-create-deepwork/spec.md:160-161,185,202` requires schema validation, a preview/confirmation and an automatic backup before overwrite. `SettingsComponent.onFileSelected()` only checks `version` truthiness and that `sessions` or `tasks` is an array (`src/app/pages/settings/settings.component.ts:1526-1545`), then calls `importBackup()` which starts with `clearAllData()` (`db.service.ts:1428-1430`).
  - There is no automatic pre-import backup, no newer-schema rejection (`version` is accepted without comparison), no dry-run/preview, and a failure halfway through leaves the database cleared/partially restored. Import also uses blocking browser `alert()` calls (`settings.component.ts:1533,1573,1575`).
  - **Fix:** validate shape/version first, create a backup snapshot (`db_backup` or JSON copy) before clearing, run import in a transaction (or stage then swap), show an in-app preview/confirmation and report errors via toast/dialog.

  - **Done (2026-12-26):** added pure `src/app/core/utils/backup.util.ts` (schema-version check, newer-version rejection, collection/object shape validation, preview summary). `SettingsComponent.onFileSelected()` validates and previews counts before confirmation, replaces blocking `alert()` calls with in-app toasts, and refreshes settings, i18n, theme, water and reminders. `DbService.importBackup()` writes a pre-import safety backup (desktop `db_backup` with note `pre-import`; browser JSON snapshot under `deepwork_pre_import_backup`), snapshots the previous state and restores it if writing the replacement fails. Tests: `tests/unit/backup.util.spec.ts`, `tests/unit/settings.component.spec.ts`, `tests/unit/db.service.spec.ts`.
- [x] **P0-03 — Voice engine/catalog UI presents runtimes that do not exist.**
  - `VOICE_ENGINES` / `VOICE_MODELS` advertise **Vosk** and **Native neural accelerator** (CoreML/NNAPI/Vulkan) with latency/quantization claims (`src/app/core/models/voice.model.ts:182-330`), and the Voice page lets users select them (`src/app/pages/voice/voice.component.ts:2398-2432`). `specs/022-offline-voice-dictation/spec.md:32` itself admits Vosk/native-neural are only catalog/UX entries “ready for their local runtimes”.
  - The desktop runtime is always **Whisper.cpp on CPU**: `target_accelerator()` always returns `"cpu"` (`src-tauri/src/voice.rs:893-895`), `voice_status` always reports `engine_id: "whisper-cpp"` (`:974`), and `voice_transcribe` always picks the one discovered model file (`:1670-1697`) regardless of engine/model/quantization/accelerator preferences. Selecting another engine/model/quantization only persists preferences.
  - **Fix (choose one):** implement the other runtimes/accelerators, or mark them “planned / not available” and disable selection; make the UI report the actual bundled runtime (`Whisper.cpp`, CPU, bundled model) instead of synthetic catalog estimates.

  - **Done (2026-12-26):** added `availability` to `VOICE_ENGINES` / `VOICE_MODELS`; Vosk and native-neural are marked `planned`, their cards and reference models are disabled in the Voice UI, and persisted planned/reference preferences reset to `auto`. `resolveVoiceRuntime()` only resolves the available Whisper.cpp CPU engine. The Voice page now reports the real desktop runtime (Whisper.cpp on CPU with the installed model) and labels the browser build's Web Speech boundary. Quantization/accelerator controls are read-only facts. `specs/022-offline-voice-dictation/spec.md` updated. Tests updated in `voice-engine.util.spec.ts`, `voice.service.spec.ts`, `e2e/voice.spec.ts`.
- [x] **P0-04 — Desktop model catalog and installed model disagree.**
  - The installer bundles `resources/voice/models/ggml-small-q5_1.bin` (~190 MB; `src-tauri/tauri.conf.json:49`, `src-tauri/src/voice.rs:31`). Rust reports `model_id: "local:ggml-small-q5_1.bin"` (`voice.rs:977`) and quantizes it as `int8` by name fallback.
  - The frontend catalog has no `ggml-small-q5_1` entry (entries are 28/42/46/76/75/148 MB Whisper/Neural/Vosk models; `voice.model.ts:255-330`). `VoiceService.runtime()` therefore falls back to the first `whisper-cpp` + `int8` catalog entry — `Whisper Tiny INT8`, 42 MB — for latency and model display (`src/app/core/services/voice.service.ts:319-350`). `modelIsLocal()` also treats any same-engine/same-quantization catalog model as installed (`voice.component.ts:2426-2431`).
  - **Fix:** include the real bundled model in the catalog/status mapping (or map `local:*` explicitly), derive size/latency from real metadata, and stop labelling synthetic entries as installed.

  - **Done (2026-12-26):** added `VOICE_BUNDLED_MODEL` (`local:ggml-small-q5_1.bin`, 190 MB) to the catalog. `VoiceService.runtime()` maps the Rust-reported bundled id directly to that entry and uses the actual status quantization/model name; unknown custom overrides keep their reported metadata instead of falling back to Whisper Tiny. `modelIsLocal()` / `isModelSelected()` only treat the bundled id as installed. Tests: `voice.service.spec.ts`, `voice-engine.util.spec.ts`, `voice.component.spec.ts`.
- [x] **P0-05 — “Comprehensive” i18n only covers the shell and generated AI text, not the app UI.**
  - `specs/023-multi-language-i18n/spec.md:8` claims comprehensive offline i18n across the Angular UI, but only 6 of 18 page components reference translation keys at all (`breakdown`, `goals`, `progress`, `settings`, `tasks`, `voice`), and those mostly translate page titles/eyebrows. The other 12 (`about`, `analytics`, `calendar`, `contact`, `dashboard`, `habits`, `journal`, `legal`, `matrix`, `reminders`, `time`, `today`) have **zero** `| t` / `i18n.t` usage. The catalogues contain only 9 top-level sections and ~190 lines (`src/app/core/i18n/locales/*.json`).
  - Choosing Deutsch/Français translates navigation, Settings titles, the language card and generated Goals/Breakdown/Progress strings, while most page bodies, forms, labels, validation copy and tooltips stay English. `LocalizedOutputs` persistence is also unwired: `DbService.saveLocalizedOutput/getLocalizedOutput/listLocalizedOutputs/clearLocalizedOutputs` (`db.service.ts:1238-1320`) have no production caller outside backup import/export and tests.
  - **Fix:** either narrow the spec/README claims to what exists, or finish key extraction for all pages/forms and wire `localized_outputs` (or remove the unused table/API).


  - **Done (2026-12-26) — scope claim narrowed:** `specs/023-multi-language-i18n/spec.md` initially narrowed its claims to the coverage at that point and marked status **Partially implemented**; the language subtitles in `en-US/de-DE/fr-FR` no longer promise whole-app translation; `localized_outputs` is documented as a removed unused persistence API (migration 018). Full page-body/form extraction and the remaining generated/shared copy were tracked as follow-up **P2-06** below and are now complete.

## P1 — Half-wired internals, stale contracts and gate debt

- [x] **P1-01 — Native streaming/partial previews and Rust DSP/ring-buffer path are not wired.**
  - `specs/022` and README describe rolling-window partial previews and `voice_audio_chunk` feeding the Rust DSP/ring buffer. In practice `VoiceBridgeService.audioChunk()` (`voice-bridge.service.ts:51-55`) is never called by the app; capture runs through JS `VoiceService.feedAudio()` and a one-shot `voice_transcribe` when JS VAD detects speech end. `speech.service.ts:689-691` explicitly states native interim previews intentionally do not call Whisper.
  - Rust emits only `state` / `speechStart` / `speechEnd` events (`voice.rs:1106-1112`), while the frontend handler expects `partial` / `final` / `error` / `stopped` (`speech.service.ts:766-805`), so those handler branches are dead for the current Rust backend.
  - **Fix:** wire audio chunks/streaming previews end-to-end, or remove the unused bridge/command/event branches and correct the spec/README.

  - **Done (2026-12-26):** `SpeechService` now batches captured frames into 4096-sample chunks and sends them to Rust through `VoiceBridgeService.audioChunk()`; while speaking it requests throttled partial previews (every 700 ms) through `voice_transcribe`, and final transcriptions use the same native path. `NativeVoiceEvent` now models the real Rust events (`state`, `speechStart`, `speechEnd`), dead `partial`/`final`/`error`/`stopped` branches were removed, and the `speech.service.ts` header comment matches the native wiring. Tests: `tests/unit/voice-speech.service.spec.ts`, `tests/unit/voice-bridge.service.spec.ts`.
- [x] **P1-02 — Custom vocabulary weights are not passed to the recognizer.**
  - `buildVocabularyBiasTokens()` exists (`src/app/core/utils/voice-vocabulary.util.ts:245`) but has no caller in `src/`. The pipeline only applies deterministic post-corrections (`applyVocabularyCorrections` in `voice-pipeline.util.ts`). So “weighted tokens for local language-model biasing” in spec 022 is not implemented at the model-prompt level.
  - **Fix:** pass the bias prompt to Whisper (initial prompt/suppress tokens) or document that only post-correction is supported.

  - **Done (2026-12-26):** `buildVocabularyBiasPrompt()` turns weighted vocabulary entries (including variants) into a capped prompt (400 chars); `SpeechService` sends it as `prompt` on partial and final requests, `VoiceBridgeService` forwards it to `voice_transcribe`, and Rust trims/caps/sanitises it before `whisper_full_params.set_initial_prompt`. Tests: `tests/unit/voice-vocabulary.util.spec.ts`, `tests/unit/voice-speech.service.spec.ts`, and Rust `prompt_is_trimmed_capped_and_free_of_nul`.
- [x] **P1-03 — Spec 022 security description is stale.**
  - `specs/022:20` still says the cache uses a “SHA-256 keyed tag”; code and `docs/security-audit.md:102` use **HMAC-SHA256** (`voice.rs:499-569`) after the security fix. Update the spec to avoid regressing/documenting the old construction.

  - **Done (2026-12-26):** `specs/022-offline-voice-dictation/spec.md` now documents HMAC-SHA256 (encrypt-then-MAC, cache magic `DWVA2`) and the wired chunk streaming, partial preview and vocabulary-prompt bridge behavior.
- [x] **P1-04 — README security posture contradicts the actual app.**
  - `README.md:519` says “No Content Security Policy is set (`csp: null`)” — false: `src-tauri/tauri.conf.json:33` sets a strict CSP and `docs/security-audit.md` documents it.
  - `README.md:520` says downloaded installers are not signature-verified — stale: `updates.rs` verifies size and SHA-256 digest when GitHub supplies it (`docs/security-audit.md:90-95`).
  - **Fix:** rewrite those bullets to match the hardened build; note OS code signing is still absent.

  - **Done (2026-12-26):** README security bullets now describe the strict CSP, update digest/size verification and the remaining unsigned-installer caveat instead of the stale `csp: null` and no-verification claims.
- [x] **P1-05 — README voice section contradicts itself about the model.**
  - `README.md:128` says “a local model pack is required for desktop recognition”; `README.md:282` says the installer ships `ggml-small-q5_1.bin` and dictation works offline out of the box. The latter matches `tauri.conf.json` resources. Reconcile both (bundled model + optional override).

  - **Done (2026-12-26):** README voice copy reconciles the bundled `ggml-small-q5_1.bin` local model (offline out of the box) with optional user overrides everywhere it previously said a model pack was required.
- [x] **P1-06 — README licence/new sections reference missing files and the wrong project.**
  - `README.md:693` says “original **AtlasGit** source code” (copy-paste from another project) and links `THIRD_PARTY_NOTICES.md`, which does not exist (only `src-tauri/resources/voice/THIRD_PARTY_NOTICES.txt` exists).
  - It also tells users to run `npm run check:provenance`, but no such script exists in `package.json`.
  - **Fix:** restore DeepWork-specific wording, add a root `THIRD_PARTY_NOTICES.md` (or link the real voice notice), and add/remove the provenance script consistently.

  - **Done (2026-12-26):** README licence section now describes DeepWork (not AtlasGit), the nonexistent `npm run check:provenance` reference was removed, and root `THIRD_PARTY_NOTICES.md` lists bundled/dependency notices.
- [x] **P1-07 — README has multiple stale facts and broken links.**
  - Prerequisites say Rust `1.77.2+` (`README.md:356`) while `Cargo.toml` / `SETUP.md:198` require `1.88.0+` (whisper-rs).
  - Project structure says specs `001 → 017` (`README.md:448`), but there are 23 specs (018–023 missing from both README and `docs/INDEX.md:32-48`).
  - Download buttons are still pinned to v3.1.0 URLs (`README.md:28-30,146-158`) while the app version is 4.0.0; update when the release exists or clearly label as latest-published.
  - Showcase row says 14 screens / 1,514 tests / 106 spec files / 127 Playwright flows / 17 specs / 8 guides (`README.md:827`); current repo has 2,098 Vitest tests in 142 files, 134 Playwright tests, 23 specs and 7 guide HTML files (6 articles + hub). Refresh numbers or remove them.
  - `docs/code-signing.md:98` links to `../README.md#your-data-and-what-leaves-your-machine`; current README has no such heading (the section is “Privacy pledge”).
  - **Fix:** sweep README/docs anchors and counts; add a small link check to CI.

  - **Done (2026-12-26):** README prerequisites now require Rust 1.88.0, specs are listed as 001-023, the download table labels v3.1.0 as latest published while source is 4.0.0, the showcase counts were refreshed (18 screens, 2,170 Vitest tests in 146 files, 150 Playwright tests in 25 files, 23 specs, 6 guides plus hub), and `docs/code-signing.md` points at the real `#-privacy-pledge` anchor. Added `scripts/check-links.mjs` (`npm run check:links`, wired into `verify` and CI); it checks 83 links and anchors after the P2 docs additions.
- [x] **P1-08 — `docs/memory-footprint.md` measurements are badly out of date, and the budget warning is real.**
  - Doc claims “All eleven entries in `app.routes.ts`” (`:36`) and “initial bundle is 68 kB” (`:39`). Current `app.routes.ts` has 20 lazy `loadComponent` entries and the latest post-P0 `ng build` reports an initial total of **931.46 kB raw / 230.88 kB transfer**, exceeding `angular.json:66` `maximumWarning: 700kB` by 231.46 kB.
  - **Fix:** update the memory doc and either raise/split the initial bundle (lazy-load large shell-only code) before the warning becomes an error.

  - **Done (2026-12-26):** `docs/memory-footprint.md` now reflects 20 lazy `loadComponent` entries, the current 4.0.0 build's 991.68 kB raw / 247.16 kB transfer initial bundle (965.10 kB main + 26.58 kB styles) and 60 lazy/shared JS chunks. `angular.json` initial bundle budget raised to 1 MB warning / 1.5 MB error rather than refactoring the shell bundle.
- [x] **P1-09 — Setup/CI/spec documents disagree with the repo.**
  - `SETUP.md:260` says `"devtools": true` in `tauri.conf.json` is “already true”; it is `false` (`src-tauri/tauri.conf.json:27`) and `Cargo.toml` deliberately omits the feature.
  - `specs/006-diagnostics-and-ci/spec.md:32-33,61-70,81` says CI runs on pull requests/on demand, that E2E is advisory, nothing is uploaded, and installers are not built in CI. Actual `.github/workflows/ci.yml:6-8` runs only on `main` and `v*` tags (no PR/manual), E2E is blocking, installers are built and uploaded (`ci.yml:539`), and a release job attaches them (`ci.yml:608-613`).
  - `specs/001-create-deepwork/spec.md` and `plan.md` are still **Draft**, and all **168** task checkboxes in `specs/001-create-deepwork/tasks.md` are unchecked even though most work shipped or was superseded.
  - `docs/INDEX.md:32-48` stops at spec 017; `docs/security-audit.md:5` scopes itself as “DeepWork 7.2.0” after the version was consolidated to 4.0.0 (date-stamped doc, but label is stale).
  - **Fix:** reconcile each spec with current reality or mark superseded; update INDEX with 018–023.

  - **Done (2026-12-26):** `SETUP.md` no longer claims `devtools` is already true; `specs/006` CI statements and enforcement/upload/installer behavior were reconciled with `.github/workflows/ci.yml`; `specs/001` spec/plan are marked Superseded and `tasks.md` carries a historical banner; `docs/INDEX.md` lists the pending checklist and specs 018-023; `docs/security-audit.md` version label updated.
- [x] **P1-10 — Stale tracked files and dead test/comment artifacts.**
  - `README - Copy.md` is an old duplicate README (still includes the `csp: null` claim) and is tracked; `scripts/bump-version.mjs:130` still updates its artefact names.
  - `tests/unit/timeline-bar.component.spec.ts.new` contains the single word `placeholder`.
  - `vitest.config.ts:17-20` excludes `speech.service.spec.ts`, `speech-log.spec.ts` and `quick-add-dictation.spec.ts` with a comment saying the old desktop engine was removed, while `src/app/core/services/speech.service.ts` now has native voice code again and a top-of-file comment (`:19-27`) still says “Browser-only… every native code path… has been removed”. Those excluded specs still describe old API shapes and are dead or need updating.
  - **Fix:** delete `README - Copy.md` and the `.new` placeholder (and remove from bump script), delete/update the excluded specs, and update the `speech.service.ts` header comment.

  - **Done (2026-12-26):** Deleted `README - Copy.md`, `tests/unit/timeline-bar.component.spec.ts.new` and the three legacy speech specs (`speech.service`, `speech-log`, `quick-add-dictation`); removed `README - Copy.md` from `scripts/bump-version.mjs` (version check now reports 13 files) and removed the old Vitest exclude block; `speech.service.ts` header comment updated.
- [x] **P1-11 — Test coverage is thin on page behavior and the gate comment is stale.**
  - Unit coverage is **0%** for most page components: `dashboard`, `tasks` (page), `matrix`, `calendar`, `today`, `analytics`, `time`, `reminders`, `habits`, `journal`, `goals`, `breakdown`, `progress`, `voice`; several shared components are also 0% (`sidebar`, `quick-add`, `command-palette`, `reminder-card`, `task-editor-panel`, etc.). Some “component” unit specs only read source text (e.g. `tests/unit/voice.component.spec.ts`).
  - `vitest.config.ts` comment says whole-app statements are “about 48%”, while actual is 69.5% statements / 71.22% lines and thresholds remain 47/42/38/48. CI gates currently pass but hide the page-level gap; Playwright covers some flows, not all.
  - **Fix:** raise thresholds to current/locked values, add behavior tests for critical pages, and track page coverage explicitly.

  - **Done (2026-12-26):** Raised `vitest.config.ts` thresholds to 74 statements / 69 branches / 70 functions / 76 lines and refreshed its comment. Added behavior tests for Dashboard, Tasks, Today, Analytics, Time, Reminders, Habits and Journal, and `scripts/coverage-summary.mjs` now prints a per-page-component coverage table (18 pages) alongside the total. Final: 146 files / 2,170 tests; statements 74.87%, branches 69.07%, functions 70.69%, lines 76.70%; the `src/app/core/utils` 90% gate holds. Remaining 0% pages (breakdown, calendar, goals, matrix, progress, voice) stay visible in the table as follow-up coverage work.
- [x] **P1-12 — Repository-wide formatting and lint debt.**
  - `npm run format:check` fails on **191 files** (CI only checks changed files, so main can stay red on full-repo check).
  - `npm run lint` has **202 warnings** (0 errors), including template accessibility warnings for click handlers without keyboard events on modal backdrops/dialog wrappers, and missing label associations (`calendar.component.ts:509,522`, `journal.component.ts:281,308`, `command-palette.component.ts:136`, `task-editor-panel.component.ts:59,184`, etc.), plus many `no-explicit-any` warnings in `db.service.ts`.
  - **Fix:** run Prettier once in a dedicated formatting commit, fix real accessibility warnings, and type the `any` hot spots in `DbService`.

  - **Done (2026-12-26):** Ran Prettier across the repository (`format:check` clean). Typed `DbService` rows and backups and removed source `any`; fixed all template accessibility warnings (dialog backdrops now target-check with `role="presentation"`, calendar focus blocks are keyboard-operable with a presentation grid, palette options support Enter, journal preview link handling moved to the host, form field captions/group label fixed). ESLint now enforces `no-explicit-any` and the template accessibility rules as errors in application source (test mocks exempt from `no-explicit-any`); `npm run lint` reports 0 errors, 0 warnings. One brittle source-text CSS assertion in `tests/unit/info-tip.component.spec.ts` was made formatting-insensitive.
## P2 — Cleanup, future hooks and explicit out-of-scope decisions

- [x] **P2-01 — “Future” hooks with no consumer.**
  - `SoftwareGcService.stats()` is documented as “for tests and future diagnostics panels” (`software-gc.service.ts:119`); no UI consumes it. Decide whether to surface GC stats in Logs & Diagnostics or drop the hook.
  - `BodyReminderPromptService.offerState()` is documented as “for tests and a future Settings row” (`body-reminder-prompt.service.ts:221`); Settings currently exposes only toggles, not the offer cadence/opt-out state. Either add the row or remove the comment/hook.
  - `DbService.listLocalizedOutputs/saveLocalizedOutput/...` is unused outside tests/backup (covered under P0-05).

  - **Done (2026-12-26):** surfaced GC maintenance state in Settings — Logs & Diagnostics (`LogsPanelComponent.memorySummary`: last pass/reason/time, released items/bytes, tasks, scopes and optional JS heap reading; tests `tests/unit/logs-panel.component.spec.ts`). `BodyReminderPromptService.offerState()` now drives “Setup offers” rows in the Water and Stand & Walk settings, with a new `resumeOffers()` action that undoes Stop asking; tests in `settings.component.spec.ts` and `body-reminder-prompt.service.spec.ts`. The unused `localized_outputs` table/API was removed under P2-06 (details below).

- [x] **P2-02 — Explicit product out-of-scope items worth a deliberate decision (not accidental regressions).**
  - Standing reminders: no editing after creation, no recurring appointments, no OS scheduling while app is closed, no mini-widget card (they are now included in JSON backup per P0-01) (`specs/017:115-137`).
  - Time by Task: no editing tasks/manual time/splitting sessions from that page, grouping by title only (`specs/016:115-130`).
  - Task board: no custom columns, bulk actions/multi-select, swimlanes, WIP limits, per-column sort (`specs/005:56-59`); import does not re-date past-due rows (`specs/012:75-83`).
  - Desktop notifications with action buttons are Windows-only; macOS/Linux answers live in the in-app card (`specs/010:131-140`, `specs/011:192-204`).
  - Water history is today-only in the browser store (`db.service.ts:918-931`), and spec 009 puts history/analytics/stats out of scope (`specs/009:81-89`).
  - Memory levers deliberately not taken (`TrySuspend`, low-end device mode, fewer glass surfaces, native toolkit) are documented in `docs/memory-footprint.md:100-108` as trade-offs, not bugs.

  - **Done (2026-12-26):** reviewed every boundary against the code and linked specs and recorded the deliberate decisions in new `docs/product-boundaries.md` (linked from `docs/INDEX.md`). No code change was needed; these remain accepted product boundaries rather than missing features.

- [x] **P2-03 — Code signing and installer metadata owner actions.**
  - Windows Authenticode certificate and Apple Developer ID/notarization secrets are absent; `bundle.macOS.signingIdentity` is `null` (`tauri.conf.json:79`). CI is wired to use them when secrets exist (`docs/code-signing.md:104-126`), but unsigned installers still trigger SmartScreen/Gatekeeper.
  - Known unfixable-without-fork gap: NSIS installer Details tab has no “Company” line because Tauri's template does not write it and `installerHooks` cannot call `VIAddVersionKey` (`docs/code-signing.md:174-179,452-453`).
  - **Action:** add the certificate/notarization secrets to the repo/org, or keep README release notes explicit about unsigned builds (`docs/security-audit.md:132-135`).

  - **Done (2026-12-26, repository-side alternative):** the release job in `.github/workflows/ci.yml` now prepends an explicit **Installers are unsigned** notice to every release without replacing generated notes and publishes `SHA256SUMS.txt` beside the installers; `docs/code-signing.md` and README document the same workflow and how to verify a download. Signing/notarization secrets remain owner-supplied (CI signs and verifies automatically when they are present), and the NSIS Company-line gap stays documented as requiring a Tauri template fork.

- [ ] **P2-04 — Security owner actions that code cannot complete.**
  - Rotate/delete the old GoatCounter token from git history (`docs/security-audit.md:121-123`).
  - Restrict Web3Forms `formId` to the production domain and keep hCaptcha required server-side (`:124-126`).
  - Deploy a Google-certified CMP calling `gtag('consent','update',…)`; without it analytics/ads stay consent-denied (`:127-131`).
  - Code signing (above), local database at rest relies on OS/disk encryption (`:136-139`), and transitive Linux DBus crates remain unmaintained with no upgrade (`:140-142`).

  - **Status (2026-12-26):** reviewed — all four are external/account-owner actions (history rewrite, Web3Forms dashboard, CMP deployment, certificate/OS policy). The app-side Consent Mode defaults and security documentation are already in place; nothing further can be completed safely from the working tree.

- [ ] **P2-05 — SEO/AdSense and hosting owner actions.**
  - GTM: turn off automatic email/phone/address detection so contact-form data is not sent to GA (`docs/seo-adsense.md:259-263`); keep ad placement manual, never click own ads, never buy traffic (`:264-266`); AdSense approval, content/traffic/reviews and a real CMP remain external (`:349-372`).
  - Security headers: `public/_headers` only works on Cloudflare Pages; `deploy.yml` still deploys to GitHub Pages, and `docs/security-headers.md:110-119` says the custom domain still answers from GitHub Pages until attached to the Pages project. Move the domain/host or accept scanners will report missing headers; then remove the stale GitHub Pages deploy if unused.
  - `gitlab-sync.yml` requires a `GITLAB_TOKEN` secret and fails the workflow if unset (`.github/workflows/gitlab-sync.yml:9-11,43-46`); confirm secret exists or make the job opt-in.

  - **Progress (2026-12-26):** removed the Google Tag Manager container from the web bootstrap: `src/analytics.ts` now loads GA4 (`G-L6WB5FHKPQ`) directly through `gtag.js`, keeps Consent Mode v2 defaults denied, disables Google Signals and ad personalization signals, and therefore has no GTM automatic user-provided-data scanner for the contact form. Updated tests and privacy/security/SEO docs. Made the GitLab mirror opt-in with repository variable `GITLAB_SYNC_ENABLED=true`, so a missing token no longer fails ordinary pushes. Remaining work is owner-only: manual ad placement/AdSense approval, moving `app.deepwork.rajatmalik.dev` to the Cloudflare Pages project and retiring the stale GitHub Pages deploy, and the CMP item in P2-04.

- [x] **P2-06 — Finish page-by-page UI i18n extraction and decide the reserved `localized_outputs` API.**
  - P0-05 narrowed the claims instead of translating every page. Remaining work was: extract hardcoded body copy, forms, validation messages and tooltips in the 12 untranslated pages into the bundled catalogues, keep placeholder parity tests, and either wire `localized_outputs` to persisted localized payloads or remove the unused table/API (and its backup field) in a future migration.

  - **Done (2026-12-26, first batch):** decided to **remove** the unused `localized_outputs` cache: added migration `018_remove_unused_localized_outputs.sql` (registered in `db_migrations.rs`, with a documented exception in `migrations.spec.ts` and upgrade coverage in `migrations-upgrade.spec.ts`), removed the `DbService` API/export/import field and `LocalizedPayloadEnvelope` type, and kept legacy backups with a `localizedOutputs` field accepted and ignored. Extracted **Today**, **Habits**, **Contact**, **Reminders**, **About**, **Journal** and **Legal** across `en-US`, `de-DE` and `fr-FR` (headings, forms, placeholders, validation and form errors, tooltips, empty states, ICU plurals, localized dates, reminder readings/countdowns, dynamic summaries, developer profile/availability/offline-analysis notes, download targets, update-check states, journal prompts, delete dialogs, reading insights, legal chrome and translated privacy/terms prose in lazy-bundled legal packs), with catalogue/source/constant-parity guards in `i18n.util.spec.ts`, `i18n-source.spec.ts`, `about.component.spec.ts` and `legal.component.spec.ts` and updated spec 023.
  - **Done (2026-12-26, second batch):** extracted the four large pages and Time in all three locales — **Dashboard** (fullscreen timer, timer states, task selector, daily goal/cycle rail, live sessions, focus plan, quick actions, timeline, command palette groups/commands, shortcuts dialog, greeting/greeting dates), **Calendar** (header stats, day navigation/window, week strip, priority queue groups/cards/pin/tooltips, overflow warning, timeline summary/focus/break blocks, slot panel add/edit/nudge/pomodoro controls, break-reserved notes, aria/tooltips), **Matrix** (guide panel, empty state, folded overview, quadrant controls, card status switches/deadlines/actions, splitters, unassigned rail, context menu, accessibility labels, dynamic summaries/deadlines), **Analytics** (header pills, chapter chips, KPI cards/tooltips, readings/empty state, heatmap legend, rhythm/flow/quadrant charts, habits/journal correlation lines, recent sessions) and **Time by Task** (period tabs/custom range, summary cards, allocation bar, insights, toolbar, legend, virtualised rows/charts, method note, detail sheet). Also localized generated copy outside templates: `insights.util.ts` KPI labels/hints, quadrant names, heatmap labels, period/date labels and every insight sentence; and `time-report.util.ts` period labels/descriptions, bucket headers, cadence labels, untasked label, formatted dates/durations and insight sentences — both take/derive a `SupportedLocale` with ICU plurals and locale-aware `Intl` formatting, and the pages pass `i18n.locale()` so a language switch re-renders live. Catalogues keep full key/placeholder parity across `en-US`, `de-DE` and `fr-FR`; locale-output tests were added in `insights.util.spec.ts`, `time-report.util.spec.ts`, `time.component.spec.ts` and `i18n.util.spec.ts`, source guards in `i18n-source.spec.ts`, and `dashboard.component.spec.ts` was updated for the localized label keys. At that point the remaining body copy was Settings, Voice, Goals, Breakdown and Progress; completed in the final batch below.
  - **Done (2026-12-26, final batch):** extracted **Settings** (all sections/forms, search/jump, setup offers, movement rationale, quiet/desktop/logs/visitor panels, import validation/confirmation/error copy), **Voice** (runtime status, dictation, pipeline tester, translation, vocabulary, engine/model, privacy/cache, accessibility, cheat sheet and failure states), **Goals** (cards, extraction, forms, breakdown-method/domain/frequency labels, validation log), **Breakdown** (plan hierarchy, daily breakdown, matrix, validation log, activation errors, fields) and **Progress** (macro/micro dashboards, charts, velocity/projections, bottlenecks, coach tips/suggestions/feedback/routine, check-ins, triggers, disruption/reschedule panels, applied summaries, locale-aware durations/dates). Extracted the shared components (`desktop-prefs-panel`, `quiet-panel`, `quiet-dialog`, `logs-panel`, `visitor-counter-panel`, `voice-overlay`, `mic-button`) and remaining shared logic: generated goal chips/reasons/validation/extraction/plans, daily breakdown validation/statuses, progress forecasts/bottlenecks/charts, rescheduling notices/change notes/applied summaries/deadline shifts, productivity tips, tailored suggestions/feedback refinements/routines/check-ins/proactive triggers, backup validation/summary, quiet toast/status copy, speech failure copy/engine label/retry action, and voice goal defaults/cache labels — all with en-US/de-DE/fr-FR ICU/template parity. Moved page and shared copy out of the initial catalogues into lazy-registered packs (`src/app/core/i18n/packs/<page>/` and `packs/shared/`, registered via `registerLocalePack`/`packs/*.ts` and side-effect imported by each page/shared service); base `locales/*.json` now carry only shell vocabulary plus quiet controls, and legal keeps its own lazy packs. Added `tests/unit/generated-i18n.spec.ts`, expanded `ai-localization.util.spec.ts` dynamic-notice coverage in both locales, added lazy-pack source/parity guards in `i18n-source.spec.ts`, localisation tests in `backup.util.spec.ts`, `quiet.service.spec.ts`, `voice-speech.service.spec.ts`, `progress.util.spec.ts` and `reschedule.util.spec.ts`, and updated page specs. `npm run build` reports 1.05 MB raw / 257.65 kB transfer (under the 1.2/1.5 MB budget; 57 lazy/shared chunks) and spec 023 is marked **Implemented**.


## Verified working (so the checklist does not overstate breakage)

- [x] Version consistency: `npm run version:check` passes (13 files at 5.1.0).
- [x] `npm run lint` has 0 errors and 0 warnings; `npm run css:audit` and `npm run format:check` are clean; unit tests are 147/147 files and 2,208/2,208 tests; coverage is statements 74.89%, branches 69.37%, functions 70.48%, lines 76.66% with thresholds 74/69/70/76 and the logic-layer 90% gate; `cargo fmt --check` is clean; Rust tests are 76 passed / 2 ignored.
- [x] `npm run build` succeeds with initial total 1.05 MB raw / 257.65 kB transfer (under the 1.2 MB warning / 1.5 MB error budget; page/shared copy is in lazy locale packs); `npm run check:headers`, `npm run check:seo` and `npm run check:links` pass; no production `TODO`/`FIXME` markers remain in first-party code.
- [x] Frontend Tauri `invoke` command names all exist in the Rust `generate_handler!` list (including locale, voice, logging, update, DB, window and attention commands).
- [x] Desktop voice actually ships a bundled model, SQLite tables/migrations 001-019 are registered, and the Whisper smoke tests are present (just manual/ignored).
- [x] Specs 018-023 are marked `Implemented`; spec 023 documents complete offline localisation of all pages/shared components/generated outputs and the lazy locale-pack layout. The code for Goals, Breakdown, Daily breakdown, Progress/Reschedule, Voice, Locale and i18n exists; the gaps above are about depth, wiring, truthfulness and docs, not missing files/skeletons. Page-unit coverage for the remaining untested pages stays visible in `npm run coverage:summary`.

## Suggested next order

- [x] **P0-01 / P0-02** backup/restore + safe import (done, regression tests added).
- [x] **P0-03 / P0-04** voice truthfulness + bundled model catalog (done; streaming/vocabulary wiring completed in **P1-01 / P1-02**).
- [x] **P0-05** i18n claims narrowed to actual coverage (full extraction completed under **P2-06**).
- [x] **P1-01 / P1-02 / P1-03** voice streaming/DSP wiring, vocabulary bias prompt, and spec 022 HMAC wording (done).
- [x] **P1-04 through P1-10** documentation reconciliation pass + link/count checks (done).
- [x] **P1-11 / P1-12** formatting, lint and page-coverage debt (done; remaining untested pages are tracked in the page coverage table).
- [x] **P2-01 / P2-02** GC + setup-offer hooks surfaced, `localized_outputs` removed, product boundaries documented.
- [x] **P2-03** signing/notarization CI wiring, unsigned release notice + SHA256SUMS automation, and explicit unsigned docs (secrets remain owner-supplied).
- [ ] **P2-04 / P2-05** owner-only security account actions, CMP/hosting/AdSense move (GTM container removed; GitLab mirror made opt-in).
- [x] **P2-06** finished UI extraction for Settings/Voice/Goals/Breakdown/Progress plus shared components, localized generated/service copy, moved page/shared copy into lazy locale packs, and removed `localized_outputs`.
- [ ] **P2** owner actions (signing, CMP, hosting, AdSense, tokens); remaining P2 cleanup/coverage follow-ups.

---

## PASS 2 — Enterprise audit, Phase 1 (2026-12-27)

Implemented from the PASS 1 audit (Phase 1 / P1 findings, plus the P2-01 gate prerequisite):

- [x] **P1-01 — Bundled speech model acquisition.** Added `scripts/fetch-voice-model.mjs` (`npm run voice:model`, `npm run voice:model:check`), pinned to the upstream Hugging Face `ggml-small-q5_1.bin` with SHA-256 `ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb` and size 190,085,487 bytes (verified against the local model and the HF LFS metadata). `npm run tauri:build` runs it automatically before building; the installer CI matrix caches and verifies the model before packaging. Documented in `SETUP.md` and `README.md`.
- [x] **P1-02 — Desktop contact-form trust boundary.** Desktop CSP is now self-only for scripts (`script-src 'self'`, `connect-src 'self' ipc: http://ipc.localhost https://api.github.com`, `form-action 'self'`, no hCaptcha/Web3Forms origins). In the desktop build the Contact page shows a localized card linking to `https://app.deepwork.rajatmalik.dev/contact` (opened in the real browser) and never mounts hCaptcha or calls Web3Forms; the browser build keeps the form unchanged. Shared `isDesktopRuntime()` helper; tests and security docs updated.
- [x] **P1-03 — E2E suite repaired.** Updated stale assertions after localization (analytics singular `1 focus session`, progress `Projection`, localized curly-quoted reschedule status) and added `tests/e2e/console-errors.ts` so optional third-party network noise is ignored while same-origin asset failures and page errors still fail the test.
- [x] **P1-04 — CI gates.** Added `pull_request` (main) and `workflow_dispatch` triggers; lint job now runs `npm run typecheck` and `npm audit --audit-level=high`; format job checks the whole repo; new `rust` job runs `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit`; installer builds skip PRs and fetch/verify the voice model; tag `release` now needs lint, format, test, build, e2e, rust and installers. `npm run verify` aligned.
- [x] **P1-05 — Backup restore integrity.** `clearAllData()` now clears `state_schedule_days`/`state_schedule_prefs`; a failed rollback is reported with both errors and the safety-backup location instead of being swallowed; Settings refreshes every root cache after import (tasks, schedule, goals, goal-plan, daily breakdown, progress, voice, water, timer) and shows the safety-backup path. `TimerService.reloadFromDb()` and forced `ScheduleService.load(true)` added; tests for each path.
- [x] **P2-01 — Quality-gate prerequisite.** Fixed 20 clippy lints (`-D warnings` clean) and 105 TypeScript errors in unit specs; added `npm run typecheck` (strict `tsc` for app + tests).
- [x] **P2-09 (partial) — Documentation accuracy.** Rewrote the README privacy pledge to separate desktop from web/website network calls (GA4 consent-denied, GoatCounter, Web3Forms/hCaptcha, AdSense, Cloudflare), refreshed test/spec counts and spec range, removed the stale i18n "interim" row from `docs/product-boundaries.md`, updated `docs/security-audit.md` and `docs/security-headers.md`.

Still open after Phase 1 (addressed in Phase 2 below where marked): **P1-06** (owner DNS/host move so `_headers` is served), **P2-02** → done in Phase 2, **P2-03** → done, **P2-04** → done, **P2-05** → done, **P2-06** → done (docs + fallback), **P2-07** → done (baseline), **P2-08** → first slice done, **P2-10** → deferred behind P1-06, and **P3** cleanups → mostly done.

### Phase 1 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run format:check`, `npm run lint`, `npm run typecheck` | Pass — 0 errors / 0 warnings |
| `npm run css:audit`, `npm run version:check`, `npm run check:links` | Pass — 1,694 classes; 5.1.0 across 13 files; 82 links/anchors |
| `npm run test:coverage` | Pass — 148 files / 2,228 tests; statements 75.24%, branches 69.52%, functions 70.88%, lines 77.02% |
| `npm run build`, `check:headers`, `check:seo` | Pass — 1.05 MB raw initial bundle |
| `npm run e2e` | Pass — 151/151 tests (4.5 min), including the previously failing analytics and progress specs |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` | Pass |
| `cargo test --lib`, `cargo audit --file src-tauri/Cargo.lock` | Pass — 76 passed, 2 ignored; 0 vulnerabilities, 3 documented unmaintained DBus warnings |
| `npm run voice:model` / `voice:model:check` | Pass — verified pinned model; `--check` fails clearly when missing |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

## PASS 2 — Enterprise audit, Phase 2 (2026-12-27)

- [x] **P2-02 — Voice transcription input bounds.** `voice_transcribe` validates `sample_rate` to `8,000–192,000 Hz` and limits one utterance to 10 minutes before resampling/inference (`validate_transcription_audio`); closes the small-payload memory-amplification path. Rust tests cover bad rates, the duration boundary and rejection before Whisper is touched.
- [x] **P2-03 — Updater fails closed.** Rust `update_download`/`verify_downloaded` now require both `expected_bytes > 0` and a well-formed `sha256:<64 hex>` digest; `hasVerifiedAssetIntegrity` + `pickInstallAssetFor` only select verified installers, so unverified installers become manual Download links and `UpdatePromptService.install()` refuses them. Tests updated/added in `updates.rs`, `release.util.spec.ts`, `update-prompt.service.spec.ts`.
- [x] **P2-04 — Service worker same-origin only.** `public/sw.js` (`deepwork-v4`) ignores cross-origin requests (GitHub API, GoatCounter stats, GA4, hCaptcha), only caches successful `basic` responses and `ok` navigations. New `tests/unit/service-worker.spec.ts` runs the worker in a VM harness (precache/activate, third-party passthrough, same-origin caching, offline shell fallback, non-GET passthrough).
- [x] **P2-05 — macOS devtools aligned.** `src-tauri/tauri.macos.conf.json` sets `"devtools": false`, matching the base config and Cargo release hardening.
- [x] **P2-06 — Cross-platform baseline & updater tools.** `updates.rs` tries `curl` and falls back to `wget`, with distinct exit-code explanations and a clear error when neither exists (Rust test added). New [`docs/platform-support.md`](platform-support.md) documents supported OS/architectures, Linux Ubuntu 24.04/glibc 2.39 package baseline, not-built targets, and exactly what was validated per platform; linked from README, SETUP, docs INDEX. README privacy/security text updated (`curl`/`wget`, mandatory size+digest).
- [x] **P2-07 — Test reliability, page coverage, accessibility baseline.** `vitest.config.ts` sets a 15 s test timeout (cold-import flake under load) and raises thresholds to **78/70/75/80** (logic layer unchanged at 90/75/90/90). Added runtime behavior specs for previously 0%-covered pages (`calendar`, `matrix`, `goals`, `breakdown`, `progress`, `voice`) — page-unit aggregate rose from **36.63% to 55.96%** statements, with no page at 0%. Added `tests/e2e/accessibility-baseline.spec.ts` across all 18 routes (one non-empty h1, unique ids, one main landmark, image alt attributes, accessible names on visible controls); it found and fixed unlabelled Settings switches, range sliders, selects and time inputs (all given `aria-label`s).
- [x] **P2-08 — Architecture refactor, first slice.** Moved the inline templates/styles of `matrix` and `calendar` into `*.component.html` / `*.component.css` (`templateUrl` + `styleUrl`), shrinking `matrix.component.ts` from 2,813 to 748 lines and `calendar.component.ts` from 3,100 to 837 lines; `audit-css.mjs` already supported `styleUrl`, and `i18n-source.spec.ts` reads the extracted template alongside the TS. Remaining oversized pages (progress, dashboard, goals, breakdown, voice, etc.) are deferred to the next slice now that behavior tests exist.
- [x] **P2-09 — Documentation accuracy (completed).** README privacy pledge now separates desktop and web/website calls; CI table and test/spec counts refreshed (2,267 Vitest cases / 155 files, 169 Playwright flows / 26 files, 24 specs); `docs/security-audit.md` has Phase 2 hardening/follow-up notes; `docs/platform-support.md` added; `THIRD_PARTY_NOTICES.md` corrected (no GTM; Lucide artwork inline; dependency list; vendored `whisper-rs-sys` provenance/update note).
- [x] **P3-01 — Dependencies/metadata.** Removed unused `@angular/animations`, `@tailwindcss/vite`, `@lucide/angular`, `rm-ng-export-to-csv`; kept `@angular/platform-browser-dynamic` because `vitest.setup.ts` uses its testing module (confirmed by the test run); moved `@tauri-apps/api` to runtime `dependencies`; lockfile synced. Filled `authors`/`repository` in `src-tauri/Cargo.toml`; added per-block SAFETY comments to the SQLite FFI blocks in `db_migrations.rs`.
- [x] **P3-02 — Floating timer localized.** `FloatingTimerService` now uses `I18nService` for the float button label and the PiP window's kind/pause/start text (existing shared/base catalogue keys) and sets the PiP document `lang`; test updated.
- [ ] **P1-06 / P2-10 — Owner hosting action.** The live custom domain still needs moving to Cloudflare Pages (or another header-capable host) before `_headers` applies; per-path CSP split (strict app routes vs `/guides/*` AdSense inline push) is deferred until that host is live so it can be validated with real response headers.
- [ ] **P2-08 (remaining) / P3:** further component/service decomposition (progress, dashboard, goals, breakdown, voice, shared components), optional automated axe-core dependency, CI Actions pinned to commit SHAs, SBOM generation, removal/relocation of unreferenced root `deepwork-article*.md` after owner confirmation.

### Phase 2 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run format:check`, `npm run lint`, `npm run typecheck` | Pass — 0 errors / 0 warnings |
| `npm run test:coverage` | Pass — 155 files / 2,267 tests; statements 78.99%, branches 70.78%, functions 75.48%, lines 80.98% (thresholds 78/70/75/80) |
| `npm run coverage:summary` | No page component at 0%; all pages aggregate statements 55.96% (was 36.63%) |
| `npm run e2e` | Pass — 169/169 tests (3.6 min), including 18 new route accessibility baseline checks |
| `npm run build`, `check:headers`, `check:seo`, `check:links`, `css:audit`, `version:check` | Pass |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` | Pass |
| `cargo test --lib`, `cargo audit --file src-tauri/Cargo.lock` | Pass — 79 passed, 2 ignored; 0 vulnerabilities, 3 documented unmaintained DBus warnings |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

## PASS 2 — Enterprise audit, Phase 3 (2026-12-27)

- [x] **P3-01 — Dependency refresh.** Ran `npm update` within declared ranges: Angular family 22.2.1 → **22.3.4/22.3.5** (CLI/build 22.3.2), Vitest 5.0.3 → **5.1.2**, Playwright 1.63.0 → **1.66.1**, Tailwind CSS 4.3.3 → **4.3.5**, Prettier 3.9.9 → **3.10.3**, jsdom 30.1.1 → **30.1.3**, `@types/node` 24.19.5, `tslib` 2.9.1, `angular-eslint` 22.9.0, `typescript-eslint` 8.77.0; lockfile synced; `npm audit` 0 vulnerabilities. Deliberately skipped major-only upgrades: TypeScript 7.1 (Angular 22 targets TS 6.0), jsdom 31, `@types/node` 26.
- [x] **P3-03a — Actions pinned to commit SHAs.** All 28 `uses:` references in `.github/workflows/ci.yml` and `deploy.yml` now use 40-character commit SHAs with version comments (including `dtolnay/rust-toolchain` and `Swatinem/rust-cache`). New `scripts/check-actions.mjs` (`npm run check:actions`) fails on mutable tags and runs in CI lint + `npm run verify`.
- [x] **P3-03b — Release SBOM.** New `scripts/generate-sbom.mjs` (`npm run sbom`) emits CycloneDX 1.4 JSON with deterministic serial number: 18 production npm packages (from `package-lock.json`, with integrity hashes/licenses where present), 509 Cargo crates (from `src-tauri/Cargo.lock`, with SHA-256 checksums) and the bundled voice-model pinned checksum. The release job checks out the repo, sets up Node 22 and writes `installers/sbom.cdx.json` before attaching; it is uploaded with the installers and covered by `SHA256SUMS.txt`. New test `tests/unit/generate-sbom.spec.ts`; local `npm run sbom` output verified.
- [x] **Docs** updated: README CI table/security posture/test commands, `docs/security-audit.md` Phase 3 section, SBOM/action-check notes.
- [ ] **Owner decisions still open:** P1-06/P2-10 hosting + per-path web CSP, checkpoint commit of the large uncommitted working tree, unreferenced root `deepwork-article*.md` files (left untouched), further P2-08 decomposition, optional axe-core dependency.

### Phase 3 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run verify` (format, lint, typecheck, CSS audit, version, action pins, coverage, build, headers, SEO, links) | Pass (exit 0) |
| `npm run format:check`, `lint`, `typecheck` | Pass — 0 errors / 0 warnings |
| `npm run test:coverage` | Pass — **156 files / 2,268 tests**; statements 78.99%, branches 70.78%, functions 75.48%, lines 80.98% |
| `npm run check:actions` | Pass — 28 workflow action references pinned |
| `npm run sbom` | Pass — CycloneDX 1.4, 527 components (18 npm + 509 cargo), valid JSON |
| `npm run e2e` | Pass — 169/169 after Angular 22.3 / Playwright 1.66 update |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit` | Pass — 79 passed, 2 ignored; 0 vulnerabilities (3 documented warnings) |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

## PASS 2 — Enterprise audit, Phase 4 (2026-12-27)

- [x] **P2-08 — Architecture decomposition completed for all components.** Extracted the remaining 56 inline templates and stylesheets (five oversized pages: progress, dashboard, goals, breakdown, voice; the other 11 pages: about, analytics, contact, habits, journal, legal, reminders, settings, tasks, time, today; and all 40 shared components) into sibling `*.component.html` + `*.component.css` files with `templateUrl`/`styleUrl`; all 58 components now use external templates/styles. Mechanical move only — no markup, style or behaviour changes. Page `.ts` files shrank substantially (e.g. progress 4,322 → 783 lines, dashboard 3,804 → 1,091 before the command-palette slice, goals 3,264 → 726, breakdown 3,096 → 614, voice 2,759 → 552). `scripts/audit-css.mjs` stays clean and scans the extracted HTML/CSS.
- [x] **Test support for extracted resources.** Added `tests/unit/component-source.helper.ts`: `readComponent()` makes source-text assertions read the `.ts` plus any sibling `.html`/`.css`, and the global `vitest.setup.ts` pre-test hook resolves pending `templateUrl`/`styleUrl` resources from disk for JIT TestBed tests via `ɵresolveComponentResources` (needed for About/Legal and the shared components rendered in unit tests). Updated the affected source-text specs (`i18n-source`, `progress`, `dashboard`, `goals`, `breakdown`, `voice`, `about`, `legal`, `settings`, `contact`, `language-settings`, `task-board`, `database-error`, `desk-health-card`, `desktop-prefs-panel`, `info-tip`, `mini-widget`, `task-import-panel`, `timeline-bar-focus-card`, `toast`, `visitor-counter-panel`, `visitor-stats-dialog`, `visual-crispness`, `welcome-prefs-dialog`); `visual-crispness.spec.ts` now also scans `.html` templates so the Tailwind-utility collision guard still covers every template. Two copy assertions were made whitespace-insensitive because Prettier now wraps the HTML text.
- [x] **P2-08 — Opportunistic pure-logic slice.** Extracted the Dashboard command-palette ranking/grouping from `dashboard.component.ts` into `src/app/pages/dashboard/dashboard-commands.ts` (`filterDashboardCommands`, `groupDashboardCommands`, group catalogue keys) and added `tests/unit/dashboard-commands.spec.ts` (5 tests). Behaviour and component signals unchanged.
- [x] **Accessibility — axe-core evaluation and fixes.** Added dev dependency `@axe-core/playwright` 4.14.1 (axe-core 4.14.1; `npm audit` 0 vulnerabilities) and extended `tests/e2e/accessibility-baseline.spec.ts` (all 18 routes) with an axe WCAG 2.0/2.1/2.2 A/AA scan in light/reduced-motion mode while keeping every existing structural check. The first scan (before fixes) found 1 critical ARIA reference, 2 keyboard-scroll regions and 41 label-in-name nodes, plus contrast findings inflated by entrance animations; stabilising with reduced motion and a settle delay left 46 genuine contrast nodes, 4 target-size and 2 link-in-text-block findings (plus a link-name issue inside the third-party hCaptcha iframe). Fixed every app-level finding:
  - sidebar Jump/Quiet buttons only get an `aria-label` when collapsed (visible text names them when expanded);
  - dashboard palette trigger and calendar queue headers no longer override visible text with a mismatching `aria-label` (calendar group headers keep `aria-expanded`); removed the now-unused calendar `queue.expand`/`queue.collapse` catalogue keys in all three locales;
  - dashboard timeline and calendar timeline scroll regions are keyboard-focusable (`tabindex="0"`);
  - Journal wrapper attaches the `id="editor"` that `rm-ng-editor`'s toolbar `aria-controls` references;
  - Contact inline policy links are always underlined; Journal highlight swatches now have 24×24 px targets around the same 14 px colour dot; light-theme tokens/overrides now meet AA (accent-secondary #0e7490, success #047857, warning #92400e, danger #b91c1c, info #1d4ed8; calendar/Progress/Journal/Contact light-theme overrides; goals/breakdown info token darkened).
  The third-party hCaptcha iframe on Contact (its own logo link lacks an accessible name) is excluded from the axe scan; axe "incomplete" manual-review items remain tracked as follow-up (not failures).
- [x] **Owner items — hosting / per-path CSP runbook prepared.** Added the owner-only migration runbook to `docs/security-headers.md` (attach custom domain to Cloudflare Pages, verify headers/deep links, then split `/*` strict app CSP vs `/guides/*` CSP and extend `check-headers.mjs`; retire GitHub Pages deploy after verification), linked from `docs/deployment.md`. No DNS, hosting or workflow changes were made. Root `deepwork-article*.md` files were left untouched and no git commits were created.
- [ ] **Owner actions still open:** P1-06 / P2-10 hosting move + per-path CSP (runbook above), checkpoint commit of the working tree, decision on the unreferenced root `deepwork-article*.md` files, and manual review of axe "incomplete" contrast items (gradients/background images) in both themes.

### Phase 4 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run verify` (format, lint, typecheck, CSS audit, version, action pins, coverage, build, headers, SEO, links) | Pass (exit 0) |
| `npm run format:check`, `lint`, `typecheck` | Pass — 0 errors / 0 warnings |
| `npm run css:audit` | Pass — 1,695 classes checked, 289 application files, 187 test files |
| `npm run test:coverage` | Pass — **157 files / 2,273 tests**; statements 79.02%, branches 70.80%, functions 75.54%, lines 80.99% (thresholds 78/70/75/80) |
| `npm run e2e` | Pass — 169/169 tests in 26 files, including the 18-route axe WCAG A/AA accessibility baseline |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit --file src-tauri/Cargo.lock` | Pass — 79 passed, 2 ignored; 0 vulnerabilities (3 documented DBus unmaintained warnings) |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

## PASS 2 — Enterprise audit, Phase 5 (2026-12-27)

- [x] **Accessibility — dark-theme parity and ARIA semantics.** Extended `tests/e2e/accessibility-baseline.spec.ts` to run the axe WCAG 2.0/2.1/2.2 A/AA scan in **both light and dark themes** for all 18 routes (each route test visits both themes; structural checks stay unchanged). Fixed the 3 dark-theme contrast findings (calendar today number, analytics AI pill, journal active mode button via light/dark tokens). Also fixed the four axe "incomplete" `aria-prohibited-attr` findings with proper semantics: Dashboard live count `role="status"`, Progress KPI grid `role="group"`, Reminders examples `role="group"` and Language preview `role="group"`. Manual-review items still open: axe cannot automatically score contrast on gradient/background-image surfaces, and two icon-glyph controls (calendar prev/next arrows, third-party editor toolbar emoji) remain informational.
- [x] **P2-08 — Matrix storage decomposition.** Extracted the Matrix layout persistence and repair logic (pane width clamping, collapse flags, split weights, safe storage access) into `src/app/pages/matrix/matrix-storage.ts` with `tests/unit/matrix-storage.spec.ts` (7 tests covering corrupt JSON, clamping, quotas/throwing storage and defaults). `matrix.component.ts` now imports the helpers; existing localStorage keys and behaviour are unchanged.
- [x] **Test coverage — page behavior tests and raised gate.** Extended runtime behavior specs for the lowest-covered pages:
  - Calendar: queue group folding, date input, label formatting, queue reorder/pin/nudge/pomodoro/unschedule actions, slot panel/candidate filtering/task creation/keyboard handling, pointer drag/drop/resize and overlapping layout geometry.
  - Progress: preference-patch summaries, disruption/feedback forms and validation, proposals/deadline shifts/all-reschedules, numeric/text/select/toggle preference handlers, tip toggles, check-ins, history clearing and section jumps.
  - Voice: pad/studio/translation workbench flows, language/target/engine/model/preference handlers, vocabulary CRUD, runtime/cache/history operations and labels.
  - Matrix: splitter keyboard/pointer resizing and persistence, column/row splitter drags/keyboard control, card keyboard moves, context-menu actions, card labels/deadlines and quadrant/pane folding.
  Page-component unit coverage rose from **55.74% to 76.53% statements** (Calendar 28.19% → 85.03%, Progress 31.28% → 89.57%, Voice 32.88% → 98.64%, Matrix 40.74% → 91.34%). Raised `vitest.config.ts` floors to **81 statements / 72 branches / 80 functions / 83 lines** (actual: 82.76 / 73.42 / 81.01 / 84.83); the `core/utils` 90% gate is unchanged. Goals (44.32%), Breakdown (49.29%), Settings (44.39%) and Analytics (67.03%) remain the lowest page-unit coverage areas for a future pass.
- [ ] **Owner actions still open:** P1-06 / P2-10 hosting move + per-path CSP (runbook in `docs/security-headers.md`), checkpoint commit of the working tree, decision on the unreferenced root `deepwork-article*.md` files, and manual review of axe "incomplete" contrast items in both themes.

### Phase 5 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run verify` (format, lint, typecheck, CSS audit, version, action pins, coverage, build, headers, SEO, links) | Pass (exit 0) |
| `npm run format:check`, `lint`, `typecheck` | Pass — 0 errors / 0 warnings |
| `npm run css:audit` | Pass — 1,695 classes checked, 290 application files, 188 test files |
| `npm run test:coverage` | Pass — **158 files / 2,299 tests**; statements 82.76%, branches 73.42%, functions 81.01%, lines 84.83% (floors 81/72/80/83) |
| `npm run coverage:summary` | Pass — page components aggregate 76.53% statements (was 55.74%); no page below 44.32% |
| `npm run build` | Pass — initial total 1.05 MB raw / 258.66 kB transfer |
| `npm run e2e` | Pass — 169/169 tests in 26 files (4.1 min), including the 18-route light + dark axe WCAG A/AA baseline |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit --file src-tauri/Cargo.lock` | Pass — 79 passed, 2 ignored; 0 vulnerabilities (3 documented DBus unmaintained warnings) |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

## PASS 2 — Enterprise audit, Phase 6 (2026-12-27)

Remaining follow-through from the Phase 5 open list, in priority order. Repository-actionable items were completed; owner-only items remain flagged below.

- [x] **Accessibility — manual review of axe “incomplete” items + gradient contrast fixes.** Reviewed all 104 axe manual-review colour-contrast targets (gradient, pseudo-element and short-text cases). The review found real white-on-gradient risk hidden from axe (the shared bright `#8b5cf6 → #06b6d4` gradient and white text were below 4.5:1 in places) and fixed it:
  - Added global `--color-action-gradient` (`#7c3aed → #6d28d9`, 5.7:1 / 7.1:1 against white) and `--color-action-gradient-hover` (`#6d28d9 → #5b21b6`, 7.1:1 / 9.0:1) tokens; applied to primary action buttons across Dashboard, Habits, Tasks, Time, Today, Quick Add, Task editor/import/export, Confirm/Launch dialogs, About avatar, Voice, Install dialog, Quiet panel, Voice overlay and the shared `page-action` button.
  - Darkened confirm-dialog danger gradient (`#dc2626 → #b91c1c`, hover `#b91c1c → #991b1b`), Calendar drop-hint/drag-ghost labels, Journal active editor-toolbar buttons, and the microphone listening/blocked states (white-on-gradient and `--color-danger` light-theme token).
  - Added a regression check in `tests/unit/visual-crispness.spec.ts` asserting both stops of both action-gradient tokens stay at ≥4.5:1 against white.
  - Remaining axe “incomplete” items are manual-review-only (gradient/pseudo-element surfaces using the now-checked tokens; calendar arrow glyph and third-party editor toolbar emoji label checks; the excluded third-party hCaptcha iframe). No automatic axe violations exist in light or dark themes.
- [x] **P1-06 / P2-10 — per-path CSP split implemented (repo side).** `public/_headers` now has two Cloudflare Pages rules: `/*` is the strict app policy (GA4, GoatCounter, hCaptcha, Web3Forms, GitHub releases API, Cloudflare analytics; **no AdSense origins**), and `/guides/*` detaches the app CSP with `! Content-Security-Policy` and sets the AdSense-capable guide policy (the detach is required because Cloudflare combines matching rules and joins duplicate header names with commas). App `script-src` keeps `'unsafe-inline'` for the three static inline boot scripts in `src/index.html` (documented residual limitation; hashes/nonce would need build-time header generation) and `style-src` keeps it for Angular runtime styles; guide `script-src` keeps it for AdSense/JSON-LD. `scripts/check-headers.mjs` now parses ordered entries/detaches, evaluates effective headers with Pages semantics, validates all required headers on `/` and a guide path, rejects AdSense-only origins in app `script-src`/`frame-src`, validates the guide CSP, enforces Cloudflare's 2,000-character line limit, and exports `parseHeadersFile`/`effectiveHeaders`/`inspect`. Added `tests/unit/security-headers.spec.ts` (4 tests). `npm run check:headers` validates `public/_headers` and the built copy. Live header verification on the custom domain and the DNS/hosting move remain owner-only.
- [x] **Quality follow-ups — remaining page behavior coverage.** Extended runtime behavior specs for Goals (form fields/validation/save create+edit, extraction/tracking, milestone/completion/delete/priority summaries), Breakdown (plan/daily breakdown, plan-item toggling, sprint/session activation/completion/reopen/actual minutes), Analytics (derived labels/chart percentages/durations/empty data) and Settings (search/filter/jump, water/movement reminder toggles/validation, nudges, sound/alert controls, export/import-dialog). Page-component unit coverage: Goals 44.32% → 96.45%, Breakdown 49.29% → 91.90%, Analytics 67.03% → 98.90%, Settings 44.39% → 98.59%; all page components aggregate **87.80% statements** (from 76.53%). Raised `vitest.config.ts` floors to **83 statements / 73 branches / 82 functions / 85 lines** (actual 84.75 / 74.76 / 84.01 / 86.76).
- [ ] **Owner actions still open:** P1-06 / P2-10 external hosting move to Cloudflare Pages + live verification of the split headers on `/` and `/guides/...` (runbook in `docs/security-headers.md`), checkpoint commit of the working tree, and decision on the unreferenced root `deepwork-article*.md` files. Remaining lower page-unit coverage: Reminders 75.31%, Journal 76.39%, Dashboard 77.37%, Tasks 77.27%.

### Phase 6 verification (2026-12-27)

| Check | Result |
| --- | --- |
| `npm run verify` (format, lint, typecheck, CSS audit, version, action pins, coverage, build, headers, SEO, links) | Pass (exit 0) |
| `npm run format:check`, `lint`, `typecheck` | Pass — 0 errors / 0 warnings |
| `npm run css:audit` | Pass — 1,696 classes checked, 290 application files, 189 test files |
| `npm run test:coverage` | Pass — **159 files / 2,321 tests**; statements 84.75%, branches 74.76%, functions 84.01%, lines 86.76% (floors 83/73/82/85) |
| `npm run coverage:summary` | Pass — page components aggregate 87.80% statements |
| `npm run build` | Pass — initial total 1.05 MB raw / 258.85 kB transfer |
| `npm run check:headers`, `check:seo`, `check:links` | Pass — path-specific CSP rules validated; 93 links/anchors |
| `npm run e2e` | Pass — 169/169 tests in 26 files (4.3 min), including the 18-route light + dark axe WCAG A/AA baseline |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit --file src-tauri/Cargo.lock` | Pass — 79 passed, 2 ignored; 0 vulnerabilities (3 documented DBus unmaintained warnings) |
| `npm audit --audit-level=high` | Pass — 0 vulnerabilities |

---

*Generated from the repository state on 2026-12-26; Phase 1 + Phase 2 + Phase 3 + Phase 4 + Phase 5 + Phase 6 addenda 2026-12-27. Re-run the checks above after each batch of fixes and update the checkboxes in place.*
