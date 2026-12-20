# Feature Specification: DeepWork progress tracking and adaptive rescheduling

**Status**: Implemented
**Created**: 2026-12-17

## Summary

Goals say what to protect, Breakdown & schedule says what to do next and when, and the daily task breakdown turns today into 25-minute Pomodoro steps. Progress & adaptive rescheduling closes the loop: it rolls up progress across goals, milestones, tasks and subtasks; compares actual output velocity with planned targets; projects future finish dates; draws bar and pie charts; turns user preferences, workflow notes and captured feedback into tailored routines, evidence-based productivity tips and smart notification triggers; and adapts slipped deadlines, remaining plan items, milestones, reserved sessions and task deadlines around disruptions such as sickness or personal events.

Everything stays offline and deterministic: the same goals, plan, tasks, focus sessions, daily records, disruptions, preferences, feedback and clock always produce the same rollups, velocity series, projections, charts, bottlenecks, tips, suggestions, check-in feed, triggers and reschedule proposals. No model is called and nothing leaves the machine. Nothing about the plan changes until the user applies a proposal.

## Structured fields

| Field | Stored as | Notes |
| --- | --- | --- |
| Progress status chip | `status` | `Ahead` (green), `On Track` (blue), `At Risk` (amber), `Behind` (red), `Done` (gray). Derived from completion vs elapsed window and forecast. |
| Roll-up progress | `completedUnits`, `totalUnits`, `completionPercent`, `expectedPercent`, `progressVariance` | Goal and milestone units are actionable leaves; task and leaf units are 25-minute focus blocks (`FOCUS_UNIT_MINUTES = 25`). Partial logged progress never marks an item done. |
| Planned / actual time | `plannedMinutes`, `actualMinutes`, `cumulativeMinutes` | Actual combines focus sessions linked by `taskId` and logged daily-step actuals (`daily:<parentId>:step:<n>`). |
| Breakdown efficiency | `breakdownEfficiency` | `plannedMinutes ÷ actualMinutes × 100`; 100% is on estimate, lower means overrun; `null` until actual time exists. |
| Individual velocity | `velocity` | `plannedPerWeek`, `actualPerWeek`, `ratio`, `variancePercent`, `trend` (`up` / `down` / `flat`), and an 8-week `weekly` series of planned vs actual units and minutes. |
| Future projection | `forecast` | `projectedDate`, `projectedDaysFromNow`, `targetDate`, `varianceDays` (positive = late), `requiredPerWeek`, `actualPerWeek`, `projectedCompletionPercent`, `confidence`, `willMiss`, `recommendation`. |
| Cumulative time buckets | `weekly`, `monthly` | Trailing 8 weeks and 6 months of minutes, cumulative minutes and completed units per entity. |
| Disruption | `Disruption` | `kind` (`sickness`, `personal-event`, `travel`, `workload`, `other`), `label`, `startDate`, `endDate`, `capacityPercent` (0–100), `notes`, `createdAt`. Stored in app state `progress_state`. |
| Reschedule proposal | `RescheduleProposal` | `slipDays`, `originalEndDate`, `newEndDate`, `reasons`, `milestoneShifts`, `changes` (per item old/new windows and old/new sessions), `displacedSessions`, `preservedDoneCount`, `summary`. |
| Applied adaptation | `AppliedReschedule` | Audit record of goal and task adjustments plus compensated disruption ids, stored in `progress_state`. |
| Preferences | `ProgressPreferences` | Focus block minutes, break cadence, preferred start, energy peak, planning intensity, work environment, batch shallow work, reminder lead days, check-in cadence/time, quiet hours, notification toggles, tip categories, workflow notes. |
| Feedback | `ProgressFeedback` | `kind` (`worked-well`, `adjust`, `blocker`, `note`), `target` (`schedule`, `energy`, `environment`, `notifications`, `breakdown`, `routine`), `rating` 1–5, `message`, `createdAt`. |
| Trigger / check-in log | `sentTriggerKeys`, `checkInLog` | Idempotency keys already fired and a timestamped log of the last 200 proactive check-ins. |
| Progressive disclosure | UI | Goals, tasks, milestones and subtasks use native `<details>`/`<summary>`; chart cards, proposals and feedback refinements open on demand. |

## Progress roll-ups and continuous tracking

- **Goal roll-up**: `buildProgressDashboard()` reads every plan in `BreakdownPlanResult` (`leafCount`, `doneLeafCount`, `scheduledMinutes`) plus daily-step records and linked focus sessions.
- **Milestone roll-up**: sums the descendant leaves' units, planned/actual minutes, weekly velocity series and time buckets.
- **Subtask / action-block roll-up**: each plan leaf has its own units, cumulative minutes, efficiency, velocity, buckets and forecast. Logged daily steps (`daily:<leafId>:step:<n>`) count as actual minutes and partial completed units.
- **Tasks**: standalone and goal-linked tasks get their own analytics; estimates default to 50 minutes for Q1/Q2 and 25 otherwise, or the day-planner's reserved pomodoros × focus length when more than one block is reserved.
- **Continuous tracking**: the page rebuilds from live signals (`goals`, `tasks`, `sessions`, `dailyRecords`, `disruptions`, `preferences`, `feedback`, `appliedReschedules`) every time any store updates; only user decisions and check-in history are persisted.

## Visual progress tracking and velocity

- **Charts** (`ProgressCharts`, rendered as CSS/SVG):
  - Donut **Completed vs remaining** over all goal units and task blocks.
  - Donut **Goal status mix** over the status chips.
  - Donut **Time allocation** of protected minutes per goal (top 7 plus “Other goals”), with standalone task estimates as their own slice.
  - Bar chart **Deep work per week** (hours, trailing 8 weeks, current week highlighted).
  - Paired bar chart **Planned vs actual velocity** (completed vs planned units per week).
- **Actual velocity vs planned targets**: each goal card shows planned pace, actual pace, variance %, progress vs expected, projected finish, target variance, a weekly planned/actual mini-series and a status chip.
- **Bottlenecks and variances**: deterministic list of `velocity`, `deadline`, `disruption`, `estimate` (over 25% longer than estimated on goals, subtasks or tasks) and `overdue` task bottlenecks, each with a concrete suggestion.
- **Velocity-based projections**: `buildVelocityProjection()` uses observed pace once the window has elapsed; until real progress exists it falls back to planned pace with low confidence. Confidence is high after a week of observed progress with at least one completed unit, medium for earlier observed progress, low for planned fallback. Focus days lost to un-compensated disruptions extend the projected date and reduce available capacity for `requiredPerWeek` and `projectedCompletionPercent`.

## Unified macro and micro analytics

- **Overall system analytics** (macro): total deep-work hours and minutes, focus-session count, active/completed goals, goal-unit and task completion rates, combined completion rate, planned minutes, overall velocity (actual vs planned per week), status counts, focus streak, active days in the last 30, interrupted-session share, average session length, deep-work delta vs previous week, clock-hour histogram and peak hour, trailing weekly/monthly deep-work series, applied adaptation count and active disruptions today.
- **Task and subtask level analytics** (micro): every goal, milestone, leaf, action block and task keeps its own cumulative time, breakdown efficiency, planned vs actual weekly velocity, future projection, recommendation, 8-week weekly cumulative bars and 6-month monthly cumulative bars. The page keeps day-to-day granular tracking on Breakdown (Pomodoro steps) and Analytics while showing this unified macro/micro view alongside.

## Adaptive rescheduling for slipped deadlines

- **Disruptions**: the user logs a dated window (sickness, personal event, travel, heavier workload or other) with an optional label, notes and available capacity percentage (0 = blackout day, 50 = half capacity). Ranges are normalised and validated.
- **Loss model**: `disruptionLossDays()` sums `(100 − capacity) / 100` for each day in a window; overlapping windows take the lowest capacity. `disruptionCapacityOn()` returns the day's available capacity.
- **Goal proposals** (`buildRescheduleProposals()`):
  - Remaining focus-day loss is computed over the un-compensated disruptions from `max(today, startDate)` to the goal's end date; extension is a fixed point so added days that are also disrupted are compensated too.
  - Overdue goals get at least today's date; a projection that lands late by velocity contributes its projected finish date, but internal velocity extensions wait until the goal has at least 7 days of history (or an explicit forecast override is supplied).
  - New end date is the later of the capacity extension, the overdue/today base and the velocity projection. `slipDays = daysBetween(originalEndDate, newEndDate)`.
  - Unfinished milestone target dates shift by `slipDays` and clamp into the adapted window; completed milestones keep their dates.
  - The adapted goal is re-run through `buildBreakdownPlans()` with the existing planned blocks, other goals' future sessions, done ids and full-capacity blackout days blocked, so remaining items and reserved sessions are re-placed around the disruption. The preview lists every changed item with old/new dates, old/new sessions, a change kind (`moved`, `extended`, `trimmed`, `added`) and a note. Completed items are never changed; `preservedDoneCount` reports them.
  - Applying calls `GoalService.updateGoal()` with the adapted end date and milestone targets, then records an `AppliedReschedule`.
- **Task deadline shifts** (`buildTaskDeadlineShifts()`): overdue open tasks move to the next non-blackout day; future deadlines extend when un-compensated disrupted capacity falls between today and the deadline. Applying updates the task deadline through `TaskService.updateTask()`.
- **No double compensation**: applied records mark their disruption ids per goal and per task; `buildRescheduleProposals()`, `buildTaskDeadlineShifts()` and the dashboard forecast exclude those already-compensated disruption ids for that entity, so re-running after “Apply” does not extend the same deadline again. A later, new disruption still produces a new proposal.
- **Applied adaptations** history lists each record's summary, date and goal/task adjustments. Nothing is mutated until a proposal or task-shift set is applied.

## Notifications, proactive check-ins and reminders

- **Triggers** (`buildProactiveTriggers()`), each carrying a stable idempotency `key`, `dueDate`, `dueTime`, `priority`, plain-language `reason` and notification `tag`:
  - `session-start`: today's upcoming planned focus blocks at their start markers (within the user's planned rhythm), high priority for at-risk/behind goals; falls back to a preferred-start nudge only when nothing is scheduled today. Controlled by `notifySessionStart`.
  - `milestone-checkin`: daily check-ins per active goal at `checkInTime` (top three by urgency), weekly check-in on Monday, or milestone check-ins opening `reminderLeadDays` before the next open milestone's target. Controlled by `notifyMilestoneCheckIn`.
  - `deadline-risk`: at-risk/behind/late-projected goals (due 00:00) and open tasks whose deadline is within `reminderLeadDays`, including overdue tasks. Controlled by `notifyDeadlineRisk`.
- **Due rules** (`isTriggerDue()`): not inside quiet hours; future-dated triggers wait; triggers due today fire once the clock reaches `dueTime`; overdue triggers fire on the next pass. Quiet hours support same-day and overnight windows (`quietHoursStart === quietHoursEnd` disables them).
- **Proactive check-ins feed** (`buildCheckInFeed()`): today's planned blocks vs done count, next milestone progress, deadline-risk callouts, recent applied adaptations, momentum (streak / ahead goals) and a friendly empty state.
- **Runtime** (`ProgressReminderService`): single 60-second loop started from `app.config.ts`; skips while `AttentionService.paused()` or all toggles are off; posts each due, unsent trigger through `NotificationService.announce()` and records it via `ProgressService.recordTriggerFired()` (key + log entry), so a check-in fires once and survives a reload. `tick(now)` is public and clock-injectable for tests; the page's **Run check-in now** calls it and **Clear check-in history** resets keys and log.

## User suggestions, tailoring and feedback loops

- **Preferences**: focus block length (25/45/50/90), recovery break every (30/45/50/90), preferred start time, energy peak, planning intensity (`gentle` 2 blocks, `balanced` 3, `ambitious` 4), work environment, batch shallow work, reminder lead (1/2/3/5/7 days), check-in cadence/time, quiet hours, notification toggles, enabled tip categories and workflow notes. Saved immediately through `ProgressService.updatePreferences()`.
- **Tailored routine** (`buildTailoredRoutine()`): deterministic day rhythm with setup ritual, focus blocks and recovery breaks starting at `preferredStartTime` using the block length, break cadence and planning intensity, and a shutdown ritual.
- **Feedback loop**: feedback is captured with kind, target, 1–5 rating and message. `refineFromFeedback()` maps deterministic keyword rules (morning/afternoon/evening, shorter/longer blocks, breaks, fewer notifications, earlier reminders, batching, environment, gentler/ambitious load, weekly/daily check-ins) to preference patches, with a target-specific fallback. `worked-well` feedback keeps the routine unchanged and is marked applied. Each refinement shows whether it is already reflected in preferences and can be applied in one click.
- **Tailored suggestions** (`buildTailoredSuggestions()`): analytics-driven refinements — align energy peak with the observed peak focus hour, batch shallow work when interruptions exceed 15%, start deadline-risk reminders earlier when goals are at risk, shrink blocks on estimate overruns, right-size an ambitious plan with overdue work, re-enable deadline-risk alerts when disruptions are upcoming — plus workflow-note refinements and captured feedback refinements, deduplicated with an `applied` flag.
- **Determinism**: malformed stored preferences, disruptions, feedback and history are sanitised on load; all values are clamped or reset to defaults.

## Productivity tips and tricks

`selectProductivityTips()` returns the evidence-based catalogue filtered to the user's enabled categories, ranked by relevance with a concrete “why now” reason: time-boxing (first move, big three), environment optimization (single-task setup, focus ritual), reducing cognitive switching costs (batch shallow work, capture open loops), strategic energy management (match energy peak, recover before depletion, sustainable ceiling) and recovery (shutdown ritual). Signals include at-risk/behind goals, interrupted-session share, observed peak-hour mismatch, overdue tasks, estimate overruns, streak length, planning intensity and environment/break preferences.

## Preferences, storage and backup

- Persisted under app state key `progress_state` (`StoredProgressState`) holding preferences, disruptions, feedback, applied reschedules, sent trigger keys and check-in log; no SQLite migration is needed.
- `exportAll` includes `progressState`; `importBackup` restores it; `clearAllData` resets it to `null` so defaults load. Older backups without the key keep the cleared default.
- Mutations load stored state first (`ensureLoaded`) so a change is never based on defaults.

## Page and navigation

- Route `/progress` (`Progress & adaptive rescheduling`) lazy-loads `ProgressComponent`.
- Sidebar **Review → Progress**, command palette page entry, and keyboard page list (`app.ts` append `'progress'` after existing destinations so existing number shortcuts do not move).
- Sections: macro analytics & charts, velocity vs planned targets & bottlenecks, future projections, unified macro/micro dashboard (goal → milestone → subtask and task analytics), check-ins/routine/tips, adaptive rescheduling (disruption form, proposals, task shifts, applied history), preferences/feedback/suggestions/notification triggers/history.
- Accessibility: single page title, `<progress>` bars, `role="img"` labels on charts, text-labelled status chips with shapes, native disclosure widgets, reduced-motion support, responsive breakpoints and whole-pixel type of at least 12px.

## Where it lives

| Piece | File |
| --- | --- |
| Model, defaults, constants | `src/app/core/models/progress.model.ts` |
| Roll-ups, velocity, projections, charts, bottlenecks | `src/app/core/utils/progress.util.ts` |
| Disruption loss model, adaptive rescheduling proposals, task shifts, applied records | `src/app/core/utils/reschedule.util.ts` |
| Tips catalogue, feedback rules, tailored suggestions, routine, check-ins, triggers, due/quiet-hours logic | `src/app/core/utils/progress-coach.util.ts` |
| Persisted preferences, disruptions, feedback, applied reschedules, trigger history | `src/app/core/services/progress.service.ts` |
| Proactive reminder/check-in loop | `src/app/core/services/progress-reminder.service.ts` |
| Page | `src/app/pages/progress/progress.component.ts` |
| Backup / restore / clear | `src/app/core/services/db.service.ts` |
| Route, navigation, command palette, keyboard list, app startup | `app.routes.ts`, `sidebar.component.ts`, `command-palette.component.ts`, `app.ts`, `app.config.ts` |
| Unit tests | `tests/unit/progress.util.spec.ts`, `reschedule.util.spec.ts`, `progress-coach.util.spec.ts`, `progress.service.spec.ts`, `progress-reminder.service.spec.ts`, `progress.component.spec.ts`, `db.service.spec.ts` |
| End-to-end test | `tests/e2e/progress.spec.ts` |
