# Feature Specification: Daily task breakdown and Pomodoro focus sessions

**Status**: Implemented
**Created**: 2026-12-16

## Summary

The goal plan answers "what should my focused time protect?". Daily task breakdown answers "what do I do today, in what order, and for how long?". It takes today's open tasks and the open leaves of tracked goals whose reserved focus block falls on today, formulates a daily rhythm from the Eisenhower priority matrix, decomposes every macro objective into actionable increments of 25 minutes or less, and lays them out with explicit start/end markers, buffers and mandatory breaks.

Everything stays offline and deterministic: the same objectives, planner day window, statuses and logged actual minutes always produce the same daily rhythm. No model is called and nothing leaves the machine.

## Structured fields

| Field | Stored as | Notes |
| --- | --- | --- |
| Session ID | `sessionId` | Stable `daily:<parentId>:step:<n>` id for one Pomodoro micro-task; links the step to its parent. |
| Parent ID | `parentId` | Macro objective id (task id or goal-plan leaf id) that owns every decomposed step. |
| Task Name | `title` | Objective title for a single step, or `Title — step n/N` when decomposed. |
| Estimated duration | `estimatedMinutes` | Sum of the 25-minute increments; never above 25 per micro-task. |
| Actual duration | `actualMinutes` | Logged per Session ID; defaults to the estimate when completed without an explicit value. |
| Status chips | `status`, `statusLabel` | Exact bracketed chips `[TODO]`, `[IN_PROGRESS]`, `[COMPLETED]`; persisted under app state `daily_breakdown`. |
| Start / End markers | `startMin`, `endMin` | Minutes from local midnight, shown as `HH:MM`; end is exclusive. |
| Buffer times | `bufferBeforeMin`, `bufferAfterMin`, `bufferStartMin`, `bufferEndMin`, `mandatoryBreak` | Explicit reserved buffer after each step; marked mandatory when it is the 5-minute break after 50 minutes of continuous focus. |
| Depends on | `dependsOn` | Step `n` waits on step `n-1`; step 1 inherits the macro objective's finish-to-start dependency ids. |
| Priority quadrant | `quadrant`, `priority` | Eisenhower matrix cell in execution order Q1 → Q2 → Q3 → Q4. |
| Auto-Validation Rules | computed | `validateDailyBreakdown()` checks durations, overlaps, buffers, parent links and dependency ids; `validateSessionActivation()` gates activation on completed dependencies. |
| Progressive disclosure | UI | Sprints start collapsed; selecting an active sprint expands its steps; completed sprints collapse automatically. |

## Daily planning rhythm and priority matrix

- **Sources**: open tasks on the Today list (`TaskService.todayTasks()`) plus open leaves of tracked goals in the Breakdown plan whose reserved session date is today. Suggested, untracked goal plans stay previews on the plan cards and do not claim daily slots.
- **Priority matrix formulation**: an explicit task quadrant wins; otherwise a deadline today, tomorrow or overdue makes work urgent and priority 1–2 makes it important. Every objective lands in one of four quadrants:
  - Q1 · Do First (urgent & important), Q2 · Schedule (important, not urgent), Q3 · Delegate (urgent, not important), Q4 · Eliminate (neither).
- **Execution order**: Q1 → Q2 → Q3 → Q4, then priority 1–4, then earliest deadline, then input order. Every step is laid on one daily timeline inside the planner window (`ScheduleService.prefs().dayStart` … `dayEnd`).
- **Estimates**: goal-plan leaves use their reserved session length. Tasks use reserved pomodoros × focus length when more than one block is reserved; otherwise Q1/Q2 default to 50 minutes and Q3/Q4 to 25 minutes.

## Dynamic 25-minute decomposition and rhythm

- `decomposeIntoIncrements(estimate)` splits any macro estimate into chunks of at most 25 minutes (for example 60 → 25 + 25 + 10). Invalid or zero estimates fall back to 25 minutes.
- Every micro-task receives a stable Session ID, a Parent ID, explicit start/end markers and buffer fields. Step 2 depends on step 1's Session ID, and so on.
- **Regular buffer**: optional transition buffer after every step (default 0). Any buffer at least as long as the 5-minute mandatory break resets continuous focus.
- **Mandatory break**: once continuous focus reaches 50 minutes, the step that ends the run carries a mandatory 5-minute buffer. A step that would push the run past 50 minutes starts only after that break. Example: two 25-minute steps at 09:00–09:25 and 09:25–09:50 are followed by a mandatory break 09:50–09:55 before the next step starts at 09:55.
- Running past the planner day window keeps every step on the timeline and raises an amber `outside-day-window` warning rather than dropping work.

## Pomodoro focus session status and tracking

| Chip | Colour | Meaning |
| --- | --- | --- |
| `[TODO]` | Gray | Not started; waiting for selection. |
| `[IN_PROGRESS]` | Blue | Active focus session. |
| `[COMPLETED]` | Green | Finished; actual duration logged. |

- A sprint rolls up its steps: all `[TODO]` → `[TODO]`; all `[COMPLETED]` → `[COMPLETED]`; otherwise `[IN_PROGRESS]`.
- Starting a step writes `[IN_PROGRESS]`; completing it writes `[COMPLETED]` and defaults actual minutes to the estimate when none was logged. Logging actual minutes works on any step without changing its status.
- Reopening a completed step removes its stored record, returning it to `[TODO]` with zero actual minutes.
- Records are stored per Session ID in app state under `daily_breakdown` via `DailyBreakdownService`, so status and actual minutes survive a reload. `exportAll`, `importBackup` and `clearAllData` include the payload.

## Action steps and time estimates

- Macro objectives are broken into micro-tasks of **25 minutes or less**, never a single long block.
- Each step shows Task Name, Session ID, Parent ID, Estimated, Actual (editable numeric minutes), Start marker, End marker, Buffer range and Depends on.
- Buffer fields record both the planned amount and the exact clock range after the session (`bufferStartMin` → `bufferEndMin`), with a `Mandatory 5-min break` flag where the 50-minute rule triggers.

## Progressive disclosure rules

- Daily sprints use native `<details>`/`<summary>` and start collapsed.
- Selecting an active sprint (clicking its summary or starting a step) expands its details and marks it selected.
- Completed sprints collapse automatically as soon as their last step completes, and selection of a completed sprint does not re-open it. A second explicit click may still open a completed sprint so finished steps remain inspectable and reopenable.
- Completed steps inside an active sprint render as compact rows (estimate, actual, Session ID, Parent ID, Reopen) so open work keeps the space.

## Auto-Validation Rules

Every issue carries a code, severity, plain-language message and concrete suggestion.

1. **Invalid duration** — a non-positive or non-finite estimate blocks (`invalid-duration`).
2. **Micro-task too long** — an estimate or scheduled window longer than 25 minutes blocks (`micro-task-too-long`).
3. **Malformed session window** — invalid date, non-positive window, negative start or an end past midnight blocks (`invalid-session-window`).
4. **Outside planner day window** — a valid step outside the day window warns in amber (`outside-day-window`).
5. **Session / buffer overlap** — intersecting sessions block (`session-overlap`); starting inside another step's reserved buffer blocks (`buffer-overlap`).
6. **Mandatory 5-minute break** — a single session over 50 minutes, or a continuous focus run that would exceed 50 minutes without a gap of at least 5 minutes, blocks (`missing-break`). Exactly 50 minutes is allowed, and the next step needs a 5-minute gap (which the generator inserts automatically).
7. **Parent-child links** — a missing, blank or self-referencing Parent ID blocks (`parent-missing`).
8. **Dependency ids** — a dependency id that does not exist in the daily plan, parent objectives, known plan items or completed ids blocks (`dependency-missing`); self-dependency blocks (`dependency-cycle`).
9. **Activation gate** — `validateSessionActivation()` / `activateDailySession()` runs before a step moves out of `[TODO]`. It re-runs validation with `requireCompletedDependencies` so any dependency that exists but is not `[COMPLETED]` blocks with `dependency-incomplete`. Completed sessions block with `session-completed` until reopened; an unknown id blocks with `session-missing`.
10. **Resting plan vs activation** — an unfinished dependency does not make the resting plan look broken; only missing/cyclic ids fail the resting validation. Starting or completing an unfinished-gated step reports the blocking issue in the status notice and refuses the transition.

## Where it lives

| Piece | File |
| --- | --- |
| Model | `src/app/core/models/daily-breakdown.model.ts` |
| Decomposition, priority matrix, rhythm, validation, activation, disclosure helper | `src/app/core/utils/daily-breakdown.util.ts` |
| Persisted status and actual minutes | `src/app/core/services/daily-breakdown.service.ts` |
| Backup / restore / clear | `src/app/core/services/db.service.ts` |
| Daily UI inside Breakdown & schedule | `src/app/pages/breakdown/breakdown.component.ts` |
| Unit tests | `tests/unit/daily-breakdown.util.spec.ts`, `daily-breakdown.service.spec.ts`, `breakdown.component.spec.ts`, `db.service.spec.ts` |
| End-to-end test | `tests/e2e/breakdown.spec.ts` |
