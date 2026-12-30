/**
 * Reading and describing a DeepWork JSON backup before it replaces local data.
 *
 * The backup file is untrusted input: it may come from a newer build, be a
 * different JSON document, or have hand-edited fields. Validation happens
 * before anything is cleared so a bad file can never leave the user with an
 * empty store. Pure functions only, so the rules can be pinned down directly.
 */

import type { SupportedLocale } from '../models/i18n.model';
import { translate } from '../i18n/catalogs';

export const BACKUP_SCHEMA_VERSION = 1;

function backupText(
  locale: SupportedLocale,
  key: string,
  params: Record<string, string | number> = {},
  fallback = '',
): string {
  return translate(locale, `pages.settings.import.backup.${key}`, params, { fallback });
}

export interface BackupSummary {
  tasks: number;
  sessions: number;
  habits: number;
  habitEntries: number;
  journal: number;
  goals: number;
  waterIntake: number;
  standingReminders: number;
  hasSettings: boolean;
  hasTimerState: boolean;
}

export type BackupValidationResult =
  | {
      ok: true;
      data: Record<string, unknown> & { version: number };
      summary: BackupSummary;
    }
  | { ok: false; errors: string[] };

const ARRAY_KEYS = [
  'tasks',
  'sessions',
  'habits',
  'habitEntries',
  'journal',
  'goals',
  'waterIntake',
  'standingReminders',
] as const;

const OBJECT_KEYS = ['settings', 'timerState'] as const;

/** Validate an untrusted JSON value as a DeepWork backup. */
export function validateBackup(
  raw: unknown,
  locale: SupportedLocale = 'en-US',
): BackupValidationResult {
  const text = (key: string, params: Record<string, string | number> = {}, fallback = '') =>
    backupText(locale, key, params, fallback);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      errors: [text('errors.notObject', {}, 'The file is not a DeepWork backup object.')],
    };
  }
  const record = raw as Record<string, unknown>;
  const errors: string[] = [];

  const version = record['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    errors.push(text('errors.noVersion', {}, 'The backup has no valid schema version.'));
  } else if (version > BACKUP_SCHEMA_VERSION) {
    errors.push(
      text(
        'errors.newerVersion',
        { version, supported: BACKUP_SCHEMA_VERSION },
        `This backup uses schema version ${version}, newer than this build supports (${BACKUP_SCHEMA_VERSION}). Update DeepWork before importing it.`,
      ),
    );
  }

  if (!Array.isArray(record['tasks']) && !Array.isArray(record['sessions'])) {
    errors.push(
      text(
        'errors.missingCollections',
        {},
        'The backup does not contain a tasks or sessions list.',
      ),
    );
  }
  for (const key of ARRAY_KEYS) {
    const value = record[key];
    if (value !== undefined && !Array.isArray(value)) {
      errors.push(text('errors.listField', { key }, `"${key}" must be a list.`));
    }
  }
  for (const key of OBJECT_KEYS) {
    const value = record[key];
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== 'object' || Array.isArray(value))
    ) {
      errors.push(text('errors.objectField', { key }, `"${key}" must be an object.`));
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const data = record as Record<string, unknown> & { version: number };
  return { ok: true, data, summary: summariseBackup(data) };
}

/** Counts shown before the user confirms replacing their data. */
export function summariseBackup(data: Record<string, unknown>): BackupSummary {
  const count = (key: string): number => {
    const value = data[key];
    return Array.isArray(value) ? value.length : 0;
  };
  return {
    tasks: count('tasks'),
    sessions: count('sessions'),
    habits: count('habits'),
    habitEntries: count('habitEntries'),
    journal: count('journal'),
    goals: count('goals'),
    waterIntake: count('waterIntake'),
    standingReminders: count('standingReminders'),
    hasSettings: Boolean(data['settings'] && typeof data['settings'] === 'object'),
    hasTimerState: Boolean(data['timerState'] && typeof data['timerState'] === 'object'),
  };
}

function plural(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

/** One plain-language paragraph for the import confirmation card. */
export function describeBackupSummary(
  summary: BackupSummary,
  locale: SupportedLocale = 'en-US',
): string {
  const text = (key: string, count: number, fallback: string) =>
    backupText(locale, key, { count }, fallback);
  const parts = [
    text('summary.tasks', summary.tasks, plural(summary.tasks, 'task')),
    text('summary.sessions', summary.sessions, plural(summary.sessions, 'session')),
    text('summary.habits', summary.habits, plural(summary.habits, 'habit')),
    text('summary.journal', summary.journal, plural(summary.journal, 'journal entry')),
    text('summary.goals', summary.goals, plural(summary.goals, 'goal')),
  ];
  if (summary.waterIntake > 0) {
    parts.push(
      text('summary.waterIntake', summary.waterIntake, plural(summary.waterIntake, 'water entry')),
    );
  }
  if (summary.standingReminders > 0) {
    parts.push(
      text(
        'summary.standingReminders',
        summary.standingReminders,
        plural(summary.standingReminders, 'standing reminder'),
      ),
    );
  }
  if (summary.hasSettings) {
    parts.push(backupText(locale, 'summary.settings', {}, 'app settings'));
  }
  let items = parts.join(', ');
  try {
    items = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    /* older runtimes keep the comma-separated list */
  }
  return backupText(
    locale,
    'summary.body',
    { items },
    `This backup contains ${items}. Importing replaces all current DeepWork data ` +
      'on this device. A safety backup of your current data is saved first.',
  );
}
