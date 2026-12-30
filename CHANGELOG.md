# Changelog

All notable changes to DeepWork are documented here.  
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [5.1.0] - 2026-12-29

### Changed
- **Reminders no longer take over the desktop.** Minimizing DeepWork now keeps
  it minimized, and water or movement reminders never unminimize, expand, focus
  or force the window always-on-top. OS notifications remain the non-blocking
  surface; the mini widget is entered only from the app's own control.
- **Settings filters replace scroll jumps.** The Settings page chips now show
  only the selected card, include **All**, and toggle back to the full wall when
  the active chip is pressed again.
- **Goals and Breakdown were simplified into one clear flow.** Goals now collect
  optional smaller steps directly, starter placeholder milestones are no longer
  injected, raw `null` and ID fields were removed, and Breakdown uses the
  user-entered steps. A visible Goals → Breakdown → Schedule workflow and
  two-way deep links connect a specific goal, its plan and its editor.
- **The Voice & language page is focused on user tasks.** Dictation, translation
  and custom vocabulary stay visible; runtime diagnostics, engine catalogues,
  pipeline tester, dictionary statistics and cheat-sheet grids were removed, with
  user preferences and privacy folded into disclosures.

### Added
- **Voice typing across the app.** Every free-text input, search box, command
  palette and textarea now receives the same microphone control, while existing
  field microphones are not duplicated.

### Fixed
- Scrollbars are hidden everywhere without disabling scrolling.
- Matrix and Goals header rows and icons are vertically centered.
- Generated recurring occurrences retain their repeat rule, older occurrences
  are repaired, and turning repeat off on a visible task stops the whole series.
- Search fields retain accessible target sizes after gaining the microphone.

## [5.0.0] - 2026-12-26

### Added
- **Complete offline UI localization across every page and shared surface.**
  All 18 pages — Dashboard, Today, Tasks, Calendar, Matrix, Analytics, Time by
  Task, Settings, Voice, Goals, Breakdown, Progress, Reminders, Habits, Journal,
  About, Contact and Legal — plus the desktop-preference, Quiet, Logs & Visitor,
  voice-overlay and microphone panels are translated in `en-US`, `de-DE` and
  `fr-FR`. Page and shared copy lives in lazy-registered locale packs (with
  separate lazy legal catalogues and translated privacy/terms prose), keeping
  full key and placeholder parity, ICU plurals, locale-aware `Intl` dates,
  durations and numbers, and live re-rendering when the language changes.
  Generated copy — goals, plans, breakdowns, insights/KPI labels, progress and
  reschedule notices, backup validation/summary text, quiet and speech messages
  and voice defaults — now renders in the active locale instead of hardcoded
  English. The initial bundle warning/error budget moved to 1.2 MB / 1.5 MB
  (1.05 MB raw / 257.65 kB transfer, with 57 lazy/shared JS chunks).
- **Water intake and standing reminders are included in backups.** JSON export,
  import and Clear all data now include `waterIntake` (including older browser
  days) and `standingReminders`; Water and Reminder live state refresh after
  restore. Older backups without those fields still import.
- **Previewed, safer backup import.** New validation checks the schema version
  (rejecting newer backups), collection and object shapes, and shows a count
  preview and in-app confirmation before replacing data. A pre-import safety
  backup is saved (desktop `db_backup` with note `pre-import`; browser snapshot
  in `localStorage`), the previous state is restored if writing fails, and
  blocking `alert()` calls are replaced with toasts.
- **Row-level task import review.** The Excel/CSV preview now gives every
  importable row its own include checkbox (ticked by default; unticking excludes
  that row from the import count and database writes, with a select-all header
  checkbox). Priority, Quadrant and Repeat are editable dropdowns in each row,
  pre-selected from the parsed file value, and changes apply to the imported
  task immediately; Repeat can be switched between No repeat, Daily, Weekly and
  Monthly without losing existing repeat days or end date.
- **Truthful voice runtime and bundled model catalog.** The bundled
  `ggml-small-q5_1.bin` model is listed as `local:ggml-small-q5_1.bin` with its
  real metadata, and the UI reports the actual Whisper.cpp CPU runtime and
  installed model instead of synthetic estimates. Planned Vosk and native
  neural-accelerator engines/models are marked unavailable and disabled, stale
  saved choices reset to `auto`, and quantization/accelerator controls are
  read-only facts.
- **Streaming dictation, partial previews and vocabulary biasing.** Captured
  16 kHz frames are batched into 4096-sample chunks and sent to the Rust
  DSP/ring-buffer path; throttled partial previews (every 700 ms) and final
  transcriptions use the native `voice_transcribe` path, with dead event
  branches removed. Custom vocabulary entries become a capped 400-character
  Whisper initial prompt (sanitised and NUL-free in Rust) for weighted language
  biasing.
- **Memory and setup diagnostics in Settings.** Logs & Diagnostics now reports
  Software GC maintenance state (last pass/reason/time, released items and
  bytes, registered tasks/scopes and optional JS heap reading). Water and
  Stand & Walk settings show “Setup offers” state with a new `Resume offers`
  action that undoes “Stop asking”.
- **Sponsor support.** Added GitHub Sponsors links in README and About, a
  `FUNDING.yml`, `APP_SPONSOR_URL`, and localized sponsor buttons and callout.
- **Project documentation and notices.** Added root `THIRD_PARTY_NOTICES.md`,
  product boundaries (`docs/product-boundaries.md`), the pending-work audit
  (`docs/pending-work-checklist.md`), spec 024 for task history/carry-forward,
  and a Markdown link/anchor checker (`npm run check:links`).

### Changed
- **Carry-forward is now an explicit opt-in.** `carryForwardTasks` defaults to
  off, migration `019_carry_forward_opt_in.sql` clears the old on-by-default
  stored value once, and browser localStorage stores are migrated once too. With
  it off, yesterday's unfinished tasks stay only on their own day; turning it on
  in Settings is what carries them onto Today. Matrix, Calendar and the shared
  schedule queue now read the same today rule (using local calendar days) as the
  Today board and dashboard, and Journal uses local day keys for today/navigation.
- **Web analytics loads GA4 directly.** Replaced the Google Tag Manager
  container with `gtag.js` for `G-L6WB5FHKPQ`, keeping Consent Mode v2 defaults
  denied, disabling Google Signals and ad-personalization signals, and removing
  GTM’s optional automatic form-value scanner from the contact form. Privacy,
  security and SEO docs updated.
- **Unused localised-output cache removed.** Migration
  `018_remove_unused_localized_outputs.sql` drops `localized_outputs`; the
  unused `DbService` API/export field and `LocalizedPayloadEnvelope` type are
  gone, while legacy backups carrying `localizedOutputs` are accepted and
  ignored.
- **Stricter quality gates and cleaner codebase.** Typed `DbService` rows and
  backups and removed application-source `any`; ESLint now treats
  `no-explicit-any` and template accessibility rules as errors (test mocks keep
  the `any` exemption). Ran Prettier across the repository, fixed accessibility
  warnings (dialog backdrops, form labels, calendar keyboard controls, palette
  Enter handling, journal preview links), raised unit coverage thresholds to
  74/69/70/76, added a per-page coverage table to `coverage:summary`, and added
  behavior tests for Dashboard, Tasks, Today, Analytics, Time, Reminders, Habits
  and Journal.
- **Release and CI automation.** Tagged releases now prepend an explicit
  “Installers are unsigned” notice to generated notes and publish
  `SHA256SUMS.txt` beside the installers; code-signing and security docs explain
  verification. CI and `verify` run the link checker, and the GitLab mirror is
  opt-in through the `GITLAB_SYNC_ENABLED=true` repository variable.
- **Documentation reconciled with the app.** README now documents the strict
  desktop CSP, update digest/size verification, unsigned-installer caveat,
  bundled Whisper model, Rust 1.88 prerequisite, current spec/test counts and
  download links, and correct licence wording; SETUP no longer claims devtools
  are enabled; spec 006 CI behavior, spec 001 superseded status, `docs/INDEX.md`
  (specs 018–024), memory-footprint figures and stale security-audit labels were
  corrected.

### Fixed
- **Task history keeps the state each day was left in.** Daily upkeep no longer
  auto-closes unfinished tasks from earlier days or clears their quadrants, so
  going back to Yesterday, last week or last month in the Tasks page's date
  sections shows To Do, In Progress and Done cards exactly where the user left
  them. Nothing jumps to a new date.
- **Carry forward unfinished tasks now carries work forward.** With the setting
  on, To Do and In Progress tasks from earlier days appear on today's list (and
  stay until completed) without changing their own date or status; with it off,
  today shows only today's tasks and history is untouched. Toggling the switch
  only saves the choice.
- **Recurring tasks keep repeating.** Completing an occurrence no longer stops
  the series, a future-dated recurring task no longer spawns an instance today,
  a recurring task dated today no longer duplicates itself, weekly repeats
  without selected days follow the start weekday, monthly repeats follow the
  start day of the month, and generated instances copy the template's priority,
  description, quadrant and tags.
- **Accessibility and test reliability fixes.** Modal backdrops and dialog
  controls, calendar focus blocks, command-palette options, journal links,
  form captions and group labels were made keyboard- and screen-reader-friendly;
  one brittle source-text CSS assertion was made formatting-insensitive.

### Removed
- Removed the stale duplicate `README - Copy.md`, the
  `timeline-bar.component.spec.ts.new` placeholder, the three obsolete speech
  specs and the Vitest exclusions that referenced them, the `README - Copy.md`
  entry in the version bump script, and the unused `localized_outputs` table and
  API.

### Security
- Web analytics no longer ships a GTM container capable of scanning form
  fields; direct GA4 loading keeps consent defaults denied and ad/personalisation
  signals off.
- Release artifacts are published with `SHA256SUMS.txt` and an explicit unsigned
  notice until signing certificates/secrets are supplied.
- Offline voice-cache documentation corrected to the implemented XChaCha20
  encryption plus encrypt-then-MAC HMAC-SHA256 authentication (`DWVA2` magic).

## [4.0.0] - 2026-12-20


### Fixed
- **Dictation accuracy and audio capture stability.** The bundle now ships the
  multilingual Whisper Small q5_1 model (`ggml-small-q5_1.bin`) and always
  prefers that exact file over any older model left in the install folder by a
  previous upgrade. Desktop capture automatically prefers the laptop's built-in
  microphone array over communication headsets/virtual devices, enables browser
  automatic gain control for quiet arm's-length speech, and exposes a manual
  Microphone selector on the Voice & language page. Native interim previews no
  longer run Whisper while the microphone is recording, so inference can no
  longer steal CPU from the WebView audio callback and garble the captured
  utterance; each phrase is transcribed once when speech ends or Stop is
  pressed.
- **Dictation overlay stays open.** The floating transcription/translation pill
  now closes itself shortly after a dictation completes instead of waiting for a
  manual Dismiss click.

- **Software-level garbage collection (`SoftwareGcService`).** A cooperative
  memory-lifecycle layer now sits beside Rust ownership and V8's tracing GC
  without calling either collector or freeing live JavaScript objects. It
  registers bounded cache-maintenance tasks, owns idempotent `DisposalScope`s
  for timers, listeners, workers, media streams, audio contexts and Tauri event
  subscriptions, and runs maintenance when the window is hidden, every five
  minutes, or under Chromium heap pressure. Browser voice audio is capped at
  128 clips / 64 MB with the configured TTL instead of growing in an unbounded
  `Map`; diagnostics are exposed through `SoftwareGcService.stats()`.
- **Bounded resource helpers and tests.** Added `BoundedCache` (LRU, weight and
  TTL limits), `DisposalScope`, and unit coverage for eviction, expiry,
  idempotent/LIFO teardown, task isolation and heap-pressure triggers.
- **Offline dictation accuracy, far-microphone pickup and latency.** The bundled
  speech model is now multilingual Whisper Base (`ggml-base-q5_1.bin`), for
  markedly better recognition of natural laptop-microphone speech and accents.
  Microphone capture requests a 16 kHz audio graph so Chromium performs the
  anti-aliased resample, keeps raw frames for recognition instead of the
  gated/AGC-processed display audio, lowers the voice-activity threshold so
  quiet speech away from the laptop lid is detected, and normalises quiet
  utterances to full scale before sending them to Whisper. Silence, steady
  noise/hum and non-speech captions such as "[Music]" are rejected or stripped
  so an idle microphone never transcribes phantom text. Final dictation aborts
  any in-flight streaming preview, model loading happens in the background when
  the microphone starts, and the whisper encoder window is sized to the trimmed
  clip, cutting result latency to a fraction of a second.
- **Voice page text encoding.** Double-encoded punctuation in the Voice page,
  shared stylesheets and a few supporting files was repaired so quotes, dashes
  and middle dots render correctly instead of `â€œ`/`Â·`.


- **Multi-language & internationalization support (en-US, de-DE, fr-FR).**
  Pre-bundled ICU JSON locale catalogues power a reactive Angular `I18nService`
  (signals, zero online translation APIs), key-based templates, `Intl`-based
  date/time/number/percentage/calendar-week formatting, runtime language
  switching from Settings and an OS-locale-aware startup with manual override.
  The local macro-AI pipeline translates goals, milestones, daily Pomodoro
  breakdowns, progress roll-ups, adaptive rescheduling notices and productivity
  tips offline through a standardised DeepWork glossary while preserving IDs,
  ISO-8601 timestamps and schema keys; mixed-language notes/dictation normalise
  into the active locale with confidence reporting. A language dropdown prompt
  routes missing-language requests to the Contact Us form with a two-day
  guarantee. Migration `017_add_localization.sql` stores `settings.locale` and
  localised AI payloads, the Rust `locale.rs` module localises window/tray/native
  strings and broadcasts `deepwork:locale`, and the NSIS installer ships
  English/German/French language files matched to the OS language.
- **Offline voice recognition & multi-language dictation.** A fully local voice
  stack now spans Angular and Tauri with zero cloud dependency: real-time
  microphone capture (`getUserMedia` → local 16 kHz PCM), `VoiceDspProcessor` /
  Rust DSP (adaptive noise suppression, echo gating, automatic gain control,
  hysteresis voice-activity detection), a fixed in-memory ring buffer, an
  INT8/FP16/FP32 local engine/model resolver with CoreML/NNAPI/Vulkan/CPU
  latency budgets under 150 ms, and a Tauri bridge (`voice_status`,
  `voice_start`, `voice_stop`, `voice_audio_chunk`, `voice_transcribe`,
  `voice_cache_audio`, `voice_cache_read_audio`, `voice_cache_clear`,
  `voice_cache_stats`). The desktop runtime executes whisper.cpp **inside the app process** through
  `whisper-rs` against the bundled `ggml-small-q5_1.bin` GGML model (Tauri
  resource `voice/models/ggml-small-q5_1.bin`), so dictation works offline out of
  the box with no sidecar executable and no model download; an optional model
  placed in the app-data `voice/models` folder overrides the bundled one.
  Recording keeps raw microphone frames for the engine (the noise gate and AGC
  are display-only), trims silence, rejects steady background noise and tones,
  suppresses non-speech captions, sizes the whisper encoder window to the clip
  and lets a final transcription abort any streaming preview so results arrive
  promptly. Mis-encoded punctuation in the Voice page and shared stylesheets was
  repaired so quotes, dashes and middle dots render correctly.
  Temporary audio cache files are encrypted with XChaCha20 plus a SHA-256 keyed
  tag and pruned by TTL.
- **Voice & language studio (`/voice`) and global overlay.** The page covers
  runtime status and local folder setup, a dictation pad, an offline pipeline
  tester, a nine-language embedded dictionary translator (English, Hindi,
  Spanish, French, German, Portuguese, Japanese, Chinese, Arabic) with script
  detection and RTL/CJK handling, SQLite dictionary cache plus a `DWF1` binary
  cache codec, custom DeepWork vocabulary with weights and mis-recognition
  variants, engine/quantization/accelerator/DSP controls, latency budget,
  privacy guarantees, encrypted-cache controls, transcript history, haptics,
  accessibility settings and a command cheat sheet. A universal floating
  waveform overlay (`app-voice-overlay`) shows Listening / Processing /
  Completed / Error states, interim and translated previews, latency and an
  “On-device only” badge; `Ctrl/Cmd+Shift+V` toggles hands-free dictation from
  any page and `Esc` dismisses it.
- **Voice commands and hands-free work creation.** Spoken punctuation and
  formatting commands in all nine languages (“comma”, “question mark”, “new
  paragraph”, “delete that”, “capitalize next”…), plus multilingual triggers
  for tasks, goals, focus sessions, language switching and translation.
  “new task finish the report by tomorrow high priority #work” creates a real
  task with priority, quadrant, deadline, tags and title cleanup; “new goal …”
  creates a structured goal.
- **Local persistence and backup.** Migration `016_add_voice_tables.sql` adds
  `voice_vocabulary` and `voice_dictionary_cache`; `voice_state` stores
  sanitised preferences, vocabulary and text-only history in backup/restore and
  is cleared by Clear all data. Audio payloads and the cache key are never
  exported. A macOS microphone usage description ships in `src-tauri/Info.plist`.
- **Desktop field dictation.** The microphones in task titles/descriptions,
  quick-add, journal and calendar now also appear in the packaged desktop app
  and run through the local offline engine, with a clear setup message when no
  local model pack is installed.
- **Tests and docs.** Spec `022-offline-voice-dictation` documents the full
  blueprint; unit tests cover every new utility/service and the Rust voice
  module, and `tests/e2e/voice.spec.ts` drives the studio end to end. Removed a
  handful of dead CSS rules surfaced by the stylesheet audit.



---

## [3.6.0] — 2026-11-26

### Changed

- **Folding all four quadrants now gives the board an overview instead of four
  stretched boxes.** With nothing open, four `auto` rows were left in a
  full-height grid, so the grid stretched them into four tall empty bands. The
  all-folded state is its own view now: a summary tile for each quadrant with its
  count, description and next two tasks, one click to reopen any quadrant, and an
  “Open all” action that brings the whole board back. Focus moves into the
  quadrant you reopen, and the tiles stack into a single column on a phone.
  Folding one to three quadrants still produces the compact strips at the bottom
  of the board.

### Fixed

- **Task tooltips appear only over the task title.** A title no longer stretches
  across its card or row, so hovering the empty space, padding or action buttons
  beside a short title no longer opens it. The title text itself still shows the
  full tooltip on the Tasks and Today boards, the Eisenhower Matrix, Calendar,
  the Dashboard's current focus and Analytics' recent sessions.
- **The collapsed navigation no longer scrolls sideways.** The rail is wider —
  88px instead of 68px — so the group labels (Overview, Plan, Review, Rituals,
  App) fit without truncation, and the nav list's horizontal scrollbar is gone.

---

## [3.5.0] – 2026-11-20

### Fixed

- **The Eisenhower Matrix board stays on screen when quadrants are reopened.**
  The board now takes the height the page header leaves instead of assuming a
  fixed 80px header, so expanding quadrants one at a time no longer pushes the
  third quadrant or the folded strips below the clipped page with no scrollbar
  to reach them.
- Collapsed quadrants stay compact one-line strips rather than stretching into
  tall bands when the whole board is folded.

---

## [3.4.0] – 2026-11-14

### Added

- **Every page now opens with the Dashboard's header language.** Today, Tasks,
  Analytics, Calendar, the Eisenhower Matrix, Time by Task, Reminders, Habits,
  Journal, Settings and About share one header: an eyebrow naming the page's
  job, the large gradient title, a live line of context and room for the page's
  own actions (`shared/components/page-header`).

- **Quick jump on every page.** Ctrl/Cmd+K, or the sidebar's new “Jump to
  anything” row, opens one searchable list of destinations, actions (add a task,
  start or pause focus, enter focus mode, open the quiet panel) and today's open
  tasks. It is deferred on idle, keyboard-driven and works alongside the
  Dashboard's richer palette (`shared/components/command-palette`).

- **Fewer clicks on each surface.** Tasks and Today gained a one-press “Focus
  next”; Calendar and Matrix gained “Focus first”; Habits gained “Check in all”
  plus All / Still to do / At risk filters; Reminders gained one-tap times (15
  minutes, 30 minutes, an hour, tonight, tomorrow morning); Settings gained a
  live settings search and group jump chips; Time by Task gained a share-of-focus
  allocation bar; Journal gained “Write today”; About gained a version/update
  pill and an inline update check.

- **A grouped sidebar.** The eleven destinations are now divided into Overview,
  Plan, Review, Rituals and App, so the navigation is scanned by section instead
  of read top to bottom.

### Changed

- Today shows its task counts as filter chips (All / Open / Done) and offers a
  filter-aware empty state.
- The shared page actions, metric tiles and in-page chips moved into the global
  design tokens in `styles.css`, so both themes and the large-screen type ladder
  apply without a second copy of each rule.

### Fixed

- The Tasks page's mobile search field no longer takes its 320px desktop flex
  basis as a height, which had pushed the board below the fold on a phone.
- Phone headers wrap their actions as whole buttons rather than breaking labels
  such as “Focus next” across two lines.

---

## [3.3.0] – 2026-11-13

### Added

- **The Dashboard is rebuilt around the timer as a focus workspace.** A proper
  page header, a calmer glass surface, a live activity rail, a session-cycle
  card, a three-card insight row, a full-width day timeline and a wellbeing row
  replace the old stack of panels. The clock remains the centre of the page and
  every existing control still does what it did (`dashboard.component.ts`).

- **A command palette on Ctrl+K (⌘K on macOS).** It searches the session
  actions, the pages and the task form, with arrow-key navigation, Enter to run
  and Escape to close. It is a real ARIA combobox/listbox pair and returns focus
  to whatever opened it (`dashboard.component.ts`).

- **A keyboard shortcut panel on `?`.** Space starts or pauses, `S` skips, `R`
  resets the cycle, `F` opens fullscreen, `N` focuses the next task, `E` edits
  the linked task and `M` opens the mini widget. The panel itself is reached
  from the header and closes on Escape.

- **Live activity rail and onboarding empty states.** Today's sessions are shown
  newest-first with their task, type, duration and an explicit "Interrupted"
  label. A day with no sessions, or no task linked to the clock, now offers the
  next useful action instead of a blank panel.

### Accessibility

- Every status is carried by a word, a glyph or a shape as well as a colour, so
  the session mode, the quadrant badge and an interrupted session remain
  readable with any colour-vision deficiency.
- The timer exposes an accessible `role="timer"` name; the status line is a
  polite live region that changes on state, not on every tick.
- OS preferences are honoured: `prefers-reduced-motion`, `prefers-contrast` and
  `forced-colors` each have a dashboard treatment.
- Icon-only controls have names, all interactive targets are at least 44px on a
  phone, and a skip link now takes keyboard users straight to page content.
- Space no longer starts the timer while a button, link or switch has focus —
  the control owns its own keys.

---

## [3.2.0] – 2026-11-14

### Changed

- Version **3.2.0** in every file that spells it out, moved by
  `npm run version:bump -- 3.2.0`.
- The dashboard's stale pre-redesign classes (old page-header, unused quadrant
  modifiers) are gone; the new markup only defines selectors it uses.
- **Dead and test-only CSS is now a CI gate.** `npm run css:audit`
  (`scripts/audit-css.mjs`) reads the global and every inline component
  stylesheet, exempts the families that are genuinely built at runtime, and
  fails when a selector renders nothing in the application — including a class
  that only a Playwright test uses. The old `.dead-css-report.md` (generated from
  another checkout and counting Playwright's own report assets) is removed.
- **Production build budgets now have headroom:** the initial bundle warns at
  700 kB instead of 620 kB, and a component stylesheet warns at 26 kB and errors
  at 30 kB. The current build (642 kB initial, 23.9 kB dashboard styles) is
  warning-free, and a normal feature no longer trips a threshold that was set
  below the app it already ships.

### Compatibility

- **No database migration is added or changed in this release.** The schema,
  the migration list and every existing row are untouched, so an in-place
  upgrade keeps tasks, sessions, settings, habits, journal entries and reminders
  exactly as they were. The installer keeps the same application identifier and
  the same per-user data directory.


---

## [3.1.0] – 2026-11-16

### Added

- **Right-click a card on the Tasks and Today boards for the same menu the
  Matrix offers.** A board card now carries Edit task, Start focus (when the
  day's quadrant allows it), Add to Today / Remove from Today, Move to quadrant
  and Status in one panel, so a task's status or quadrant can be changed without
  dragging it or opening the editor (`task-board.component.ts`,
  `tasks.component.ts`, `today.component.ts`).

- **The menu is offered for today's and future work only.** The Tasks page's
  date sections now say whether they lie in the past, and a past section leaves
  the menu off — its cards keep the browser's own menu and cannot be re-sorted
  from a day that has already gone. Today, Tomorrow and every later section get
  the full menu (`task-date-groups.view.ts`).


- **Start a task's focus session from wherever it is listed.** Today, the Tasks
  board, the Matrix and the Calendar now carry the same start-focus control
  beside a card's Edit button — on a board card, a matrix card and its
  right-click menu, a calendar queue card, a timeline block and the slot panel.
  Pressing it selects the task in the Dashboard's picker under the clock, starts
  a fresh focus block on it and hands over to the Dashboard
  (`focus-launcher.service.ts`, `task-board.component.ts`, `today.component.ts`,
  `tasks.component.ts`, `matrix.component.ts`, `calendar.component.ts`).

- **The control follows the Eisenhower order.** It is offered only for open work
  in the day's active quadrant — Do First, then Schedule, Delegate and Eliminate
  — so finishing the last Do First task moves the button to Schedule everywhere
  at once. Unassigned work gets no control. `TaskService.focusQuadrant()` is the
  one rule every surface reads (`task.service.ts`).

- **Voice typing in the browser build.** The task form's title and description,
  the quick-add dialog, the Calendar's new-task field and the journal now carry a
  microphone in the web app. Speaking inserts text at the caret in the field the
  microphone belongs to, rather than in a separate transcript box. The desktop
  app never shows a microphone: the feature is gated on the browser environment,
  so the packaged Tauri build is exactly as typed as it was before
  (`speech.service.ts`, `mic-button.component.ts`, `dictation.util.ts`).

- **Permission and error handling that says what to do next.** The first press
  asks the browser for microphone access. A refusal is reported as an app toast
  with a **Try again** action, explains that the browser will not prompt a second
  time by itself, and names the site-settings route back; the microphone stays
  visible in a blocked state. Missing microphones, a busy device, silence, an
  unreachable speech service, unsupported languages and browsers without the Web
  Speech API each get their own message. A declined or failed session never
  leaves the microphone running (`speech.service.ts`).

### Changed

- **Today's existing focus button now starts the session too.** It used to only
  link the task and open the Dashboard; it now goes through the same launcher as
  the new controls, so the same confirmation and fresh-session rules apply
  (`today.component.ts`).

- **Starting a task while a session is already running asks first.** Confirming
  records the running block as interrupted and begins a new focus block on the
  chosen task; cancelling leaves the clock, the task selection and the page
  untouched. A paused session is left behind rather than resumed under the new
  task (`timer.service.ts`).

- **The Dashboard's task picker keeps a task started from elsewhere visible**,
  even when that task is not on today's list, and its Current Focus card names
  whatever is linked rather than only today's subset
  (`dashboard.component.ts`).

- **The version is 3.1.0**, in every file that spells it out, moved in one pass by
  `npm run version:bump -- 3.1.0`.

## [3.0.3] – 2026-10-30

### Added

- **The contact form now delivers its message.** Pressing **Send message** used
  to clear the fields and show the confirmation without anything leaving the
  page. The form posts to Web3Forms, which relays the name, email address,
  mobile number (when given) and message to the owner's own inbox, with the
  sender's address set as the reply-to so answering works the normal way. A
  failed delivery is a sentence beside the button with the message still in the
  fields, and the button says **Sending…** while the request is in flight
  (`contact.service.ts`, `contact.component.ts`).

- **The form is protected by hCaptcha.** A submission without a solved challenge
  is refused before it leaves the page, with a line beside the button saying so,
  and the widget is reset after every attempt so a single-use token is never
  reused. The token travels to Web3Forms as `h-captcha-response`, which is the
  field its server verifies when hCaptcha is enabled for the form. The widget
  follows the app's light or dark theme and reports a script that cannot load
  (an ad blocker is the usual reason) instead of leaving the form quietly
  unsendable (`hcaptcha.service.ts`).

- **The form's configuration lives in one place.** The Web3Forms access key,
  endpoint, hCaptcha site key and subject are in `environment.ts`, not inlined
  at the call site, with a note on what the key can and cannot do. It is the
  public form identifier Web3Forms expects in the browser; restricting it to
  this site's domain in the Web3Forms dashboard is the step that stops a copy
  being used elsewhere (`src/environments/environment.ts`).

### Changed

- **The version check reads three more places.** `src/index.html`'s JSON-LD, the
  version line in `public/llms.txt` and the site brief's artefact version all
  spell the release out, and until now none of them was compared. The bump
  script updates all three with the rest, so a release cannot ship a stale
  number in the markup a crawler reads (`scripts/bump-version.mjs`).

- **The privacy policy says who carries the contact form's message.** The
  "If you contact the developer" section now names Web3Forms as the email relay
  and repeats the promise that applies to an ordinary email: the details are
  used to read and answer the message and for nothing else
  (`legal.constants.ts`).

- **The version is 3.0.3**, in every file that spells it out, moved in one pass by
  `npm run version:bump -- 3.0.3`.


## [3.0.2] – 2026-11-07

### Added

- **A quiet, persistent offer for the two body reminders while they are off.**
  The water and stand-and-walk features are now opt-in, so DeepWork raises the
  same question in the app and on the desktop every two hours inside the
  reminder's own working window: a short line about what it helps with, a
  motivational quote, and two answers — **Set up** and **Stop asking**. The
  notification is sticky and the card has no timeout, so the question waits for
  an answer instead of sliding away while the user is heads-down. **Set up**
  writes the same `waterReminders` / `movementReminders` value the Dashboard and
  Settings own, starts the reminder's scheduler, and then replaces the question
  with the configuration it applied — the working window, the cadence and, for
  water, 50 ml per glass — plus the one-click way to turn it off from the
  Dashboard. **Stop asking** ends the offers for that feature in one click and is
  remembered across launches. Both offers are staggered by an hour on a fresh
  install, only one is raised per pass, and neither speaks while the app is
  paused or the first-run setup is open (`body-reminder-prompt.service.ts`,
  `body-reminder-prompt.constants.ts`).

- **The first-run setup now asks about the body reminders as well.** The one-time
  dialog that already offers startup, always-on-top, tray behaviour and the
  taskbar pin now carries two more switches — **Water reminders** and **Stand &
  walk reminders** — with a one-line reason for each. They are the same two
  booleans the Dashboard's desk-health card and Settings already own, written
  through `SettingsService`, so an "off" chosen here is off on the Dashboard, in
  Settings and in the notification centre: no card, no tone and no system
  notification. The Dashboard cards are unchanged and remain the everyday quick
  toggle. The panel is loaded as its own chunk, so the first paint still fits its
  existing budget. The dialog itself stays inside the window now: its middle
  scrolls and **Not now** / **Done** sit in a fixed footer, so both answers stay
  visible even at the app's 600px minimum height
  (`reminder-prefs-panel.component.ts`, `welcome-prefs-dialog.component.ts`).

### Changed

- **The water and stand-and-walk reminders now start off.** DeepWork is a focus
  app: a bell every forty-five or sixty minutes is exactly the noise the app
  exists to keep out, so both features are opt-in rather than on by default.
  Nothing is taken away — both switches are still on the Dashboard, in Settings
  and in the first-run setup, and the new offer above makes them discoverable
  without imposing them. Existing installs keep the value already stored for
  them; nothing is switched on or off behind the user's back
  (`settings.model.ts`, `reminder-prefs-panel.component.ts`).

- **A water drink now defaults to 50 ml instead of 30 ml.** The amount picker is
  unchanged; only the value a fresh install (or an unset/repairable one) starts
  on has moved, and existing stores keep the amount they were saved with
  (`water.constants.ts`).

### Fixed

- **A new day starts with a new cycle, not yesterday's.** The timer kept a UTC
  date rather than the local one, so a launch early in the morning could decide
  the previous local day was still "today" and restore its session count, its
  break type and its linked task. The day key is local everywhere now, and a new
  day resets the count to zero, the type to work, the clock to the full focus
  duration and the task to none. A session that was still running is recorded as
  interrupted before the reset, so the time is not lost. The timer also watches
  the calendar while it runs: an app left open past midnight starts the new day
  the same way a launch does, so the first session of the day can never complete
  yesterday's cycle or celebrate it (`timer.service.ts`).

- **Yesterday's water and stand-and-walk reminders no longer arrive on the
  doorstep.** The "time at the desk" fold pushed the last reminder forward by the
  time the app was closed, but if the absence swallowed the whole interval the
  next moment was already in the past — open the app in the morning and it asked
  immediately. The first pass inside today's working hours now starts today's
  cadence from that moment, and a fold that would land in the past restarts the
  interval from the launch instead. No reminder is delivered the instant the
  window appears (`water-reminder.service.ts`,
  `movement-reminder.service.ts`).

- **"Today" means the local day in every daily counter.** `getTodaySessions` now
  starts at local midnight instead of slicing a UTC date, so an evening session
  stays with the day the user lived it; the Dashboard's completed-task count,
  the focused-task stamp, an overdue deadline and the daily session list all
  follow the same local day, and a Dashboard left open across midnight clears
  the day's focused task and reloads its counters instead of showing
  yesterday's numbers (`db.service.ts`, `dashboard.component.ts`,
  `focus-task.util.ts`, `task-board.component.ts`).

- **The contact surfaces no longer publish a personal mobile number, and About
  stays lit beside them.** The WhatsApp channel was the only place the number
  appeared, so it is gone from the contact list, the About page and the privacy
  policy; what remains is email, the portfolio, LinkedIn, GitHub and Medium. The
  sidebar also keeps **About** highlighted on Contact, Privacy and Terms: those
  pages are opened from About, and the navigation no longer goes dark the moment
  one of them is visited (`about.constants.ts`, `legal.constants.ts`,
  `sidebar.component.ts`).

- **The version is 3.0.2**, in every file that spells it out, moved in one pass by
  `npm run version:bump -- 3.0.2`.


## [3.0.1] – 2026-10-27

### Added

- **A stand-and-walk reminder for the body that does the work.** A desk job is a
  seated job: the damage is not one long sitting but the hours that pass without
  a reason to leave the chair. **Settings → Stand & Walk** is the new card for it
  — an on/off switch with **Test**, working hours, and a cadence of every 20, 30,
  45, 60, 90 or 120 minutes — and it carries the reason the feature exists in one
  plain line, chosen by the day so the card does not repeat itself. The reminder
  asks from both surfaces: a card in the app and a system notification, with the
  same quote and the same two answers. **I'm up** closes the question and starts
  a full interval; **Snooze 10 min** closes it and brings it back in ten. There
  is no timeout and no close cross, and the bell repeats on the user's own
  **Repeat Reminder Every** interval — re-posting the notification under its own
  `deepwork-move` tag so the repeats raise one notification rather than stack a
  copy per ring — until one of the answers is pressed. The answer is deliberately
  the first step rather than "did you walk?": the card asks the user to get up, so
  it cannot also ask them to confirm they already have. The reminder respects the
  working day and the tray's pause, waits a full interval after it is switched on
  or after the app was closed (time with DeepWork closed is not time at the desk),
  and never arrives overdue on the doorstep. While the window is the mini widget
  it asks on the notification where the buttons can be pressed; where they cannot,
  the card comes forward, because a movement break cannot be counted for the user
  the way a glass of water can (`movement-reminder.service.ts`,
  `movement-nudge.component.ts`, `movement.constants.ts`, `movement.util.ts`).

- **The dashboard's desk health card: one click turns either health reminder off.**
  It used to take a walk to Settings to stop an interrupting reminder. **Desk
  health** now sits on the Dashboard, above the water card, with two switches —
  **Water** and **Stand & Walk** — each showing the reminder's own live status
  ("Next reminder at 11:00", "Waiting for your answer", "Off"), and one link to
  the Settings page for the details. The switches write through the same
  `SettingsService` fields and re-tick the same schedulers, so the dashboard and
  Settings cannot disagree. The card also carries a why-line about sitting still,
  so the feature explains itself where the user meets it
  (`desk-health-card.component.ts`).

- **The movement voice and its own quote deck.** `MOVEMENT_QUOTES` holds sixty
  lines written for this reminder — about backs, shoulders, eyes, circulation and
  the next hour — and `NotificationService` walks them one per ring through the
  existing `move` quote kind. None is copied from a quote site, and every line is
  about leaving the chair rather than productivity in the abstract. The dashboard
  and Settings why-lines come from a separate short deck, so displaying one there
  does not consume the line the next notification was meant to carry
  (`notification-quotes.constants.ts`, `movement.constants.ts`).

### Changed

- **The stand-and-walk feature is lazy-loaded so the initial bundle stays inside
  its existing budget.** Its scheduler is imported after the critical start-up
  services, and its card is deferred on idle like the app's other on-demand
  panels. The initial bundle moved from 627.78 kB back to 616.10 kB, under the
  unchanged 620 kB budget; the feature's chunks arrive before its first reminder
  is due (`app.config.ts`, `app.html`).

- **Every notification now arrives with a line that belongs to it.** The
  motivational quote is no longer optional or absent from half the app: a water
  reminder gets a water line, a finished task gets a line about the list, a
  session and a break draw from their own decks, and the pause, resume, mute,
  unmute, captured-task, export, desktop-setup and update messages each have a
  deck too. The decks are also much deeper — the session, task, water and
  standing-reminder lists now hold sixty lines each, and the smaller ones twenty
  to forty — so a day of notifications no longer cycles through the same few
  sentences. A shared rotation remembers its place per deck across launches, so
  the first message of a new session is not always the first line
  (`notification-quotes.constants.ts`, `quote-rotation.ts`,
  `NotificationService.nextQuote`).

- **The visitor report has a GoatCounter site of its own.** The web app now
  counts on `app-deepwork.goatcounter.com` instead of sharing the author's site
  with rajatmalik.dev, so pageviews are filed under the route itself (`/tasks`,
  not `/deepwork/tasks`) and there is no "DeepWork only / whole site" switch to
  explain. `Settings → Visitor Counter → Details` follows the reference
  dashboard's shape: a **Private dashboard** heading, four figures across the
  top, then the breakdowns as cards with a footnote each, and the way to the raw
  dashboard at the foot. The settings row keeps its one number and its **Details**
  button; the figure and every list are mapped into that existing card and
  popup. The installed desktop app is still never counted.

- **The completion alert says what happened, and each of its four answers says
  exactly what it will do.** A focus session that runs out now posts the system
  notification as **Task is over.** — the same news for the short-break and the
  long-break end of a cycle, because the work is what finished. The four buttons
  are **Pause**, **Skip current**, **Start** and **Silent**, in that order, on
  the Windows toast and on the card:
  **Pause** stops whatever is running when it is pressed; **Skip current** moves
  past the session at the head of the queue and leaves the next one waiting;
  **Start** begins that waiting session, or continues a paused one from its
  remaining time rather than restarting the block; and **Silent** closes the
  alert without touching the clock. The old **Next** did both halves in one press
  (skip *and* start), which made it impossible to skip without also carrying on,
  and **Hold up** read like a second kind of pause. The ids changed with the
  meanings (`next`/`resume`/`hold` → `skip`/`start`/`silent`), so a stale toast
  cannot report an answer the clock no longer has. `TimerService.skipAndStart`
  had no callers left and is gone (`NotificationService`, `TimerService`).

### Fixed

- **A pause now silences the completion alert, including one already ringing.**
  Pause stopped the timer and the app's reminders, but the alert a finished
  session raises never asked `AttentionService` whether the app was quiet: a
  session started after Pause was set — or one that had already finished and was
  ringing when Pause was pressed — still played the tone, drew the card and
  re-posted the notification on every repeat for as long as the pause lasted. A
  pause now takes a ringing alert down with it, and the alert, its tone and its
  repeat ticks all check the pause before speaking. The card a finished task
  raises is held back for the same reason: a pause means no cards
  (`notification.service.ts`, `quiet.service.ts`).

- **The toast's close cross sits in the top-right corner of the card.** It was a
  flex item vertically centred in the message row, which read as part of the
  text; it is now pinned to the corner, with the card's right padding keeping the
  message clear of it (`toast.component.ts`).

- **Skip current now starts the next session.** **Skip current** on the
  completion alert — and every skip button on the Dashboard and the mini widget —
  moves past the session at the head of the queue and begins the one after it
  instead of leaving it waiting for a second press (`TimerService.skip`).

- **A Mac keeps its close, minimise and zoom buttons.** Two things were taking
  the window's frame away on macOS. The window was created with
  `transparent: true` and `shadow: false` — settings that exist for the Windows
  widget's rounded corners — and the 0×0 resize that a minimise produces was
  being read as "turn into the mini widget" on every platform, not only on
  Windows, where the taskbar is what sends it. A frameless 136×76 widget has no
  traffic lights and no way back except the expand arrow, which is exactly what
  "the controls are not available" looks like. macOS now gets its own resolved
  window configuration (`tauri.macos.conf.json`): opaque, shadowed, decorated,
  with `titleBarStyle: Visible` and `hiddenTitle: false`. The decoration is also
  re-asserted once at startup, because the desktop layer can drop a change made
  while the window is still being created. The minimise→widget transform is now
  Windows-only; the app's own widget control is still there for anyone who wants
  the small window on a Mac (`tauri.macos.conf.json`, `src-tauri/src/lib.rs`,
  `UiService`).

- **A DMG built by CI opens without Gatekeeper's "Apple could not verify…"
  dialog.** The downloaded build was not damaged and contained nothing
  suspicious: it was **unsigned and unnotarized**, and a file that came through
  a browser carries the quarantine flag that a locally built app never has. That
  is why building on the same Mac worked and a CI artefact did not. The macOS
  installer job now imports a Developer ID certificate from `APPLE_CERTIFICATE`
  into a temporary keychain before `tauri build`, lets Tauri sign and notarize
  (with `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`), and then verifies the
  result with `codesign --verify --deep --strict`, `xcrun stapler validate` and
  `spctl --assess --type execute`. Everything is gated on `APPLE_CERTIFICATE`:
  with no secret the variables are removed and the job still produces the same
  unsigned DMG as before, so a fork or a machine without an Apple account does
  not break. `docs/code-signing.md` now describes the wired pipeline, the
  secrets it needs, and the `xattr`/Privacy & Security route for builds that
  predate it (`.github/workflows/ci.yml`, `docs/code-signing.md`).

### Database

- **Migration 14 adds the four stand-and-walk settings, and nothing else.** It is
  additive on purpose: `movement_reminders`, `movement_start`, `movement_end` and
  `movement_interval_minutes` are added with defaults (on, 09:00, 18:00 and 45
  minutes), so an existing database keeps every task, session, drink and setting
  it had. No row is deleted, no column is dropped, and the browser store gets the
  same values by merging `DEFAULT_SETTINGS` into whatever it already holds. A
  stored time that cannot be read and a cadence that is not on the menu are
  repaired on read, the same way the water reminder's are
  (`014_add_movement_reminder.sql`, `db.service.ts`).

- **The version is 3.0.1**, in every file that spells it out, moved in one pass by
  `npm run version:bump -- 3.0.1`.



## [3.0.0] – 2026-10-26

> **Progress.** This entry was written as the work landed, not after it: each
> section below describes something that is finished and running in this
> release, and the code it names is where it lives. Nothing here is a plan.

### Added


- **Standing reminders: the ones that do not give up.** A new **Reminders**
  page (and card, and desktop notification) for the things a normal reminder is
  worst at — a presentation, a class, a dose, a train — where the user is
  standing in front of a room and cannot answer. A reminder is a **stored
  record**, not a timer: close the laptop, reopen it after lunch, and the 09:00
  reminder is still standing, with the copy that says *"It was due at 09:00. We
  kept it for you."* It **escalates** rather than repeating on a stopwatch —
  three, five, ten, fifteen, twenty, then every thirty minutes for
  **Insistent**, longer for **Steady** and **Gentle** — measured from the last
  actual ring, so a snooze cannot shorten the gap.
  One reminder asks at a time and the card says how many are behind it; a
  crossed notification comes back after three minutes, because crossing is not
  answering; and a pause holds the asking without erasing the reminder. There is
  no close cross on the card and no timeout anywhere: the only exits are
  **Done**, **Snooze 10 min** and **Stop reminding**, the same three answers the
  sticky desktop notification carries. It never brings the window forward — the
  moments it exists for are exactly the ones where stealing focus would be the
  opposite of help. The page is at `/reminders`, after Time by Task
  (`reminders.component.ts`, `reminder.service.ts`, `reminder.util.ts`,
  `reminder-card.component.ts`, `specs/017-standing-reminders`).

- **A website prompt that speaks the same language as the app.** The product
  site has to explain two ideas the app now has — *the work your focus goes to*
  (Time by Task) and *the reminder that does not give up* (Standing Reminders) —
  without turning either into a feature grid. [`docs/website-prompt.md`](docs/website-prompt.md)
  is a complete, copy-paste brief for building that site: the sections, the
  exact copy, the demo data, the visual direction, the interactions, and the
  things the page must not claim.

- **Time by Task: the work your focus actually goes to.** A new **Time by Task**
  page groups every focus session by the work it paid for, so a daily routine
  that arrives as a new task row each day — *Code review* on Monday, *Code
  review* on Tuesday — adds up under one row instead of scattering across the
  task list.
  Each row carries the figure the user actually asks for, **till today**: total
  time, sessions and active days, first and last session, and its rhythm —
  repeats daily/weekly/monthly, multi-day, or one-off. A **Today / This week /
  This month / This year / All time / Custom** switch moves the window, with
  Custom taking two dates so a single unusual day or any arbitrary span can be
  read. The row's chart divides that window into days, weeks, months or years,
  and opening the row raises a detail sheet with the breakdown table, the
  averages and the individual sessions behind the total. Repeating work is
  detected from the gaps between days worked (a configured recurrence wins when
  there is one), so a routine kept on one task still reads as repeating.

  **The list is virtualised.** A user with hundreds of tasks no longer builds
  hundreds of cards: only the fixed-height rows inside the scroll viewport (plus
  a small overscan) exist in the DOM, and the detail sheet is what lets the rows
  stay fixed-height. A bar is one **solid colour that means what the work is** —
  violet repeats, amber is one-off, blue is multi-day, slate is untasked — and
  the current day/week/month/year is marked with a ring rather than a second
  fill colour. The legend above the list names every colour and the ring, so a
  bar never asks the user to guess what two shades mean.

  A **What this says** card turns the numbers into a reading: which work took
  most of the period, how much of it repeats, how consistently the steadiest
  task shows up, and whether the average block is long enough to think about
  splitting. Time the timer recorded without a task is shown as **Untasked
  focus** rather than hidden, and says how to attribute it next time. With no
  sessions the page explains what will appear and links to the Dashboard.

  Sessions now keep the task's title as a **snapshot**
  (`013_add_session_task_title.sql`): `sessions.task_id` is cleared when a task
  is deleted, and the page must still know which work the hours were for. The
  migration backfills the sessions already in the database from the task they
  point at; no duration or date is changed. The page lives at `/time`, in the
  sidebar after Analytics as **Time by Task**, as `Ctrl+7` (`time.component.ts`,
  `time-report.util.ts`, `time-report.model.ts`, `specs/016-time-by-task`).

- **The first launch asks one question, and then stops asking it.** A full
  dialog — not a card in the corner — offers to start DeepWork with the computer,
  and it leads with what that is worth rather than with the setting: *your focus
  timer is ready the moment you sign in, no app to find, nothing to forget*. The
  question is only asked when the answer is not already yes: an install whose
  startup entry already exists retires the dialog without showing it, and the
  browser build retires it too, because a login item is not a thing a tab has.
  It also waits for the older desktop-preferences dialog to be dealt with, so a
  first run is one question at a time instead of two modals stacked on each
  other (`launch-prompt-dialog.component.ts`, `launch-prompt.service.ts`).

  **Not now** is an answer, not a refusal: it retires the dialog and starts the
  quieter version of the same question — four or five reminders spread across
  the working day, each of them in the app **and** as a desktop notification.
  The day's times are made from the date itself (`nudge-schedule.util.ts`), so a
  reload cannot re-roll them, and they stay between 09:30 and 20:30, at least 75
  minutes apart. A reminder that came round more than two and a half hours ago
  is counted as passed instead of delivered in a burst on the way in, and the
  first one after **Not now** waits an hour and a quarter rather than arriving in
  the same minute as the dismissal. Turning the setting on — here, in Settings,
  from the preferences dialog or from the tray — ends the reminders for good, and
  each one carries a **Stop asking** button so "not now" never has to mean "not
  ever". The two switches live in Settings → Reminders
  (`migrations/011_launch_prompt_and_nudges.sql`).

- **A taskbar reminder that tells the truth about pinning.** Windows 11 keeps
  programmatic pinning for apps it has packaged itself: the taskbar API can exist
  (the desktop-app marker interface is there) and still answer
  `IsPinningAllowed = false`. The reminder now asks the shell first. Where the
  request would be accepted, **Yes** (or **Pin now**) raises Windows' own
  confirmation. Where it would not — the usual unpackaged case — the same button
  becomes **Yes, show me** and opens the installed-app list, where right-clicking
  DeepWork offers **Pin to taskbar**. The Settings row does the same. What makes
  the reminder honest at all is that the app can read the folder Windows keeps
  pinned shortcuts in
  (`%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar`):
  the shortcut's own name is checked, and so are its bytes, in both the plain
  and the UTF-16 form a `.lnk` stores its target in, so a renamed shortcut still
  counts. The taskbar is re-read before every reminder and again after an
  answer, which is what makes "already pinned" silence the feature instead
  of nagging through it. It is Windows-only and reports itself as unsupported
  elsewhere, because a reminder whose answer can never be observed should not
  exist (`src-tauri/src/nudges.rs`, `nudges_taskbar_pin_state`, `open_pin_helper`).

- **Quadrants that give their space away.** Collapsing a quadrant used to hide
  its contents while its share of the board stayed exactly where it was, which
  is why minimising Schedule never made Do First any bigger. A collapsed
  quadrant is now a one-line strip across the bottom of the board and the
  quadrants still open re-flow into the room it gave up; three open quadrants
  put the first one across the top with the other two side by side underneath;
  two sit side by side; one takes the board. The chevron collapses, and a second
  control maximises — which is the same thing as collapsing the other three, so
  there is one rule to understand rather than two — with **Restore the layout**
  handing back exactly what was there before. The dividers between columns and
  rows are draggable, by keyboard (arrow keys, Home/End to even them out) and by
  double-click, and a drag moves the boundary rather than resizing one side: the
  pair keeps its combined share, neither can be pushed below 15%, and the split
  is remembered as a share of the board rather than as pixels, so it survives a
  window resize and comes back when a quadrant is reopened
  (`quadrant-layout.util.ts`, `matrix.component.ts`).

- **A mute with an end.** The tray's mute is no longer a switch that stays where
  it was left: it is 30 minutes, an hour, four hours or the rest of today, and
  it says when it ends in the confirmation and on the Settings page. It mutes
  the **sound only** — cards still arrive, because the user asked for quiet, not
  for blindness — and it puts the sound back by itself, including after a
  restart: the mute is remembered as an instant, so it expires even if nobody
  opens the app again to switch it off. `AttentionService` owns it, which is
  also why the reminder bell and the reminders themselves can no longer disagree
  about whether the app is allowed to speak (`attention.service.ts`).

- **A tray menu for the work, not just for the window.** **New task** opens the
  quick-add form from wherever the app is (expanding the widget first, because a
  136x76 frame cannot hold a form), **Settings** brings the full window up on the
  right page, and **Pause** now offers 5, 10, 15 or 30 minutes and a **Resume**
  that restarts only a timer the pause itself had stopped. The mute moved into a
  submenu of its own lengths, and the existing **Start with system** and
  **Always on top** ticks are still there beside **Exit**
  (`src-tauri/src/lib.rs`, `tray-menu.service.ts`, `ui.service.ts`).

- **Focus mode is respected instead of fought.** Windows is asked, through
  `SHQueryUserNotificationState`, whether a notification is welcome right now,
  and the answer covers Focus Assist's quiet hours, a fullscreen game,
  presentation mode and a locked screen. When the answer is "no", the
  suggestion cards are held; the desktop notification is still posted, because
  the operating system that asked for quiet is the same one that decides what
  DND does with a notification, and holding both would turn a focus mode someone
  forgot to leave into an app that never speaks again. A session's own
  completion alert still arrives — the timer is what the user asked for, and it
  is still their timer — and the banner says so. It also says which of the two
  situations holds the suggestions, and offers **Resume** to end a pause the
  user started. A desktop that cannot answer is treated as normal rather than as
  permanently quiet (`nudges_quiet_state`, `attention-banner.component.ts`).

- **Cards can answer back.** The toast grew optional buttons
  (`ToastAction`), which is what lets a reminder offer **Turn on** or **Stop
  asking** instead of only a close cross. A card without actions draws exactly
  as it did before, and on a phone the answers take the 44px a thumb needs.

- **Pause, mute and focus on every surface, not only in the tray.** Those three
  are the app's own "leave me alone" controls, and until now the only way in was
  the system tray: fine on Windows and macOS, and no way in at all on a Linux
  session whose desktop does not draw tray icons, in a browser tab or on a phone.
  A **Focus & reminders** panel now opens from the sidebar's footer, from the
  phone's top bar, from Settings and from `Ctrl+Shift+Q`, and it is the same panel
  in all four places because it is the same service behind them
  (`quiet.service.ts`). The tray menu is one more caller, so Windows, macOS and
  Linux cannot disagree about what "Pause for 30 minutes" does: it stops the
  timer, holds the cards and the system notifications, and restarts only a timer
  it stopped. A mute stays sound-only and always has an end. Focus mode is
  deliberately *not* a pause — it hides the navigation and leaves every reminder
  running, because a focus session is exactly when the completion alert matters.

- **The app knows how it is running, and asks for the right thing.** Three modes
  are now distinguished and every install surface reads them from one service:
  the **desktop app**, an **installed web app**, and a **browser tab**
  (`install.service.ts`). A tab is offered installation at the top of the window
  and, once a week at most and only when notifications are permitted, as a system
  notification for the person who has the tab behind their work; the bar's
  **How** explains the one route this particular browser has — Chromium's address
  bar, Safari's File menu, a phone's Share sheet, or the honest "this browser
  cannot" — instead of printing an instruction two of the three browsers do not
  have (`install-dialog.component.ts`). On a phone the same dialog speaks about a
  home screen, full screen and offline use, because that is what installing means
  there.

- **The question that follows installation: shall it open with the computer?**
  An installed web app is not allowed to write a login item or raise its own
  window, so the app asks once and shows exactly where the setting lives on
  Windows, macOS and Linux, with one line for a phone — where the answer is "it
  does not, here is what you get instead". It also offers the one always-on-top a
  browser *can* give: a small floating timer window kept above other
  applications through Document Picture-in-Picture, where the browser has it
  (`floating-timer.service.ts`). Settings gained an **App Behaviour** card that
  tells this same truth in place of switches the browser would ignore.

- **Every question on the desktop can now be answered where it is asked.** The
  startup and taskbar reminders used to arrive as plain notifications and ask the
  user to go and find the app; they now carry the same two buttons their cards
  have — **Yes** and **Not now** — and stay on screen until one of them is
  pressed. **Yes** on the startup reminder writes the login item; **Yes** on the
  taskbar reminder raises Windows' own pin confirmation where the shell allows
  the request, and opens the app list where it does not; and every answer takes
  the notification down again, because a question that has been answered must not
  stay on screen asking. The water reminder gets the same treatment: **Yes, drank**
  logs the glass and **Not now** closes it, from the card or from the notification,
  and either way the notification is withdrawn. The answers are on the
  notification in **every** case — including a reminder that arrives while the
  window is the mini widget, which used to be counted silently and so arrived
  with no buttons at all. Where a notification cannot carry a press (the plugin
  and browser surfaces), the minimised reminder still counts the glass rather
  than hold the cadence behind a question nobody can answer. A notification the
  user **crosses** is not an answer either: the reminder comes back after three
  minutes, and again three minutes after every further crossing, until **Yes** or
  **Not now** is pressed
  (`launch-prompt.service.ts`, `water-reminder.service.ts`,
  `NotificationService.dismissSystemNotification`, and `toast_dismiss` with
  `ToastHandles` in `lib.rs`).

- **The completion alert can be answered from the desktop notification.** A
  session that runs out now posts **Pause**, **Next**, **Resume** and **Hold up**
  as buttons on its toast, so the clock can be driven without bringing the window
  forward. Pause pauses whatever is running when it is pressed — the toast waits
  in the notification centre long after the alert was raised — Next moves to the
  next session **and starts it**, so answering is all it takes to carry on
  rather than leaving a full clock behind a second press, Resume starts the one
  that is waiting, and Hold up closes the alert and leaves the clock exactly as
  it was. The skip buttons in the Dashboard and the widget are unchanged: they
  still mean "not this one", not "and then this one" (`TimerService.skipAndStart`).
  Every answer stops the ring and takes the toast back, and every post — the
  raise, a re-ask, and a repeat on a platform that cannot keep a toast — carries
  the four buttons: Windows replaces the notification it is holding, so a post
  without them would strip the answers mid-question. The toast itself now
  **waits** on screen instead of sliding away, and a toast the user crosses is
  posted again after three minutes — and every three minutes after that — because
  a crossing is not an answer either. The card in the full window draws the same
  four from the same list, which is what keeps the alert answerable on the
  platforms whose toast cannot report a press
  (`NotificationService.ALERT_ACTIONS` and `onAlertAction`, `TimerService`,
  `toast.component.ts`).

- **A first-run setup that can be seen again.** The first-run question was
  genuinely once-only, which also meant it could not be shown a second time — and
  an install whose database predated the question had already dismissed the
  preferences dialog, so it met neither half of the flow. That case is now
  recognised: when `launch_prompted` is unset but the older preferences dialog has
  been seen, the whole setup is offered again, preferences first and the startup
  question second, exactly as on a fresh install. Settings → Reminders carries a
  **Show setup** button for the deliberate case, and the installer now leaves a
  one-line marker beside the database on a manual install or reinstall — never on
  the app's own silent update — so installing again shows the setup again instead
  of being retired by flags the old installation wrote
  (`LaunchPromptService.reopenSetup`, `DesktopPrefsService.reopenFirstRun`,
  `first_run_take_marker`, `NSIS_HOOK_POSTINSTALL`).

### Fixed

- **The web app no longer reports a Tauri `TypeError` on every visit.**
  `app.deepwork.rajatmalik.dev` logged `DbService: Running in browser mode
  (localStorage) TypeError: Cannot read properties of undefined (reading
  'invoke')` before the first screen had settled. The browser build was asking
  `@tauri-apps/plugin-sql` for a connection it could not have — the plugin reads
  `__TAURI_INTERNALS__.invoke`, and a plain tab has no such thing — then catching
  the failure and falling back to `localStorage`, which is the store it uses by
  design. The fallback is now chosen *before* the plugin is asked: outside the
  desktop app the database service selects `localStorage`, says so once in an
  info line, and never loads the SQL plugin, so the console is clean and startup
  makes one request fewer. The desktop app is unchanged — it still checks, backs
  up and migrates the database file before opening it (`db.service.ts`).

- **The app no longer rewrites the Windows startup entry on every launch.**
  `refresh_if_enabled` used to re-`set` the `HKCU\…\Run\DeepWork` value at every
  start, even when it already pointed at the running executable. To a behavioural
  antivirus model that is indistinguishable from malware establishing
  persistence: Defender quarantined the installed build as
  `Behavior:Win32/Persistence.A!ml`, taking the executable, both shortcuts and
  the Run value with it. The refresh now compares the stored command with the
  one it would write and does nothing when they match — the entry is written
  only when the path really changed after a move, and when the user asks for it
  (`autostart.rs`).

- **The App Behaviour explainers no longer open underneath the sidebar.** Each
  info icon's popover was anchored to the button's right edge, so its 272px panel
  ran leftwards; on the dashboard, where the card begins at the content column's
  left edge, the panel went back under the navigation and the content column's
  `overflow-x: hidden` cut it in half. It now opens to the **right** of the
  button, inside the column that owns it. Below 900px the popover still becomes
  the full-width band under its row, where there is no side to open towards
  (`info-tip.component.ts`).

- **The pin reminder no longer ends in "Windows did not pin DeepWork".** Pressing
  **Yes** on a Windows that reserves programmatic pinning returned
  `IsPinningAllowed = false`, which the app reported as a failure even though
  nothing was wrong with the request. It now asks that question first: when the
  answer is no, the reminder says so up front, its **Yes** becomes **Yes, show
  me**, and it opens `shell:AppsFolder` — the same list the Start menu's All apps
  is built from — where right-clicking DeepWork offers **Pin to taskbar**. The
  Settings row's button follows the same rule, and the fixed error is reserved
  for a request the shell actually failed. The API can exist and still refuse;
  the app now tells the difference (`pinning_allowed`, `open_pin_helper`,
  `DesktopPrefsService.showPinHelper`).

- **The first-run dialog was not appearing on an existing install — because the
  app was silently not using its database.** `sqlx` records a SHA-384 of every
  migration it applies and refuses to start when one of them hashes differently.
  A Windows checkout with `core.autocrlf=true` rewrites `\n` to `\r\n`, which is
  not a change to the schema but *is* a different hash; the SQL plugin then handed
  the frontend no connection, and `DbService` answered by falling back to
  localStorage. The app looked fine, but every task, setting and first-run flag
  came from a different store than the user's real `deepwork.db`, which sat on
  disk unused. Three things fix it, and each is the reason the next one is safe:

  1. `.gitattributes` pins `src-tauri/migrations/*.sql` to LF, so the bytes a
     build embeds are the same on every machine.
  2. `db_repair_migrations` runs before the plugin opens the file and rewrites a
     recorded hash that differs only by the *other* line ending. A hash that
     matches neither is left alone, so a migration whose content really changed
     still stops the startup. The repair calls the SQLite the app already links
     (no second copy), runs after the launch backup, and logs what it changed
     (`src-tauri/src/db_migrations.rs`).
  3. A database that is present, holds data and still cannot be opened is now
     reported instead of replaced by localStorage. The database error card shows
     the plugin's own reason. A failed open from an app initializer used to throw,
     which meant a blank window rather than the card; the guard now sets the
     failure and lets the shell render it (`DbService`, `DatabaseErrorComponent`).

  With the database actually open, migrations 11–13 apply, `launch_prompted`
  arrives at 0, and the setup described above appears.

- **Notifications no longer wear PowerShell's name and icon.** A toast is only
  drawn with an app's own identity when Windows can resolve the app id it was
  posted under. A build run from `target/` has no Start-menu shortcut of its own
  and used to fall back to PowerShell's app id even on a machine where DeepWork
  was installed — so its notifications came up as PowerShell. It now borrows the
  installed app's identity whenever the Start-menu entry exists, and falls back to
  PowerShell only on a machine with no installed copy at all (`alert_app_id` and
  `app_id_is_registered` in `lib.rs`). The installed build was already using the
  bundle id; this makes the development build match it.

### Changed

- **The web app has a domain of its own: `app.deepwork.rajatmalik.dev`.** The
  browser build used to be served from GitHub Pages' project address,
  `malikrajat.github.io/deepwork/`, and every place the app handed that address
  out — the About page, the download list, the visitor counter's note — now
  hands out this one. The deployment builds for a domain root
  (`--base-href=/`) and carries a `CNAME`, which is what makes the site work at
  the new address rather than render blank at it: the previous artefact asked for
  its scripts under `/deepwork/`, where the custom domain has nothing, so the
  page answered `200` and painted nothing. `404.html` is still written, so a
  refresh on `/tasks` is the app and not GitHub's error page. The old address
  answers `301` to the new one, so bookmarks and old links still arrive
  (`app-info.constants.ts`, `deploy.yml`, `public/CNAME`,
  `docs/deployment.md`).

- **Editing or adding a task no longer moves you to another page.** The app
  still has exactly one task form, but it is now a panel in the shell rather
  than part of the Tasks page: the pencil on a Today, Matrix, Calendar or
  Dashboard card, and every **Add task** control, opens it over the page you are
  reading. The route, the scroll position, the search and the open date sections
  are untouched, and closing or saving the form leaves you exactly where you
  started. It replaces the `/tasks?edit=<id>` hand-over, which moved the user to
  the Tasks page for every correction — including the scroll position and the
  page they were reading. A `/tasks` link that names a task is still understood
  (a bookmark, or a URL from an older version); nothing in the app writes one
  any more. `task-editor-panel.component.ts`, `task-editor.service.ts`.

- **A pause now covers reminders as well as the timer.** Pausing from the tray
  used to stop the clock and leave the reminders free to interrupt; it now holds
  them too — the startup and taskbar suggestions, and the water nudge, which
  restarts its own cadence from the pause rather than arriving overdue the
  moment it ends. The banner says so. What was held is not lost: the count is
  kept and mentioned when the pause ends, and the next reminder arrives on its
  normal schedule. Auto-resume from **Pause for…** ends the whole pause, not
  only the timer.

- **Settings gained a Reminders group.** Both suggestions can be switched off
  for good, the pin switch explains itself as unsupported where it is, a pinned
  taskbar is reported as such, and a live mute shows when it ends with a
  **Turn sound on** beside it.

- **The board's spacing now comes from its own dividers.** The grid's 12px gap
  is gone and the 8px divider track between two tracks is the gap, which is what
  makes the thing a pointer grabs the same box the divider is drawn in. The
  compact layout below 900px gives the grid up entirely: one quadrant per row,
  the inline placement overridden, and the dividers hidden.

- **The version is 3.0.0**, in every file that spells it out, and the release
  keeps the 2.0.22 removal of desktop pinning: this release asks the user to pin
  DeepWork; it still does not try to do it for them. The major number is
  deliberate — Time by Task is a new question the app can answer, not a
  refinement of today's page — and this release carries the work that had been
  staged as 2.0.23, which was never tagged.

- **A page is not a narrow column in the middle of a monitor.** Settings and
  About used to be a single 560px and 780px column, with an auto margin added for
  very wide screens — so at 1920px, the size most desktops actually are, they
  were a strip in the middle with nine hundred pixels of nothing on either side.
  Both now fill the page column with cards: as many 380–600px columns as fit —
  one on a phone, two on a laptop, three or four on a monitor — and the paragraph
  keeps its reading measure *inside* the card, so a wide page does not mean a
  two-foot line. Settings packs those cards in columns rather than rows, because
  a grid sizes every card in a row to the tallest one: a one-row Appearance card
  beside the water card left four hundred pixels of bare page under itself, and
  the next row could not begin until the tall card ended. Each card now starts
  one gutter below the card above it, so the page has no holes, and the cards
  still flow in the order they are written — down the first column, then down
  the second. Calendar had the subtler version of the same bug: a
  `max-width` with `margin-inline: auto` on children of a flex column sizes them
  to their contents rather than stretching them, so the header, toolbar, week
  strip and day grid collapsed into the middle at 1920px. Those bands are gone
  and the day takes the column it is given. On a phone nothing is capped and
  nothing is centred: one column, the full width minus the app's own 16px gutter.
  The About hero was the other shape of the problem — the avatar, the name and
  the status pill shared one flex line, and the name column was squeezed to a
  few characters so "Senior Lead Software Engineer" was drawn one word per line.
  It is a two-column grid now, with the pill on a row of its own under both
  (`layout-width.spec.ts`).

### Progress recorded with the work

- Startup question and its daily reminders — landed, with the plan arithmetic
  covered by a year-long invariant test.
- Taskbar reminder, manual-steps copy and the pinned check — landed.
- Fold, maximise, restore and draggable quadrant dividers — landed, and verified
  in a browser at 1440px and at the 800px minimum: the drag moved a 391px column
  by exactly 120px, the pair kept its total, and the narrow board stacked into
  one column with no horizontal overflow.
- Timed mute, pause covering reminders, tray additions — landed.
- Focus-mode gate and the banner that explains it — landed.
- Quiet panel on the sidebar, the phone top bar, Settings and `Ctrl+Shift+Q`,
  with the tray delegating to the same service — landed, and driven end to end in
  a browser: pause from the panel, the attention banner explains it, Resume from
  the panel ends it, and Settings reads the same state after a reload.
- Install mode detection, the bar's browser-specific explanation, the system
  suggestion (rate-limited, permission-aware, pause-aware) and the post-install
  startup question with per-OS steps — landed. The floating timer is offered only
  where Document Picture-in-Picture exists; the service is inert everywhere else.
- Settings, About and Calendar measured at 1920, 1400 and 390: three card
  columns packed to the 16px gutter with no bare strip inside a column, prose
  under 800px inside its card, the calendar column above 1400px, and exactly
  358px of content in a 390px viewport with one column.
- `npm run lint`, the unit suite (1,259 tests) and `ng build` all pass, as does
  the full Playwright suite including the new `quiet-controls`, `install` and
  `layout-width` specs; the Rust side is unchanged this round.

---

## [2.0.22] – 2026-10-30

### Added

- **The timeline now says what the session running right now is, and how long it has
  been going.** A running focus session is drawn inside the time it was booked for —
  a faint 25-minute span with its end marked — while the part already worked fills
  in solid inside it, so a session twelve minutes in reads as twelve minutes of a
  twenty-five minute block rather than as a stub that appeared out of nowhere. The
  session's own times (`10:15 – 10:40`) are on the card itself, in mono with tabular
  figures so a column of them lines up, and they are the one thing on it that never
  shrinks: the task title ellipsises first, because the range is what a timeline is
  read for. Those times used to live only in the hover tooltip, which is the one
  gesture a touch screen does not have. The title steps back a shade to let the range
  lead, the now line — an element that sat in the DOM with `display: none` — is drawn
  again so the times have something to be read against, and a block shorter than a
  line of text (under eight minutes) still carries no label.

### Fixed

- **The mini widget is one rounded card — no white corners, and no rectangle
  drawn around it.** The card was already round-cornered, so the four white wedges
  were never the card. They were whatever the desktop shell put in the pixels the
  card leaves empty at its corners, and there were three such things: the frame
  fill (`DwmExtendFrameIntoClientArea`, since removed from `paint_widget_frame`);
  the hairline Windows draws around every top-level window (now
  `DWMWA_BORDER_COLOR` = none); and the window's own drop shadow, which follows
  the *window* rather than the card. Each was chased to its source, and the
  conclusion is that chasing them one by one is the wrong shape of fix: a window
  that is a rectangle, holding a card that is not, will always leave that corner
  to somebody. So the corners are **removed** instead — `SetWindowRgn` clips the
  window to a rounded rectangle of the card's own size and 18px radius, with no
  pixel left outside it for a frame, a background or a shadow to occupy. An
  intermediate pass kept a 16px transparent ring around the card so the page could
  draw its own shadow; that ring was itself a strip for the shell to outline, and
  the larger rectangle it produced is why it is gone. Two calls had to be taken
  back out for good measure: `DWMWA_NCRENDERING_POLICY` = disabled, which takes
  DWM's composition with it and turns the four corners white, and
  `Window.setShadow()`, which recomputes the window styles on Windows and puts the
  title bar back.

- **Yesterday's work no longer follows you into Today.** "Add to Today" is a
  one-day instruction, but it was stored as a position (`today_order`) that was
  written once and never expired: a task finished on Monday was still on
  Tuesday's board, and an import whose rows had answered "Add to Today" left its
  whole backlog there every morning — which is why Today never reached its own
  empty state. The star now carries the local day it was set on
  (`today_order_date`, migration `012_add_today_order_date.sql`), and the daily
  upkeep clears stars from another day — including the ones written before a day
  existed to carry — in one quiet write that leaves the tasks themselves alone.
  A task dated today, or written today, is still on today's board; yesterday's
  is not, finished or not. The star on a card, the export's **On Today List**
  column and the importer all read the same day-scoped rule
  (`task-day.util.ts`, `isPinnedToToday`), so they cannot disagree about what
  today holds.

- **A focus session started without picking a task is no longer filed against the
  task you last worked on.** The task a session is for was remembered in
  `localStorage` and read back on every launch with no date attached to it, and a
  session interrupted before was resumed against the task saved in the timer's own
  state with no day check either. So starting the day without choosing a task linked
  the timer — and every session it recorded — to whatever was chosen last, yesterday
  or a month ago, and the dashboard named that task for work it had nothing to do
  with. Both now expire with the day: the remembered task carries the date it was
  chosen on (`focus-task.util.ts`) and a stamp that is not today's reads as "no
  task", while an interrupted session from an earlier day resumes untasked. A task
  chosen today still survives the walk from Today's board to the Dashboard, and a
  running session still shows its name. The untasked session is labelled **Focus**,
  which is what the fallback always said and what the stale id was hiding.

### Removed

- **Pin to taskbar is gone — the card, the service, the Windows side, and the
  promise all of it made.** It did not work on the machines it was written for, and
  what the user met instead was a card explaining why not: a Windows that reserves
  pinning behind a Microsoft-issued feature token, or has no taskbar, or has pinning
  turned off by policy. What survived the feature's own limits was a question asked
  in the middle of starting work whose answer was usually a paragraph. Removed with
  it: the in-app offer and its copy constants, the service that drove it, its model,
  the `taskbar_pin_status`, `taskbar_pin_support`, `taskbar_pin_request` and
  `taskbar_pin_result` commands with the whole `src/taskbar.rs` module behind them,
  the migration that added `taskbar_pin_prompted`, that setting, and the `UI_Shell`,
  `Foundation` and `windows-future` Windows dependencies that existed only to ask.
  A database that already carries the column keeps it — every migration this app has
  shipped adds to the schema and none drops a table, a column or a row — but nothing
  reads or writes it any more, and a fresh install never creates it. The changelog
  entries that announced the feature are removed from 2.0.21 with it: a feature that
  no longer exists, and will never be fixed, does not belong in a list of what
  changed.

---

## [2.0.21] – 2026-10-15

### Added

- **DeepWork now asks to be pinned where you can reach it — once, and in your
  desktop's own words.** Every other app people use all day sits in the taskbar,
  and DeepWork did not, so keeping the timer in view meant finding it in the Start
  menu again. It now asks, from inside itself, with a card that offers the two
  answers a question like this deserves: **Pin to taskbar** and **Not now**. Both
  are remembered, and the deliberate route back is a re-offer rather than another
  prompt on the next launch — a card that returns every morning is the nagging
  kind of reminder, not the helpful kind. The card waits for the first-run
  "make DeepWork work your way" dialog rather than racing it: being offered the
  taskbar before being told what the app is would be the wrong question first.

  The three desktops do not treat this question the same way, and the app does not
  pretend they do. **Windows** has a supported way to ask, so the app asks it:
  `Windows.UI.Shell.TaskbarManager` answers whether DeepWork is already pinned
  there, and — from the app's own foreground window, after the user has said yes —
  raises the shell's own confirmation and does the pinning. That is the same
  prompt Microsoft To Do shows, and it is the shell's to place, not ours. An app
  the shell already holds on the taskbar is never asked about again, which is what
  makes this honest on an upgrade. **macOS** has no equivalent: an app cannot add
  itself to the Dock, so the card says where the menu is — right-click the running
  app's Dock tile, **Options → Keep in Dock** — and it speaks of the Dock
  throughout, with a button that says *Keep in Dock*, because a Mac user being
  told about a taskbar is how an app looks like a port. **Linux** is the same
  story with a different name per desktop — *Pin to Dash* on GNOME, *Pin to Task
  Manager* on KDE, *Pin to Panel* on XFCE — and the card says *panel* throughout.
  Where the app could not do the pinning itself, the card becomes the instruction
  rather than closing, and stays up until it is acknowledged: an instruction that
  vanishes while it is being read is not an instruction.

  The prompt is a card *in* the app rather than a system notification, and that is
  the honest answer rather than a shortcut. A notification cannot carry these
  buttons: the toast surfaces on Windows and Linux expose none at all — Windows'
  own toast XML has no button element, and the interactive ones belong to a
  different notification framework — and on macOS an action button requires the app
  to be signed and registered with a notification category, which an unsigned build
  cannot do. What the feature *does* hand to the system is the part that is
  genuinely the system's: on Windows the pinning itself is done by Windows' own
  "Pin to taskbar?" dialog, raised by the shell, which is why the card says where
  to look rather than trying to be that dialog itself.

### Fixed

- **The pin card froze the whole app.** The card went up and then nothing in
  DeepWork answered a click — not its own two buttons, not anything behind them —
  so the only way out was to kill the app. The cause was one mistake in the
  Windows side of the feature: `RequestPinCurrentAppAsync` and
  `IsCurrentAppPinnedAsync` may only be *called* from the thread that owns the
  window, and the code called them there and then **waited** for the answer on that
  same thread. Waiting for a WinRT operation blocks the thread's message loop, and
  a loop that is not pumping is a window that does not repaint, does not answer
  clicks and does not answer the webview — so an app that had merely asked Windows
  a question stopped responding to everything until Windows replied, which for a
  request that shows a dialog is as long as the user takes to read it. The two are
  now split apart: the call is made on the window's thread and returns as soon as
  the shell has accepted it, and the *answer* is waited for somewhere else — on the
  command's own thread for the startup check, and on a thread of its own for the
  pin itself, with the verdict polled back by the frontend. Nothing on the window's
  thread blocks for longer than the call.

- **The card could be dismissed only by its own buttons — so it now has three ways
  out, and only one of them depends on anything working.** With the app frozen
  behind that wait there was no way past the card at all, which turned a question
  into a wall. It now carries the two answers **and** a close button in its corner,
  **and** answers to **Escape** — bound on the window rather than on the card, so it
  works whether or not focus ever reached the component, which is the exit that
  matters when the app itself is the thing misbehaving. The card also takes focus
  when it appears, so Tab and Enter reach its controls. Two smaller repairs came
  with it: the card no longer claims to be a modal dialog (it never was one —
  `aria-modal="false"` now says so, and there is no backdrop and nothing made
  `inert`, so clicks anywhere outside it do exactly what they always did), and while
  Windows' own prompt is on screen the card says so — *"Windows is asking you to
  confirm. Look for its 'Pin to taskbar?' prompt — it can appear behind this
  window"* — instead of leaving behind a button that appears to have done nothing.

- **An existing database is no longer at risk from an install or an upgrade.**
  This is the one piece of state in DeepWork that exists nowhere else, and the
  stack had two habits that could quietly replace it with an empty database that
  looks exactly the same:

  - `tauri-plugin-sql` *creates the database when it is missing* and then runs
    every migration it has not recorded. A file that has gone missing — a moved
    install, a half-finished upgrade, a folder a sync client dropped it from — is
    therefore not an error anyone sees. It is a fresh database, and the app
    carries on as if nothing happened.
  - The Windows uninstaller offers a check box, **Delete the application data**,
    which removes `%APPDATA%\com.deepwork.app` — the folder the database lives in.
    It is unticked by default and an in-place update can never reach it, so
    upgrades were never the problem; a manual uninstall before a reinstall can
    tick it, and "the application data" reads like caches and preferences rather
    than years of finished work.

  All three are addressed. Before anything is allowed to open the database, the
  file is checked — read-only, so the check cannot itself be the thing that loses
  the data — and a database that is there, holds data, and cannot be read **stops
  the app** instead of being replaced with an empty one: the window shows a single
  card that says nothing has been deleted, names the file, repeats what was found
  wrong with it, and points at the copies beside it. The check reads SQLite's own
  header rather than the whole file, because the app already links exactly one
  copy of SQLite through the SQL plugin, and a second one (`rusqlite`) would
  either duplicate a large C library inside the binary or fight the first for the
  same symbols; the deeper `PRAGMA integrity_check` is asked of the SQLite that is
  already there, once the database is open. A truncated file — a header promising
  two pages and a disk holding one — is treated as data to protect rather than an
  empty file to start over, and so is a database whose committed changes are still
  in its write-ahead log, which SQLite records as the reserved page count `1`:
  reading that as "one page", or worse as "no pages", is precisely how a database
  full of tasks would have been recreated over. Every launch that gets that far
  also copies the database and its write-ahead log into a `backups` folder beside
  it, named with the date and time, before the migrations can touch anything — and
  the copies are kept rather than rotated, because a rolling series of them is the
  only thing that helps after a bad upgrade. Last, the Windows uninstaller now
  says in plain words, before its own check box appears, where DeepWork keeps
  everything, that uninstalling does not remove it, and that ticking the box
  deletes it for good (`src-tauri/installer-hooks.nsh`). Every migration this app
  has ever shipped adds to the schema; none drops a table or deletes a row.

### Removed

- **Everything in the web app that nothing was using is gone: six dead CSS
  selectors, four dead custom properties, four unreachable exports, thirteen
  unused class members and eighteen class attributes that no stylesheet ever
  styled.** The pass covered `src/**` only — 2,271 selectors and 115 custom
  properties — and asked of each one whether anything could ever apply it. That
  question has to be asked per stylesheet, because Angular's default
  encapsulation means a rule written inside a component's `styles` can only match
  elements in *that component's* template while `src/styles.css` is global: a
  class is dead only if the templates that can reach it never use it. Evidence was
  collected from every template (the 33 components keep theirs inline, so a
  template use would have been found), from every `[class.x]`, `[class]`,
  `ngClass`, `classList` and `className` call and `querySelector` string, and from
  the 71 spec files and the Playwright suites — a class a test selects is a class
  in use, which is why `.current`, `.delete`, `.edit-btn`, `.focus-btn` and
  `.cycle-card` are still there. What went was the residue of features that were
  themselves replaced: the settings page's segmented theme buttons (the theme is a
  `<select [formField]="settingsForm.theme">` now, and the `activeTheme` signal
  they wrote to was read by nothing), the About page's `.work-list` selector (the
  rule still carries `.option-list`, `.contact-list` and `.link-list`), the
  install banner's `.inline-icon` (the icon is `.banner-icon`), the animated
  clock's two tick tokens (the ticks paint literal `rgba()` values),
  `DbService`'s six never-called query methods (`getSessionsSince`,
  `getHabitEntries`, `getJournalEntry`, `getTaskById`, `getTasksByStatus`,
  `getTodayTasks`), the schedule service's unused `todayQueue` and `scheduleFor`,
  the timer's `updateSettings`, the dashboard's `selectedTaskName`, the settings
  page's `setTheme`, the timeline bar's `nowTimeLabel`, and four exports that
  nothing imported (`APP_CHANGELOG_URL`, the `UpdateCheck` interface,
  `sanitizeText`, `escapeHtml`).

  What was *not* removed matters as much. The classic false positives were checked
  one by one and kept: `.cdk-drag-preview`, `.cdk-drag-placeholder`,
  `.cdk-drag-animating` and `.cdk-drop-list-dragging` are added at runtime by the
  CDK's drag-and-drop, so no string in the source can contain them; classes built
  by concatenation (`'update-row state-' + updates.status()`, `'l' + levelFor(date)`,
  `class="priority-badge p{{ task.priority }}"`, and `host: { '[class.mobile-open]': … }`)
  are applied without their full name ever appearing in a template; `handleError`
  and `ngAfterViewInit` are called by Angular rather than by the app. Three bound
  state classes with no rules (`.sidebar-collapsed`, `.compact`, `.multi`) were
  left in place, because a binding that describes state is worth more than a
  tidy diff — if anything, their missing rules are the thing to look at. The
  design-token rungs nothing uses yet (`--space-xs`, `--text-3xl`, `--text-4xl`,
  `--text-7xl`, `--radius-xs`, `--radius-xl`, `--radius-pill`,
  `--color-accent-tertiary`) were left as well: they are rungs of the type and
  radius ladders that `tests/unit/visual-crispness.spec.ts` pins as the app's
  published scale, and deleting rungs from a declared scale is not a cleanup.

  One consequence is worth recording, because it is the reason the editor's
  unused-CSS count will look large whether or not this app has any: most of the
  CSS in this repository is **generated**, and 563 selectors of it live outside
  `src/` — `coverage/base.css` and `coverage/lcov-report/base.css` (104 selectors
  each), the two `prettify.css` copies (41 each, and `.pln`/`.kwd`/`.typ` belong to
  the coverage report's own syntax highlighter) and the 273-selector minified
  bundle in `dist/`. Nothing in `coverage/**/base.css` is DeepWork's. The
  `dead-css-report.md` in the repository root is an older export from such a scan
  and is stale: it lists selectors in `playwright-report/trace/*.css` (CodeMirror,
  xterm) and in a `.kilo/worktrees/axiomatic-piano` copy of this repository, and
  neither path exists any more. Excluding those folders from the tooling — or
  deleting them, since `npm test --coverage` and `npm run build` recreate all of
  it — is what makes that panel quiet.

  Verified after the removals: `npm run lint` 0 errors (warnings 134 → 124, since
  the six deleted query methods were most of the remaining `any`s), `tsc --noEmit`
  clean, **1160/1160 unit tests pass**, and the production `ng build` succeeds.
  Every removed block is written out verbatim, with its anchor, in
  `docs/dead-code-removed-2.0.21.md`, so any single one can be pasted back.

---

## [2.0.20] – 2026-10-07

### Added

- **A refresh on a deployed page is the page again.** The web build lives at
  `/deepwork/` on GitHub Pages, and Pages has no rewrite rules: it looks a URL up
  as a file, so `/deepwork/tasks` — a route the app itself had just put in the
  address bar — was answered with GitHub's own "File not found" page. Everything
  worked until somebody refreshed, bookmarked or shared a link to anything but
  the root, which is nearly the whole address space of a single-page app. The
  Pages build now writes the shell out a second time as `404.html`
  (`scripts/pages-404.mjs`, run at the end of `npm run build:github`): that is the
  one file the host serves when a path is not a file, and it serves it *at the
  address that was asked for*, so the router still reads `/deepwork/tasks` and
  opens Tasks. No routing changed, no base URL moved, and the desktop build is
  untouched — the same job an S3 website's `ErrorDocument` does on AWS. The
  service worker learned the same trick for the visits it already controls: a
  navigation answered with a 404 is served from the cached shell instead of being
  stored as a 404 document.

- **Every task can be edited from wherever it is read.** A task could be moved,
  finished, re-ordered or deleted from the pages that show it, but changing what
  it *says* — its title, its date, its priority, its repeat — was possible only
  on the Tasks page, where the app's one form lives. A card in the Eisenhower
  Matrix carried no pencil at all, Today's cards carried none, the Calendar could
  re-time a task but not correct it, and the dashboard's current-focus card could
  hand a task to the timer without ever letting the user fix it. Every one of
  those places now carries an **Edit** control — a pencil beside the status
  switch on a Matrix card, a pencil on every board card, a **✎** on a Calendar
  rail card, an **Edit** button in the Calendar's slot panel, an **Edit task**
  button on the dashboard's current-focus card, and **Edit task** as the first
  entry of the Matrix's right-click menu. All of them open the same editor, on
  the Tasks page, with the task already in its fields: the request travels as a
  query parameter (`/tasks?edit=<id>`), so the app still has exactly one task
  form to keep correct, and the parameter is cleared as soon as it is answered.
- **A day that has its own section can be added to.** The Tasks page files work
  into date sections — Today, Tomorrow, the months ahead — and the only way to
  add to one was to open the form and change its deadline by hand, because the
  form always started on today: a task meant for tomorrow had to be corrected
  before it could be saved. Every section that *is* a single day now carries a
  **+** in its header — Today, Tomorrow, and each month ahead — and the form opens
  with that day already in the deadline, and with the advanced fields showing, so
  the task lands in the section whose button was pressed. The sections that span
  several days (later this week, next week, later this month) offer no button
  rather than a guessed date, and neither does a section in the past, whose date
  the deadline field would refuse.
- **Today and the Matrix have their own add buttons.** Today shows the day's list
  and nothing else, so adding to it meant walking to another page first: its
  header now carries **Add task**, which opens the form dated today and pinned to
  today's list, and the empty state offers the same button. Each of the Matrix's
  four quadrants carries a **+** in its header — and the unassigned list one of
  its own — which opens the form already sorted into that quadrant and dated
  today, so the task arrives in the very column the button sat on.
- **The update card can be turned down for good — and closed.** It offered two
  answers, "Update" and "Remind me later", and both of them were about *when*:
  waving the card away snoozed it for twelve hours, so the same release came back
  the next morning whether or not the user wanted it to. It now carries three
  ways out. The corner **close** button is the deferral — the same twelve hours
  as **Remind me later**, which is what a close button on a notice usually means
  — and **Skip this version** is the answer that ends it: that release is never
  offered again, and is never announced by a system notification again either,
  while a *newer* release is still a new question and is asked at once. Skipping
  takes nothing else away — the sidebar's update pill and the About page's own
  update actions are untouched, so the deliberate route to a new version is
  still there.

### Fixed

- **Every window but the widget keeps its native frame.** Close, minimise and
  zoom belong to the user, and the app now treats them as something it guarantees
  rather than something it hopes the desktop layer did. The mini widget is the one
  chrome-free window and the one place the frame is ever taken away; leaving it
  re-asserts the title bar, the resize grip and the 800×600 minimum, the tray's
  **Show** does the same, and startup asserts them once. On macOS this also closes
  the one state that used to be unrecoverable: a decoration change that arrives
  while the window is in native full screen is dropped by the desktop layer *after*
  it records the window as decorated, so every later request is skipped as "no
  change" and the frame never comes back. The window now forces it — off, then on
  — whenever it leaves full screen, or whenever it reports itself undecorated.
- **A Mac's title bar has a strip of its own.** Tauri's default macOS title-bar
  style lays the page out *under* an opaque title bar, and nothing reserved that
  height: the sidebar's brand row and its collapse button sat behind the traffic
  lights, and the three buttons were drawn over the app's own header, where they
  read as missing. On macOS the shell now reserves the title bar's height
  (`--macos-titlebar-height`, 28px), and the install banner and the water reminder
  — both anchored to the top of the window — move down with it. Windows, Linux and
  the browser are untouched: their webview already starts below the frame.
- **A 0×0 resize only means "minimised" where it does.** Windows reports a
  minimise as a 0×0 resize, and that is what turns the window into the widget.
  Elsewhere a window can report the same size while it is merely un-mapped or
  moved off-screen, and taking the frame away for that was how a full window could
  become frameless by accident. Outside Windows the window's own minimised state
  now has to agree before the widget opens.
- **A red check no longer costs the installers or a release.** The installer
  matrix waited on lint, the unit tests, the build and the browser suite, so a
  single failing Playwright expectation meant no `.exe`, no `.msi`, no `.dmg`,
  no `.AppImage` — and, on a tag, no release to download them from. The jobs are
  now independent: each one runs on its own evidence and reports its own result,
  and nothing waits on anything else. The one dependency left is the release job
  attaching the files the installers upload, which is a data dependency rather
  than a gate. `tauri build` runs the front-end build itself, so a compile that
  does not work still fails the installer on its own terms.
- **The end-to-end suite describes the app as it is.** The water-reminder card
  in Settings has been on by default since the reminder became a nudge, and the
  E2E test still asserted the removed default — a switch that started off with
  its working hours disabled — which is what failed CI. The test now checks both
  directions of the switch against what the app actually does.
- **There is no 32-bit Linux installer, and the matrix no longer pretends
  otherwise.** The `i686-unknown-linux-gnu` entry failed inside
  `apt-get install` on every run it ever had: DeepWork's tray is a required Cargo
  feature, and Ubuntu publishes no appindicator library for i386 at all
  (`libappindicator3-dev` and `libayatana-appindicator3-dev` are built for amd64,
  arm64, armhf, ppc64el, riscv64 and s390x — never i386, in jammy or in noble),
  so the link could not be satisfied on a GitHub runner. The entry, its i386
  package step and the i386 `pkg-config` override are gone, along with the
  `build:linux32` script: a 32-bit Linux build needs a Debian i386 environment,
  which is a different job rather than another line in this matrix.

---

## [2.0.19] – 2026-10-06

### Fixed

- **"Update now" no longer tries to run a `.zip`.** The app offers to install a
  newer release itself: it downloads the file GitHub published for this machine
  and hands it to the OS. On a release whose Windows build is a portable archive
  rather than a setup — v2.0.17 is one, and it has no `.exe` at all — the file it
  chose was `deepwork-windows-x64.zip`, and Windows answered `os error 193`, "not
  a valid Win32 application". What the user saw was a broken app. Two things were
  wrong and both are fixed. The file is now judged by **what it is**, not only by
  its extension: a release's three portable archives are all `.zip`, and only the
  word in the middle of the name (`deepwork-windows-x64.zip` beside
  `deepwork-macos-x64.zip` and `deepwork-linux-x64.zip`) tells them apart, so a
  name that says which platform it is for now decides before the extension does.
  And the updater only offers **Update** when the release carries something it can
  actually run — the Windows setup or `.msi`, a `.dmg` on macOS, a
  `.deb`/`.rpm`/`.AppImage` on Linux. A release of portable builds gets a
  **Download** button that goes to the file for this machine and says why, which
  is the honest version of the same offer. The desktop side refuses too, so a
  stale window cannot talk it into starting a file it cannot run; the refusal is
  a sentence naming the file and pointing at the release page.
- **Always on top now stays on top.** The switch was applied once, by asking the
  desktop layer to set the flag — and that layer only ever calls the OS when its
  *own* cached idea of the flag changes. So the one call that would put a window
  back on top after Windows had dropped it was the one call it skipped, and
  "is it on top?" was answered from the cache rather than from the window. A
  window that had fallen behind therefore reported itself as on top, which is why
  the switch looked right while the window went under everything. The flag is now
  written straight to the OS (`SetWindowPos`, with no move, no resize and no
  focus), read back from the window's real style rather than from a variable, and
  **kept** there: a watcher re-asserts it whenever it finds the window without it,
  so a top spot lost to another application, a display change or a fullscreen
  window is regained instead of being lost until the setting is toggled off and
  on again. Every repair is logged. The tray menu's own **Always on top** tick is
  read from the window for the same reason, so the menu and the Settings switch
  cannot disagree with what is on screen. On Linux and macOS nothing changed —
  the platforms where the call is not honoured (Wayland) still say so.
- **A failed update check is retried once.** The startup check is what puts the
  update pill on the sidebar and the prompt on screen, and a machine that opened
  DeepWork before its network was up spent the whole session with neither. A
  check that could not answer — and has no stored release to show instead — now
  asks once more after 90 seconds. A check the user asked for is never repeated.
- **A red check no longer costs the installers or a release.** The installer
  matrix waited on lint, the unit tests, the build and the browser suite, so a
  single failing Playwright expectation meant no `.exe`, no `.msi`, no `.dmg`,
  no `.AppImage` — and, on a tag, no release to download them from. The jobs are
  now independent: each one runs on its own evidence and reports its own result,
  and nothing waits on anything else. The one dependency left is the release job
  attaching the files the installers upload, which is a data dependency rather
  than a gate. `tauri build` runs the front-end build itself, so a compile that
  does not work still fails the installer on its own terms.
- **The end-to-end suite describes the app as it is.** The water-reminder card
  in Settings has been on by default since the reminder became a nudge, and the
  E2E test still asserted the removed default — a switch that started off with
  its working hours disabled — which is what failed CI. The test now checks both
  directions of the switch against what the app actually does.
- **There is no 32-bit Linux installer, and the matrix no longer pretends
  otherwise.** The `i686-unknown-linux-gnu` entry failed inside
  `apt-get install` on every run it ever had: DeepWork's tray is a required Cargo
  feature, and Ubuntu publishes no appindicator library for i386 at all
  (`libappindicator3-dev` and `libayatana-appindicator3-dev` are built for amd64,
  arm64, armhf, ppc64el, riscv64 and s390x — never i386, in jammy or in noble),
  so the link could not be satisfied on a GitHub runner. The entry, its i386
  package step and the i386 `pkg-config` override are gone, along with the
  `build:linux32` script: a 32-bit Linux build needs a Debian i386 environment,
  which is a different job rather than another line in this matrix.

### Added

- **32-bit installers for Windows and Linux.** The installer matrix built one
  Windows and one Linux binary, both 64-bit. It now builds `i686` as well: a
  `.exe`/`.msi` for 32-bit Windows and an `.AppImage`/`.deb`/`.rpm` for 32-bit
  Linux, each with its own artifact and its own release file, so a 32-bit machine
  gets an installer for itself rather than a 64-bit binary it cannot run. macOS
  has no 32-bit entry and cannot have one — Apple removed 32-bit application
  support in 10.15. The two 32-bit entries are marked `continue-on-error`: the
  32-bit Linux build needs the whole WebKitGTK stack for i386, which is not in
  every Ubuntu mirror, and a matrix job that cannot assemble it should not cost
  the other architectures their release. A first run is how we find out.
- **The release now refuses to publish two files with one name.** Every
  architecture's installers are collected into one folder before they are
  attached, so a name two of them shared would mean one silently replacing the
  other — and a release that looked complete while missing a platform. The names
  are expected to differ (`_x64` beside `_x86`, and `.AppImage`/`.deb`/`.rpm` per
  target); the release job now checks, fails loudly, and lists what it collected.
- **The update card can be turned down for good — and closed.** It offered two
  answers, "Update" and "Remind me later", and both of them were about *when*:
  waving the card away snoozed it for twelve hours, so the same release came back
  the next morning whether or not the user wanted it to. It now carries three
  ways out. The corner **close** button is the deferral — the same twelve hours
  as **Remind me later**, which is what a close button on a notice usually means
  — and **Skip this version** is the answer that ends it: that release is never
  offered again, and is never announced by a system notification again either,
  while a *newer* release is still a new question and is asked at once. Skipping
  takes nothing else away — the sidebar's update pill and the About page's own
  update actions are untouched, so the deliberate route to a new version is
  still there.

### Changed

- **"Later" is a snooze, not a goodbye.** Dismissing the update card stored the
  version and never mentioned it again — so one click on the wrong button, or a
  "not right now" during a busy morning, meant the update was never offered
  again while the sidebar went on showing a pill nothing explained. The card now
  comes back twelve hours later, and the button says **Remind me later** so that
  is what it means. The one system notification per version is unchanged: only
  the in-app card returns. A dismissal written by an older build — which has no
  time beside it — is read as long overdue rather than as forever, so the users
  who were silenced by it are the first to see the card again.
- **The About page's install button only appears when there is something to
  install.** It used to be paired with whichever file `pickAssetFor` chose, so a
  portable archive could be offered as "Update now". The primary download row
  still resolves to the best file for the machine — now with the right one for
  the platform rather than the first file that matched.

---

## [2.0.18] – 2026-10-04

### Added

- **The web build counts its own visitors, and Settings shows what the counter
  knows.** The app has no server of its own, so its visitor counter is somebody
  else's: [GoatCounter](https://www.goatcounter.com/), the same one that runs on
  [rajatmalik.dev](https://rajatmalik.dev/). GoatCounter records no domain — only
  a path — so the app files every page under its own `/deepwork` prefix, which is
  what keeps the two apart in a dashboard that cannot tell them apart by
  hostname. `Settings → Visitor Counter` shows the current figure and a
  **Details** button; the popup holds the visitors, pages, referrers, browsers,
  systems, countries, languages, screen sizes and campaigns GoatCounter has for a
  chosen range, and underneath them what this page can see about the person
  reading it — referrer, campaign, entry page, screen, language, time zone,
  connection — read from the browser and sent nowhere. Browser, OS and device
  identification is [rm-ng-device-detection](https://www.npmjs.com/package/rm-ng-device-detection)'s
  job rather than this app's: a device list goes stale quietly, and a library
  that is kept current detects the phone somebody is actually holding. The
  switch that turns counting off lives in the popup, next to the report it is
  about: off means the script is never fetched at all. The aggregate lists come
  from GoatCounter's JSON API, which needs an API token with **Read statistics**
  ticked; it is pasted into the popup, kept in that browser's `localStorage`, and
  never written to the database or into an export. Only the browser build is
  counted: the packaged desktop app has no web address to report, and its
  settings row says so rather than showing a figure that would never move. The
  counter script is pinned and integrity-checked rather than fetched fresh, and
  the API requests are paced to stay inside GoatCounter's four-a-second limit. The
  token can also be baked into the build — `GOATCOUNTER_API_TOKEN` in
  `visitor.constants.ts`, empty by default — which suits a build whose reader is
  the site's own owner; the constant's comment says plainly that a token written
  there is published with the bundle, and the popup's own field stays the way to
  keep one in a browser instead.

- **The installers a run builds are now downloadable — and a version tag turns
  them into a release.** The installer job used to compile a Windows, a Linux and
  a macOS bundle, print that it had, and let the runner take the files with it:
  the only way to get a `.dmg` out of CI was to build one locally. Each platform's
  installers are now uploaded as a named artifact, so a run can be downloaded
  from, and pushing a `v`-tag attaches all of them to the GitHub release — which
  is where the app's own "get DeepWork" links have always looked for them. The
  artifacts are kept for two days: long enough to fetch an installer from the run
  that built it, and then GitHub deletes them, which costs nothing because the
  release carries the same files for good.

- **macOS ships two installers, one per chip.** A Mac is either Intel or Apple
  Silicon, and a build compiled for one is not the build for the other. The
  matrix now has an entry for each: `aarch64-apple-darwin` on GitHub's
  Apple Silicon runner, and `x86_64-apple-darwin` on the explicitly-labelled
  Intel one (`macos-13` used to be that runner; GitHub retired it). Each has its
  own artifact, its own release file and its own Rust build cache, so the two
  never overwrite each other.

### Changed

- **The water reminder is on out of the box, and a drink counts as 30 ml.** The
  nudge was opt-in and counted 500 ml a drink, which asked the user to find a
  setting before the feature did anything and then recorded a bottle every time
  they took a mouthful. It is now on by default — it asks a question rather than
  announcing a fact, so "Not now" is one click — and a drink is 30 ml: the
  smallest thing anyone would call a drink, so a day of sipping adds up honestly
  instead of a handful of guesses at half a litre each. Both are still choices in
  Settings, and the day's target is unchanged at 2 L; only the number of drinks it
  takes to reach it.

- **Markdown is no longer formatted by Prettier.** Documentation, agent
  instructions and the skill packages under `.agents` are prose: Prettier reflows
  them to `printWidth`, which rewrites whole paragraphs and tables on files nobody
  meant to reformat — and the installed skills are checked against a hash, so any
  reformatting there is undone by the next install. The exclusion is by extension
  (`*.md`, `*.markdown`, `*.mdx`), so it also covers the files that arrive later.

- **The end-to-end suite blocks the build instead of reporting on it.** It ran
  with `continue-on-error`, because a third of its expectations still described
  the pages before the current refactor. Those have been rewritten against the
  pages as they are, so the suite is green and every job that builds something now
  waits for it — an installer is only worth packaging for a commit that passes.

### Fixed

- **The visitor counter's details popup can be read.** It was drawn on
  `--glass-bg`, which is 4.5% white — the token for a surface *inside* a card that
  is already there, and exactly wrong for the one panel that has nothing behind
  it. On that background the popup was a see-through sheet with the app's own
  text showing through it, so none of it could be read. It now uses
  `--surface-float`, the token meant for something floating above the app (0.9 in
  the dark theme, 0.92 in the light one), and the first-run desktop dialog — which
  had the same flaw — was fixed with it. The two explanatory rows that used to sit
  under the settings figure are gone: the counting switch moved into the popup,
  where a decision rather than a number belongs, and the token's state went
  entirely, because the popup already says what the token can and cannot do.

- **The dashboard no longer changes shape with the filter.** Narrowing the dates
  or switching scope used to redraw a different page: the chart disappeared when a
  range had no whole days in it, the pages card was missing until its answer
  arrived, a counter with nothing filed under it replaced the entire report with a
  sentence, and a card with no rows looked nothing like a card with rows. Every
  range and every scope now draws the same four tiles, the same chart frame and the
  same eight cards — what changes is the numbers in them. A card with nothing to
  report carries one `No visitors yet · 0` row, the chart frame stays put with
  `no visits yet` written in it, a figure with no answer shows `0` in the slot it
  always occupies, and an empty counter is a note above the report rather than
  instead of it.

- **The visitor dashboard was the width of a settings card, not of the window.**
  It rendered from inside the Settings row that opens it, and that row sits in a
  `.setting-group` carrying a `backdrop-filter` — and an element with one becomes
  the containing block for `position: fixed` descendants, so a panel asking for
  the whole window was measured against the card instead. It renders from the app
  shell now, which neither clips it nor re-bases it, and it starts where the
  sidebar ends rather than over it: the sidebar keeps its own width (240px open,
  68px collapsed, and absent in focus mode) and is measured when the panel opens.
  The shell defers it to idle, so a dashboard most visits never open arrives as
  its own 25 kB chunk instead of riding along in the first load.

- **The details popup now reads as a report rather than a wall.** It opens with
  four tiles across the top — everything GoatCounter has ever recorded, the
  selected range, today, and this month — and every number below them says what it
  counts ("unique visitors", not pageviews; "visitors each" over the page list).
  Every card carries a one-line footnote saying what its list is: search engines
  and referring sites, the country worked out from the request, the language the
  browser asked for. The referrer rows say what *kind* of referral each one is —
  referring site, search engine, campaign, or none at all — the way GoatCounter's
  own dashboard does. The app's own figure is given its denominator too: the same
  range for the whole GoatCounter site, because one site carries two apps and "12
  visitors" means something different depending on which of the two it is. Each
  list is twenty rows deep rather than ten, and a paragraph under the tiles says
  what a visitor is in GoatCounter's terms: one browser session, counted once per
  page, with crawlers ignored and ad blockers hiding a visit entirely.

- **The web app can be installed again — its manifest and service worker were
  404s on the deployed site.** GitHub Pages serves this app from a sub-path
  (`/deepwork/`), and the three files that make an app installable were written as
  root-absolute URLs: `/manifest.webmanifest`, `/icons/128x128.png` and `/sw.js`
  all resolved to the *domain* root, where they are somebody else's 404. With no
  manifest, Chrome and Edge have nothing to install, which is why no install icon
  ever appeared in the address bar; the service worker's pre-cache list (`/`,
  `/manifest.webmanifest`) failed on the same URLs, so the worker never finished
  installing and offline never worked either. Every one of those paths is relative
  now — resolved against the `<base href>` the build sets — so the same files work
  at a domain root (the desktop webview, `ng serve`) and under a sub-path. The
  manifest's `start_url`, `scope` and icon paths were absolute for the same reason
  and are relative too, and its `orientation` no longer demands portrait from a
  desktop-first app. The install instructions now say what each browser actually
  does, instead of describing a Chromium icon to everybody: Chromium has the
  address-bar icon, Safari installs from *File → Add to Dock*, and Firefox cannot
  install a web app at all.

- **The mini widget is always on top, and the always-on-top switch tells the
  truth.** Three things were wrong. The widget asked to be put on top *before*
  reshaping and showing itself, so the shape it ended up in was not the shape that
  was raised; that request is now the last thing done, after the window is on
  screen. The setting could also be turned *off* while the widget was up — from
  Settings or from the tray menu — which is the one state a widget cannot be in:
  the desktop layer now remembers that the window is the widget and will not take
  it off the top until it is a window again, and the tray's tick follows the
  window rather than the request. And the switch never checked anything: it
  reported what it had asked for rather than what the window did, so a desktop
  that cannot honour the request looked exactly like a switch that worked. The
  call is now followed by a read-back, and its answer is what the switch and the
  stored preference follow. That matters most on **Wayland**, where no application
  may raise its own window — the compositor decides the stacking order, `tao`
  records the same limitation
  ([tauri-apps/tao#1134](https://github.com/tauri-apps/tao/issues/1134)) — so the
  panel disables the switch there and says why, with the way round it:
  `WAYLAND_DISPLAY=` runs the app through X11/XWayland, where it works.

- **Four window permissions the app was already asking for were missing.** The
  capability list granted less than the code called: `scale-factor`,
  `is-maximized`, `current-monitor` and `monitor-from-point` were all refused, and
  every one of them was swallowed by a `.catch()` — so a maximised window came
  back from the mini widget un-maximised, and the "fit the restored window inside
  the monitor that owns it" rescue silently never ran, which is what keeps a
  window from being restored onto a screen that is no longer there. All four are
  granted now.

- **A task's Cancel and Create/Save buttons no longer fall below the window when
  the form is long.** The slide panel is exactly one window tall and the form
  inside it had no way to scroll, so with *Advanced options* open — which is how
  the edit panel always opens — the buttons ended up past the bottom of the
  screen with no way to reach them. The fields scroll inside the panel now, and
  the two buttons stay pinned to the bottom of it.

- **The install banner no longer covers the sidebar's collapse button.** The
  banner is fixed to the top of the window, and the app shell started underneath
  it: on a first visit, clicking the collapse chevron did nothing because the
  banner was on top of it. The shell now leaves the banner's height free, from one
  shared value, so the two cannot drift apart.

- **A habit can no longer be added without a name.** The Add button was bound to
  the form's validity, but the name field had no validator, so it was never
  invalid — the button stayed enabled and an empty one landed in the list as a
  blank card. The name is required (and must be more than whitespace), which is
  what the button was always reading.

---

## [2.0.17] – 2026-10-01

### Added

- **The card raised when a task is finished now says something worth reading.**
  Ticking a task off from the matrix has always raised a card — _Task completed_,
  with the task's title under it — while the two cards the timer raises have
  carried a line of their own since 2.0.14. The finished-task card now has one
  too, drawn from a third list of twenty-four lines written for this app
  (`TASK_QUOTES`), about the list rather than about the session: one item closed,
  one item shorter, and the small quiet win that a board is supposed to be made
  of. The list is walked one entry per finished task, so two tasks in a row never
  get the same sentence, and the count is kept by `NotificationService` rather
  than by the page that raises the card — so whichever surface raises it next
  draws from the same list in the same order.

  The card is deliberately **not** an alert: no tone, no repeat and no desktop
  notification. A task gets ticked off dozens of times a day, and the alert's
  machinery (a tone every minute until it is answered) is the fastest way to have
  the sound turned off. What it borrows is the shape — the news on one line, the
  encouragement on another, never glued into one sentence.

- **`docs/code-signing.md` now covers a scanner aggregator, not just Defender.**
  The 2.0.15 installer came back from VirusTotal at 1/71 — SecureAge's static ML
  engine alone, with the other seventy undetected. The page names what that is
  (one engine's opinion on the bytes of a small, freshly built, **unsigned**
  installer), what clears it (a false-positive report to the engine that flagged
  it, plus the certificate that settles every scanner at once), and what must not
  be done about it — renaming or repacking the file to move its hash, which is how
  a legitimate download starts looking like a dodgy one.

### Changed

- **The version is 2.0.17, in every place it is written down**, moved in one pass
  by `npm run version:bump -- 2.0.17`.

---

## [2.0.16] – 2026-10-01

### Added

- **A choice about what happens to work you did not finish.** DeepWork has
  always carried unfinished tasks forward: a task not ticked off stayed open, in
  the section for its own day, and the backlog only ever grew. It is now a
  setting — **Carry forward unfinished tasks**, under _Tasks_ in Settings. On,
  which is the default and the behaviour the app shipped with, nothing changes:
  work you did not get to keeps its place and stays open. Off, a task is closed
  automatically once its own day has passed — its deadline when it has one, the
  day it was written when it has not — so a Tuesday task left unfinished is
  marked done on Wednesday and the day it names means something again. Turning
  the switch off sweeps immediately rather than at tomorrow's start, because the
  switch is a statement about the backlog already in front of you; turning it
  back on stops the closing but does not reopen anything, which is the honest
  kind of undo (drag the cards back on the Tasks page).

- **The app now says what its analysis is, where the analysis is read.** The
  Analytics page has always done more than draw charts — every figure is paired
  with a plain-language reading of it, drawn from the sessions, tasks, habits and
  journal entries in the local database — and About → _DeepWork & updates_ now
  has an **Offline AI** card, plus a one-line _Analysis_ fact and an _Offline AI_
  pill on the Analytics header. All of it describes where the reading happens:
  on this machine, against your own records, with no account, no API key, no
  server of its own and nothing uploaded, pooled or used to train anything.
  The same sentence reaches the two places the app introduces itself outside its
  own window: the installer and the file properties of the built `deepwork.exe`
  (`shortDescription`/`longDescription` in `tauri.conf.json`), and the
  installable web app's description in `manifest.webmanifest`.

### Changed

- **The schema moves to version 10.** `010_carry_forward_tasks.sql` adds
  `carry_forward_tasks INTEGER NOT NULL DEFAULT 1`, so an existing database
  keeps the behaviour it had — carry forward — until someone asks for the other
  one. The value is repaired on read like the rest of the settings, so a
  hand-edited store cannot leave the choice holding anything but a yes or a no.

- **One door for the start-of-day housekeeping.** The four pages that could be
  opened first thing in the morning each ran their own `dailyReset()` and
  `generateRecurringInstances()`; the Tasks and Analytics pages ran neither. All
  six now call `TaskService.runDailyUpkeep()`, which closes what the calendar has
  closed, re-asks the day's quadrants and generates today's recurring instances,
  in that order — so a deep link opens the day the same way the boards do.

- **The version is 2.0.16, in every place it is written down**, moved in one pass
  by `npm run version:bump -- 2.0.16`.

---

## [2.0.15] – 2026-09-30

### Changed

- **The packaged app no longer carries a web inspector.** The `devtools` cargo
  feature is gone from `src-tauri/Cargo.toml`, which is the switch that carries
  the inspector into a _release_ build — `tauri-runtime-wry` only calls
  `with_devtools` behind `cfg(any(debug_assertions, feature = "devtools"))`, so
  what ships now has no inspect entry in the context menu, no `F12` and no
  `Ctrl+Shift+I`, on every platform. `npm run tauri:dev` is unchanged: debug
  builds get an inspector either way. The window's `"devtools": true` in
  `tauri.conf.json` is what a debug build reads and a release build ignores, and
  it is left there so the development loop keeps what the shipped app loses.

- **Inter and JetBrains Mono are shipped with the app instead of fetched from
  Google on every start.** `index.html` no longer links
  `fonts.googleapis.com`; the four subset files (two per family, variable
  weights, 172 kB) live in `src/fonts/` and are declared with `@font-face` in
  `styles.css`, hashed into the bundle by the build like any other asset. That
  removes two third-party requests from an app whose whole promise is that the
  user's machine is the only place anything happens, and it fixes the case the
  desktop build was quietly weak on: a machine that is offline, behind a proxy,
  or simply not allowed to reach Google used to draw its own UI in fallback
  fonts until — or unless — that request succeeded. Both families are SIL Open
  Font License 1.1, and the licences ship beside the app in `public/fonts/`.

- **The version is 2.0.15, in every place it is written down**, back on the 2.0
  line the releases are published under, written in one pass by
  `npm run version:bump -- 2.0.15`. The entries below this one describe changes
  that this build also carries.

### Added

- **`docs/memory-footprint.md` is current again** — the fonts and the inspector
  have moved out of its "levers not taken" table and into what the app does, and
  the measurement behind the numbers is reproducible from the script at the end
  of the page.

---

## [2.3.1] – 2026-09-30

### Changed

- **The webview lets go of its caches while DeepWork sits in the tray.** Asked
  why the app shows ~92 MB, the answer turned out to be mostly Chromium: measured
  on a running window, `deepwork.exe` holds 14 MB and the seven WebView2
  processes around it (browser, GPU, renderer, network/storage/audio utilities
  and the crash handler) hold the rest — a Tauri window _is_ a WebView2 window,
  and that is the floor it stands on. What could be improved is the state the app
  spends much of its life in: hidden next to the clock, where nothing is on
  screen but Chromium is still holding caches sized for a visible page. The
  window now asks WebView2 for `COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW` when
  it is hidden and `NORMAL` when it is restored
  (`set_webview_memory_target` in `src-tauri/src/lib.rs`, via
  `ICoreWebView2_19`). It is a **hint, not a suspension** — `TrySuspend` would
  stop the page's scripts too, and the timer that keeps counting in the tray is
  the whole point — and it is best-effort by construction: an older WebView2
  runtime, a window that has gone, or a refused call all do nothing.

- **The first suggestion — lazy routes — was already true**, and is now written
  down rather than re-checked every time it comes up: all eleven routes use
  `loadComponent`, the initial bundle is 68 kB, the matrix page's own strings are
  absent from it, and the 40-odd page chunks load as they are visited.

- **The version is 2.3.1, in every place it is written down**, written in one pass
  by `npm run version:bump -- 2.3.1`.

### Added

- **`docs/memory-footprint.md`** — the measurement above, what the app already
  does to stay lean (bounded log, no render loops, no service worker in the
  desktop build, no large assets), and the levers _not_ taken with their prices:
  `--enable-low-end-device-mode` (softens the crispness work), fewer blurred
  surfaces (the GPU process is the biggest single line), `TrySuspend` (stops the
  tray timer), quitting on close instead of parking in the tray, `devtools:
false` in the packaged build, self-hosting the two web fonts the desktop build
  currently fetches from Google at startup, and the rewrite a native toolkit
  would mean.

---

## [2.3.0] – 2026-09-30

### Changed

- **The alert's shake is fast now, whatever length it is set to.** Setting a
  _longer_ shake used to buy a _slower_ one: the animation spanned the whole
  configured time, so 2.2s was one lazy lean with four swings to fill, and 4s
  would have been the same lean dragged out twice as far. The length is the
  user's question — it has to outlast the tone — but the tempo was never the
  point, so the length is now _divided_ into swings of about 120ms (roughly eight
  a second, fast enough to read as "this, again" from across a desk and slow
  enough to see as motion rather than blur) and the stylesheet repeats one swing
  as many times as it takes: 0.7s is six quick swings, 2.2s eighteen, 4s
  thirty-three. The two numbers travel to the stylesheet as
  `--alert-shake-swings` and `--alert-shake-swing-ms`, re-spread so the total is
  still the chosen length to the millisecond, and `prefers-reduced-motion` still
  turns the whole animation off.

- **The version is 2.3.0, in every place it is written down**, written in one pass
  by `npm run version:bump -- 2.3.0`.

### Fixed

- **The same task no longer takes two cards on Today.** Reported from the app:
  "I added a task yesterday and added the same task today, and Today shows it
  twice." It did — and the cause was the rule, not the drawing. A task on today's
  list qualifies two ways: by its **own date** (dated today, or written today), or
  by the **star** ("Add to Today"), which is sticky by design because it is the
  user's own instruction — and which the quick-add dialog and the importer's
  _Add to Today_ column both set. So yesterday's copy was still on the list, and
  adding the same work again today put a second, identical card beside it. Today's
  list is now deduplicated by title, compared the way the importer compares them
  (trimmed, case-insensitive): the copy whose own date is today wins, because that
  is the one just written down and the one whose status is current, and the older
  copy is left untouched — it is still a task, still on the Tasks page under its
  own day. Nothing is deleted, and two different tasks are never merged. The rule
  lives in one place, `TaskService.todaysTasks()`, so the Today board, the
  dashboard's counter, the timer's task picker and the matrix rails cannot
  disagree about what the day holds.

---

## [2.2.0] – 2026-09-30

### Changed

- **How long the mini widget shakes for is a setting now.** The shake is the
  alert's repeat made visible, so its length is really a question about the
  _tone_ it is beating along with — the chosen ones run from 0.6s (ding) to 1.5s
  (bell) — and a fixed 2.2s was a guess at where that conversation ends.
  **Alert shake** in Settings offers 0.7s, 1.2s, 1.6s, 2.2s, 3s and 4s, from a
  fixed list like every other choice in that panel (migration
  `009_alert_shake.sql`, and `repairSettings` puts a hand-edited number back on
  the list). The widget reads it as the `--alert-shake-ms` custom property it
  takes with the alert's colours, and 2200ms stays the fallback, so nothing
  depends on the settings having loaded. The full window's card keeps its own
  short shake: it is in front of someone who is already looking at the screen,
  while the widget is out among other windows and is the one that has to outlast
  the sound to be seen at all.

- **The completion alert speaks its mind.** A finished session used to say only
  what happened ("Great work! Time for a short break."); it now also carries a
  line worth reading, from two lists of twenty-four written for this app —
  `FOCUS_QUOTES` for the end of a focus session and `BREAK_QUOTES` for the end of
  a break, because those are opposite instructions (step away, come back) and one
  list could not say both. The list is walked one entry per finished session
  rather than per repeat, so the sentence does not change under the user mid-read
  while the tone keeps coming back. The line is drawn **apart from the message**
  on every surface — a third `placement="attribution"` text line in the Windows
  toast, a paragraph after a blank line in the plugin and browser fallbacks, the
  indented rule and tint on the in-app card — which is the machinery the water
  reminder's quote already used. Nothing is copied from anywhere: the public
  quote APIs hand back random, largely off-topic lines, and a famous sentence is
  one misattribution away from being worse than none — every line here is written
  for this timer, this block and this desk, the same way `WATER_QUOTES` is.

- **The version is 2.2.0, in every place it is written down**, written in one pass
  by `npm run version:bump -- 2.2.0` rather than by hand.

---

## [2.1.0] – 2026-09-30

### Changed

- **The water reminder's system notification now waits to be dealt with.** On
  Windows it is posted as a **`reminder` toast with a long duration** — the one
  shape the shell has for "stay on screen until the user dismisses or answers
  this" — instead of the default toast that slides away after a few seconds and
  leaves the question in the notification centre for someone who has already
  moved on to something else. A nudge that disappears while the user is
  heads-down is a nudge that was never delivered, and the card behind it is
  already the one thing in the app that waits for an answer. The command tries
  the waiting toast first and falls back to a plain one, so a shell that refuses
  the scenario still gets told the glass is due; macOS, Linux and the browser
  build post the notification the way they always did, because their API has no
  duration to set.

- **Every notification now keeps its message and its motivational line apart.**
  The quote used to be a second sentence glued onto the message with a space, so
  a Windows toast, the notification plugin and the in-app card each rendered one
  run-on paragraph. `quote` is now a field of its own from
  `NotificationService.announce` all the way down: the Windows toast gives it a
  third `<text placement="attribution">` line — the toast's own smaller, muted
  style — the plugin and browser fallbacks get a blank line before it, and the
  in-app card draws it with the same indented rule and tint the water nudge card
  uses. The water reminder is the message that carries a quote today; anything
  else that gains one gets the separation for free.

- **The app's one-off notifications no longer share a handle with the completion
  alert.** A tagged post replaces the one before it, so a water reminder and an
  unheard completion alert were overwriting each other in the Action Center. Each
  message posts under its own handle now — `deepwork-water` and
  `deepwork-update` beside the alert's `deepwork-alert` — which is what the
  alert's repeats depend on and what the other two were taking away from it.

- **The mini widget's alert shake runs for 2.2 seconds, up from 1.2.** The shake
  is the alert's repeat made visible, so it has to last at least as long as the
  tone the user is hearing — and the longest of the chosen tones (the bell) runs
  for a second and a half, which the old shake stopped well short of. The extra
  time is spent on more swings at the tempo the shake already had rather than on
  stretching each one into a slow lean, so the widget stays on the tone's own
  beat for as long as the tone lasts.

- **The version is 2.1.0, in every place it is written down.** `package.json`,
  `package-lock.json`, `src-tauri/Cargo.toml` and its lock,
  `src-tauri/tauri.conf.json` and `APP_VERSION` all read **2.1.0**, written in one
  pass by `npm run version:bump -- 2.1.0` rather than by hand.

---

## [2.0.13] – 2026-09-30

### Changed

- **The Windows installer writes nothing outside its own folder — the startup
  prompt is gone, and with it the detection that quarantined 2.0.12.** Windows
  Defender blocked the 2.0.12 `-setup.exe` as
  **`Behavior:Win32/Persistence.A!ml`**, severity _Severe_, and quarantined the file
  before the install could finish. It was describing something real: the NSIS hook
  (`src-tauri/nsis/hooks.nsh`, wired up as `bundle.windows.nsis.installerHooks`)
  asked whether DeepWork should start with Windows and, on _Yes_, wrote
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\DeepWork` — and a freshly
  downloaded, unsigned installer writing a per-user `Run` value is the shape
  heuristics call persistence. A `Behavior:` detection is not a byte match that a
  submission can talk Microsoft out of: the code was doing the thing, so the hook
  and the file are gone. The **one-time first-run dialog** — which macOS `.dmg`,
  Linux `.deb` and `.AppImage` users have had all along, because no installer can
  show them a checkbox — is now the only place the desktop build offers "start with
  the system", next to "always on top" and "keep running in the tray", and the entry
  is written only when the user turns it on, by the app, after it is installed. A
  silent or passive install is no longer a special case, Tauri's uninstaller still
  deletes the `DeepWork` value, and `docs/code-signing.md` grew the section that
  tells a byte match from a behaviour match, plus what to do about a build that
  predates this change.

- **The version is now bumped by one command instead of by hand.**
  `scripts/bump-version.mjs` (`npm run version:bump -- x.y.z`, with
  `npm run version:check` to prove they agree) rewrites every file that spells the
  number out: `package.json` and its lock, `src-tauri/tauri.conf.json`,
  `src-tauri/Cargo.toml` and its lock, `APP_VERSION`, and the artefact names in
  `README.md`, `SETUP.md` and `docs/code-signing.md`. CI runs the check from the
  lint job, so the next release cannot ship a README that names last month's file.
  `CHANGELOG.md` is deliberately left alone: it is the record of the versions of
  the past, and rewriting it would erase that.

- **The version the installers report is 2.0.13, in every place it is written
  down.** `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` and its lock,
  `src-tauri/tauri.conf.json` and `APP_VERSION` (what the About page shows and what
  the update check compares against GitHub) all read **2.0.13**, so the number on
  the installer, in Apps & Features, in the window's product metadata, on the About
  page and in the release comparison are the same number.

---

## [2.0.12] – 2026-09-29

### Changed

- **The version the installers report is 2.0.12, in every place it is written
  down.** `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` and its lock,
  `src-tauri/tauri.conf.json` and `APP_VERSION` (what the About page shows and what
  the update check compares against GitHub) now all read **2.0.12**, so the number
  on the installer, in Apps & Features, in the window title's product metadata, on
  the About page and in the release comparison are the same number. They are five
  separate build systems and they do not read each other; that is why the version
  is written down five times and why the list is spelled out here.

- **The native widget's frame is rounded now, like the browser build's — the
  rectangle was the last thing that made the desktop build look like the odd one
  out.** The shrunken window was designed to fill its own window edge to edge with
  no rounding, because rounding it left the desktop showing at the four corners
  _behind a hairline the OS was drawing around the window_ — a rounded card inside
  a square outline, which is worse than either. That hairline is gone
  (`window_paint_widget_frame` repaints and extends the frame away while the widget
  is up), and the window has been created transparent since, so the corners really
  are empty now: the widget surface takes the same 18px radius in every build, the
  desktop shows through the four corners exactly as it does in the browser, and the
  browser build's floating panel no longer needs a radius of its own. `overflow:
hidden` is what keeps this the _frame's_ rounding: the ring, the bell and the
  buttons are clipped by the rounded surface rather than being rounded one by one.
  Windows 11 is also asked for rounded window corners directly
  (`DWMWA_WINDOW_CORNER_PREFERENCE`), which is the belt to the CSS's braces on a
  platform that can round a window itself. Held down by
  `tests/unit/visual-crispness.spec.ts`, which now asserts the radius is on the
  widget itself and not only on the browser panel.

- **The installer no longer fetches the WebView2 bootstrapper while it runs.**
  Tauri's default (`downloadBootstrapper`) has the NSIS installer reach out to
  Microsoft, download an executable and run it — which is the shape of a dropper,
  and it is one of the things a heuristic scanner scores a small unsigned
  installer on. The bundle now carries Microsoft's signed bootstrapper inside it
  (`bundle.windows.webviewInstallMode` = `embedBootstrapper`), so the install also
  works offline. `docs/code-signing.md` grew the section this belongs to — what
  SmartScreen's "unrecognised app" dialog is versus a real Defender detection, how
  to tell them apart on the machine that blocked the install, the
  [submission portal](https://www.microsoft.com/en-us/wdsi/filesubmission) that
  gets a wrong detection removed from the definitions for everyone, and the local
  "Run anyway"/`Unblock-File` steps that get one machine moving in the meantime.
  None of it replaces a certificate: SmartScreen has no per-file appeal, and a
  signature is the only thing that removes the warning for the next person.

- **A completion alert now repeats in three ways at once, and the desktop is one
  of them.** The alert used to repeat the tone and the in-app card and leave the
  system notification where it was, on the reasoning that the OS keeps its copy
  until the user clears it. That reasoning holds for a message and fails for an
  alert: a notification sitting in the Action Center is one nobody is looking at,
  which is exactly the state a repeating reminder exists to interrupt. So every
  repeat posts the notification again — **under the alert's own tag**, so Windows
  replaces the notification it is already holding instead of stacking one copy per
  interval, and the body carries a count (`Reminder 3 · Great work! Time for a
short break.`) so the replacement is something new to read. The plugin's desktop
  path cannot do this at all: it posts through `notify-rust`, which has no tag to
  post under, so the shell grew a small `alert_notify` command that builds the
  toast directly (`tauri-winrt-notification`'s WinRT layer, `src-tauri/src/lib.rs`)
  — silent, because the alert's tone is the app's own Web Audio. Non-Windows
  desktops still go through the plugin, and the browser build uses the
  Notification API's own `tag`.

- **The alert stopped being one colour, and started moving the whole widget.** One
  fixed blue was the right answer to "make it comfortable to look at while it
  waits" and the wrong one to "make it say _again_": a colour already on screen
  cannot re-announce anything, and neither can a motion happening inside a 136x76
  panel that is otherwise still. The alert now walks a **twelve-entry palette**
  (`ALERT_COLOURS`), one entry per repeat — sky, aqua, mint, lime, butter, amber,
  apricot, coral, rose, orchid, violet, indigo — each a pastel accent over a very
  dark surface of its own hue, so nothing is a saturated primary and no surface is
  a neutral black. Every hairline, button fill and focus ring is that accent at a
  lower alpha, derived rather than hand-copied. Both surfaces the alert owns read
  the same entry off the same pulse: the **mini widget** (surface, ring, bell and
  all four buttons) and the **full window's card**, so the same repeat is the same
  colour in both places. The motion moved from the ring to the **whole widget** —
  translate plus a rotation under 1.5°, never a scale, because the ring is drawn at
  its own size so nothing resamples it — and the card shakes with it, on the entry
  animation it already replays every time the service raises it again. The first
  entry is the blue the alert has always worn, so nothing changes until the second
  tone; under `prefers-reduced-motion: reduce` the shake is still switched off and
  the colour, which is the part that carries the meaning, is kept. Held down by
  `tests/unit/alert.constants.spec.ts` (the palette's length, its legibility and
  the one-entry-per-tone mapping), `tests/unit/notification.service.spec.ts` (the
  repeats, the tagged desktop post and the plugin fallback),
  `tests/unit/mini-widget.component.spec.ts`, `tests/unit/toast.component.spec.ts`
  and the alert test in `tests/e2e/mini-widget.spec.ts`, which drives a session to
  completion in a real browser and checks the panel itself is the thing animating.

- **The installers now name their publisher, and the way to sign them is written
  down.** Windows shows _Unknown publisher_ on the installer because it is
  unsigned — checked directly: `Get-AuthenticodeSignature` reports `NotSigned` for
  both the NSIS and MSI bundles. That line comes from the Authenticode signature
  and nothing else, so it cannot be fixed from inside the app; what could be fixed
  is everything that reads _metadata_ instead. `bundle.publisher` was unset, and
  Tauri was falling back to the second part of the identifier — `deepwork` — so the
  installer, Add/Remove Programs and the file properties now carry **Rajat Malik**,
  along with a copyright, a homepage, the Productivity category and short and long
  descriptions. `docs/code-signing.md` is the runbook for the part that needs a
  certificate: what a self-signed, OV, EV or Azure Trusted Signing certificate
  shows the user, the exact `tauri.conf.json` for a local certificate store or a
  cloud signer (including the `TAURI_CONFIG` merge for CI runners), how to verify a
  build before publishing it, and the two things worth doing while unsigned — a
  SHA-256 checksum next to each asset and a release note pointing at the tag and
  the CI run behind it.

- **The mini widget now changes colour when a session ends, rocks while it
  waits, and settles back once you deal with it.** An alert that has to be
  answered is worth noticing from across the desk, not only by someone already
  looking at a 136x76 rectangle, so a finished session turns the whole widget
  blue — the surface goes to a deep `#0d1b2a`, and the ring, the bell and the
  four buttons all take the same cool `#7dd3fc`. It is one colour rather than the
  session's gradient over it, because a teal circle on a blue box is a clash; and
  a cool, low-saturation blue rather than the amber this started as, because the
  alert may sit on screen unanswered for a long time and a hot colour is the one
  that stops being easy on the eyes. A colour that is already on screen cannot
  say _again_, though, so the widget also **moves on every tone**: the ring leans
  3px off centre and back over 0.7s, on the exact beat of the sound the user is
  hearing (`NotificationService` publishes a pulse per raise, and the widget
  alternates two identical rock animations because alternating names are what
  restart a CSS animation) — and nothing at all for anyone whose system asks for
  reduced motion, who keeps the colour, which is the part that carries the
  meaning. The change is a transition and not a cut — 450ms on the surface and
  the buttons, the ring's own 0.4s stroke crossfade — and answering it (the bell,
  play, skip, stop, or the card in the full window) puts the widget's own colours
  back. Held down by `tests/unit/mini-widget.component.spec.ts`,
  `tests/unit/notification.service.spec.ts` and the alert test in
  `tests/e2e/mini-widget.spec.ts`, which drives a session to completion and checks
  the surface really does change colour, that the ring is really rocking, and that
  both go back.

- **The white line around the mini widget is gone.** The widget had no border of
  its own — but Windows draws a hairline border around _every_ top-level window,
  decoration-less and transparent ones included, and colours it from the system:
  on a light setup that is a white line, which around a 136x76 widget reads as a
  frame the app never drew. Entering the widget now repaints that border in the
  widget's own surface colour (`DWMWA_BORDER_COLOR`, via the new
  `window_paint_widget_frame` command and `windows-sys`), so it disappears into
  the surface, and leaving the widget hands Windows its default back. Windows 10
  does not know the attribute and keeps the frame it always had; everywhere but
  Windows the call is a no-op.

- **The mini widget's ring now fills the way the Dashboard clock does.** The two
  progress surfaces read the same session from opposite ends — the Dashboard
  clock's arc grew as the session ran, while the widget's ring started complete
  and drained — so side by side they looked like they were running in different
  directions. Both read the one value now (`TimerService.progress`, 0 at the
  start and 1 when the time is up; the second computed, `remainingProgress`, is
  gone), so the widget's ring starts empty, fills clockwise at the same speed as
  the full window, and closes into a whole circle when the session ends.

- **The water reminder only counts the time DeepWork is running.** The cadence
  followed the wall clock, so the interval kept "elapsing" while the app was
  closed: the moment you opened DeepWork again — or started the PC — the first
  pass saw an overdue cadence and asked for water immediately, which reads as the
  app having run without you. It now keeps a heartbeat (`deepwork.water.lastAlive.v1`,
  refreshed by every pass of the loop and once more when the loop stops) and, on
  the first pass of a run, folds the time it was away into the last reminder's
  instant: the cadence resumes exactly where it stopped, so a reminder that was
  due 20 minutes into the time you were away arrives 20 minutes after you come
  back rather than on the doorstep. A store with no heartbeat to go by (written
  before this rule) counts the whole gap as time away, which costs one interval
  and never a reminder on the doorstep. What is _not_ changed is a machine that
  merely slept with the app still open: that still gets one reminder when it
  wakes, as it always did. Held down by `tests/unit/water-reminder.service.spec.ts`.

- **The mini widget is now a solid rectangle instead of a rounded card.** The
  widget was drawn as a rounded card inside its (rectangular) window: the window
  is transparent, so the four corners of the card were the desktop showing
  through — which on a light desktop reads as a dark box wearing a white border,
  with the OS still drawing its own rectangle around it. Rounding the card can
  only ever produce that mismatch, because the shape outside it belongs to the
  window, not to the app. The surface now fills its window edge to edge and is
  fully opaque, so the widget's colour reaches its own edge and nothing behind it
  can tint a corner; the hairline inset edge is unchanged. The browser build's
  floating panel keeps its 18px radius, because that one really does float over
  the app rather than being a window. A genuinely rounded widget would mean
  asking Windows to round the _window_ (`DWMWA_WINDOW_CORNER_PREFERENCE`) and
  matching the card's radius to the system's — a Windows-only change, noted in
  `specs/008-visual-crispness` and not done here.

- **Closing the window now parks DeepWork next to the clock instead of quitting.**
  A click on the X used to end the whole app — mid-session, mid-cadence — which is
  the one thing that cannot be taken back: the window is easy to reopen, a focus
  session that was quit by accident is not. The close button now hides the window
  and leaves everything running — the timer keeps counting, the water reminder
  keeps reminding, and the Pomodoro alert rings as usual — with the tray icon (one
  click, or **Show** in its menu) bringing the window back. **Exit** in the tray
  menu is what quits completely, and it always does, whatever the setting says, so
  a window that hides is never a window that cannot be closed. Anyone who prefers
  the old behaviour gets it back with the new **Desktop Behaviour → Keep running in
  the tray** switch (on by default, stored as `tray_behavior` — a column that has
  been in the schema since the first build without anything ever reading it —
  flipped to its new default by migration `008_close_to_tray.sql`). The switch is
  in all three places the other desktop preferences live, carries its own ⓘ
  explainer, and is inert in the browser build, where there is no tray to hide
  into. Held down by `tests/unit/desktop-prefs.service.spec.ts`,
  `tests/unit/desktop-prefs-panel.component.spec.ts`, and `cargo check` for the
  window event handler.

- **A finished session can now be answered from the mini widget — and its system
  notification is posted once instead of every minute.** The alert that rings until
  it is answered is the behaviour the app is built on, and it stays; what was wrong
  was _where_ it could be answered. The only control that ever stopped it was the
  close button on the card, and the card is not on screen while the window **is**
  the widget — so the case that actually happens went wrong: the session ended
  while DeepWork was shrunk, the tone rang every interval, and the whole window had
  to be brought back and the card closed by hand before it stopped. Shrinking the
  window is how the user got to the widget in the first place; it cannot be the
  thing that makes the alert unstoppable. The widget grew a control cluster to
  answer it — **play/pause, skip, stop and expand** on a 2×2 grid, 136×76 instead
  of 120×76 so the buttons stay a comfortable 24px — and while an alert is ringing
  the ring's halo breathes, the countdown gives way to a **bell**, and one press on
  it silences the tone and leaves the timer exactly as it was. Play, skip and stop
  each answer the alert too, because starting the next session _is_ the answer most
  of the time; expanding deliberately does not, so the card is there to be read
  when the window comes back. The alert's OS half is now posted **once** per
  completion rather than once per interval: Windows and macOS keep it in the
  notification centre until the user clears it, so a second copy every 60 seconds
  was stacking duplicates of a message that was already on the desktop. What
  repeats is what insists — the tone and the card — and it repeats exactly as far
  as the user's configured interval. Held down by
  `tests/unit/notification.service.spec.ts`, `tests/unit/mini-widget.component.spec.ts`
  and `tests/e2e/mini-widget.spec.ts`, which drives the real panel in a browser and
  runs a session to completion with Playwright's clock to prove the alert is
  answered without the window ever expanding.

- **Restoring the full window from the mini widget can no longer leave it hanging
  off the screen.** The widget is dragged anywhere — across monitors, onto a
  second display of a different size or DPI scale, anywhere — and the geometry the
  window grew back to was measured in a different place and time: a maximised
  window's frame is wider and taller than the screen it was maximised on, and a
  display the window was last on may not even be plugged in. Growing back to those
  numbers unexamined is how the restored window ended up with its title bar above
  the top of the desktop, where it cannot be dragged or closed, and the maximise
  button had to be pressed to rescue it. The wanted geometry is now fitted inside
  the work area of the monitor that owns it first — capped to that desktop and
  slid in from whichever edge it overhangs — which is a no-op to the pixel for a
  window that already fits, and a window that was maximised when it shrank comes
  back maximised instead of merely screen-sized. The rule lives in
  `src/app/core/utils/window.util.ts` (`fitInsideWorkArea`) and is pinned down by
  `tests/unit/window.util.spec.ts`.

- **A drink can now be counted at 30, 50, 70 or 90 ml.** **Settings → Water
  Reminder → One drink counts as** started its list at 100 ml, which is a rounding
  error that grows: a mouthful from a small or stemmed glass counted as 100 ml
  makes the day read several times fuller than it was, and the reminder then
  nags about a day that never happened. The list now runs 30, 50, 70, 90, 100,
  150, 200, 250, 300, 400, 500, 750 or 1000 ml, so the small end is offered
  rather than rounded. Stored values, the repair of out-of-list values and the
  default (500 ml) are unchanged.

- **A water reminder that lands while DeepWork is minimised no longer drags the
  window back.** Shrinking DeepWork into the mini widget is the user saying "I am
  working elsewhere", and the full window jumping over what they are doing an
  hour later is not a reminder, it is an interruption. So the reminder reads the
  window before it speaks: **minimised**, it rings, counts the glass at the
  configured size and says so in the notification — "500 ml is in today — the
  window stayed out of the way" — leaving the widget exactly where it is;
  **a full window**, even one sitting behind another app, behaves as it did, with
  the card, the quote and the two answers. The new **Settings → Water Reminder →
  While minimised** switch (on by default, stored as `water_auto_log_when_minimized`
  by migration `007_add_water_autolog.sql`) turns the shortcut off for anyone who
  would rather be asked in both cases. A _Test_ never counts anything, whichever
  window is in front.

- **The clock card no longer grows a scrollbar.** Everything inside it was sized
  from the window while the card itself is a fixed shape, so three everyday
  things pushed the dial and the buttons past its height and the card scrolled to
  compensate, right down the middle of the timer face: linking a task to the
  timer (which adds the dropdown row), a window narrower than 1024px (where the
  timeline stacks underneath and takes a slice of the row), and a screen 1600px
  or wider (where the card's padding grows). The card clips instead of
  scrolling, and the dial now takes whatever height is left over by the task row
  and the controls — capped at its usual 340px, so it is the same size it always
  was; only a card that genuinely cannot hold it shrinks it. The row itself grew
  by the 120px the roomier large-screen padding needs, so the dial does not pay
  for that either. Verified in a browser at 800×600, 1024×768, 1200×800,
  1440×900, 1920×1080 and 600×800: no scrollbar in the card at any of them.
  `tests/unit/dashboard.component.spec.ts` holds the rule down.

- **The water reminder now asks, and waits for an answer — and offers glass sizes
  and cadences that fit a real day.** A silent system notification is easy to
  miss on a busy desktop, so the reminder is now a card that carries a
  motivational line, the glass and the day so far, and two answers: **Yes, I
  drank …** logs a drink at the configured size and **Not now** closes it. It
  rings with the alert tone the user chose — the same **Notification sound**
  setting and the same tray mute switch as the Pomodoro — never borrows the
  Pomodoro's toast, and nothing else closes it: no timeout, no stray click. That
  also means the cadence is honest — while a question is unanswered the loop
  arms nothing new, and the next reminder is a
  full interval after the answer rather than one that was already due. The window
  is brought forward while the card is up (out of the mini widget, and above
  other windows) and handed back to the user's own always-on-top preference
  afterwards; the system notification carries the same line, so the quote is not
  lost on someone who only sees the OS popup. The lists grew at both ends too:
  **every 15, 20, 25, 30, 45, 60, 90, 120 or 180 minutes** instead of a
  half-hour floor, and **100, 150, 200, 250, 300, 400, 500, 750 or 1000 ml** per
  drink instead of starting at 250 — a sip and a full bottle are both "a glass",
  and the app no longer rounds the user's to something else.

- **Everything is sharp now: whole-pixel type, blur-free shapes, and a widget
  that is a rounded card instead of a box.** The minimised widget's countdown
  circle had three separate problems, and all three were in the code. Its SVG
  carried the class name `ring`, which Tailwind — whose content detection scans
  the project for anything that looks like a utility class — answered by
  generating its own `ring` utility: one 1px `currentColor` box-shadow, drawn as
  a pale square exactly the size of the SVG box. That is the box that appeared
  around the circle. The ring and the Dashboard clock were also drawn through
  `feGaussianBlur` filters, which fuzzed the stroke, the gradients and the
  filter's rectangular region, and the countdown was set in fractional rem
  (0.72rem = 11.52px), which lands glyph stems on half pixels. The widget is now
  a transparent, round-cornered window (`tauri.conf.json` plus a
  `widget-transparent` class claimed only while the widget is open), the ring is
  drawn at its own size with a 6px stroke and a wide faint halo instead of a
  blur, and Tailwind is imported with `source(none)` so hand-written class names
  can never pick up a utility rule again. Across the rest of the app: every
  `font-size` is a whole pixel on one 10–32px ladder (no label under 10px),
  radii snap to a single ladder, card and panel borders carry enough alpha to
  read as edges, the muted text colours clear 4.5:1 against the background,
  `:focus-visible` draws one app-wide ring, glows on icons and text are gone
  (duplicate strokes and surface glows remain), and sliders and checkboxes take
  their colour from the theme. `tests/unit/visual-crispness.spec.ts` holds each
  rule down as a source invariant, so a new fractional font size, a new blur
  filter, a new bare utility class name or a non-transparent window fails the
  suite.

### Fixed

- **A finished session is announced wherever the user is, whatever kind of session
  it was.** The alert — tone, card and system notification — was raised by the
  _Dashboard component_, so it only ever happened while that page was the one on
  screen: a focus session that ran out while the user was on Tasks, Calendar or
  Settings, or in the mini widget (which can be opened from any page), finished in
  complete silence. Nor was it specific to one session type — focus, short break
  and long break all went through the same page-bound call, which is why a 5:00
  break "did not play any sound" while nothing about breaks looked wrong. The
  alert is now raised by `TimerService` where the session actually finishes, so
  it cannot depend on which page is open again, and the permission ask moved with
  it (to `App`, once at startup, instead of on the Dashboard's own init). Held down
  by `tests/unit/timer.service.spec.ts` (all three types, and silence for a
  session the user skipped or stopped) and by the new e2e case in
  `tests/e2e/full-cycle.spec.ts` that walks a whole cycle with the Tasks page
  open, checking the card for each of focus, short break and long break.

- **The white line around the mini widget is really gone.** The frame Windows
  keeps around every top-level window was previously only _recoloured_ — the
  widget's own surface colour, through `DWMWA_BORDER_COLOR` — which left the
  hairline visible wherever that attribute is not what the border is drawn from
  (reported on Windows 11 25H2, build 26200). The band itself is now taken away:
  `DwmExtendFrameIntoClientArea` with -1 margins pushes the client area over the
  whole window, and `DWMWA_BORDER_COLOR` = `DWMWA_COLOR_NONE` tells Windows 11 to
  draw no border at all. Nothing white is left along the top, bottom, left or
  right of the 136x76 rectangle, and leaving the widget hands the ordinary frame
  back. Both calls log their result (`widget frame: widget=true border=… frame=…`),
  because "the line is still there" and "the call never took" are otherwise
  impossible to tell apart.

- **A task imported for a future date stays on that date instead of arriving on
  today.** A sheet row dated tomorrow came in as a task for today: _any_ task
  written today counted as today's work, so the date the user typed was thrown
  away the moment the file was read. A task's date now decides the day it belongs
  to — today, tomorrow, or the month after — and the Tasks page opens the section
  the row landed in, so an import for the rest of the week fills the week instead
  of piling onto today (`TaskService.isOnToday`, read by `todayTasks`,
  `todayBoardTasks`, the dashboard and the matrix lists). Two rules go with it: an
  **overdue** task still shows on today, because it is still on the user's plate,
  and **Add to Today** always wins, because that is the user asking by hand. The
  template's `Add to Today` column now defaults to **No** for the same reason —
  the pre-filled deadline already puts a row typed today on today's list, so the
  old `Yes` default only ever dragged the later-dated rows back onto today. Held
  down by `tests/unit/task.service.spec.ts`, `tests/unit/task-import.service.spec.ts`,
  `tests/unit/task-import.mapper.spec.ts` and the template's own assertions.

### Added

- **A water reminder, and the day's tally on the Dashboard.** DeepWork can now
  nudge the user to drink water through their working hours, and count what they
  drink. **Settings → Water Reminder** asks three questions, and every answer is
  a fixed choice rather than a field to type: the **working hours** it may fire
  in (from/to, 09:00–18:00 by default), **how often** (30, 45, 60, 90 or 120
  minutes), **what one drink counts as** (250, 500, 750 or 1000 ml, 500 by
  default) and the **daily target** (1.5–3 L, 2 L by default) — a typo ("6
  minutes", "12 ml") is a reminder nobody wants, so there is nothing to type.
  The nudge is a **system notification** (`NotificationService.announce`), not
  the Pomodoro's in-app toast, and it respects the window: quiet outside the
  hours, one full interval to the first reminder rather than an immediate one,
  the last one remembered across restarts so it is never repeated, and exactly
  one nudge after a laptop has been asleep through half the day. The Dashboard
  gains a water card — today's total against the target, the number of drinks,
  when the last one was, what the reminder is doing next, a **+ 500 ml** button
  at the configured glass size and an **Undo** for the one logged by mistake —
  reading the same `WaterService` the reminder quotes, so the number on screen
  and the number in the notification cannot disagree. Each drink is a row in a
  new `water_intake` table (migration
  `006_add_water_intake.sql`), so the total is a sum and a mistake can be taken
  back, the browser build's `localStorage` log is pruned to today on every read
  so it cannot grow without bound, and the reminder loop is a **single
  self-re-arming timeout** — `start()` is idempotent, a manual tick cannot double
  it, and `stop()`/`ngOnDestroy` clear it — with no lists, listeners or DOM held
  between ticks. (`src/app/core/services/water.service.ts`,
  `src/app/core/services/water-reminder.service.ts`,
  `src/app/shared/components/water-card/`, `src/app/core/utils/water.util.ts`,
  `src/app/core/constants/water.constants.ts`)

- **Updates install themselves: the app checks on startup, tells you, and does it
  when you say yes.** The startup check used to end at a pill next to the version
  in the sidebar. Now, when a newer release exists, DeepWork sends one **system
  notification** ("DeepWork v2.1.0 is available") and shows a card in the corner
  with an **Update** button. Pressing it downloads this machine's installer —
  Windows `.exe`, macOS `.dmg`, Linux `.deb`/`.rpm`/`.AppImage`, preferring the
  package the system's own installer can replace — with a live progress bar, and
  then starts it: the Windows setup runs and DeepWork closes behind it so its
  files can be replaced, the macOS disk image is opened so DeepWork can be
  dragged into Applications, and on Linux the package manager or the AppImage
  itself is launched. The download is done by the Rust side
  (`src-tauri/src/updates.rs`) because a webview request to a release asset is
  blocked by CORS, and it is started with `curl`, which every desktop already
  has. Only `https` links to `github.com` are accepted, the file name is
  sanitised so it cannot leave the update folder, and only a file this app wrote
  there can be started. The notification is sent once per version and the card
  can be waved away with **Later** — remembering that version, not the feature —
  so the next launch is quiet until something newer is published. In the browser
  build there is nothing to install, so the same button hands the download to the
  browser. (`src-tauri/src/updates.rs`,
  `src/app/core/services/update-prompt.service.ts`,
  `src/app/shared/components/update-prompt/`)

- **About the developer, and a check for the latest release.** The app now says
  who builds it. A new **About** page — at the foot of the sidebar, with the
  version badge as a second way in — has two tabs. **About the developer**
  introduces Rajat Malik (senior lead software architect, 16+ years of building
  software across energy, mobility, parcel and other domains) and sets out the
  ways to work together: a full-time senior or lead role, contract or freelance,
  part-time and fractional, hourly consulting, speaking and workshops, or
  end-to-end delivery. It closes with every way to get in touch: email,
  portfolio, LinkedIn, GitHub, WhatsApp and Medium. All of that copy lives in
  `src/app/core/constants/about.constants.ts`, so the wording can change without
  touching the layout.

- **Check for updates, straight from GitHub releases.** The second tab answers
  whether a newer DeepWork exists and answers honestly: _a newer version is
  available_ (with its version, date, release notes and the installer for this
  machine — Windows `.exe`, macOS `.dmg`, Linux `.deb`/`.AppImage`), _you are on
  the latest release_, _you are running ahead of the releases_ (a development
  build) or _could not check_ with the reason (offline, rate-limited, no releases,
  unreadable tag). It reads the release list rather than `/releases/latest` and
  takes the highest version it can parse, so a pre-release or a release published
  out of order cannot hide a newer build. The answer is cached for six hours to
  stay inside GitHub's 60-requests-an-hour budget, the startup check is never
  awaited so a slow network cannot delay the window, and nothing about the machine
  is sent. When something newer exists, the sidebar shows an **Update** pill.
  (`src/app/core/services/update.service.ts`, `src/app/core/utils/version.util.ts`,
  `src/app/core/utils/release.util.ts`, `src/app/pages/about/about.component.ts`)

- **Where else to get it: the web app, and the installers for the other two
  platforms.** The same tab now lists every way to run DeepWork — the browser
  build at `malikrajat.github.io/deepwork`, and the Windows, macOS and Linux
  installers — so a user on one machine can see the app is available on the
  others and download it without leaving the page. Each installer row is
  resolved against the newest release the page has already fetched (no second
  request, no link that can go stale), the row for the machine you are on is
  marked **This device**, and a platform a release carries nothing for links to
  the releases page instead of to a file that does not exist. The platform list
  lives in `src/app/core/constants/downloads.constants.ts`, and the web app's
  address is derived from the repository in `app-info.constants.ts`.
  (`src/app/core/constants/downloads.constants.ts`,
  `src/app/core/services/update.service.ts`, `src/app/pages/about/about.component.ts`)

- **Outward links now open in the real browser.** Inside the desktop webview a
  `target="_blank"` link is swallowed — the new-window request is denied — so an
  "email me" or "visit my website" button would have done nothing at all. The
  Angular layer hands the URL to a new Rust command, `open_external_url`, which
  opens it with `explorer`, `open` or `xdg-open`; only `http`, `https` and
  `mailto` are accepted, and control characters are refused. In a browser build
  the anchor is left alone, so `target="_blank"`, middle-click and "copy link
  address" keep working exactly as the browser intends.
  (`src-tauri/src/opener.rs`, `src/app/core/services/external-link.service.ts`,
  `src/app/shared/directives/external-link.directive.ts`)

- **Diagnostics: five small log files, and one button that opens them.** DeepWork
  now writes down what it was doing — every warning, error, crash and failed
  request, from the window, the network, the app and Angular alike — so a problem
  on a machine nobody can sit in front of is still something you can read
  afterwards. The log folder holds `deepwork.log` (everything, in order),
  `system.log` (app, window, tray and OS events, plus stray warnings), `flow.log`
  (pages, timer, imports, exports), `crash.log` (panics, unhandled errors,
  Angular errors, `console.error`) and `network.log` (failed requests, offline and
  online). Every file rolls over at 512 KB and keeps five archived generations, so
  the folder can never grow past roughly 15 MB. **Settings → Logs &
  Diagnostics** opens the folder in Explorer, Finder or the Linux file manager,
  shows the path it opened, lists what each file holds, and copies the last 300
  lines plus the environment they happened in. A Rust panic is written even when
  the logger never came up, and Angular's own errors now reach `crash.log` through
  a dedicated `ErrorHandler` instead of only the console.
  (`src-tauri/src/logging.rs`, `src/app/core/services/log.service.ts`,
  `src/app/shared/components/logs-panel/`)

- **CI: lint, format, unit tests and a build on every push and pull request.** A
  new workflow (`.github/workflows/ci.yml`) runs ESLint, Prettier over the files a
  change touches, the Vitest unit suite (with the coverage report uploaded as an
  artifact), the Angular production build (uploaded as a downloadable artifact)
  and `cargo fmt --check` for the desktop side. The same stages are available
  locally: `npm run lint`, `npm run format`, `npm run format:check`, `npm test`
  and `npm run verify` (lint, tests and build in one go).

- **CI: end-to-end tests, installers for all three platforms, and a coverage
  gate.** The pipeline now also runs the Playwright suite (`npm run e2e`, which
  starts the app on port 4202 itself) and, on pushes to `main`, tags and manual
  runs, builds the real installers in a Windows/Linux/macOS matrix —
  `.msi`/`.exe`, `.deb`/`.rpm`/`.AppImage` and `.dmg`/`.app`, each uploaded as an
  artifact with the Rust build cached. The e2e job reports rather than blocks
  while 19 of its expectations still describe the pre-refactor pages. Coverage is
  now measured over **every** file in `src/app` (nothing can hide by never being
  imported) and enforced in `vitest.config.ts`: nothing may drop below the level
  the suite reaches, and `src/app/core/utils/**` must hold 90%. Every run prints
  the distance to the 90% goal (`npm run coverage:summary`).

- **Unit tests for the logic layer: 471 → 556 tests, coverage 35.6% → 47.65% of
  the whole app.** The insights engine (analytics, streaks, heatmap levels, the
  plain-language takeaways) went from 0.3% to 98.8%, the CSV export helpers from
  7% to 95.5%, and `src/app/core/utils` as a whole now holds 90.7% statements /
  92.4% lines — the layer the 90% gate is set on. The day planner, the timeline
  helpers, the export ranges and the activity stamps are covered too. Writing
  those tests turned up one real defect: two tasks dropped on the same slot could
  come back in either order, because the block sort used a comparator that never
  returned "equal" for two focus blocks; the owner of a slot is now deterministic.

- **Add a task for today from anywhere.** A floating **Add task** button lives in the app
  shell, so it is on every page (Dashboard included), and `Ctrl+N` opens it from anywhere
  (`QuickAddComponent`). The dialog asks for the one thing that matters — a **title** — and
  states plainly what it will save (P3 Medium · deadline today · no quadrant · no repeat · on
  the Today list) and the limits (title 120 / description 2000 characters), with the
  description, priority, deadline and quadrant behind **Advanced options**.

- **The Tasks board is now filed by date, and the dates fold away.** The Jira-style
  board is unchanged — the same To Do / In Progress / Done columns, the same drag &
  drop, keyboard moves and card details — but it now sits inside Outlook-style
  collapsible sections: `Today`, `Tomorrow`, `Later this week`, `Next week`, `Later
this month` and the months ahead, then `Yesterday`, `Earlier this week`, `Last week`,
  `Earlier this month` and the months behind, with `Expand all` / `Collapse all` in the
  toolbar. A task is filed under **its own date** (its deadline, else the day it was
  written) rather than the day it was last touched, so dragging a card to Done leaves it
  in its section instead of firing it into Today. Each header carries the section's task
  count and a "done" count; Today opens first, the rest unfold on click, and a search
  opens every section it matched. A task you add or import opens its own section too, so
  a deadline in another month never looks like a task the app lost. The rules live in
  `src/app/pages/tasks/task-date-groups.view.ts`.

- **Mini widget: the window's own minimise button now shrinks into it, with a
  countdown ring and no title bar**
  - Pressing the **system minimise button** on the window (or `Win`+`↓`, or the
    taskbar's _Minimise_) now produces the mini widget instead of burying the app in
    the tray. Windows reports a minimise as a 0x0 resize; the Rust layer forwards it
    as `deepwork:minimize` and `UiService` un-minimises and reshapes the window, so
    the timer stays visible from any page — not just the dashboard.
  - The widget has **no title bar**: `setDecorations(false)` on the way in and back
    on the way out, so there are no minimise/maximise/close buttons on a 120×76
    frame. The expand arrow inside it (or `Esc`) is the way back to the full window,
    and the widget body is draggable wherever the user wants it.
  - The running time now sits inside a **colourful countdown ring**: complete when a
    session starts, draining second by second, gone when the time is up, and refilled
    for the next focus block or break. Each session type gets its own gradient
    (focus violet→cyan, short break cyan→emerald, long break emerald→violet).
  - A **play/pause button** in the widget starts or pauses the session without
    expanding back to the full window.
  - The widget moved from the dashboard template to the app shell
    (`app-mini-widget`), because the OS minimise button can fire from any route.

- **Starting with the system opens the normal DeepWork window**
  - "Start with system" no longer hides the app in the tray (and no longer opens the
    mini widget either): it opens the usual DeepWork window at its usual size, so the
    app is not forgotten at the start of the day.
  - A login launch only differs in _how_ it opens — no focus stealing, since the user
    is usually mid-something right after signing in (`restore_in_background` in
    `src-tauri/src/lib.rs`). The system-tray icon is unchanged.
  - System minimise still turns the window into the mini widget, with the tray as the
    fallback if the frontend ever fails to answer (2.5 s grace, then hide to tray).

- **Downloads now tell you where the file went**
  - The Excel import template and the CSV task export are written by the app itself
    into the real Downloads folder — respecting a Downloads folder moved off the
    system drive, and never overwriting an existing file (`export-2026-09-18 (2).csv`).
  - New Rust module `downloads.rs` plus the `save_download` command; a new
    `DownloadService` returns `{ fileName, folder, location }` and renders one shared
    sentence describing it.
  - After a template download or an export, the panel shows that sentence inline and
    the app-wide toast repeats it — including the full path in the desktop app. The
    browser build keeps doing a normal blob download and says "browser's download
    folder" instead of inventing a path it cannot know.
  - The CSV text is now built in `task-export.util.ts` (`buildCsvContent`), byte-for-byte
    what `rm-ng-export-to-csv` produced (verbatim header with the UTF-8 BOM, every cell
    quoted, CRLF rows), which is what allows the app to write the file and name the
    location. The dependency is no longer used.

- **The Add Task form pre-fills today's deadline**
  - Opening the add-task panel now shows today's date in **Deadline**, so the same date
    does not have to be picked for every task. It stays editable — move it to a later
    day, or clear it for a task with no deadline.
  - The date validator now accepts **today or later** (`futureDate`), and compares
    `YYYY-MM-DD` strings instead of `Date` objects — a UTC-computed "today" used to be
    yesterday for anyone east of Greenwich, which would have rejected the pre-filled
    value. Field hint updated to match.

- **Calendar reminders: 5 minutes before a scheduled task starts and before it ends**
  - The app now watches today's timeline and fires an OS notification plus an in-app toast at
    `start − 5 min` and `end − 5 min` for every placed task, so a block neither starts late nor
    overruns into the break.
  - Each reminder fires once per day; the fired log is persisted, so restarting the app does not
    replay the morning. Reminders always follow the real today, not the day being browsed.
  - New `calendarReminders` setting (migration `004_add_calendar_reminders.sql`) with a switch and a
    **Test** button in Settings → Notifications.
  - `CalendarReminderService` plus `NotificationService.fireReminder()`; the lead time lives in
    `CALENDAR_REMINDER_LEAD_MINUTES`.

- **Analytics rebuilt around decisions, not decoration**
  - New pure `insights.util.ts` engine; everything on the page is derived from stored records and
    every figure comes with a plain-language reading ("Your sharpest window is 09:00–11:00 — 67% of
    all your focus time lands there", "Gym is slipping at 17%", "On days you journal you focus
    34 min longer on average").
  - Six KPI cards with sparklines and period-over-period deltas: focus last 7 days, tasks closed,
    focus streak, 30-day completion rate, habit consistency, journalling.
  - 12-week focus heatmap on absolute levels (so a square means "how many pomodoros"), peak-hour
    chart with the two-hour window highlighted, average focus by weekday, created-vs-closed task
    flow per week, quadrant balance with completion rates, per-habit consistency with streaks, and
    12-week journalling rhythm with the focus/journal correlation.
  - A "What the numbers say" list states only what the data supports — with guards so weak signals
    are never presented as facts.

- **Habits page: measurable consistency**
  - Header numbers (30-day consistency, best active streak, check-ins) plus a one-line reading.
  - Each habit card now shows a colour-coded 30-day consistency badge, current streak, personal
    best, a 30-day check-in strip (so misses are visible), and all-time check-ins. Check-ins use
    local days, matching the strip and the Analytics page.

- **Journal page: writing numbers and a safe long list**
  - Stats strip: days written, total words, average words per entry, current and best streak, and
    30-day consistency, plus a 12-week writing-rhythm chart and a reading line.
  - The past-entries list is now virtualised through a new reusable `appWindow` directive: only the
    rows in view are created (verified at 17 rendered rows for 10 000 entries), so a long journal
    stays smooth.

- **Tasks list: newest activity first, grouped by date, virtualised**
  - Tasks now carry an `updated_at` stamp (migration `003_add_task_updated_at.sql`, backfilled from
    the completion/creation time) and the list sorts by it by default — _Recently updated_ is the
    first sort option, so the task you just touched is always on top, whatever its status.
  - The list is grouped by the day each task was last touched (`Today`, `Yesterday`, then
    weekday + date), newest group first, with a per-group count and a “n done” badge.
  - Groups are collapsible with an **accordion**: opening a date closes the previous one, and there
    are `Expand all` / `Collapse all` actions. The newest group opens automatically on load, and
    after a search or filter change the newest matching group opens so results are never hidden.
  - The list is **virtualised**: only the rows that can be seen (plus a small overscan) exist in the
    DOM — measured at 15 rendered rows for a 5 000-task group — and the rest are created as you
    scroll. Rows are fixed-height (76px, two-line title clamp) with a 40px date header, positioned
    absolutely inside a sized canvas so the scrollbar stays accurate.
  - The **To Do** filter is active by default, and search runs across every date; the results come
    back grouped the same way.
  - The list logic lives in a pure `task-list.view.ts` (grouping + windowing), so the maths can be
    exercised without a browser.
  - Housekeeping writes (the automatic daily quadrant reset) do **not** stamp a task, so a reset can
    never push yesterday's work into today's group.

- **Calendar: the Eisenhower matrix mapped onto a pomodoro timeline**
  - New `Calendar` page (sidebar entry, `Ctrl+9`) that lays the day out as focus blocks with the
    short and long breaks reserved between them, using the timer's own durations
    (`Focus`, `Short Break`, `Long Break`, `Sessions Until Long Break`).
  - Automatic scheduling follows the matrix: quadrants run in order (Q1 → Q2 → Q3 → Q4) and each
    task keeps its position inside its quadrant, so the first card of the first quadrant is the
    first block of the day.
  - Breaks are never filled with work: the automatic flow skips past the reserved rest slots and
    past anything placed by hand.
  - Manual freedom: drag a task from the priority queue onto the timeline to place it, click any
    free slot to add an existing task or create a new one, and drop several tasks into the same
    slot (the first is the automatic owner, the rest were added by hand).
  - Two-way sync: moving a block re-times it _and_ re-sequences its quadrant, and reordering cards
    in the matrix re-runs the timeline.
  - A task can reserve several pomodoros; its blocks are rendered as consecutive focus slots with
    the in-between breaks kept visible, and the block's bottom edge can be dragged to add or
    remove pomodoros.
  - Day window (start/end) with a `Fit day` action, a `Clear pins` action that returns every task
    to the automatic flow, a week strip with per-day load, an "unscheduled — does not fit" warning,
    and a live now-line.
  - New `ScheduleService` (queue, pomodoro scheduler, plan persistence) and `schedule.model.ts`.
    Day plans are stored as non-relational app state through `DbService.getAppState/setAppState`,
    so no database migration is required, and they are included in the JSON backup.
  - The matrix now renders quadrants in plan order and drag & drop re-sequences the queue, so both
    pages always describe the same plan.

- **Task list export to CSV** using [`rm-ng-export-to-csv`](https://www.npmjs.com/package/rm-ng-export-to-csv)
  - `Tasks → Export` opens a panel with quick date ranges (Today, Yesterday, Last 7 days,
    This week, This month, Last month, This year, All time) plus a custom start/end date.
  - Choose which date the range applies to — Deadline, Created date or Completion date — and filter
    by status and priority, with an option to include tasks that have no date in that field.
  - 24 columns per task: Date, Day, Week, Month, Task, Status, Priority, Quadrant, Deadline,
    Deadline Day, Days To Deadline, Overdue, Tags, Repeat, Description, Created/Completed date and
    time, Age In Days, Focus Sessions, Focus Minutes, On Today List and Task ID. Rows are ordered
    chronologically, so the sheet reads date by date.
  - Optional totals block (status counts, overdue, focus sessions/minutes, range, timestamp) and a
    live preview showing how many tasks and which columns will be written.
  - The file is named after the day it was generated (`export-2026-09-13.csv`) and written as UTF-8
    with a BOM so Excel shows accents and em dashes correctly.
  - New `TaskExportService`, `TaskExportPanelComponent` and `task-export` model/utility modules.

- **Eisenhower Matrix: resizable task list and collapsible panes**
  - Draggable divider between the quadrant board and the task list, with keyboard support
    (arrow keys, `Shift` for larger steps, `Home`/`End` for the limits) and double-click reset.
    The chosen width is persisted, clamped so the board always keeps usable space, and disabled on
    narrow screens where the layout stacks.
  - Collapse/expand chevrons for every quadrant and for the task list; collapsed quadrants remain
    valid drop targets and the collapsed list becomes a slim rail showing the unassigned count.
  - Every quadrant scrolls independently when it holds more tasks than fit: the grid rows are now
    height-constrained (`min-height: 0`) so a long list scrolls inside its quadrant instead of
    pushing the board past the window, with a thin themed scrollbar and contained overscroll.
  - Task cards now wrap titles onto two lines (with the full text on hover) and the CDK drag preview
    is wider and untruncated, so what you drag is readable.

- **Bulk task import from Excel (`.xlsx` / `.xlsm`) and CSV**
  - `Tasks → Import` opens a review panel: drag & drop or browse, validated preview table with
    per-row status (ready / warning / duplicate / skipped), column mapping, problem filter, and
    import progress.
  - Downloadable template named after the current day (`2026-09-13.xlsx`) with real Excel dropdowns
    for every enumerated option, the app's default values pre-selected on 25 blank rows, a frozen
    header, auto-filter, and an instructions sheet.
  - Template guidance: header hints (`Deadline (YYYY-MM-DD)`, `Repeat Days (Mon,Wed)`,
    `Tags (comma separated)`) plus an in-cell message on all 11 columns, and per-column validation
    (dropdowns, any-date rules, length caps) so Excel itself explains what to enter.
  - Template defaults: Priority `P3 — Medium`, Quadrant `Unassigned`, Status `To Do`,
    Repeat `No repeat`, Tags `task`, Add to Today `Yes`, and Deadline / Repeat End Date set to
    **today** as real Excel dates (`yyyy-mm-dd`).
  - Past deadlines are accepted and imported, flagged as warnings in the preview.
  - Flexible matching: header aliases (`Task`, `Due Date`, `Prio`, `Labels`, …), priority keywords
    and `1-4`, quadrant names / `Q1-Q4`, status and repeat keywords, ISO dates, Excel date serials
    and `Mon,Wed,Fri` repeat days.
  - Guard rails: rows with errors are never imported, duplicate titles, past deadlines and
    ambiguous dates are flagged, and nothing is written until the preview is confirmed.
  - New `TaskImportService`, `TaskImportPanelComponent`, and dependency-free `xlsx` / `zip` /
    `inflate` / `csv` utilities under `src/app/core/utils`, plus unit tests for each.

### Changed

- **Adding a task now asks for a title only.** The Tasks → Add Task panel shows the
  title, a line stating what will be saved (P3 Medium · due today · no quadrant · no
  repeat) and the field limits, and folds the description, priority, quadrant,
  deadline and repeat behind **Advanced options** — which opens automatically when
  editing an existing task, because then the values are the point.
- The Tasks page search box is more compact, and its placeholder now reads
  “Search all tasks…”, because the board shows every status rather than a date-grouped
  list.

- **Tasks and Today are now a Jira-style status board instead of a flat list.**
  - Both pages render the same `TaskBoardComponent`: **one column per status**
    (To Do → In Progress → Done) with the tasks inside them, and a card is **dragged
    into another column** to change its status — the drop _is_ the status write
    (`TaskService.setStatus`).
  - **The status checkbox is gone from both pages**, and so are the Tasks page's
    status filter pills: the columns are the filter. Search, sort, Add, Edit, Delete,
    Export, Import, the Today star and every task property (priority, deadline,
    quadrant, repeat) still sit on the board.
  - **A card's colour is its status** — grey, amber, violet — decided in one place
    (`STATUS_CONFIG.cardClass` plus `--status-*-card-*` tokens in `src/styles.css`), so
    the same status looks the same on Tasks, on Today, in both themes and in the drag
    preview. Each card has a status-coloured accent bar, tinted surface and a struck
    through title when done.
  - **Keyboard parity with dragging:** with a card focused, `1` `2` `3` move it to a
    status and the arrow keys walk it along the board; `Enter` opens the task on the
    Tasks page.
  - **Today keeps a Done column.** Today's board lists the day's tasks in every
    status (new `todayBoardTasks`), so a card dropped in Done stays visible and can be
    dragged back, while the dashboard's `todayTasks()` keeps counting open work only.
    The drop position is still written to `todayOrder`, so the day's sequence survives
    a reload; quadrant priority still lifts the day's most important work to the top.
  - The Tasks page's date grouping, its virtualised list and `task-list.view.ts` are
    gone with the flat list — the board's columns scroll instead. The relative
    "last changed" stamp moved to `core/utils/task-activity.util.ts`.

- The task status circle's tooltips now spell the click flow out: To Do → click = In Progress →
  click again = Done → click again = back to To Do.

- Export file name is now simply the day it was generated: `export-2026-09-13.csv`.
- Tauri window now sets `dragDropEnabled: false` so HTML5 drag & drop of spreadsheet files works
  in the packaged desktop app.

### Removed

- **The calendar's "starts in 5 minutes" / "ends in 5 minutes" reminders.** DeepWork
  no longer nudges before a scheduled block begins or ends: `CalendarReminderService`,
  the `Calendar reminders` switch and its **Test** button in Settings, and
  `NotificationService.fireReminder()` are gone, along with the `calendarReminders`
  setting in the settings model. Everything else about the calendar is untouched —
  the day plan, the timer's own notifications and the tray are exactly as they were.
  The `calendar_reminders` column stays in the database (an upgraded database keeps
  it; nothing reads or writes it any more) so no migration is needed.

- **All voice input, everywhere.** Dictation — speaking a task, the microphones in the task
  form and the journal, the settings panel, the engine picker, the system dictation shortcut
  and the transcription log — is gone from the app. Deleting the feature also deletes
  everything that existed only to serve it: the Angular services (`SpeechService`,
  `DictationService`, `speech-engine.ts`, `speech-log.ts`, `vosk-capture.ts`,
  `dictation.util.ts`, `spoken-task.util.ts`), the `MicButtonComponent` and
  `MicrophoneSettingsComponent`, the Rust bridge (`speech.rs`, `sapi.rs`, `vosk.rs` and their
  probe examples), the bundled Vosk library and model (~119 MB, no longer in the installer),
  the macOS `NSMicrophoneUsageDescription`, the `windows` crate features that existed for the
  speech APIs, and the dictation sections of the README, setup guide and specs. Everything the
  app does — tasks, the board, journal, habits, analytics, the timer, the mini widget, exports
  and imports — is typed, and works exactly as before.

### Fixed

- **An Excel/CSV import no longer swallows rows whose title already exists.** A task that came back
  the next day — or a file uploaded twice — was marked _Duplicate_ and then skipped, so the day's
  list looked like the upload had lost it. Duplicates are now written as their own tasks by default,
  exactly as the sheet supplies them, and the preview still labels the row _Duplicate_ with a
  **Skip these N row(s) instead of importing them** tick-box for when you do want them left out
  (`TaskImportService.importRows` defaults to `skipDuplicates: false`; `importableCount` counts
  duplicates too). Existing tasks are never touched or removed by an import — the sheet only adds.
- **Task titles now have a real input limit (120 characters)** instead of the old 200, enforced at
  every entry point so long titles never reach a listing: the Tasks form (Angular's `maxLength`
  schema caps typing and shows a live `n/120` counter), the calendar's new-task field, and the
  Excel/CSV importer (rows over the limit are reported instead of imported). `TaskService` also
  trims and clamps the title before writing, so no code path — quick add, calendar, recurring
  instances, importer — can store an over-long title. The limits live in
  `TASK_TITLE_MAX_LENGTH` / `TASK_DESCRIPTION_MAX_LENGTH` in `task.model.ts`.
- **Long task titles can no longer break a layout.** Every listing now clamps the title (two lines in
  the roomy rows — Tasks, Today, Matrix quadrants, calendar slot panel — and one line where space is
  tight: calendar queue rail, timeline blocks, slot candidates, dashboard picker, analytics sessions)
  and shows the complete title in a tooltip on hover. The Tasks and Today rows had no truncation at
  all before, and the flex children that held them (`ev-title`, `cand-title`, matrix/panel titles)
  were missing `min-width: 0`, so long or unbroken words pushed past their card. Tooltips are wider
  (320px) and wrap unbroken words.
- The dashboard no longer shows the “Session 0/3” readout or its dots: the timer card drops the
  session indicator and the session-cycle card now just reports the next long break, so the
  `cyclePosition` / `sessionDots` bindings behind them are gone (including the fullscreen dots).
- The dashboard's task picker no longer grows with the longest task title — the select is bounded and
  long titles are elided, so a large task list keeps the timer card tidy.
- The calendar queue rail folds per quadrant: every group has a chevron and a `Collapse all` /
  `Expand all` toggle, remembers its state, and the rail scrolls on its own — a quadrant with many
  tasks no longer forces a long scroll. A collapsed group still shows its task count and focus time.
- The quadrant dropdown that appeared over every matrix card on hover is gone. A card already
  belongs to a quadrant, so tasks are re-prioritised by dragging them, or by focusing a card and
  pressing `1` (Do First), `2` (Schedule), `3` (Delegate), `4` (Eliminate) or `0` (Unassigned);
  `Enter` completes it. The calendar's slot panel shows the quadrant as a read-only colour chip
  instead of a second dropdown.
- The calendar's slot panel no longer squeezes its contents: task rows stack (title, quadrant chip,
  action row), the list and the add-form scroll independently, and on windows narrower than 1360px
  the panel slides over the timeline as a drawer instead of wrapping or overlapping the queue rail.
- The browser **"Install DeepWork as an app" banner is no longer rendered inside the packaged
  desktop app**. The install prompt never fires in a Tauri webview and `(display-mode: standalone)`
  never matches there, so the banner used to appear as an extra full-width bar with a ✕ above the
  app header on _every_ page of the installed app (Windows, macOS and Linux), which looked like a
  duplicated header. `InstallService.isDesktopApp` now detects the Tauri runtime
  (`__TAURI_INTERNALS__`) and the banner plus the Settings → Appearance install row are browser-only.
- The service worker is no longer registered inside the packaged desktop app, so an update can no
  longer be masked by a stale cached app shell.
- `InstallService` no longer throws when `localStorage` is unavailable (private mode or a
  locked-down webview) — reading and writing the dismissed flag is now guarded.

## [2.0.0] – 2026-08-29

### Changed

- Session-cycle indicators, long-break scheduling, and the cycle-complete celebration now use the configured **Sessions Until Long Break** value.

---

## [1.0.1] – 2026-06-01

### Added

- **Mini Mode (Picture-in-Picture timer)**
  - New `UiService` with `enterMiniMode()` / `exitMiniMode()` methods
  - In Tauri: shrinks native window to 220 × 60 px, enables always-on-top, restores original size on exit
  - Draggable mini window via `startDragging()` Tauri API
  - Browser fallback: floating overlay clock when running outside Tauri
  - Mini-mode restored from keyboard shortcut `M` on the dashboard

- **Theme system**
  - Added `light` and `auto` theme options (previously only `dark`)
  - Theme switcher UI in Settings → Appearance
  - `applyTheme()` persists selection to `localStorage` and `data-theme` attribute

- **Timer daily session reset**
  - New `last_active_date` column in `timer_state` (DB migration updated)
  - Session count automatically resets to 0 at the start of each new day

- **Timer `onComplete` callback**
  - Dashboard subscribes to timer completion and fires confetti on full-cycle completion (work → long-break)

- **Improved notification messages**
  - `fireTimerComplete` now receives `nextType` and distinguishes between:
    - Full cycle complete ("Cycle complete! Time for a long break.")
    - Session complete ("Focus session complete! Time for a short break.")
    - Long-break end / short-break end

- **PWA support**
  - Added `public/manifest.webmanifest` and `public/sw.js`
  - New `InstallService` and `install-banner` component for browser install prompt

- **Tauri window management capabilities**
  - Added permissions: `set-always-on-top`, `set-decorations`, `set-size`, `set-resizable`, `start-dragging`, `toggle-maximize`, `close`, `destroy`, `hide`, `show`

- **macOS bundle config**
  - `minimumSystemVersion: "10.15"` (Catalina+)
  - Bundle targets changed from `["nsis", "msi"]` → `"all"` (builds .msi/.nsis on Windows, .dmg/.app on macOS, .deb/.AppImage on Linux)
  - NSIS installer icon set to `icons/icon.ico`

- **Tray icon fix**
  - Tray now uses the app's default window icon (`app.default_window_icon()`)
  - `window.unminimize()` called when restoring from tray

- **Assets pipeline**
  - Tauri icons (`icons/*.png`) now copied into Angular build output for PWA use

- **Release guide**
  - `README.md` now documents which 3 files to update when bumping the version

### Changed

- **Version**: `0.1.0` → `1.0.0`
- **Dev server port**: `4200` → `4999` (both `angular.json` and `tauri.conf.json`)
- **Window decorations**: `decorations: true` → `false` (frameless native window)
- **Default route**: Root path `""` now loads `DashboardComponent` directly; `/dashboard` redirects to `""`

### Fixed

- `TimerState` model missing `lastActiveDate` field — added to interface and DB read/write
- Settings not applying theme on load — `applyTheme()` called during `loadSettings()`

---

## [1.0.0] – previous release

- Stable release prior to 1.0.1

---

## [0.1.0] – initial release

- Pomodoro timer with animated circular clock
- Eisenhower Matrix task management
- Daily planner (Today's View)
- Habit tracking & journaling
- Analytics dashboard
- SQLite local database via Tauri plugin
- OS-native notifications with repeat-until-dismissed
- Glassmorphism dark UI
