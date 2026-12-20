# Software-level garbage collection

DeepWork is a Tauri desktop app (Rust + WebView2/Chromium) with an Angular
frontend. Memory has three owners, and the software-level collector is designed
so it never fights the other two.

| Layer | What it owns | How it is released |
| --- | --- | --- |
| Rust | Native buffers, SQLite handles, Whisper model/contexts, file handles | Ownership + `Drop` (no tracing GC) |
| JavaScript engine (V8 / browser) | JS objects, signals, arrays, DOM wrappers | V8's tracing GC, on its own schedule |
| **`SoftwareGcService`** | Retained **caches/soft state** and **unmanaged browser resources** (timers, listeners, workers, media streams, audio contexts, Tauri listeners) | Deterministic cache bounds/TTL and idempotent `DisposalScope`s |

Nothing in the software collector calls `window.gc()`, `global.gc`, or any
engine-specific collection API, and nothing tries to free JavaScript objects
that are still referenced. It cannot conflict with V8's collector or Rust's
`Drop`: when a cache evicts an entry, it only drops one application reference,
after which V8 frees the object normally. When a scope disposes, it releases
OS/browser handles that V8 could never finalize on its own.

## The service

`src/app/core/services/software-gc.service.ts`

- **Bounded cache maintenance tasks** (`registerTask`): each task prunes only a
  cache or soft buffer it owns and reports `{ releasedItems, releasedBytes }`.
  Tasks are keyed by id so re-registering replaces rather than stacks cleanups.
- **Disposal scopes** (`createScope` → `DisposalScope`): LIFO, idempotent,
  exception-isolated cleanup for timers, listeners, subscriptions, workers,
  media tracks, audio contexts and Tauri event handles. A scope is normally
  disposed by its owner's `DestroyRef`/`ngOnDestroy`; the service's final
  teardown disposes any scope a caller forgot, safely because disposal is
  idempotent.
- **Passive triggers**: starts in `app.config.ts` after `LogService.install()`.
  A pass runs when the page becomes hidden (matching the WebView2 memory target
  change in `lib.rs`), every 5 minutes, or when Chromium's optional
  `performance.memory` reading crosses 72% of its limit. A pass never
  re-enters itself, and one failing task never stops the others.
- **Diagnostics**: `stats()` exposes runs, last reason, released counts, task
  and scope counts, and the last optional heap reading.

`src/app/core/utils/bounded-cache.util.ts` is the cache primitive: LRU
eviction by entry count and/or weight (bytes), optional TTL, no unbounded Map.
`src/app/core/utils/disposal-scope.util.ts` is the unmanaged-resource primitive.

## What is bounded

| Resource | Bound / cleanup | Where |
| --- | --- | --- |
| Browser voice audio cache | 128 clips, 64 MB decoded, TTL = voice retention preference; expired entries pruned by software GC | `voice.service.ts` |
| Desktop voice audio cache | 64 MB, TTL clamped 30 s–1 h, pruned on write/stats | `src-tauri/src/voice.rs` |
| Frontend log ring | last 300 lines, 4,000 chars/line, repeats folded | `log.service.ts` |
| Desktop log files | 512 KB × 5 rotated generations per file | `src-tauri/src/logging.rs` |
| Database launch backups | newest 20 groups kept; older groups pruned after each backup | `src-tauri/src/db_guard.rs` |
| Speech recognizer / native dictation | recognizer aborted, restart timer cleared, media tracks stopped, audio graph closed, permission listener detached, Tauri unlisten called, native session stopped — once and idempotently | `speech.service.ts` |
| Journal route subscription | unsubscribed on component destroy | `journal.component.ts` |
| Install prompt listeners/timers | shared `AbortController` + tracked timers | `install.service.ts` |
| Theme media-query listener | removed on destroy | `theme.service.ts` |
| Floating PiP window | `pagehide` listener removed, interval cleared, duplicate open guard, extra window closed | `floating-timer.service.ts` |
| IPC payloads | download ≤ 64 MB, transcription PCM ≤ 16 MB, cached clip ≤ 12 MB, audio chunk ≤ 192k samples | `lib.rs`, `voice.rs` |

The ring buffer in `voice.rs` is fixed-capacity and overwrites its oldest
samples; the loaded Whisper context is a single cached `Arc`, not one per
utterance.

## Verifying

- `tests/unit/software-gc.service.spec.ts`
- `tests/unit/bounded-cache.util.spec.ts`
- `tests/unit/disposal-scope.util.spec.ts`
- `tests/unit/voice-speech.service.spec.ts` (includes idempotent destroy)
- `src-tauri/src/voice.rs` / `db_guard.rs` unit tests for native cache,
  backup pruning and input limits.

Manual check: in WebView2 devtools, `performance.memory` shows JS heap use; the
service deliberately exposes no global hook. Add a temporary test or use
Angular devtools to inspect `SoftwareGcService.stats()`.
