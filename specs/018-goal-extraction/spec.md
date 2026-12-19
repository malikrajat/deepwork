# Feature Specification: Goal extraction and DeepWork focus structuring

**Status**: Implemented
**Created**: 2026-12-16

## Summary

DeepWork already records tasks, focus sessions, journal notes, habits and planned focus blocks, but those records answer "what happened?" rather than "what should my focused time protect?". Goals closes that gap: a deterministic, offline extraction engine turns activities, notes and task logs into core professional and personal goals aligned with the DeepWork focus theme — uninterrupted deep focus, high-leverage cognitive output, elimination of shallow distractions and structured time-blocking.

No model is called and nothing leaves the machine. The same records and clock always produce the same suggestions.

## Structured fields

| Field | Stored as | Notes |
| --- | --- | --- |
| Task Name | `name` | Action-stated objective, normalised like task titles (120 chars). |
| Start Date | `startDate` | Local `YYYY-MM-DD` kickoff. |
| End Date | `endDate` | Local `YYYY-MM-DD` target completion. |
| Frequency | `frequency` | `{ cadence: daily \| weekly \| custom, interval, days, sessionsPerWeek, note }`. |
| Breakdown Method | `breakdownMethod`, `breakdownNote`, `milestones` | Deep-work block plan, weekly sprints, milestone ladder or sequential checklist. |
| Relational Parent ID | `parentId` | Parent goal id, or `null` for a top-level goal. |
| Auto-Validation Rules | computed | `validateGoalTimeline()` runs on every render against dates, linked planned blocks and the goal hierarchy. |
| Progressive Disclosure & Status Chips | UI | Summary card first; native `<details>` opens sub-tasks, validation rules and evidence. Chips are green On Track, amber At Risk / Overlap Warning, red Blocked / Overdue, blue Planned, gray Completed. |

## Extraction

- **Inputs**: tasks (deadline, quadrant, priority, recurrence, tags), work sessions in the last 30 days, journal notes, habits, upcoming planned focus blocks, and optional pasted notes / activity logs / task logs.
- **Themes**: 13 named themes across professional and personal life, plus an execution fallback for open commitments that match no named theme. Shallow-work tasks map to a containment goal with a batching checklist, and shallow load reduces its focus alignment.
- **Why**: every suggested goal cites its evidence — open tasks, recent completions, sessions and minutes, notes, habits or planned blocks — and quotes an explicit goal sentence from notes when there is one.
- **Priorities**: the top three suggested goals are ranked by deadline urgency, linked task leverage, timeline risk and focus alignment.
- **Pasted log syntax**:
  - Tasks: `[ ] …`, `[x] …`, `TODO: …`, `DONE: …`, `- …`, with `#tags`, `!important`, `!urgent`, `!low`, `!p1`–`!p4` and `due YYYY-MM-DD`.
  - Activities: `45m deep work: …`, `2 pomodoros coding …`, `Yesterday: 25m reading …`; add `interrupted` or `distracted` to mark a fragmented session.
  - Notes: every other line; optional `Journal:` / `Note:` prefixes and leading `YYYY-MM-DD` dates.

## Focus alignment (0–100)

| Weight | Signal |
| --- | --- |
| 40% | Deep-work ratio: uninterrupted sessions (neutral 70 when no sessions exist yet). |
| 30% | Task leverage: quadrant and priority weights (`urgent-important` 1.0 → `neither` 0.3, adjusted by priority). |
| 15% | Consistency: recent focus days and upcoming planned block days, capped at three. |
| 15% | Inverse shallow load: shallow-titled tasks, interrupted sessions and the shallow containment theme. |

Hand-written goals use `estimateGoalAlignment()` from linked task leverage, linked planned blocks inside the timeline and shallow-task share.

## Auto-Validation Rules (Timeline Overlaps)

1. **Dates** — Start Date and End Date must be real days, with Start Date ≤ End Date. Saving the form refuses an inverted range with a concrete suggestion.
2. **Linked DeepWork blocks outside the window** — upcoming planned focus blocks for linked tasks outside the goal dates warn in amber and suggest moving the block or widening the dates.
3. **Overlapping active DeepWork blocks** — two active goals with distinct upcoming blocks overlapping in time on the same day warn and suggest moving one block.
4. **Child outside parent** — a child goal starting before or ending after its parent's window warns.
5. **Sibling overlap** — active siblings under the same parent with overlapping dates warn and suggest a stagger date.
6. **Broken hierarchy** — a missing parent warns; a parent cycle blocks.

Every issue carries a plain-language message and a suggestion. Completed goals keep the gray Completed chip while their validation details remain inspectable.

## Storage and backup

- SQLite table `goals` created by migration `015_add_goals.sql`; additive and registered in `db_migrations.rs`.
- Browser build stores under `deepwork_goals` in `localStorage`.
- `exportAll`, `importBackup` (parents before children) and `clearAllData` include goals.

## Where it lives

| Piece | File |
| --- | --- |
| Model | `src/app/core/models/goal.model.ts` |
| Validation, chips, priority, tree ordering | `src/app/core/utils/goal.util.ts` |
| Extraction, pasted-log parsing, sample log | `src/app/core/utils/goal-extraction.util.ts` |
| Persistence and completion semantics | `src/app/core/services/goal.service.ts`, `db.service.ts`, `src-tauri/migrations/015_add_goals.sql` |
| Planned blocks flattened for validation | `src/app/core/services/schedule.service.ts` |
| Page | `src/app/pages/goals/goals.component.ts` |
| Route, navigation, command palette | `app.routes.ts`, `sidebar.component.ts`, `command-palette.component.ts` |
| Tests | `tests/unit/goal.util.spec.ts`, `goal-extraction.util.spec.ts`, `goal.service.spec.ts`, `goals.component.spec.ts` |
