# Product boundaries and deliberate out-of-scope decisions

Reviewed on **2026-12-26** against the shipped code and the linked feature
specifications. These are product decisions, not missing pieces: changing any
of them needs a new spec and tests rather than treating the boundary as a bug.

| Area | Deliberate boundary | Why / where it is recorded |
| --- | --- | --- |
| Standing reminders | No editing after creation, no recurring appointments, no OS scheduling while DeepWork is closed, no mini-widget card. They **are** included in JSON backup via `standingReminders`. | One moment that keeps asking is the model; the record is deliberately small. See [`specs/017-standing-reminders/spec.md`](../specs/017-standing-reminders/spec.md) (Out of scope) and P0-01. |
| Time by Task | No editing tasks, manual time logging or session splitting on the page; sessions group by task **title**, so same-titled work is combined. | The page is a reading over recorded focus sessions; tasks are edited on Tasks, and repeating tasks arrive as new rows. See [`specs/016-time-by-task/spec.md`](../specs/016-time-by-task/spec.md) (Out of scope). |
| Task board | No custom columns, bulk actions/multi-select, swimlanes, WIP limits or per-column sort. Import does not re-date past-due rows. | The three statuses are the workflow; imported dates are the user's data and are reported as warnings rather than rewritten. See [`specs/005-task-status-board/spec.md`](../specs/005-task-status-board/spec.md) and [`specs/012-task-dates-and-today/spec.md`](../specs/012-task-dates-and-today/spec.md) (Out of scope). |
| Desktop notifications | Action buttons on the completion alert and water nudge are Windows-only; macOS and Linux keep the answers on the in-app card. | Those platforms do not report notification-button presses back to a Tauri app without a separate native delegate/server. See [`specs/010-water-nudge/spec.md`](../specs/010-water-nudge/spec.md) and [`specs/011-completion-alert/spec.md`](../specs/011-completion-alert/spec.md) (Out of scope). |
| Water history | The browser build keeps only the current local day in its `localStorage` log (desktop keeps the real `water_intake` table). No water charts, streaks or analytics; no notifications while the app is not running. | Prevents unbounded `localStorage` growth and keeps the feature a nudge/tally rather than a health tracker. See [`specs/009-water-reminders/spec.md`](../specs/009-water-reminders/spec.md) (Out of scope); backup export/import includes the rows that exist (P0-01). |
| Memory levers not taken | No `TrySuspend`, low-end device mode, removal of glass surfaces or native toolkit rewrite. | The tray already lowers WebView2's memory target while hidden; the remaining working set is Chromium/WebView2 itself. See [`docs/memory-footprint.md`](memory-footprint.md). |

The full owner-only operational items (code signing secrets, CMP deployment,
token rotation, hosting/AdSense actions) are tracked separately in
[`docs/pending-work-checklist.md`](pending-work-checklist.md) under P2-03 to
P2-05; they cannot be completed from repository changes alone.
