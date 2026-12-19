# Feature Specification: Multi-language & internationalization support

**Status**: Implemented
**Created**: 2026-12-17

## Summary

DeepWork ships comprehensive, fully offline internationalisation across its macro-AI workflows, Angular UI, Tauri native shell and installer packages. English (`en-US`) is the canonical baseline, fallback locale and default schema language; German (`de-DE`) and French (`fr-FR`) are first-class bundled packs with full key parity. Every dictionary, glossary, translation and formatting rule is pre-bundled into the application binary — there are **zero online translation API calls, zero remote catalogues and zero cloud fallback requests**.

The locale architecture is extensible: nested JSON catalogues in ICU message format plus a typed locale model allow new regional packs to be added without refactoring the core. The local AI pipeline detects the active session locale or user language preference and generates/translates goals, milestones, daily task breakdowns, Pomodoro labels, progress roll-ups, adaptive rescheduling notices and productivity tips directly in `en-US`, `de-DE` or `fr-FR`, while preserving relational IDs, ISO-8601 timestamps and schema keys language-agnostically.

## Supported locale hierarchy

| Locale | Role | Date pattern | Clock | Decimal / thousands | Week start |
| --- | --- | --- | --- | --- | --- |
| `en-US` | Primary default, canonical schema, fallback | `MM/DD/YYYY` | 12h | `.` / `,` | Sunday |
| `de-DE` | Tier-1 full parity | `DD.MM.YYYY` | 24h | `,` / `.` | Monday |
| `fr-FR` | Tier-1 full parity | `DD/MM/YYYY` | 24h | `,` / space | Monday |

Every OS tag maps to the closest bundled pack (`de-AT` → `de-DE`, `fr-CA` → `fr-FR`, `en-GB` → `en-US`) and unsupported locales fall back gracefully to `en-US`.

## 1. Macro AI & LLM automated translation pipeline

| Capability | Implementation |
| --- | --- |
| Context-aware local translation | `translateText()` / `localize*()` in `src/app/core/utils/ai-localization.util.ts` translate structured workflow outputs in the active locale from pre-bundled phrase banks and templates. Generators (`extractGoals`, `buildBreakdownPlans`, `buildDailyBreakdown`, `buildProgressDashboard`, `buildRescheduleProposals`, `buildTaskDeadlineShifts`, `selectProductivityTips`, `buildCheckInFeed`, `buildProactiveTriggers`, etc.) accept an explicit `locale` and default to the active session locale; structured outputs keep their schema keys, IDs, ISO-8601 timestamps and `YYYY-MM-DD` dates untouched. |
| Terminology & domain consistency | `src/app/core/i18n/ai-glossary.data.ts` defines the standardised glossary (DeepWork focus block, Pomodoro session, Parent ID, Session ID, milestone, status indicators, quadrants) and the local LLM instruction block (`buildLocalizedPromptInstruction`) that pins the target locale, glossary, schema-preservation rules and English fallback. |
| Bidirectional content normalisation | `normalizeMixedLanguageInput()` detects en/de/fr (including mixed-language notes/dictation), normalises into the target locale using the offline phrase bank and embedded voice/task dictionary, preserves the verbatim original string, masks/restores IDs, URLs, tags and dates, and reports confidence. `localizeTaskDraft()` localises structured task titles/descriptions while keeping tags and IDs. |
| Fallback & confidence guardrails | Missing phrases/keys fall back through `de-DE/fr-FR → en-US`; untranslated text and ambiguous identifiers are preserved rather than mangled; malformed ICU templates return safely; JSON/structured shape is never altered. |

## 2. Dynamic UI rendering in Tauri / Angular core

- **Reactive locale signals**: `I18nService` exposes `preference`, `systemLocale`, `detectedLocale`, `locale`, `definition`, `direction` and `initialized` signals. `t()` reads the `locale` signal so every Angular template immediately re-renders labels, navigation menus, buttons, tooltips, status chips, previews and language-request prompts on language switch without a reload. Goals, Breakdown and Progress pages pass the locale signal into their computed AI pipelines so structured outputs re-localise live.
- **Key-based catalogues**: pre-bundled JSON catalogues live at `src/app/core/i18n/locales/{en-US,de-DE,fr-FR}.json` with nested ICU messages (`{arg}`, plural, select, selectordinal, number, percent, date, time). `TranslatePipe` (`| t`) and `I18nService.t()` provide key lookups with en-US fallback. The sidebar, app shell, language settings card, contact language-request panel, document shell and notification copy are key-driven. Zero online translation APIs are used.
- **Locale-aware formatting (`Intl`)**: `src/app/core/utils/locale-format.util.ts` and `I18nService` expose localized dates, 12h/24h clocks, ISO calendar week labels (`Week 51`, `KW 51`, `Semaine 51`), numbers, decimals, percentages, lists and week starts via the ECMA-402 `Intl` APIs.
- **Layout & text-expansion resilience**: the language card and request panel use wrapping flex layouts, `min-width: 0`, `overflow-wrap: anywhere`, responsive `auto-fit` grids and container queries so 20–35 % longer German/French strings never clip or overflow.

## 3. Offline local storage & Tauri IPC integration

- **Local-first storage**: migration `017_add_localization.sql` adds `settings.locale` (`system`/`en-US`/`de-DE`/`fr-FR`) and the local `localized_outputs` table. `DbService` exposes `saveLocalizedOutput`, `getLocalizedOutput`, `listLocalizedOutputs` and `clearLocalizedOutputs`; backups include localized payloads; the browser fallback uses `localStorage` keys under `deepwork_*`. No network/cloud storage exists.
- **Synchronised IPC locale events**: Rust module `src-tauri/src/locale.rs` embeds the same JSON catalogues, detects the OS locale locally and exposes `locale_system`, `locale_current`, `locale_translate` and `locale_set`. `locale_set` updates the native window title, system-tray menu items/labels and tooltip, stores the active locale and emits `deepwork:locale` to the frontend; the Angular `I18nService` listens for that event, updates signals and dispatches a DOM `deepwork:locale-changed` event. All native surfaces stay in step with the offline UI language.
- **Language dropdown & missing-language request**: `LanguageSettingsComponent` (embedded in Settings) offers `System default (<detected>)`, English, Deutsch, Français and a “My language isn't listed — request it…” option. A visible prompt instructs users to use the Contact Us form (`/contact?request=language&locale=…`), with the guarantee that requested languages are added **within two days**. `LanguageRequestPanelComponent` confirms the request mode on the Contact page.

## 4. OS locale auto-detection & startup configuration

- **Startup detection**: `I18nService.init()` runs in the app initializer after settings load. In Tauri it calls the native `locale_system` command (`GetUserDefaultLocaleName` on Windows, `LC_ALL`/`LC_MESSAGES`/`LANG` on POSIX); otherwise it uses `navigator.languages`, `navigator.language` and `Intl.DateTimeFormat().resolvedOptions().locale`.
- **Mapping & fallback**: detected tags are mapped to the closest bundled pack with `en-US` fallback; the resolved locale updates `<html lang>`/`dir`, `data-locale`, `og:locale` and the active pure-utility locale.
- **Runtime override**: manual choices are persisted in `settings.locale` and cached in `localStorage`, restored on future launches, and synchronised to Tauri via `locale_set`. Selecting “System default” returns to OS-aware startup behaviour on every launch.

## 5. Tauri installer localisation

- `src-tauri/tauri.conf.json` configures the NSIS installer with `languages: ["English", "German", "French"]`, `displayLanguageSelector: false` (automatically matched to the OS language, first language fallback) and custom language files for all three locales.
- `src-tauri/i18n/nsis/{English,German,French}.nsh` localise Tauri's installer prompts, buttons, progress and custom strings; standard NSIS/MUI language files localise directory selectors, navigation buttons and progress text.
- `src-tauri/installer-hooks.nsh` localises the uninstall data-warning dialog using `$LANGUAGE` (`LANG_GERMAN` / `LANG_FRENCH` / English fallback).

## Where it lives

| Piece | File |
| --- | --- |
| Locale model, definitions, fallback chain | `src/app/core/models/i18n.model.ts` |
| Bundled JSON catalogues (en-US/de-DE/fr-FR) | `src/app/core/i18n/locales/*.json` |
| Catalogue lookup & flattening | `src/app/core/i18n/catalogs.ts` |
| Active pure-utility locale state | `src/app/core/i18n/i18n-state.ts` |
| ICU formatter | `src/app/core/utils/icu.util.ts` |
| `Intl` locale formatting & OS mapping | `src/app/core/utils/locale-format.util.ts` |
| AI glossary, phrase bank, tip translations | `src/app/core/i18n/ai-glossary.data.ts` |
| Offline AI translation & structured localisers | `src/app/core/utils/ai-localization.util.ts` |
| Reactive Angular i18n service | `src/app/core/services/i18n.service.ts` |
| Template pipe | `src/app/shared/pipes/translate.pipe.ts` |
| Language dropdown + request prompt | `src/app/shared/components/language-settings/language-settings.component.ts` |
| Contact language-request panel | `src/app/shared/components/language-request-panel/language-request-panel.component.ts` |
| Settings persistence & schema | `src/app/core/models/settings.model.ts`, `src/app/core/services/db.service.ts`, `src-tauri/migrations/017_add_localization.sql`, `src-tauri/src/db_migrations.rs` |
| Rust native localisation, tray/window sync | `src-tauri/src/locale.rs`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml` |
| Installer localisation | `src-tauri/tauri.conf.json`, `src-tauri/i18n/nsis/*.nsh`, `src-tauri/installer-hooks.nsh` |
| UI integration | `app.config.ts`, `app.ts`, `app.html`, `sidebar.component.ts`, `settings.component.ts`, `contact.component.ts`, `notification.service.ts`, `goals.component.ts`, `breakdown.component.ts`, `progress.component.ts` |
| Unit tests | `tests/unit/i18n.util.spec.ts`, `tests/unit/ai-localization.util.spec.ts`, `tests/unit/i18n.service.spec.ts`, `tests/unit/i18n-tauri.service.spec.ts`, `tests/unit/i18n-db.spec.ts`, `tests/unit/language-settings.component.spec.ts`, `tests/unit/i18n-source.spec.ts` |
