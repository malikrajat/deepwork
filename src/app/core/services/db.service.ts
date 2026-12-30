import { Injectable, signal } from '@angular/core';
import type Database from '@tauri-apps/plugin-sql';
import { SUPPORT_EMAIL } from '../constants/about.constants';
import {
  WATER_AMOUNT_OPTIONS,
  WATER_GOAL_OPTIONS,
  WATER_INTERVAL_OPTIONS,
} from '../constants/water.constants';
import { MOVEMENT_INTERVAL_OPTIONS } from '../constants/movement.constants';
import { ALERT_SHAKE_OPTIONS } from '../constants/alert.constants';
import { REMINDERS_STORAGE_KEY } from '../constants/reminder.constants';
import { TimerState, PomodoroSession } from '../models/session.model';
import { AppSettings, DEFAULT_SETTINGS } from '../models/settings.model';
import { normalizeLocalePreference } from '../models/i18n.model';
import {
  Task,
  type RecurrenceConfig,
  type TaskQuadrant,
  type TaskStatus,
} from '../models/task.model';
import {
  Goal,
  type GoalBreakdownMethod,
  type GoalFrequency,
  type GoalMilestone,
} from '../models/goal.model';
import { StandingReminder } from '../models/reminder.model';
import { WaterEntry } from '../models/water.model';
import {
  VOICE_LANGUAGE_CODES,
  VOICE_VOCABULARY_KINDS,
  type VoiceDictionaryCacheRow,
  type VoiceDictionaryCategory,
  type VoiceLanguageCode,
  type VoiceVocabularyEntry,
  type VoiceVocabularyKind,
} from '../models/voice.model';
import { parseReminder } from '../utils/reminder.util';
import { localDayStart, parseTimeOfDay, sanitiseAmount } from '../utils/water.util';

/** True when running inside the packaged desktop app (Tauri). */
const IN_TAURI = typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis;

export interface HabitRecord {
  id: string;
  name: string;
  icon: string;
  targetFrequency: string;
  createdAt: string;
}

export interface HabitEntryRecord {
  id: string;
  habitId: string;
  completedAt: string;
}

export interface JournalEntryRecord {
  id: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeepWorkBackup {
  version: number;
  exportedAt: string;
  sessions: PomodoroSession[];
  tasks: Task[];
  habits: HabitRecord[];
  habitEntries: HabitEntryRecord[];
  journal: JournalEntryRecord[];
  settings: AppSettings;
  timerState: TimerState | null;
  scheduleDays: unknown;
  schedulePrefs: unknown;
  goals: Goal[];
  goalPlanDone: unknown;
  dailyBreakdown: unknown;
  progressState: unknown;
  voiceState: unknown;
  waterIntake: WaterEntry[];
  standingReminders: StandingReminder[];
}

type DbRow = Record<string, unknown>;

interface SettingsRow {
  work_duration?: number | null;
  short_break?: number | null;
  long_break?: number | null;
  sessions_before_long_break?: number | null;
  notification_sound?: string | null;
  tray_behavior?: string | null;
  theme?: string | null;
  notification_repeat_interval?: number | null;
  start_with_system?: number | null;
  always_on_top?: number | null;
  desktop_prefs_prompted?: number | null;
  launch_prompted?: number | null;
  startup_nudge?: number | null;
  taskbar_pin_nudge?: number | null;
  water_reminders?: number | null;
  water_start?: string | null;
  water_end?: string | null;
  water_interval_minutes?: number | null;
  water_amount_ml?: number | null;
  water_goal_ml?: number | null;
  water_auto_log_when_minimized?: number | null;
  alert_shake_ms?: number | null;
  carry_forward_tasks?: number | null;
  movement_reminders?: number | null;
  movement_start?: string | null;
  movement_end?: string | null;
  movement_interval_minutes?: number | null;
  locale?: string | null;
}

interface TimerStateRow {
  is_running?: number | boolean | null;
  type?: TimerState['type'] | null;
  remaining_seconds?: number | null;
  task_id?: string | null;
  session_count?: number | null;
  started_at?: string | null;
  last_active_date?: string | null;
}

interface SessionRow {
  id: string;
  task_id: string | null;
  task_title?: string | null;
  type: PomodoroSession['type'];
  duration_planned: number;
  duration_actual: number;
  started_at: string;
  completed_at: string | null;
  interrupted?: number | boolean | null;
}

interface HabitRow {
  id: string;
  name: string;
  icon: string;
  target_frequency: string;
  created_at: string;
}

interface HabitEntryRow {
  id: string;
  habit_id: string;
  completed_at: string;
}

interface JournalRow {
  id: string;
  date: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  description?: string | null;
  priority?: number | null;
  status?: string | null;
  quadrant?: string | null;
  deadline?: string | null;
  tags?: unknown;
  recurrence?: unknown;
  today_order?: number | null;
  todayOrder?: number | null;
  today_order_date?: string | null;
  todayOrderDate?: string | null;
  created_at?: string | null;
  createdAt?: string | null;
  completed_at?: string | null;
  completedAt?: string | null;
  updated_at?: string | null;
  updatedAt?: string | null;
}

interface WaterRow {
  id: string;
  amount_ml: number;
  logged_at: string;
}

interface VoiceVocabularyRow {
  id: string;
  term: string;
  weight?: number | null;
  kind?: unknown;
  language?: unknown;
  variants?: unknown;
}

interface VoiceDictionaryRow {
  id: string;
  source_lang?: unknown;
  target_lang?: unknown;
  phrase: string;
  translation: string;
  category?: unknown;
  updated_at?: string | null;
  updatedAt?: string | null;
}

/** What the desktop layer found at the database path before it was opened. */
interface DbReport {
  present: boolean;
  bytes: number;
  holdsData: boolean;
  unreadable: string | null;
  path: string;
}

/**
 * A database that is there, holds data, and cannot be read.
 *
 * Thrown by {@link DbService.init} instead of opening the database, and it is the
 * one error in this app that is deliberately allowed to stop startup: the only
 * other answer the stack offers is to create a new database over the old one,
 * which is the loss this whole guard exists to prevent.
 */
export class DatabaseUnreadableError extends Error {
  constructor(
    readonly report: DbReport,
    /**
     * What the SQL layer said when it could not open the file, when it got that
     * far.
     *
     * The header check and the plugin's own open fail for different reasons —
     * "this is not a database" against "a migration this build embeds no longer
     * matches the one recorded here" — and the second one is worth showing: it
     * names the thing that is actually wrong.
     */
    readonly reason: string | null = null,
  ) {
    super(
      `DeepWork found its database at ${report.path} but could not read it` +
        `${reason ? ` (${reason})` : report.unreadable ? ` (${report.unreadable})` : ''}. ` +
        `Nothing has been changed or deleted — the file is still there. Move it aside, or ` +
        `contact support at ${SUPPORT_EMAIL} with it, and DeepWork will start with a fresh database.`,
    );
    this.name = 'DatabaseUnreadableError';
  }
}

/**
 * Wraps @tauri-apps/plugin-sql with typed, parameterized query methods.
 *
 * In the desktop app the plugin is the store. Everywhere else — a browser tab,
 * the web build at `app.deepwork.rajatmalik.dev`, `ng serve` — there is no Tauri
 * to call, so `localStorage` is the store; see {@link DbService.open} for why
 * that is decided before the plugin is asked rather than after it refuses.
 */
@Injectable({ providedIn: 'root' })
export class DbService {
  private db: Database | null = null;
  private readonly initialized = signal(false);
  private isBrowser = false;

  /**
   * The startup that is in progress, if one is.
   *
   * The guard runs once per launch no matter how many callers ask for the
   * database at the same moment — see {@link init}.
   */
  private starting?: Promise<void>;

  /** The database file on disk, as the desktop layer resolved it. */
  readonly filePath = signal<string | null>(null);

  /**
   * What the desktop layer found at the path before anything opened it.
   *
   * Kept because the answer decides what a failed open *means*: a plugin that
   * cannot connect is a browser build or a first run when there is no file, and
   * it is a database that must not be replaced by an empty one when the file is
   * there and holds data. The second case used to be answered with a silent
   * switch to localStorage, which is a working app with the user's real work
   * sitting unused on disk — the failure that looks like success.
   */
  private guardReport: DbReport | null = null;

  /**
   * The database that was refused, when one was.
   *
   * Held as state rather than only thrown, because a thrown error from an
   * initializer is a line in a log file — and the user staring at an app with no
   * data in it is the one person who needs to know that their tasks are still on
   * disk. The shell renders this instead of the app, see `DatabaseErrorComponent`.
   */
  readonly failure = signal<DatabaseUnreadableError | null>(null);

  /**
   * True once the database on disk has been checked and consented to be opened.
   *
   * Set as soon as the guard has run — a real desktop build waits on it before
   * opening anything; the browser build has no file to guard and sets it at once.
   */
  readonly welcomed = signal(false);

  /**
   * Opens the database — after asking whether there is one worth protecting.
   *
   * Three things happen before the SQL plugin is handed the connection string,
   * and the order matters:
   *
   * 1. **The file is checked, read-only** (`db_preflight`). A database that is
   *    there, holds data, and cannot be read is *not* opened: the plugin's answer
   *    to an unopenable database is to create a new one, so opening it is how
   *    the user's tasks are replaced by an empty database that looks exactly the
   *    same. {@link DatabaseUnreadableError} is thrown instead.
   * 2. **What is there is copied aside** (`db_backup`). A copy taken now is the
   *    state the user left behind; a copy taken after the plugin opens it is a
   *    copy of a schema half-way through migrating. This is best effort on
   *    purpose — a backup that cannot be written must not be the thing that
   *    stops the app.
   * 3. **Only then** is the database opened, and the migrations the plugin finds
   *    pending are applied to *that* file. Every migration this app has ever
   *    shipped adds to the schema; none drops a table or deletes a row, which is
   *    what a `tasks` table full of finished work needs in order to survive an
   *    upgrade. A checksum that differs only because of the line endings a
   *    checkout wrote is reconciled between steps 2 and 3 (see
   *    `db_repair_migrations`), so a working database is not refused over bytes
   *    that do not describe its schema.
   *
   * The check and the copy are desktop-only: a browser tab has `localStorage` and
   * nothing to lose by an upgrade.
   *
   * **Safe to call from several places at once**, which it now is: the shell opens
   * the database as it starts and the first page or service to need it asks in the
   * same breath. The flag below only stopped *repeat* calls — two callers
   * arriving together both passed it, both ran the guard, and both then raced to
   * assign `this.db`, so one of them could be left reading settings through a
   * connection that the other had not made yet. The promise is therefore what is
   * cached, not the flag.
   */
  async init(): Promise<void> {
    if (this.initialized()) return;
    // One startup, one guard, one connection — however many callers ask for it.
    this.starting ??= this.open();
    await this.starting;
  }

  /** The one place the database is actually opened. See {@link init}. */
  private async open(): Promise<void> {
    if (!IN_TAURI) {
      // A browser tab has no Tauri to call. `Database.load` reaches for
      // `__TAURI_INTERNALS__.invoke`, which is not there, so the attempt can only
      // end in a TypeError — caught, but printed on every visit as though the app
      // were broken. The answer is known before the attempt, so the attempt is not
      // made: outside the desktop app the store is `localStorage`, and the app says
      // so once, quietly.
      this.isBrowser = true;
      this.welcomed.set(true);
      this.initialized.set(true);
      console.info('DbService: browser build — storing in localStorage');
      return;
    }

    await this.guard();
    // The guard refused the file and has already said why. Stopping here lets
    // the shell render that explanation: throwing from an app initializer is a
    // blank window, and the one user who needs the message is the one who would
    // get the blank window.
    if (this.failure()) {
      this.initialized.set(true);
      return;
    }
    this.welcomed.set(true);

    try {
      const { default: Database } = await import('@tauri-apps/plugin-sql');
      const database = await Database.load('sqlite:deepwork.db');

      // A database that cannot be queried is not a database this app may use.
      // The package is installed in this tree, so `load` can hand back a
      // connection that only ever fails, one query at a time, in whatever happens
      // to ask first. Asking once, here, turns that into the fallback below.
      if (typeof database?.select === 'function') {
        await database.select('SELECT 1');
        this.db = database;
      } else {
        throw new Error('the SQL plugin returned no usable connection');
      }

      this.initialized.set(true);
    } catch (err) {
      // Every failure that reaches here is a desktop build — the browser returned
      // above — so the guard has run and its report is the thing that decides
      // what this failure *means*. A file that is there, holds data and could not
      // be opened is not a reason to start over in localStorage: that would leave
      // the user's real tasks in a database the app no longer reads, while every
      // screen says the app is working.
      const report = this.guardReport;
      if (report?.present && report.holdsData) {
        console.error('DbService: the database could not be opened', err);
        this.db = null;
        this.failure.set(new DatabaseUnreadableError(report, describe(err)));
        this.initialized.set(true);
        return;
      }

      // Nothing on disk worth protecting, and the plugin still would not open —
      // a development tree whose Rust half is missing, for instance. This session
      // runs on the browser store. It is a warning rather than a quiet info
      // because, in a packaged build, it means the SQL layer itself is absent.
      console.warn('DbService: the SQL plugin is unavailable — using localStorage', err);
      this.db = null;
      this.isBrowser = true;
      this.initialized.set(true);
    }
  }

  /**
   * Runs the desktop-only steps that come before the database is opened.
   *
   * Separated from {@link init} because it is the part that talks to the Rust
   * layer, and because it is the part with something to say to the user: the
   * guard's report is kept (see {@link filePath}) so the app can point at the real
   * file when it has to refuse. The steps are, in order: check the file without
   * writing to it, copy it aside, and only then — because both of those have
   * already happened — let the repair of a line-ending checksum write to it.
   */
  private async guard(): Promise<void> {
    const { invoke } = await import('@tauri-apps/api/core');

    let report: DbReport;
    try {
      report = await invoke<DbReport>('db_preflight');
    } catch (err) {
      // The desktop layer could not answer at all. That is not a reason to
      // refuse to start — the database may be perfectly fine — and it is not a
      // reason to skip the plugin's own creation either, because the plugin is
      // what makes a first run work.
      console.warn('DbService: the database could not be checked before opening', err);
      return;
    }

    this.filePath.set(report.path);
    this.guardReport = report;

    if (report.present && report.holdsData && report.unreadable) {
      // Refused, not thrown: see `open`. The card in the shell is the message.
      this.failure.set(new DatabaseUnreadableError(report));
      return;
    }

    try {
      // `launch` names the copy. Every launch that gets this far makes one, which
      // is the cheap half of the promise: a rolling series of the file as it was,
      // for the upgrade that turns out badly.
      await invoke('db_backup', { note: 'launch' });
    } catch (err) {
      console.warn('DbService: the database could not be backed up before opening', err);
    }

    try {
      // A checksum that differs only by the line endings a checkout wrote is
      // repaired before the plugin sees it — otherwise sqlx refuses a database
      // whose schema is perfectly fine. After the backup, because this is the
      // first write of the launch. See `src-tauri/src/db_migrations.rs`.
      const { repaired } = await invoke<{ repaired: number[] }>('db_repair_migrations');
      if (repaired?.length) {
        console.info(
          `DbService: migration checksums repaired for line endings: ${repaired.join(', ')}`,
        );
      }
    } catch (err) {
      // A repair that cannot run leaves the database exactly as it was. The
      // plugin still gets its turn, and its own error reaches the user through
      // the database card rather than as a silent switch of stores.
      console.warn('DbService: migration checksums could not be checked', err);
    }
  }

  /**
   * Asks the database's own engine whether it is internally consistent.
   *
   * The desktop-side check reads the file's header and nothing else — see
   * `src-tauri/src/db_guard.rs` for why the deeper check cannot live there — so
   * this is where the pages themselves are checked, through the SQLite this app
   * has already linked rather than a second copy of it.
   *
   * Called after the database is open rather than before it, because it needs a
   * connection to ask. The answer is reported and the app carries on: by the time
   * it arrives the database is open and the migrations have run, so the only
   * thing left to do with a bad verdict is to say so — and the copies in the
   * `backups` folder are what to say it with.
   *
   * Returns a sentence when the database is damaged, and `null` when it is fine
   * or could not be asked.
   */
  async verify(): Promise<string | null> {
    if (this.isBrowser || !this.db) return null;
    try {
      const rows = await this.query<Record<string, unknown>>('PRAGMA integrity_check');
      const verdict = Object.values(rows[0] ?? {})[0];
      if (typeof verdict === 'string' && verdict.toLowerCase() !== 'ok') {
        return `DeepWork's database reports a problem: ${verdict}. Any backups that exist are in the "backups" folder beside it.`;
      }
      return null;
    } catch (err) {
      console.warn('DbService: the database could not be checked for damage', err);
      return null;
    }
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (!this.db) return [];
    return this.db.select<T[]>(sql, params);
  }
  async execute(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rowsAffected: number; lastInsertId: number }> {
    if (!this.db) return { rowsAffected: 0, lastInsertId: 0 };
    const result = await this.db.execute(sql, params);
    return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId ?? 0 };
  }

  // --- localStorage helpers ---
  private lsGet<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`deepwork_${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  private lsSet(key: string, value: unknown): void {
    localStorage.setItem(`deepwork_${key}`, JSON.stringify(value));
  }

  async getSettings(): Promise<AppSettings> {
    if (this.isBrowser) {
      const raw = this.lsGet<Partial<AppSettings>>('settings', {});
      // Carry-forward used to be stored as on by default. Migrate existing
      // browser stores once so only an explicit Settings choice turns it on.
      const migrationKey = 'deepwork_carry_forward_opt_in_v1';
      let migrated: boolean;
      try {
        migrated = localStorage.getItem(migrationKey) === '1';
      } catch {
        migrated = true;
      }
      if (!migrated) {
        if (raw.carryForwardTasks === true) {
          raw.carryForwardTasks = false;
          this.lsSet('settings', raw);
        }
        try {
          localStorage.setItem(migrationKey, '1');
        } catch {
          /* storage unavailable */
        }
      }
      // The browser fallback stores the same settings as one JSON object, so it
      // needs the same repair the columns get: a hand-edited store must not be
      // able to hand the reminder a cadence that is not on the menu.
      return repairSettings({ ...DEFAULT_SETTINGS, ...raw });
    }
    const rows = await this.query<DbRow>('SELECT * FROM settings WHERE id = 1');
    if (!rows.length) return DEFAULT_SETTINGS;
    const r = rows[0] as unknown as SettingsRow;
    return repairSettings({
      workDuration: r.work_duration ?? DEFAULT_SETTINGS.workDuration,
      shortBreak: r.short_break ?? DEFAULT_SETTINGS.shortBreak,
      longBreak: r.long_break ?? DEFAULT_SETTINGS.longBreak,
      sessionsBeforeLongBreak:
        r.sessions_before_long_break ?? DEFAULT_SETTINGS.sessionsBeforeLongBreak,
      notificationSound:
        r.notification_sound === 'bell' ||
        r.notification_sound === 'chime' ||
        r.notification_sound === 'ding' ||
        r.notification_sound === 'none'
          ? r.notification_sound
          : DEFAULT_SETTINGS.notificationSound,
      notificationRepeatInterval:
        r.notification_repeat_interval ?? DEFAULT_SETTINGS.notificationRepeatInterval,
      alertShakeMs:
        typeof r.alert_shake_ms === 'number' ? r.alert_shake_ms : DEFAULT_SETTINGS.alertShakeMs,
      trayBehavior:
        r.tray_behavior === 'minimize' || r.tray_behavior === 'quit'
          ? r.tray_behavior
          : DEFAULT_SETTINGS.trayBehavior,
      theme:
        r.theme === 'light' || r.theme === 'dark' || r.theme === 'system'
          ? r.theme
          : DEFAULT_SETTINGS.theme,
      locale: normalizeLocalePreference(r.locale),
      startWithSystem:
        r.start_with_system === undefined || r.start_with_system === null
          ? DEFAULT_SETTINGS.startWithSystem
          : r.start_with_system !== 0,
      alwaysOnTop:
        r.always_on_top === undefined || r.always_on_top === null
          ? DEFAULT_SETTINGS.alwaysOnTop
          : r.always_on_top !== 0,
      desktopPrefsPrompted:
        r.desktop_prefs_prompted === undefined || r.desktop_prefs_prompted === null
          ? DEFAULT_SETTINGS.desktopPrefsPrompted
          : r.desktop_prefs_prompted !== 0,
      launchPrompted:
        r.launch_prompted === undefined || r.launch_prompted === null
          ? DEFAULT_SETTINGS.launchPrompted
          : r.launch_prompted !== 0,
      startupNudge:
        r.startup_nudge === undefined || r.startup_nudge === null
          ? DEFAULT_SETTINGS.startupNudge
          : r.startup_nudge !== 0,
      taskbarPinNudge:
        r.taskbar_pin_nudge === undefined || r.taskbar_pin_nudge === null
          ? DEFAULT_SETTINGS.taskbarPinNudge
          : r.taskbar_pin_nudge !== 0,
      waterReminders:
        r.water_reminders === undefined || r.water_reminders === null
          ? DEFAULT_SETTINGS.waterReminders
          : r.water_reminders !== 0,
      waterStart: typeof r.water_start === 'string' ? r.water_start : DEFAULT_SETTINGS.waterStart,
      waterEnd: typeof r.water_end === 'string' ? r.water_end : DEFAULT_SETTINGS.waterEnd,
      waterIntervalMinutes:
        typeof r.water_interval_minutes === 'number'
          ? r.water_interval_minutes
          : DEFAULT_SETTINGS.waterIntervalMinutes,
      waterAmountMl:
        typeof r.water_amount_ml === 'number' ? r.water_amount_ml : DEFAULT_SETTINGS.waterAmountMl,
      waterGoalMl:
        typeof r.water_goal_ml === 'number' ? r.water_goal_ml : DEFAULT_SETTINGS.waterGoalMl,
      waterAutoLogWhenMinimized:
        r.water_auto_log_when_minimized === undefined || r.water_auto_log_when_minimized === null
          ? DEFAULT_SETTINGS.waterAutoLogWhenMinimized
          : r.water_auto_log_when_minimized !== 0,
      movementReminders:
        r.movement_reminders === undefined || r.movement_reminders === null
          ? DEFAULT_SETTINGS.movementReminders
          : r.movement_reminders !== 0,
      movementStart:
        typeof r.movement_start === 'string' ? r.movement_start : DEFAULT_SETTINGS.movementStart,
      movementEnd:
        typeof r.movement_end === 'string' ? r.movement_end : DEFAULT_SETTINGS.movementEnd,
      movementIntervalMinutes:
        typeof r.movement_interval_minutes === 'number'
          ? r.movement_interval_minutes
          : DEFAULT_SETTINGS.movementIntervalMinutes,
      carryForwardTasks:
        r.carry_forward_tasks === undefined || r.carry_forward_tasks === null
          ? DEFAULT_SETTINGS.carryForwardTasks
          : r.carry_forward_tasks !== 0,
    });
  }

  async saveSettings(s: AppSettings): Promise<void> {
    const merged = { ...DEFAULT_SETTINGS, ...s };
    if (this.isBrowser) {
      try {
        localStorage.setItem('deepwork_carry_forward_opt_in_v1', '1');
      } catch {
        /* storage unavailable */
      }
      this.lsSet('settings', merged);
      return;
    }
    // `calendar_reminders` is still a column — a database that has been upgraded
    // rather than recreated keeps it — but nothing reads or writes it any more.
    await this.execute(
      `UPDATE settings SET work_duration = $1, short_break = $2, long_break = $3,
       sessions_before_long_break = $4, notification_sound = $5, tray_behavior = $6, theme = $7,
       notification_repeat_interval = $8, start_with_system = $9,
       always_on_top = $10, desktop_prefs_prompted = $11, water_reminders = $12,
       water_start = $13, water_end = $14, water_interval_minutes = $15,
       water_amount_ml = $16, water_goal_ml = $17,
       water_auto_log_when_minimized = $18,
       alert_shake_ms = $19,
       carry_forward_tasks = $20,
       launch_prompted = $21,
       startup_nudge = $22,
       taskbar_pin_nudge = $23,
       movement_reminders = $24,
       movement_start = $25,
       movement_end = $26,
       movement_interval_minutes = $27,
       locale = $28
       WHERE id = 1`,
      [
        merged.workDuration,
        merged.shortBreak,
        merged.longBreak,
        merged.sessionsBeforeLongBreak,
        merged.notificationSound,
        merged.trayBehavior,
        merged.theme,
        merged.notificationRepeatInterval,
        merged.startWithSystem ? 1 : 0,
        merged.alwaysOnTop ? 1 : 0,
        merged.desktopPrefsPrompted ? 1 : 0,
        merged.waterReminders ? 1 : 0,
        merged.waterStart,
        merged.waterEnd,
        merged.waterIntervalMinutes,
        merged.waterAmountMl,
        merged.waterGoalMl,
        merged.waterAutoLogWhenMinimized ? 1 : 0,
        merged.alertShakeMs,
        merged.carryForwardTasks ? 1 : 0,
        merged.launchPrompted ? 1 : 0,
        merged.startupNudge ? 1 : 0,
        merged.taskbarPinNudge ? 1 : 0,
        merged.movementReminders ? 1 : 0,
        merged.movementStart,
        merged.movementEnd,
        merged.movementIntervalMinutes,
        normalizeLocalePreference(merged.locale),
      ],
    );
  }

  async getTimerState(): Promise<TimerState | null> {
    if (this.isBrowser) return this.lsGet<TimerState | null>('timerState', null);
    const rows = await this.query<DbRow>('SELECT * FROM timer_state WHERE id = 1');
    if (!rows.length) return null;
    const r = rows[0] as unknown as TimerStateRow;
    return {
      isRunning: !!r.is_running,
      type: r.type ?? 'work',
      remainingSeconds: r.remaining_seconds ?? 0,
      taskId: r.task_id ?? null,
      sessionCount: r.session_count ?? 0,
      startedAt: r.started_at ?? null,
      lastActiveDate: r.last_active_date ?? null,
    };
  }

  async saveTimerState(state: TimerState): Promise<void> {
    if (this.isBrowser) {
      this.lsSet('timerState', state);
      return;
    }
    await this.execute(
      `UPDATE timer_state SET is_running = $1, type = $2, remaining_seconds = $3,
       task_id = $4, session_count = $5, started_at = $6, last_active_date = $7 WHERE id = 1`,
      [
        state.isRunning ? 1 : 0,
        state.type,
        state.remainingSeconds,
        state.taskId,
        state.sessionCount,
        state.startedAt,
        state.lastActiveDate,
      ],
    );
  }

  async saveSession(session: PomodoroSession): Promise<void> {
    if (this.isBrowser) {
      const sessions = this.lsGet<PomodoroSession[]>('sessions', []);
      sessions.push(session);
      this.lsSet('sessions', sessions);
      return;
    }
    await this.execute(
      `INSERT INTO sessions (id, task_id, task_title, type, duration_planned, duration_actual, started_at, completed_at, interrupted)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        session.id,
        session.taskId,
        session.taskTitle ?? null,
        session.type,
        session.durationPlanned,
        session.durationActual,
        session.startedAt,
        session.completedAt,
        session.interrupted ? 1 : 0,
      ],
    );
  }

  async getTodaySessions(): Promise<PomodoroSession[]> {
    // Local midnight, not the UTC date: the day the user is living in is the one
    // whose sessions belong here. A UTC slice kept yesterday's evening sessions
    // in "today" for anyone east of Greenwich and dropped today's evening ones
    // for anyone west of it.
    const since = localDayStart().toISOString();
    if (this.isBrowser) {
      const all = this.lsGet<PomodoroSession[]>('sessions', []);
      return all.filter((s) => s.startedAt >= since);
    }
    const rows = await this.query<DbRow>(
      `SELECT * FROM sessions WHERE started_at >= $1 ORDER BY started_at ASC`,
      [since],
    );
    return rows.map((row) => {
      const r = row as unknown as SessionRow;
      return {
        id: r.id,
        taskId: r.task_id,
        taskTitle: r.task_title ?? null,
        type: r.type,
        durationPlanned: r.duration_planned,
        durationActual: r.duration_actual,
        startedAt: r.started_at,
        completedAt: r.completed_at,
        interrupted: !!r.interrupted,
      };
    });
  }

  async getAllSessions(): Promise<PomodoroSession[]> {
    if (this.isBrowser) {
      return this.lsGet<PomodoroSession[]>('sessions', []);
    }
    const rows = await this.query<DbRow>(`SELECT * FROM sessions ORDER BY started_at DESC`);
    return rows.map((row) => {
      const r = row as unknown as SessionRow;
      return {
        id: r.id,
        taskId: r.task_id,
        taskTitle: r.task_title ?? null,
        type: r.type,
        durationPlanned: r.duration_planned,
        durationActual: r.duration_actual,
        startedAt: r.started_at,
        completedAt: r.completed_at,
        interrupted: !!r.interrupted,
      };
    });
  }

  // ==================== HABIT METHODS ====================

  async getHabits(): Promise<HabitRecord[]> {
    if (this.isBrowser) return this.lsGet<HabitRecord[]>('habits', []);
    const rows = await this.query<DbRow>('SELECT * FROM habits ORDER BY created_at ASC');
    return rows.map((row) => {
      const r = row as unknown as HabitRow;
      return {
        id: r.id,
        name: r.name,
        icon: r.icon,
        targetFrequency: r.target_frequency,
        createdAt: r.created_at,
      };
    });
  }

  async createHabit(habit: {
    id: string;
    name: string;
    icon: string;
    targetFrequency: string;
    createdAt: string;
  }): Promise<void> {
    if (this.isBrowser) {
      const habits = this.lsGet<HabitRecord[]>('habits', []);
      habits.push(habit);
      this.lsSet('habits', habits);
      return;
    }
    await this.execute(
      `INSERT INTO habits (id, name, icon, target_frequency, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [habit.id, habit.name, habit.icon, habit.targetFrequency, habit.createdAt],
    );
  }

  async deleteHabit(id: string): Promise<void> {
    if (this.isBrowser) {
      const habits = this.lsGet<HabitRecord[]>('habits', []).filter((h) => h.id !== id);
      this.lsSet('habits', habits);
      const entries = this.lsGet<HabitEntryRecord[]>('habitEntries', []).filter(
        (e) => e.habitId !== id,
      );
      this.lsSet('habitEntries', entries);
      return;
    }
    await this.execute('DELETE FROM habits WHERE id = $1', [id]);
  }

  async getAllHabitEntries(): Promise<HabitEntryRecord[]> {
    if (this.isBrowser) {
      return this.lsGet<HabitEntryRecord[]>('habitEntries', []);
    }
    const rows = await this.query<DbRow>('SELECT * FROM habit_entries ORDER BY completed_at ASC');
    return rows.map((row) => {
      const r = row as unknown as HabitEntryRow;
      return { id: r.id, habitId: r.habit_id, completedAt: r.completed_at };
    });
  }

  async addHabitEntry(entry: { id: string; habitId: string; completedAt: string }): Promise<void> {
    if (this.isBrowser) {
      const entries = this.lsGet<HabitEntryRecord[]>('habitEntries', []);
      entries.push(entry);
      this.lsSet('habitEntries', entries);
      return;
    }
    await this.execute(
      `INSERT INTO habit_entries (id, habit_id, completed_at) VALUES ($1, $2, $3)`,
      [entry.id, entry.habitId, entry.completedAt],
    );
  }

  async removeHabitEntry(id: string): Promise<void> {
    if (this.isBrowser) {
      const entries = this.lsGet<HabitEntryRecord[]>('habitEntries', []).filter((e) => e.id !== id);
      this.lsSet('habitEntries', entries);
      return;
    }
    await this.execute('DELETE FROM habit_entries WHERE id = $1', [id]);
  }

  // ==================== JOURNAL METHODS ====================

  async getJournalEntries(): Promise<JournalEntryRecord[]> {
    if (this.isBrowser) return this.lsGet<JournalEntryRecord[]>('journal', []);
    const rows = await this.query<DbRow>('SELECT * FROM journal_entries ORDER BY date DESC');
    return rows.map((row) => {
      const r = row as unknown as JournalRow;
      return {
        id: r.id,
        date: r.date,
        content: r.content,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  }

  async saveJournalEntry(entry: {
    id: string;
    date: string;
    content: string;
    createdAt: string;
    updatedAt: string;
  }): Promise<void> {
    if (this.isBrowser) {
      const entries = this.lsGet<JournalEntryRecord[]>('journal', []);
      const idx = entries.findIndex((e) => e.date === entry.date);
      if (idx >= 0) entries[idx] = entry;
      else entries.push(entry);
      this.lsSet('journal', entries);
      return;
    }
    await this.execute(
      `INSERT INTO journal_entries (id, date, content, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(date) DO UPDATE SET content = $3, updated_at = $5`,
      [entry.id, entry.date, entry.content, entry.createdAt, entry.updatedAt],
    );
  }

  async deleteJournalEntry(date: string): Promise<void> {
    if (this.isBrowser) {
      const entries = this.lsGet<JournalEntryRecord[]>('journal', []).filter(
        (e) => e.date !== date,
      );
      this.lsSet('journal', entries);
      return;
    }
    await this.execute('DELETE FROM journal_entries WHERE date = $1', [date]);
  }

  // ==================== TASK METHODS ====================

  async getTasks(): Promise<Task[]> {
    if (this.isBrowser) return this.lsGet<Task[]>('tasks', []);
    const rows = await this.query<DbRow>('SELECT * FROM tasks ORDER BY created_at DESC');
    return rows.map((row) => this.mapTask(row as unknown as TaskRow));
  }

  async getTasksByQuadrant(quadrant: string): Promise<Task[]> {
    if (this.isBrowser) {
      return this.lsGet<Task[]>('tasks', []).filter((t) => t.quadrant === quadrant);
    }
    const rows = await this.query<DbRow>(
      'SELECT * FROM tasks WHERE quadrant = $1 ORDER BY priority ASC',
      [quadrant],
    );
    return rows.map((row) => this.mapTask(row as unknown as TaskRow));
  }

  async createTask(task: Task): Promise<void> {
    if (this.isBrowser) {
      const tasks = this.lsGet<Task[]>('tasks', []);
      tasks.unshift(task);
      this.lsSet('tasks', tasks);
      return;
    }
    await this.execute(
      `INSERT INTO tasks (id, title, description, priority, status, quadrant, deadline, tags, recurrence, today_order, today_order_date, created_at, completed_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        task.id,
        task.title,
        task.description,
        task.priority,
        task.status,
        task.quadrant,
        task.deadline,
        JSON.stringify(task.tags),
        task.recurrence ? JSON.stringify(task.recurrence) : null,
        task.todayOrder,
        task.todayOrderDate ?? null,
        task.createdAt,
        task.completedAt,
        task.updatedAt ?? task.createdAt,
      ],
    );
  }

  async updateTask(task: Task): Promise<void> {
    if (this.isBrowser) {
      const tasks = this.lsGet<Task[]>('tasks', []);
      const idx = tasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) tasks[idx] = task;
      this.lsSet('tasks', tasks);
      return;
    }
    await this.execute(
      `UPDATE tasks SET title=$1, description=$2, priority=$3, status=$4, quadrant=$5,
       deadline=$6, tags=$7, recurrence=$8, today_order=$9, today_order_date=$10,
       completed_at=$11, updated_at=$12 WHERE id=$13`,
      [
        task.title,
        task.description,
        task.priority,
        task.status,
        task.quadrant,
        task.deadline,
        JSON.stringify(task.tags),
        task.recurrence ? JSON.stringify(task.recurrence) : null,
        task.todayOrder,
        task.todayOrderDate ?? null,
        task.completedAt,
        task.updatedAt ?? task.createdAt,
        task.id,
      ],
    );
  }

  async deleteTask(id: string): Promise<void> {
    if (this.isBrowser) {
      const tasks = this.lsGet<Task[]>('tasks', []).filter((t) => t.id !== id);
      this.lsSet('tasks', tasks);
      return;
    }
    await this.execute('DELETE FROM tasks WHERE id = $1', [id]);
  }

  /**
   * Forgets "Add to Today" stars that were for another day.
   *
   * `today_order` is a position on one day's board, and `today_order_date` says
   * which day. A star from an earlier day — or a legacy star with no date at
   * all — is not today's, and leaving it in the row makes the database claim a
   * task is on a list it is not on. The daily upkeep clears both halves in one
   * write rather than rewriting every task. `updated_at` is deliberately not
   * touched: this is housekeeping, not the user editing a task.
   */
  async clearStaleTodayPins(today: string): Promise<void> {
    if (this.isBrowser) {
      const tasks = this.lsGet<Task[]>('tasks', []).map((task) =>
        task.todayOrder !== null && task.todayOrderDate !== today
          ? { ...task, todayOrder: null, todayOrderDate: null }
          : task,
      );
      this.lsSet('tasks', tasks);
      return;
    }
    await this.execute(
      `UPDATE tasks SET today_order = NULL, today_order_date = NULL
       WHERE today_order IS NOT NULL AND (today_order_date IS NULL OR today_order_date <> $1)`,
      [today],
    );
  }

  async searchTasks(query: string): Promise<Task[]> {
    if (this.isBrowser) {
      const q = query.toLowerCase();
      return this.lsGet<Task[]>('tasks', []).filter(
        (t) => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q),
      );
    }
    const rows = await this.query<DbRow>(
      'SELECT * FROM tasks WHERE title LIKE $1 OR description LIKE $1 ORDER BY created_at DESC',
      [`%${query}%`],
    );
    return rows.map((row) => this.mapTask(row as unknown as TaskRow));
  }

  // ==================== WATER METHODS ====================

  /**
   * Drinks logged at or after `sinceIso`, oldest first.
   *
   * Filtered by instant rather than by calendar day so the caller decides what
   * "today" means — the user's own timezone, not the database's.
   */
  async getWaterIntakeSince(sinceIso: string): Promise<WaterEntry[]> {
    if (this.isBrowser) {
      return this.readBrowserWater().filter((entry) => entry.loggedAt >= sinceIso);
    }
    const rows = await this.query<DbRow>(
      'SELECT * FROM water_intake WHERE logged_at >= $1 ORDER BY logged_at ASC',
      [sinceIso],
    );
    return rows.map((row) => {
      const r = row as unknown as WaterRow;
      return { id: r.id, amountMl: r.amount_ml, loggedAt: r.logged_at };
    });
  }

  async addWaterEntry(entry: WaterEntry): Promise<void> {
    if (this.isBrowser) {
      this.writeBrowserWater([...this.readBrowserWater(), entry]);
      return;
    }
    await this.execute('INSERT INTO water_intake (id, amount_ml, logged_at) VALUES ($1, $2, $3)', [
      entry.id,
      entry.amountMl,
      entry.loggedAt,
    ]);
  }

  async deleteWaterEntry(id: string): Promise<void> {
    if (this.isBrowser) {
      this.writeBrowserWater(this.readBrowserWater().filter((entry) => entry.id !== id));
      return;
    }
    await this.execute('DELETE FROM water_intake WHERE id = $1', [id]);
  }

  /** Every stored drink (not just today), oldest first, for backup export. */
  async getAllWaterIntake(): Promise<WaterEntry[]> {
    if (this.isBrowser) return this.validWaterEntries(this.lsGet<unknown[]>('waterIntake', []));
    const rows = await this.query<DbRow>('SELECT * FROM water_intake ORDER BY logged_at ASC');
    return rows.map((row) => {
      const r = row as unknown as WaterRow;
      return { id: r.id, amountMl: r.amount_ml, loggedAt: r.logged_at };
    });
  }

  /** Replaces the water log (used after a validated backup import). */
  async replaceWaterIntake(entries: readonly WaterEntry[]): Promise<void> {
    if (this.isBrowser) {
      this.writeBrowserWater([...entries]);
      return;
    }
    for (const entry of entries) {
      await this.execute(
        'INSERT INTO water_intake (id, amount_ml, logged_at) VALUES ($1, $2, $3)',
        [entry.id, entry.amountMl, entry.loggedAt],
      );
    }
  }

  /**
   * Today's drinks in the browser build, dropping earlier days on the way past.
   *
   * The desktop build has a real table and keeps the history; a browser tab has
   * only `localStorage`, so this store is deliberately bounded — without the
   * rewrite it would grow by one day's rows for every day the app is ever used,
   * which is exactly the slow leak this feature must not have.
   */
  private readBrowserWater(): WaterEntry[] {
    const since = localDayStart().toISOString();
    const all = this.lsGet<WaterEntry[]>('waterIntake', []);
    const today = all.filter((entry) => entry.loggedAt >= since);
    if (today.length !== all.length) this.writeBrowserWater(today);
    return today;
  }

  private writeBrowserWater(entries: WaterEntry[]): void {
    this.lsSet('waterIntake', entries);
  }

  // ==================== GOAL METHODS ====================

  async getGoals(): Promise<Goal[]> {
    if (this.isBrowser) return this.lsGet<Goal[]>('goals', []).map((goal) => this.mapGoal(goal));
    const rows = await this.query<DbRow>('SELECT * FROM goals ORDER BY created_at DESC');
    return rows.map((row) => this.mapGoal(row));
  }

  async createGoal(goal: Goal): Promise<void> {
    if (this.isBrowser) {
      const goals = this.lsGet<Goal[]>('goals', []);
      goals.unshift(goal);
      this.lsSet('goals', goals);
      return;
    }
    await this.execute(
      `INSERT INTO goals (id, name, why, domain, start_date, end_date, frequency, breakdown_method,
         breakdown_note, milestones, parent_id, linked_task_ids, focus_alignment, origin,
         created_at, updated_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        goal.id,
        goal.name,
        goal.why,
        goal.domain,
        goal.startDate,
        goal.endDate,
        JSON.stringify(goal.frequency),
        goal.breakdownMethod,
        goal.breakdownNote,
        JSON.stringify(goal.milestones),
        goal.parentId,
        JSON.stringify(goal.linkedTaskIds),
        Math.round(goal.focusAlignment),
        goal.origin,
        goal.createdAt,
        goal.updatedAt,
        goal.completedAt,
      ],
    );
  }

  async updateGoal(goal: Goal): Promise<void> {
    if (this.isBrowser) {
      const goals = this.lsGet<Goal[]>('goals', []);
      const idx = goals.findIndex((item) => item.id === goal.id);
      if (idx >= 0) goals[idx] = goal;
      this.lsSet('goals', goals);
      return;
    }
    await this.execute(
      `UPDATE goals SET name = $1, why = $2, domain = $3, start_date = $4, end_date = $5,
         frequency = $6, breakdown_method = $7, breakdown_note = $8, milestones = $9,
         parent_id = $10, linked_task_ids = $11, focus_alignment = $12, origin = $13,
         updated_at = $14, completed_at = $15
       WHERE id = $16`,
      [
        goal.name,
        goal.why,
        goal.domain,
        goal.startDate,
        goal.endDate,
        JSON.stringify(goal.frequency),
        goal.breakdownMethod,
        goal.breakdownNote,
        JSON.stringify(goal.milestones),
        goal.parentId,
        JSON.stringify(goal.linkedTaskIds),
        Math.round(goal.focusAlignment),
        goal.origin,
        goal.updatedAt,
        goal.completedAt,
        goal.id,
      ],
    );
  }

  async deleteGoal(id: string): Promise<void> {
    if (this.isBrowser) {
      const goals = this.lsGet<Goal[]>('goals', [])
        .filter((goal) => goal.id !== id)
        .map((goal) => (goal.parentId === id ? { ...goal, parentId: null } : goal));
      this.lsSet('goals', goals);
      return;
    }
    // Children become top-level rather than being deleted with their parent;
    // the foreign key also says ON DELETE SET NULL, and doing it explicitly
    // keeps the result the same whether or not foreign keys are enforced.
    await this.execute('DELETE FROM goals WHERE id = $1', [id]);
  }

  private mapGoal(row: Goal | DbRow): Goal {
    const r = row as Record<string, unknown>;
    const frequency: Partial<GoalFrequency> =
      typeof r['frequency'] === 'string'
        ? safeJson<Partial<GoalFrequency>>(r['frequency'], {})
        : ((r['frequency'] as Partial<GoalFrequency> | undefined) ?? {});
    const milestones =
      typeof r['milestones'] === 'string'
        ? safeJson<GoalMilestone[]>(r['milestones'], [])
        : r['milestones'];
    const linkedTaskIds =
      typeof r['linked_task_ids'] === 'string'
        ? safeJson<string[]>(r['linked_task_ids'], [])
        : (r['linked_task_ids'] ?? r['linkedTaskIds'] ?? []);
    return {
      id: r['id'] as string,
      name: r['name'] as string,
      why: (r['why'] as string | undefined) ?? '',
      domain: r['domain'] === 'personal' ? 'personal' : 'professional',
      startDate: (r['start_date'] ?? r['startDate']) as string,
      endDate: (r['end_date'] ?? r['endDate']) as string,
      frequency: {
        cadence:
          frequency.cadence === 'daily' || frequency.cadence === 'weekly'
            ? frequency.cadence
            : 'custom',
        interval: Math.max(1, Math.round(Number(frequency.interval ?? 1))),
        days: Array.isArray(frequency.days) ? frequency.days.map(Number) : [],
        sessionsPerWeek:
          typeof frequency.sessionsPerWeek === 'number' ? frequency.sessionsPerWeek : null,
        note: typeof frequency.note === 'string' ? frequency.note : '',
      },
      breakdownMethod: (r['breakdown_method'] ??
        r['breakdownMethod'] ??
        'milestones') as GoalBreakdownMethod,
      breakdownNote: (r['breakdown_note'] ?? r['breakdownNote'] ?? '') as string,
      milestones: Array.isArray(milestones) ? (milestones as GoalMilestone[]) : [],
      parentId: (r['parent_id'] ?? r['parentId'] ?? null) as string | null,
      linkedTaskIds: Array.isArray(linkedTaskIds) ? (linkedTaskIds as string[]) : [],
      focusAlignment: Number(r['focus_alignment'] ?? r['focusAlignment'] ?? 0),
      origin: r['origin'] === 'extracted' ? 'extracted' : 'manual',
      createdAt: (r['created_at'] ?? r['createdAt']) as string,
      updatedAt: (r['updated_at'] ?? r['updatedAt'] ?? r['created_at'] ?? r['createdAt']) as string,
      completedAt: (r['completed_at'] ?? r['completedAt'] ?? null) as string | null,
    };
  }

  // ==================== VOICE VOCABULARY & DICTIONARY CACHE ====================

  /** Custom voice vocabulary, mirrored in SQLite (or localStorage in a browser). */
  async getVoiceVocabulary(): Promise<VoiceVocabularyEntry[]> {
    if (this.isBrowser) {
      return this.lsGet<VoiceVocabularyEntry[]>('voice_vocabulary', []);
    }
    const rows = await this.query<DbRow>('SELECT * FROM voice_vocabulary ORDER BY created_at, id');
    return rows.map((row) => {
      const r = row as unknown as VoiceVocabularyRow;
      return {
        id: r.id,
        term: r.term,
        weight: typeof r.weight === 'number' ? Math.min(10, Math.max(1, r.weight)) : 6,
        kind: this.voiceKindOr(r.kind),
        language: this.voiceLanguageOr(r.language, 'en'),
        variants: safeJson<string[]>(typeof r.variants === 'string' ? r.variants : '[]', []),
        builtIn: false,
      };
    });
  }

  /** Replaces the local vocabulary table with the supplied user entries. */
  async replaceVoiceVocabulary(entries: VoiceVocabularyEntry[]): Promise<void> {
    const userEntries = entries.filter((entry) => !entry.builtIn);
    if (this.isBrowser) {
      this.lsSet('voice_vocabulary', userEntries);
      return;
    }
    await this.execute('DELETE FROM voice_vocabulary');
    const now = new Date().toISOString();
    for (const entry of userEntries) {
      await this.execute(
        `INSERT INTO voice_vocabulary (id, term, weight, kind, language, variants, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          entry.id,
          entry.term,
          entry.weight,
          entry.kind,
          entry.language,
          JSON.stringify(entry.variants ?? []),
          now,
          now,
        ],
      );
    }
  }

  /** Number of cached local dictionary rows. */
  async countVoiceDictionaryCache(): Promise<number> {
    if (this.isBrowser) {
      return this.lsGet<VoiceDictionaryCacheRow[]>('voice_dictionary_cache', []).length;
    }
    const rows = await this.query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM voice_dictionary_cache',
    );
    return rows[0]?.count ?? 0;
  }

  /**
   * Seed local dictionary rows. Existing rows for the same language pair and
   * phrase are left untouched, so re-seeding is idempotent and offline.
   */
  async seedVoiceDictionaryCache(rows: VoiceDictionaryCacheRow[]): Promise<number> {
    if (rows.length === 0) return this.countVoiceDictionaryCache();
    if (this.isBrowser) {
      const existing = this.lsGet<VoiceDictionaryCacheRow[]>('voice_dictionary_cache', []);
      const seen = new Set(existing.map((row) => row.id));
      const merged = [...existing];
      for (const row of rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        merged.push(row);
      }
      this.lsSet('voice_dictionary_cache', merged);
      return merged.length;
    }
    for (const row of rows) {
      await this.execute(
        `INSERT OR IGNORE INTO voice_dictionary_cache
           (id, source_lang, target_lang, phrase, translation, category, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          row.id,
          row.sourceLang,
          row.targetLang,
          row.phrase,
          row.translation,
          row.category,
          row.updatedAt,
        ],
      );
    }
    return this.countVoiceDictionaryCache();
  }

  /** Read the locally cached dictionary rows (used by diagnostics and tests). */
  async getVoiceDictionaryCache(): Promise<VoiceDictionaryCacheRow[]> {
    if (this.isBrowser) {
      return this.lsGet<VoiceDictionaryCacheRow[]>('voice_dictionary_cache', []);
    }
    const rows = await this.query<DbRow>(
      'SELECT * FROM voice_dictionary_cache ORDER BY source_lang, target_lang, phrase',
    );
    return rows.map((row) => {
      const r = row as unknown as VoiceDictionaryRow;
      return {
        id: r.id,
        sourceLang: this.voiceLanguageOr(r.source_lang, 'en'),
        targetLang: this.voiceLanguageOr(r.target_lang, 'es'),
        phrase: r.phrase,
        translation: r.translation,
        category: this.voiceCategoryOr(r.category),
        updatedAt: r.updated_at ?? r.updatedAt ?? '',
      };
    });
  }

  async clearVoiceDictionaryCache(): Promise<void> {
    if (this.isBrowser) {
      this.lsSet('voice_dictionary_cache', []);
      return;
    }
    await this.execute('DELETE FROM voice_dictionary_cache');
  }

  private voiceLanguageOr(value: unknown, fallback: VoiceLanguageCode): VoiceLanguageCode {
    return VOICE_LANGUAGE_CODES.includes(value as VoiceLanguageCode)
      ? (value as VoiceLanguageCode)
      : fallback;
  }

  private voiceCategoryOr(value: unknown): VoiceDictionaryCategory {
    const categories: VoiceDictionaryCategory[] = [
      'core',
      'deepwork',
      'phrases',
      'dates',
      'commands',
    ];
    return categories.includes(value as VoiceDictionaryCategory)
      ? (value as VoiceDictionaryCategory)
      : 'core';
  }

  private voiceKindOr(value: unknown): VoiceVocabularyKind {
    return VOICE_VOCABULARY_KINDS.some((entry) => entry.kind === value)
      ? (value as VoiceVocabularyKind)
      : 'custom';
  }

  // ==================== APP STATE (non-relational) ====================

  /**
   * Small, structured application state (day plans, layout preferences…).
   *
   * It is stored through the same storage the app already uses for its browser
   * fallback so it works identically in the packaged desktop app and in the
   * browser, without requiring a schema migration.
   */
  async getAppState<T>(key: string, fallback: T): Promise<T> {
    return this.lsGet<T>(`state_${key}`, fallback);
  }

  async setAppState(key: string, value: unknown): Promise<void> {
    this.lsSet(`state_${key}`, value);
  }

  // ==================== BACKUP / RESTORE ====================

  /**
   * Copies the current state aside before a destructive import.
   *
   * Desktop: the SQLite backup command writes the same timestamped copy the
   * launch guard uses. Browser: the JSON snapshot goes into localStorage under
   * one reserved key so the latest pre-import state can always be recovered.
   */
  async createSafetyBackup(): Promise<string | null> {
    if (this.isBrowser) {
      const snapshot = await this.exportAll();
      this.lsSet('pre_import_backup', snapshot);
      return 'localStorage:deepwork_pre_import_backup';
    }
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<string | null>('db_backup', { note: 'pre-import' });
  }

  async exportAll(): Promise<DeepWorkBackup> {
    const [
      sessions,
      tasks,
      habits,
      habitEntries,
      journal,
      settings,
      timerState,
      scheduleDays,
      schedulePrefs,
      goals,
      goalPlanDone,
      dailyBreakdown,
      progressState,
      voiceState,
      waterIntake,
    ] = await Promise.all([
      this.getAllSessions(),
      this.getTasks(),
      this.getHabits(),
      this.getAllHabitEntries(),
      this.getJournalEntries(),
      this.getSettings(),
      this.getTimerState(),
      this.getAppState('schedule_days', {}),
      this.getAppState('schedule_prefs', null),
      this.getGoals(),
      this.getAppState('goal_plan_done', { doneIds: [] }),
      this.getAppState('daily_breakdown', { sessions: {} }),
      this.getAppState('progress_state', null),
      this.getAppState('voice_state', null),
      this.getAllWaterIntake(),
    ]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      sessions,
      tasks,
      habits,
      habitEntries,
      journal,
      settings,
      timerState,
      scheduleDays,
      schedulePrefs,
      goals,
      goalPlanDone,
      dailyBreakdown,
      progressState,
      voiceState,
      waterIntake,
      standingReminders: this.readStoredStandingReminders(),
    };
  }

  async clearAllData(): Promise<void> {
    this.removeStoredStandingReminders();
    this.lsSet('state_schedule_days', {});
    this.lsSet('state_schedule_prefs', null);
    this.lsSet('state_goal_plan_done', { doneIds: [] });
    this.lsSet('state_daily_breakdown', { sessions: {} });
    this.lsSet('state_progress_state', null);
    this.lsSet('state_voice_state', null);
    this.lsSet('voice_vocabulary', []);
    this.lsSet('voice_dictionary_cache', []);
    if (this.isBrowser) {
      this.lsSet('sessions', []);
      this.lsSet('tasks', []);
      this.lsSet('habits', []);
      this.lsSet('habitEntries', []);
      this.lsSet('journal', []);
      this.lsSet('timerState', null);
      this.lsSet('goals', []);
      this.lsSet('waterIntake', []);
      return;
    }
    // Delete children before parents to respect foreign keys
    await this.execute('DELETE FROM voice_vocabulary');
    await this.execute('DELETE FROM voice_dictionary_cache');
    await this.execute('DELETE FROM goals');
    await this.execute('DELETE FROM habit_entries');
    await this.execute('DELETE FROM habits');
    await this.execute('DELETE FROM sessions');
    await this.execute('DELETE FROM tasks');
    await this.execute('DELETE FROM journal_entries');
    await this.execute('DELETE FROM water_intake');
    await this.execute(
      'UPDATE timer_state SET is_running = 0, type = "work", remaining_seconds = 0, task_id = NULL, session_count = 0, started_at = NULL WHERE id = 1',
    );
  }

  /**
   * Replaces local data with a validated backup.
   *
   * A safety copy is written before anything is cleared, and the previous
   * in-memory snapshot is reapplied if writing the new data fails midway so an
   * interrupted import does not leave the user with half a store.
   */
  async importBackup(data: unknown): Promise<string | null> {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Invalid DeepWork backup.');
    }
    const safetyBackup = await this.createSafetyBackup();
    const previous = await this.exportAll();
    try {
      await this.applyBackup(data as Partial<DeepWorkBackup>);
      return safetyBackup;
    } catch (error) {
      try {
        await this.applyBackup(previous);
      } catch (rollbackError) {
        // Never hide a failed rollback: the store may be partly replaced, and
        // the safety backup is the recovery path the user needs to know about.
        const originalMessage = error instanceof Error ? error.message : String(error);
        const rollbackMessage =
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        throw new Error(
          `Backup import failed (${originalMessage}) and restoring the previous data also failed (${rollbackMessage}). ` +
            `A pre-import safety backup was saved at ${safetyBackup ?? 'an unavailable location'}; ` +
            'restart DeepWork and restore from that backup before changing more data.',
          { cause: rollbackError },
        );
      }
      throw error;
    }
  }

  private async applyBackup(data: Partial<DeepWorkBackup>): Promise<void> {
    await this.clearAllData();
    // Tasks first so session foreign keys resolve
    for (const t of data.tasks ?? []) {
      await this.createTask(t);
    }
    // Parents before children so the self-referencing parent_id resolves.
    for (const goal of this.orderGoalsForInsert(data.goals ?? [])) {
      await this.createGoal(goal);
    }
    for (const h of data.habits ?? []) {
      await this.createHabit(h);
    }
    for (const e of data.habitEntries ?? []) {
      await this.addHabitEntry(e);
    }
    for (const s of data.sessions ?? []) {
      await this.saveSession(s);
    }
    for (const j of data.journal ?? []) {
      await this.saveJournalEntry(j);
    }
    if (data.settings) {
      await this.saveSettings(data.settings);
    }
    if (data.timerState) {
      await this.saveTimerState(data.timerState);
    }
    if (data.scheduleDays) {
      await this.setAppState('schedule_days', data.scheduleDays);
    }
    if (data.schedulePrefs) {
      await this.setAppState('schedule_prefs', data.schedulePrefs);
    }
    if (data.goalPlanDone) {
      await this.setAppState('goal_plan_done', data.goalPlanDone);
    }
    if (data.dailyBreakdown) {
      await this.setAppState('daily_breakdown', data.dailyBreakdown);
    }
    if (data.progressState) {
      await this.setAppState('progress_state', data.progressState);
    }
    if (data.voiceState) {
      await this.setAppState('voice_state', data.voiceState);
    }
    await this.replaceWaterIntake(this.validWaterEntries(data.waterIntake));
    this.writeStoredStandingReminders(this.validStandingReminders(data.standingReminders));
  }

  private validWaterEntries(value: unknown): WaterEntry[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const entries: WaterEntry[] = [];
    for (const raw of value) {
      if (!raw || typeof raw !== 'object') continue;
      const record = raw as Record<string, unknown>;
      const id = typeof record['id'] === 'string' ? record['id'].trim() : '';
      const amountMl =
        typeof record['amountMl'] === 'number' ? sanitiseAmount(record['amountMl']) : 0;
      const loggedAtRaw = record['loggedAt'];
      const loggedAt =
        typeof loggedAtRaw === 'string' && Number.isFinite(Date.parse(loggedAtRaw))
          ? new Date(loggedAtRaw).toISOString()
          : null;
      if (!id || amountMl <= 0 || !loggedAt || seen.has(id)) continue;
      seen.add(id);
      entries.push({ id, amountMl, loggedAt });
    }
    return entries.sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  }

  private validStandingReminders(value: unknown): StandingReminder[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const reminders: StandingReminder[] = [];
    for (const raw of value) {
      const parsed = parseReminder(raw);
      if (!parsed || seen.has(parsed.id)) continue;
      seen.add(parsed.id);
      reminders.push(parsed);
    }
    return reminders;
  }

  private readStoredStandingReminders(): StandingReminder[] {
    try {
      const raw = globalThis.localStorage?.getItem(REMINDERS_STORAGE_KEY);
      if (!raw) return [];
      return this.validStandingReminders(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  private writeStoredStandingReminders(reminders: readonly StandingReminder[]): void {
    try {
      globalThis.localStorage?.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(reminders));
    } catch {
      // Best effort, matching ReminderService's own persistence.
    }
  }

  private removeStoredStandingReminders(): void {
    try {
      globalThis.localStorage?.removeItem(REMINDERS_STORAGE_KEY);
    } catch {
      // Storage can be unavailable in locked-down environments.
    }
  }

  /** Parents before children, preserving the backup's order otherwise. */
  private orderGoalsForInsert(goals: Goal[]): Goal[] {
    const remaining = [...goals];
    const ordered: Goal[] = [];
    const placed = new Set<string>();
    let guard = remaining.length + 1;
    while (remaining.length > 0 && guard-- > 0) {
      const index = remaining.findIndex(
        (goal) =>
          !goal.parentId ||
          placed.has(goal.parentId) ||
          !remaining.some((g) => g.id === goal.parentId),
      );
      if (index < 0) {
        // A cycle in imported data: keep the rows rather than dropping them.
        ordered.push(...remaining);
        break;
      }
      const [goal] = remaining.splice(index, 1);
      ordered.push(goal);
      placed.add(goal.id);
    }
    return ordered;
  }

  private parseRecurrence(value: unknown): RecurrenceConfig | null {
    if (!value) return null;
    if (typeof value === 'string') return safeJson<RecurrenceConfig | null>(value, null);
    return value as RecurrenceConfig;
  }

  private mapTask(r: TaskRow): Task {
    return {
      id: r.id,
      title: r.title,
      description: r.description ?? '',
      priority: (r.priority ?? 3) as Task['priority'],
      status: (r.status ?? 'todo') as TaskStatus,
      quadrant: (r.quadrant ?? null) as TaskQuadrant | null,
      deadline: r.deadline ?? null,
      tags:
        typeof r.tags === 'string'
          ? safeJson<string[]>(r.tags, [])
          : Array.isArray(r.tags)
            ? (r.tags as string[])
            : [],
      recurrence: this.parseRecurrence(r.recurrence),
      todayOrder: r.today_order ?? r.todayOrder ?? null,
      todayOrderDate: r.today_order_date ?? r.todayOrderDate ?? null,
      createdAt: (r.created_at ?? r.createdAt ?? '') as string,
      completedAt: (r.completed_at ?? r.completedAt ?? null) as string | null,
      updatedAt: (r.updated_at ??
        r.updatedAt ??
        r.completed_at ??
        r.created_at ??
        r.createdAt ??
        undefined) as string | undefined,
    };
  }
}

/** Parses JSON from a row without letting one malformed field break startup. */
function safeJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/**
 * Repairs the settings that are picked from fixed lists.
 *
 * The water cadence, the glass size, the daily target and the alert's shake are
 * all chosen from lists in the UI, so a stored value outside its list is a store
 * that was hand-edited or written by an older build. Replacing it with the
 * default is the honest answer, and it means nothing downstream has to defend
 * itself against a number that cannot be used — whichever of the two storages
 * the value came from.
 */
function repairSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    locale: normalizeLocalePreference(settings.locale),
    waterStart:
      parseTimeOfDay(settings.waterStart) !== null
        ? settings.waterStart
        : DEFAULT_SETTINGS.waterStart,
    waterEnd:
      parseTimeOfDay(settings.waterEnd) !== null ? settings.waterEnd : DEFAULT_SETTINGS.waterEnd,
    waterIntervalMinutes: WATER_INTERVAL_OPTIONS.includes(settings.waterIntervalMinutes)
      ? settings.waterIntervalMinutes
      : DEFAULT_SETTINGS.waterIntervalMinutes,
    waterAmountMl: WATER_AMOUNT_OPTIONS.includes(settings.waterAmountMl)
      ? settings.waterAmountMl
      : DEFAULT_SETTINGS.waterAmountMl,
    waterGoalMl: WATER_GOAL_OPTIONS.includes(settings.waterGoalMl)
      ? settings.waterGoalMl
      : DEFAULT_SETTINGS.waterGoalMl,
    waterAutoLogWhenMinimized:
      typeof settings.waterAutoLogWhenMinimized === 'boolean'
        ? settings.waterAutoLogWhenMinimized
        : DEFAULT_SETTINGS.waterAutoLogWhenMinimized,
    alertShakeMs: ALERT_SHAKE_OPTIONS.includes(settings.alertShakeMs)
      ? settings.alertShakeMs
      : DEFAULT_SETTINGS.alertShakeMs,
    // What happens to a day's unfinished work is the user's call, and only ever
    // a yes or a no: anything else in the store means the default.
    carryForwardTasks:
      typeof settings.carryForwardTasks === 'boolean'
        ? settings.carryForwardTasks
        : DEFAULT_SETTINGS.carryForwardTasks,
    // The first-run question and the two reminders that follow it are switches
    // like any other, and a store that says something other than yes or no gets
    // the default rather than a truthy accident.
    launchPrompted:
      typeof settings.launchPrompted === 'boolean'
        ? settings.launchPrompted
        : DEFAULT_SETTINGS.launchPrompted,
    startupNudge:
      typeof settings.startupNudge === 'boolean'
        ? settings.startupNudge
        : DEFAULT_SETTINGS.startupNudge,
    taskbarPinNudge:
      typeof settings.taskbarPinNudge === 'boolean'
        ? settings.taskbarPinNudge
        : DEFAULT_SETTINGS.taskbarPinNudge,
    movementStart:
      parseTimeOfDay(settings.movementStart) !== null
        ? settings.movementStart
        : DEFAULT_SETTINGS.movementStart,
    movementEnd:
      parseTimeOfDay(settings.movementEnd) !== null
        ? settings.movementEnd
        : DEFAULT_SETTINGS.movementEnd,
    movementIntervalMinutes: MOVEMENT_INTERVAL_OPTIONS.includes(settings.movementIntervalMinutes)
      ? settings.movementIntervalMinutes
      : DEFAULT_SETTINGS.movementIntervalMinutes,
    movementReminders:
      typeof settings.movementReminders === 'boolean'
        ? settings.movementReminders
        : DEFAULT_SETTINGS.movementReminders,
  };
}

/** One line from whatever went wrong: an Error, a string the shell sent back, or a surprise. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
