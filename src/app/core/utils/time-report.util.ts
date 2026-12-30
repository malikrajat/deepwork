/**
 * The Time page's arithmetic.
 *
 * A focus session records the task it was for, but a recurring task arrives as
 * a new row every day: "Code review" on Monday and "Code review" on Tuesday are
 * two task ids with the same title. This engine therefore groups sessions by the
 * work's title, not by the row id, so the page can answer the question the user
 * actually asks — *how much of my life has code review taken?* — instead of
 * showing one line per daily copy.
 *
 * Everything here is pure and takes `now`, which is what lets the periods,
 * buckets and readings be tested without a clock.
 */

import { Task } from '../models/task.model';
import type { SupportedLocale } from '../models/i18n.model';
import type { IcuParams } from './icu.util';
import { translate } from '../i18n/catalogs';
import '../i18n/packs/time';
import { getActiveLocale } from '../i18n/i18n-state';
import {
  TimeBucket,
  TimeBucketGrain,
  TimeCadence,
  TimeGroup,
  TimePeriod,
  TimePeriodKey,
  TimeReport,
  TimeReportInput,
  TimeSessionView,
  TimeTotals,
} from '../models/time-report.model';

const DAY_MS = 86_400_000;

function tr(locale: SupportedLocale, key: string, params: IcuParams = {}): string {
  return translate(locale, key, params);
}

/** Group key for sessions the timer recorded without a task. */
export const UNTASKED_KEY = '__untasked__';
export const UNTASKED_TITLE = 'Untasked focus';

/** The cadences that mean the work keeps coming back. */
const REPEATING: readonly TimeCadence[] = ['daily', 'weekly', 'monthly', 'occasional'];

/** Periods, in the order the page offers them. */
export const TIME_PERIODS: readonly { key: TimePeriodKey; labelKey: string }[] = [
  { key: 'today', labelKey: 'pages.time.periods.today.label' },
  { key: 'week', labelKey: 'pages.time.periods.week.label' },
  { key: 'month', labelKey: 'pages.time.periods.month.label' },
  { key: 'year', labelKey: 'pages.time.periods.year.label' },
  { key: 'all', labelKey: 'pages.time.periods.all.label' },
  { key: 'custom', labelKey: 'pages.time.periods.custom.label' },
];

function cadenceLabel(cadence: TimeCadence, locale: SupportedLocale): string {
  return tr(locale, `pages.time.cadence.${cadence.replace('-', '')}`);
}

function cadenceSentence(cadence: TimeCadence, locale: SupportedLocale): string {
  return tr(locale, `pages.time.cadenceSentence.${cadence.replace('-', '')}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Dates (local days, as everywhere the user reads a date)
// ─────────────────────────────────────────────────────────────────────────────

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** A local `Date` as `YYYY-MM-DD`. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parse `YYYY-MM-DD` as local midnight (not UTC, which shifts the day). */
function parseDay(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

function addDays(iso: string, days: number): string {
  const date = parseDay(iso);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
function dayDiff(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS);
}

function monthShort(date: Date, locale: SupportedLocale): string {
  return date.toLocaleDateString(locale, { month: 'short' });
}

function monthLong(date: Date, locale: SupportedLocale): string {
  return date.toLocaleDateString(locale, { month: 'long' });
}

function dayMonth(iso: string, locale: SupportedLocale): string {
  const date = parseDay(iso);
  return `${date.getDate()} ${monthShort(date, locale)}`;
}

function fullDay(iso: string, locale: SupportedLocale): string {
  const date = parseDay(iso);
  const weekday = date.toLocaleDateString(locale, { weekday: 'short' });
  return `${weekday} ${date.getDate()} ${monthShort(date, locale)}`;
}

function shortRange(from: string, to: string, locale: SupportedLocale): string {
  if (from === to) return dayMonth(from, locale);
  const start = parseDay(from);
  const end = parseDay(to);
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${monthShort(end, locale)}`;
  }
  return `${dayMonth(from, locale)} – ${dayMonth(to, locale)}`;
}

/** "19 Sep 2026" for a session timestamp or a day key, in the active locale. */
export function formatDayLabel(value: string, locale: SupportedLocale = getActiveLocale()): string {
  const date = value.length === 10 ? parseDay(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()} ${monthShort(date, locale)} ${date.getFullYear()}`;
}

/** "10:05" in the reader's own locale for a session timestamp. */
export function formatTimeOfDay(
  value: string,
  locale: SupportedLocale = getActiveLocale(),
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

/**
 * A duration the way a person reads one: "45m", "2h 15m", "<1m", "0m".
 *
 * Rounded to the minute because the page is about where the hours went, not
 * about seconds; a session shorter than a minute still reads as time spent.
 */
export function formatDuration(
  seconds: number,
  locale: SupportedLocale = getActiveLocale(),
): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return tr(locale, 'common.duration.zeroMinutes');
  if (seconds < 60) return tr(locale, 'common.duration.lessThanMinute');
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return tr(locale, 'common.duration.minutes', { minutes: rest });
  return rest === 0
    ? tr(locale, 'common.duration.hours', { hours })
    : tr(locale, 'common.duration.hoursMinutes', { hours, minutes: rest });
}

// ─────────────────────────────────────────────────────────────────────────────
// Periods and buckets
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A `YYYY-MM-DD` string that names a day that exists, or null.
 *
 * A custom range arrives from a date input, which is normally valid, but the
 * maths must not build a month of buckets out of `2026-02-30` if it is not.
 */
function realDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return dayKey(parseDay(day)) === day ? day : null;
}

/** The bucket size that keeps a span of this length readable. */
function grainForSpan(span: number): TimeBucketGrain {
  return span <= 31 ? 'day' : span <= 180 ? 'week' : span <= 1100 ? 'month' : 'year';
}

function grainHeader(grain: TimeBucketGrain, locale: SupportedLocale): string {
  return tr(locale, `pages.time.bucketHeader.${grain}`);
}

function grainHeaderLower(grain: TimeBucketGrain, locale: SupportedLocale): string {
  return tr(locale, `pages.time.bucketHeaderLower.${grain}`);
}

type PeriodField = 'label' | 'labelRange' | 'short' | 'description';

function periodField(key: TimePeriodKey, field: PeriodField, locale: SupportedLocale): string {
  return tr(locale, `pages.time.periods.${key}.${field}`);
}

/**
 * The window a period key means, and how to divide it.
 *
 * `today` is one day; `week` is the last seven days; `month` and `year` are the
 * current calendar month and year to date. `all` starts at the first session.
 * `custom` uses the two supplied bounds (normalised, not in the future, and
 * never inverted). The longer windows pick a grain that keeps their chart
 * readable: days for a month, weeks for half a year, months for a couple of
 * years, years beyond that.
 */
export function timePeriodFor(
  key: TimePeriodKey,
  now: Date = new Date(),
  earliestDay: string | null = null,
  customFrom: string | null = null,
  customTo: string | null = null,
  locale: SupportedLocale = getActiveLocale(),
): TimePeriod {
  const to = dayKey(now);
  const period = (
    periodKey: TimePeriodKey,
    from: string,
    toDay: string,
    grain: TimeBucketGrain,
    descriptionKey: PeriodField = 'description',
    labelKey: 'label' | 'labelRange' = 'label',
  ): TimePeriod => ({
    key: periodKey,
    label: periodField(periodKey, labelKey, locale),
    shortLabel: periodField(periodKey, 'short', locale),
    description: periodField(periodKey, descriptionKey, locale),
    from,
    to: toDay,
    grain,
    bucketHeader: grainHeader(grain, locale),
    bucketHeaderLower: grainHeaderLower(grain, locale),
  });

  switch (key) {
    case 'today':
      return period('today', to, to, 'hour');
    case 'week':
      return period('week', addDays(to, -6), to, 'day');
    case 'month':
      return period('month', `${to.slice(0, 7)}-01`, to, 'week');
    case 'year':
      return period('year', `${to.slice(0, 4)}-01-01`, to, 'month');
    case 'custom': {
      const first = realDay(customFrom) ?? addDays(to, -6);
      const second = realDay(customTo) ?? to;
      let from = first <= second ? first : second;
      let end = first <= second ? second : first;
      // "Time spent" cannot have happened tomorrow; a future bound is clamped
      // to today rather than drawing an empty chart into the future.
      if (end > to) end = to;
      if (from > end) from = end;
      const grain: TimeBucketGrain = from === end ? 'hour' : grainForSpan(dayDiff(from, end));
      return period('custom', from, end, grain, 'description', 'labelRange');
    }
    case 'all':
    default: {
      const from = earliestDay && earliestDay < to ? earliestDay : to;
      const grain = grainForSpan(dayDiff(from, to));
      return {
        ...period('all', from, to, grain),
        description: tr(locale, 'pages.time.periods.all.description', {
          grain: tr(locale, `pages.time.grain.${grain}`),
        }),
      };
    }
  }
}

/** Bucket boundaries for a period, without any task's numbers attached. */
function bucketDefinitions(
  from: string,
  to: string,
  grain: TimeBucketGrain,
  today: string,
  nowHour: number,
  locale: SupportedLocale,
): TimeBucket[] {
  const buckets: TimeBucket[] = [];

  if (grain === 'hour') {
    // A single day is read as six four-hour blocks: enough resolution to see
    // whether the work happened in the morning or the evening, few enough to
    // label under a bar. The "current" ring belongs to the block holding now.
    for (let fromHour = 0; fromHour < 24; fromHour += 4) {
      const toHour = fromHour + 3;
      buckets.push({
        key: `${from}-h${fromHour}`,
        label: `${pad(fromHour)}:00–${pad(toHour)}:59`,
        axisLabel: pad(fromHour),
        from,
        to,
        fromHour,
        toHour,
        seconds: 0,
        sessions: 0,
        days: 0,
        percent: 0,
        isCurrent: from === today && nowHour >= fromHour && nowHour <= toHour,
      });
    }
    return buckets;
  }

  if (grain === 'day') {
    for (let cursor = from; cursor <= to; cursor = addDays(cursor, 1)) {
      const date = parseDay(cursor);
      buckets.push({
        key: cursor,
        label: fullDay(cursor, locale),
        axisLabel: String(date.getDate()),
        from: cursor,
        to: cursor,
        seconds: 0,
        sessions: 0,
        days: 0,
        percent: 0,
        isCurrent: cursor === today,
      });
    }
    return buckets;
  }

  if (grain === 'week') {
    let cursor = from;
    let index = 1;
    while (cursor <= to) {
      const proposedEnd = addDays(cursor, 6);
      const end = proposedEnd > to ? to : proposedEnd;
      buckets.push({
        key: `w-${cursor}`,
        label: shortRange(cursor, end, locale),
        axisLabel: tr(locale, 'pages.time.weekShort', { index }),
        from: cursor,
        to: end,
        seconds: 0,
        sessions: 0,
        days: 0,
        percent: 0,
        isCurrent: today >= cursor && today <= end,
      });
      cursor = addDays(end, 1);
      index++;
    }
    return buckets;
  }

  if (grain === 'month') {
    let cursor = `${from.slice(0, 7)}-01`;
    while (cursor <= to) {
      const start = parseDay(cursor);
      const next = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      const nextKey = dayKey(next);
      const end = nextKey > to ? to : addDays(nextKey, -1);
      const bucketFrom = cursor < from ? from : cursor;
      buckets.push({
        key: cursor.slice(0, 7),
        label: `${monthLong(start, locale)} ${start.getFullYear()}`,
        axisLabel: monthShort(start, locale),
        from: bucketFrom,
        to: end,
        seconds: 0,
        sessions: 0,
        days: 0,
        percent: 0,
        isCurrent: today >= bucketFrom && today <= end,
      });
      cursor = nextKey;
    }
    return buckets;
  }

  let cursor = `${from.slice(0, 4)}-01-01`;
  while (cursor <= to) {
    const start = parseDay(cursor);
    const next = new Date(start.getFullYear() + 1, 0, 1);
    const nextKey = dayKey(next);
    const end = nextKey > to ? to : addDays(nextKey, -1);
    const bucketFrom = cursor < from ? from : cursor;
    buckets.push({
      key: cursor.slice(0, 4),
      label: String(start.getFullYear()),
      axisLabel: String(start.getFullYear()),
      from: bucketFrom,
      to: end,
      seconds: 0,
      sessions: 0,
      days: 0,
      percent: 0,
      isCurrent: today >= bucketFrom && today <= end,
    });
    cursor = nextKey;
  }
  return buckets;
}

// ─────────────────────────────────────────────────────────────────────────────
// Grouping
// ─────────────────────────────────────────────────────────────────────────────

function normaliseTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function isRepeating(cadence: TimeCadence): boolean {
  return REPEATING.includes(cadence);
}

/**
 * The rhythm a piece of work shows.
 *
 * A configured recurrence is the strongest answer and is read from any task
 * sharing the title. Without one, the gaps between the days actually worked
 * decide: daily if the median gap is at most two and a half days, then weekly,
 * monthly and "occasionally". Three or more days always show a rhythm — a
 * weekly review kept on one task is still weekly. Two days are ambiguous: two
 * task rows make a routine, one row is a `multi-day` piece of work, and a
 * single task on a single day is a `one-off`.
 */
function cadenceFor(
  key: string,
  taskIds: readonly string[],
  days: readonly string[],
  tasksByTitle: ReadonlyMap<string, Task[]>,
): TimeCadence {
  if (key === UNTASKED_KEY) return 'untasked';

  const configured = (tasksByTitle.get(key) ?? []).find((task) => task.recurrence !== null);
  if (configured?.recurrence) {
    return configured.recurrence.frequency;
  }

  const gaps = days.slice(1).map((day, index) => dayDiff(days[index], day));
  const usualGap = median(gaps);

  const byGap = (): TimeCadence => {
    if (usualGap <= 2.5) return 'daily';
    if (usualGap <= 10) return 'weekly';
    if (usualGap <= 40) return 'monthly';
    return 'occasional';
  };

  // Three or more days of work show a rhythm whether or not the rows were
  // separate copies: a weekly review kept on one task still repeats weekly.
  if (days.length >= 3) return byGap();

  // Two days can be one task worked on twice (a multi-day piece of work) or two
  // copies of a routine. The number of task rows is what tells them apart.
  if (days.length === 2) {
    return taskIds.length > 1 ? byGap() : 'multi-day';
  }

  return 'one-off';
}

function groupByTitle(sessions: readonly TimeSessionView[]): Map<string, TimeSessionView[]> {
  const groups = new Map<string, TimeSessionView[]>();
  for (const session of sessions) {
    const key = normaliseTitle(session.title) || UNTASKED_KEY;
    const list = groups.get(key);
    if (list) list.push(session);
    else groups.set(key, [session]);
  }
  return groups;
}

function sumSeconds(sessions: readonly TimeSessionView[]): number {
  return sessions.reduce((total, session) => total + session.seconds, 0);
}

function distinctDays(sessions: readonly TimeSessionView[]): string[] {
  return [...new Set(sessions.map((session) => session.day))].sort();
}

function buildGroup(
  key: string,
  all: TimeSessionView[],
  periodFrom: string,
  periodTo: string,
  bucketDefs: readonly TimeBucket[],
  tasksByTitle: ReadonlyMap<string, Task[]>,
  locale: SupportedLocale,
): TimeGroup | null {
  const periodSessions = all.filter(
    (session) => session.day >= periodFrom && session.day <= periodTo,
  );
  if (!periodSessions.length) return null;

  // The groups are built newest-first, so the first title is the latest naming.
  const title = key === UNTASKED_KEY ? tr(locale, 'pages.time.untaskedTitle') : all[0].title;
  const days = distinctDays(all);
  const taskIds = [
    ...new Set(all.map((session) => session.taskId).filter((id): id is string => id !== null)),
  ];
  const first = all[all.length - 1];
  const last = all[0];
  const spanDays = dayDiff(first.day, last.day) + 1;
  const totalSeconds = sumSeconds(all);
  const totalSessionCount = all.length;
  const totalDays = days.length;
  const cadence = cadenceFor(key, taskIds, days, tasksByTitle);

  const periodDays = distinctDays(periodSessions).length;
  const buckets = bucketDefs.map((definition) => {
    const inside = periodSessions.filter((session) => {
      if (session.day < definition.from || session.day > definition.to) return false;
      if (definition.fromHour === undefined || definition.toHour === undefined) return true;
      return session.hour >= definition.fromHour && session.hour <= definition.toHour;
    });
    return {
      ...definition,
      seconds: sumSeconds(inside),
      sessions: inside.length,
      days: distinctDays(inside).length,
    };
  });
  const peak = Math.max(0, ...buckets.map((bucket) => bucket.seconds));
  for (const bucket of buckets) {
    bucket.percent = peak > 0 ? Math.round((bucket.seconds / peak) * 100) : 0;
  }

  return {
    key,
    title,
    isUntasked: key === UNTASKED_KEY,
    cadence,
    cadenceLabel: cadenceLabel(cadence, locale),
    totalSeconds,
    totalSessionCount,
    totalDays,
    firstAt: first.startedAt,
    lastAt: last.startedAt,
    firstDay: first.day,
    lastDay: last.day,
    spanDays,
    instanceCount: taskIds.length,
    averageSessionSeconds: totalSeconds / totalSessionCount,
    consistency: totalDays / spanDays,
    periodSeconds: sumSeconds(periodSessions),
    periodSessionCount: periodSessions.length,
    periodDays,
    periodSessions,
    buckets,
  };
}

function buildInsights(
  groups: readonly TimeGroup[],
  totals: TimeTotals,
  period: TimePeriod,
  locale: SupportedLocale,
): string[] {
  if (totals.allTimeSessions === 0) return [];

  if (totals.sessions === 0) {
    return [
      tr(locale, 'pages.time.insights.noSessions', {
        period: period.description,
        duration: formatDuration(totals.allTimeSeconds, locale),
        sessions: totals.allTimeSessions,
      }),
    ];
  }

  const lines: string[] = [];
  const top = groups[0];
  const share = totals.seconds > 0 ? top.periodSeconds / totals.seconds : 0;
  const repeats = isRepeating(top.cadence);
  const topLine = tr(
    locale,
    share >= 0.5 ? 'pages.time.insights.topMost' : 'pages.time.insights.topLargest',
    {
      title: top.title,
      duration: formatDuration(top.periodSeconds, locale),
      sessions: top.periodSessionCount,
      days: top.periodDays,
    },
  );
  lines.push(
    repeats
      ? topLine +
          tr(locale, 'pages.time.insights.repeatNote', {
            cadence: cadenceSentence(top.cadence, locale),
          })
      : topLine,
  );

  const repeatShare = totals.seconds > 0 ? totals.repeatSeconds / totals.seconds : 0;
  if (repeatShare >= 0.5) {
    lines.push(
      tr(locale, 'pages.time.insights.repeatShare', {
        percent: Math.round(repeatShare * 100),
        duration: formatDuration(totals.repeatSeconds, locale),
        sessions: totals.repeatSessions,
      }),
    );
  } else if (totals.oneOffSeconds > 0 && totals.seconds > 0) {
    if (totals.repeatSeconds === 0) {
      lines.push(
        tr(locale, 'pages.time.insights.noRepeatAll', {
          duration: formatDuration(totals.oneOffSeconds, locale),
        }),
      );
    } else {
      const nonRepeating = Math.round((totals.oneOffSeconds / totals.seconds) * 100);
      lines.push(
        tr(locale, 'pages.time.insights.noRepeatSplit', {
          nonRepeating,
          repeating: Math.round(repeatShare * 100),
        }),
      );
    }
  }

  const steady = [...groups]
    .filter((group) => group.totalDays >= 3 && group.consistency >= 0.5)
    .sort((a, b) => b.consistency - a.consistency || b.totalDays - a.totalDays)[0];
  if (steady) {
    lines.push(
      tr(locale, 'pages.time.insights.steady', {
        title: steady.title,
        days: steady.totalDays,
        span: steady.spanDays,
        since: formatDayLabel(steady.firstDay, locale),
        percent: Math.round(steady.consistency * 100),
      }),
    );
  }

  if (lines.length < 3) {
    const minutes = Math.round(totals.seconds / totals.sessions / 60);
    if (minutes >= 45) {
      lines.push(tr(locale, 'pages.time.insights.longBlocks', { minutes }));
    } else if (minutes <= 15 && totals.sessions >= 4) {
      lines.push(tr(locale, 'pages.time.insights.shortBlocks', { minutes }));
    }
  }

  return lines.slice(0, 3);
}

// ─────────────────────────────────────────────────────────────────────────────
// The report
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Turns raw sessions into everything the page reads.
 *
 * Only work sessions count (a break is not time on a task), and a session must
 * have a readable start and a positive duration to be placed on the page.
 */
export function buildTimeReport(input: TimeReportInput): TimeReport {
  const now = input.now ?? new Date();
  const locale = input.locale ?? getActiveLocale();
  const today = dayKey(now);

  const tasksById = new Map(input.tasks.map((task) => [task.id, task]));
  const tasksByTitle = new Map<string, Task[]>();
  for (const task of input.tasks) {
    const key = normaliseTitle(task.title);
    if (!key) continue;
    const list = tasksByTitle.get(key);
    if (list) list.push(task);
    else tasksByTitle.set(key, [task]);
  }

  const views: TimeSessionView[] = [];
  for (const session of input.sessions) {
    if (session.type !== 'work' || session.durationActual <= 0) continue;
    const started = new Date(session.startedAt);
    if (Number.isNaN(started.getTime())) continue;

    const task = session.taskId ? tasksById.get(session.taskId) : undefined;
    const title = (task?.title?.trim() || session.taskTitle?.trim() || '')
      .replace(/\s+/g, ' ')
      .trim();

    views.push({
      id: session.id,
      taskId: session.taskId,
      title,
      startedAt: session.startedAt,
      day: dayKey(started),
      hour: started.getHours(),
      seconds: session.durationActual,
      interrupted: session.interrupted,
    });
  }

  views.sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const earliest = views.length ? views[views.length - 1].day : today;
  const period = timePeriodFor(
    input.period,
    now,
    earliest,
    input.customFrom ?? null,
    input.customTo ?? null,
    locale,
  );
  const periodFrom = period.from ?? earliest;
  const periodTo = period.to;
  const bucketDefs = bucketDefinitions(
    periodFrom,
    periodTo,
    period.grain,
    today,
    now.getHours(),
    locale,
  );

  const groups: TimeGroup[] = [];
  for (const [key, sessions] of groupByTitle(views)) {
    const group = buildGroup(key, sessions, periodFrom, periodTo, bucketDefs, tasksByTitle, locale);
    if (group) groups.push(group);
  }
  groups.sort(
    (a, b) =>
      b.periodSeconds - a.periodSeconds ||
      b.totalSeconds - a.totalSeconds ||
      a.title.localeCompare(b.title),
  );

  const periodSessions = views.filter(
    (session) => session.day >= periodFrom && session.day <= periodTo,
  );
  const allTimeDays = distinctDays(views).length;
  const allTimeTitles = new Set(
    views.map((session) => normaliseTitle(session.title)).filter((title) => title !== ''),
  );
  const periodDays = distinctDays(periodSessions).length;
  const repeatSeconds = groups
    .filter((group) => isRepeating(group.cadence))
    .reduce((total, group) => total + group.periodSeconds, 0);
  const repeatSessions = groups
    .filter((group) => isRepeating(group.cadence))
    .reduce((total, group) => total + group.periodSessionCount, 0);
  const periodSeconds = sumSeconds(periodSessions);

  const totals: TimeTotals = {
    seconds: periodSeconds,
    sessions: periodSessions.length,
    days: periodDays,
    tasks: groups.filter((group) => !group.isUntasked).length,
    allTimeSeconds: sumSeconds(views),
    allTimeSessions: views.length,
    allTimeDays,
    allTimeTasks: allTimeTitles.size,
    repeatSeconds,
    repeatSessions,
    oneOffSeconds: Math.max(0, periodSeconds - repeatSeconds),
    oneOffSessions: Math.max(0, periodSessions.length - repeatSessions),
  };

  return {
    period,
    groups,
    totals,
    insights: buildInsights(groups, totals, period, locale),
    hasAnySessions: views.length > 0,
  };
}
