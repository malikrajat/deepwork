# Feature Specification: Task history keeps every day's state, and carry-forward really carries forward

**Feature branch**: `main`
**Status**: Implemented
**Created**: 2026-12-26

## Summary

Two related problems with how a task crosses midnight:

1. **History was being rewritten.** With _Carry forward unfinished tasks_ off, the
   next day's upkeep marked every unfinished task from an earlier day as Done.
   Going back to Yesterday (or last week, or last month) in the Tasks page's date
   sections therefore showed everything in the Done column: To Do and In Progress
   work had lost the state the user left it in. Quadrants were also cleared on old
   open tasks. A task's date and its state are the record of that day and must not
   be edited by the calendar.

2. **Carry-forward did not carry anything forward, and was on by default.**
   The switch only chose between "leave old work where it is" and "close old
   work". It never put unfinished work on the next day's list. Now it does:
   with the setting explicitly **on**, To Do and In Progress tasks from earlier
   days appear on today's list (Today board, matrix rails, dashboard counter,
   timer picker, calendar queue) and stay there until finished — while remaining
   on their own date with their own status. With it **off (the default)**,
   today's list is today's work only (plus anything explicitly starred _Add to
   Today_), and earlier tasks stay on their own day in the state they were left
   in. The setting never rewrites a task's date, status or quadrant. Migration
   `019_carry_forward_opt_in.sql` clears the old on-by-default stored value once;
   the Settings switch is the only thing that turns it on afterwards.

Recurring tasks were checked at the same time and three bugs fixed:

- Completing a recurring task (or having old upkeep close it) stopped the series,
  because only templates whose status was not Done generated instances. A
  recurrence now continues from its rule until edited off or deleted.
- A recurring task whose own date was in the future generated an instance today.
  Generation now starts on the task's own day.
- A recurring task dated today generated a second copy of itself, and weekly
  repeats without chosen days fired every day while monthly repeats ignored the
  start day. Today's own row now counts as today's occurrence, weekly defaults to
  the start weekday, and monthly defaults to the start day of the month.

## User Scenarios & Testing

1. **Yesterday's board, revisited.** Yesterday had To Do, In Progress and Done
   tasks. Today the Tasks page's Yesterday section still shows each card in its
   original column; none of them was turned into Done overnight and none jumped
   to today's date.
2. **Clean slate when wanted.** The user turns _Carry forward unfinished tasks_
   off. Today's list is empty except for today's own tasks. History is untouched.
3. **Carry forward when wanted.** The user turns it on. Yesterday's unfinished To
   Do and In Progress cards now appear on Today in the same status; Done cards do
   not. Completing a carried card keeps it in today's Done column until tomorrow,
   then it lives only on its own day in Done.
4. **A recurring task imported for any day.** Imported dated today, its own row is
   today's occurrence and no copy is added; tomorrow's is generated tomorrow. Dated
   in the past, today's instance is generated when due without editing the past
   occurrence. Dated in the future, nothing is generated until that day arrives.
   Marking an occurrence Done does not stop the series.

## Acceptance criteria

- **AC-1** `AppSettings.carryForwardTasks` defaults to `false` (opt-in), and
  migration `019_carry_forward_opt_in.sql` clears the old stored default once.
  `TaskService.runDailyUpkeep()` clears expired _Add to Today_ stars and
  generates today's recurring instances; it writes nothing to earlier tasks —
  status, `completedAt`, quadrant and deadline are preserved. `closeExpiredTasks`
  and `dailyReset` no longer exist.
- **AC-2** `TaskService.isOnToday(task, today, carryForward)` is the one rule every
  today surface reads. It includes: tasks dated today; tasks pinned for today;
  and — only when `carryForwardTasks` is on — non-Done tasks whose own day is
  before today, plus tasks whose own day is before today and that were completed
  today (so Today's Done column keeps them until the day ends). The Today board,
  dashboard counter, timer picker, Matrix rails, Calendar queue and Schedule
  service all read this rule (with local-day keys, not UTC dates).
- **AC-3** Carry-forward is a view, never a write: no date, status or quadrant is
  changed by turning the setting on or off, or by daily upkeep. The Tasks page's
  date sections keep showing each task in its original status.
- **AC-4** Toggling _Carry forward unfinished tasks_ in Settings persists the
  choice and performs no sweep of tasks; it only enables or disables the view.
  Browser localStorage stores from the old default are migrated once.
- **AC-5** `TaskService.generateRecurringInstances()` considers every task with a
  recurrence rule, regardless of the template's status; its own row is the first
  occurrence. It generates only for today, never before the template's own date,
  never past `endDate`, and never when a task with the same title already belongs
  to today (including the template itself when dated today).
- **AC-6** Generated instances are To Do tasks dated today, carry no recurrence
  rule (so they do not spawn further copies), and copy the template's
  description, priority, quadrant and tags plus `recurring`.
- **AC-7** Daily repeats on every `interval` days; weekly with `days` on those
  weekdays, otherwise on the start day's weekday; monthly with `days` on those
  days of the month, otherwise on the start day's day of the month; counted from
  the task's own date in local calendar days.
- **AC-8** The Settings copy explains both sides: on — unfinished work keeps
  appearing on today's list; off — today shows only today's tasks; either way a
  task keeps its own date and status.

## Out of scope

- **Restoring statuses already lost.** Tasks auto-closed by the previous build
  were written as Done; their earlier status was not stored, so they stay Done.
- **Backfilling missed recurring days.** Only today's instance is generated;
  skipped days are not recreated.
- **Deleting today's recurring instance to skip it.** Deleting it and reopening
  the app regenerates it for that day, because keeping a separate "generated on"
  ledger was not added.

## Where it lives

| Piece | File |
| ----- | ---- |
| The day rule, carry-forward view, daily upkeep, recurrence rules | `src/app/core/services/task.service.ts` |
| The setting and its stored shape | `src/app/core/models/settings.model.ts`, `src/app/core/services/db.service.ts`, `src-tauri/migrations/019_carry_forward_opt_in.sql` |
| Matrix and calendar queues read the same today rule | `src/app/core/services/schedule.service.ts`, `src/app/pages/matrix/matrix.component.ts`, `src/app/pages/calendar/calendar.component.ts` |
| The setting switch | `src/app/pages/settings/settings.component.ts` |
| Date sections that hold history | `src/app/pages/tasks/task-date-groups.view.ts`, `src/app/pages/tasks/tasks.component.ts` |
| The rules, held down | `tests/unit/task.service.spec.ts`, `tests/unit/settings.component.spec.ts`, `tests/unit/task-date-groups.view.spec.ts` |

## Verification

```bash
npm run lint
npm test
npm run build
```
