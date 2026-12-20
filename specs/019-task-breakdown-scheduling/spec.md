# Feature Specification: Task breakdown, deep-focus scheduling and timeline validation

**Status**: Implemented
**Created**: 2026-12-16

## Summary

Goals answer "what should my focused time protect?". Breakdown & schedule answers "what do I do next, when, and in what order?". It takes tracked goals and not-yet-tracked suggestions from the deterministic extraction engine, decomposes each into dated action blocks or milestones with dependencies and cadence, reserves one conflict-free DeepWork session per actionable item, and validates the whole hierarchy on every render.

Everything stays offline and deterministic: the same goals, existing planned focus blocks, clock and completion state always produce the same plan. No model is called and nothing leaves the machine.

## Structured fields

| Field | Stored as | Notes |
| --- | --- | --- |
| Task Name | `name` | Action-stated milestone, child task or direct action block (120 chars). |
| Start Date | `startDate` | Local `YYYY-MM-DD` scheduled start, always inside the parent window. |
| End Date | `endDate` | Local `YYYY-MM-DD` scheduled completion, always inside the parent window. |
| Frequency | `frequency` | `{ cadence: one-time \| daily \| weekly \| custom, interval, days, note }`; formatted as One-time, Daily, Weekly or Custom. |
| Breakdown Method | `breakdownMethod` | `time-boxed-sprints`, `milestone-based`, `dependency-driven`, `checklist`, `direct-daily-blocks` or `direct-multiday-blocks`. |
| Relational Parent ID | `parentId` | Owning goal id for top-level items (milestones/action blocks) and the parent milestone id for child tasks. |
| Depends on | `dependsOn` | Finish-to-start ids shown on every item and enforced by the scheduler and validator. |
| Scheduled deep-focus blocks | `sessions` | `{ id, date, startMin, endMin }`, one reserved block per actionable item. |
| Auto-Validation Rules (Timeline Overlaps) | computed | `validatePlanTimeline()` runs on every render over the plan, sibling goals and existing planned blocks. |
| Progressive Disclosure & Status Chips | UI | Goal summary, top-level milestones (or direct action blocks) and chips show first; child tasks, their structured fields, sessions and the validation log expand on demand using native `<details>`. |

## Dynamic frequency and custom duration logic

Duration is counted inclusively from Start Date to End Date.

| Goal duration | Layer generated | Cadence and method |
| --- | --- | --- |
| 1–7 days | **No milestone layer.** One action block per day. | `daily`, `direct-daily-blocks`. A 6-day goal produces six daily action blocks. |
| 8–15 days | **No milestone layer.** 2–5 multi-day action blocks, split evenly into 2–3 day chunks. | `custom` ("Multi-day block · N days"), `direct-multiday-blocks`. A 15-day goal produces five 3-day action blocks; an 8-day goal produces 3/3/2. |
| 16+ days | Milestones as the summary layer, each with 1–3 child tasks sized to its window. | `weekly-sprints` → `time-boxed-sprints` (weekly sprint checkpoints); `milestones` → `milestone-based`; `focus-blocks` → `dependency-driven`; `checklist` → `checklist`. |

- Short goals reuse unique milestone titles as action-block names when available and otherwise name blocks "scope and start", "advance" and "review and close" steps around the goal name.
- Long goals reuse `goal.milestones` when present and synthesise them otherwise. Target dates are clamped into contiguous, non-overlapping windows inside the goal so child bounds never drift outside the parent.
- Every decomposition is a finish-to-start chain: direct action blocks depend on the previous block; milestones depend on the previous milestone; child tasks depend on the previous sibling and the previous milestone's final task.
- Windows with 1 day get one child task, 2–5 days get two, and 6+ days get three ("scope", "produce", "review & close").
- A frequency of Weekly appears on sprint milestones; child tasks and checkpoints are One-time; direct daily blocks are Daily; multi-day blocks are Custom.

## Deep-focus scheduling and collision prevention

- Each actionable item (child task or direct action block) reserves one session inside its own Start/End window, on or after today, at the configured focus length (`ScheduleService.focusMinutes()`), inside the planner day window (`prefs.dayStart` / `prefs.dayEnd`), snapped to 5-minute increments.
- Occupied time is seeded with every existing planned DeepWork block from the Calendar (`plannedFocusBlocks`), then grows as each generated session is placed. Goals are processed in priority order, so urgent high-alignment goals claim the earliest free slots.
- Sessions are placed at the first free slot on a day matching the item's cadence: daily intervals, weekly weekdays/interval, custom weekdays, or any day for one-time work.
- No generated session can overlap another generated session (within or across goals) or an existing planned focus block. If an item's window is completely occupied or already in the past, it gets no session and the validator raises a blocking `unscheduled` issue instead.

## Auto-Validation Rules (Timeline Overlaps)

Every issue has a code, severity, plain-language message and concrete suggestion.

1. **Invalid ranges** — goal or item Start/End must be real days with Start ≤ End (error).
2. **Child outside parent bounds** — a top-level item must sit inside its goal window; a child task must sit inside its milestone window (warning, amber). Missing goal/item parents warn; parent cycles block (error).
3. **Dependencies** — missing dependencies block; self-dependencies and dependency loops block; a dependant that starts on or before its unfinished dependency's End Date blocks with the next legal start day (error). Finishing the dependency resolves the order warning.
4. **Session overlaps across tasks** — two sessions on the same day whose minutes intersect produce one symmetric conflict message, attached to both items and shown once in each affected goal's validation log (error, red).
5. **Collisions with existing DeepWork blocks** — any reserved session intersecting an existing planned focus block is flagged automatically (error, red); generated plans normally avoid these slots.
6. **Unscheduled action blocks** — an actionable item with no reserved session blocks (error, red).
7. **Goal-level rules** — linked blocks outside the goal window, overlapping linked blocks between goals, child goals outside parent goals and overlapping sibling goals share the same validation log (warning, amber).
8. **Malformed sessions** — invalid dates or non-positive durations are blocked.

Completed items and completed goals keep the gray Done chip while their validation details remain inspectable.

## Status chips

| Chip | Colour | Meaning |
| --- | --- | --- |
| On Track | Green | Active inside its window and conflict-free. |
| Overlap / At Risk | Amber | A hierarchy, sibling, linked-block or child-bound overlap warning. |
| Conflict / Blocked | Red | Session collision, dependency break, invalid range, unscheduled work, cycle or passed target date. |
| Scheduled | Blue | Starting today or later, with every block placed. |
| Done | Gray | Completed leaf, milestone or goal. |

Every chip pairs colour with text and a shape/dot marker so status never relies on colour alone. Milestone chips roll up the issues and completion of their child tasks.

## Completion, storage and backup

- The plan itself is rebuilt deterministically from goals, existing planned blocks and clock; completed leaf ids are stored in app state under `goal_plan_done` as `{ doneIds: string[] }` via `GoalPlanService`.
- Marking every leaf of a goal done completes the goal through `GoalService.setCompleted`. Reopening a leaf or milestone on a completed goal preserves its other completed leaves and reopens the goal. A goal completed on the Goals page shows every plan leaf as done.
- `exportAll` includes `goalPlanDone`; `importBackup` restores it; `clearAllData` clears it.
- No SQLite schema migration is needed: plan completion uses the same app-state store as the day planner.

## Page and navigation

- Route `/breakdown` (`Breakdown & schedule`) lazy-loads `BreakdownComponent`.
- Sidebar Plan group and command palette include Breakdown; the Goals page header links to Breakdown.
- Breakdown merges tracked goals, the latest Goals-page extraction result (including pasted logs staged in `GoalPlanService`) and its own offline extraction of local records. Suggested plans can be tracked from the page.
- Progressive disclosure flow: goal plan summary → top-level milestone/action-block summaries → child tasks → structured fields, reserved sessions and item validation → collapsible validation log. Short goals show action blocks directly with no milestone layer.

## Where it lives

| Piece | File |
| --- | --- |
| Model | `src/app/core/models/goal-plan.model.ts` |
| Decomposition, scheduling, validation, chips, rollups | `src/app/core/utils/goal-plan.util.ts` |
| Persisted completion and staged extraction candidates | `src/app/core/services/goal-plan.service.ts` |
| Page | `src/app/pages/breakdown/breakdown.component.ts` |
| Goals page link | `src/app/pages/goals/goals.component.ts` |
| Route, navigation, command palette, keyboard page list | `app.routes.ts`, `sidebar.component.ts`, `command-palette.component.ts`, `app.ts` |
| Backup/restore and clear | `src/app/core/services/db.service.ts` |
| Unit tests | `tests/unit/goal-plan.util.spec.ts`, `goal-plan.service.spec.ts`, `breakdown.component.spec.ts`, `db.service.spec.ts` |
| End-to-end test | `tests/e2e/breakdown.spec.ts` |
