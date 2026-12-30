import { describe, expect, it } from 'vitest';
import {
  BACKUP_SCHEMA_VERSION,
  describeBackupSummary,
  summariseBackup,
  validateBackup,
} from '../../src/app/core/utils/backup.util';
import '../../src/app/core/i18n/packs/settings';

describe('DeepWork backup validation', () => {
  it('rejects values that are not backup objects', () => {
    for (const value of [null, undefined, 42, 'backup', []]) {
      const result = validateBackup(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors[0]).toContain('backup object');
    }
  });

  it('requires a valid schema version and a core task or session list', () => {
    const missingVersion = validateBackup({ tasks: [] });
    expect(missingVersion.ok).toBe(false);
    if (!missingVersion.ok) expect(missingVersion.errors.join(' ')).toContain('schema version');

    const invalidVersion = validateBackup({ version: 0, tasks: [] });
    expect(invalidVersion.ok).toBe(false);
    if (!invalidVersion.ok) expect(invalidVersion.errors.join(' ')).toContain('schema version');

    const noCollections = validateBackup({ version: BACKUP_SCHEMA_VERSION });
    expect(noCollections.ok).toBe(false);
    if (!noCollections.ok) expect(noCollections.errors.join(' ')).toContain('tasks or sessions');

    const newer = validateBackup({ version: BACKUP_SCHEMA_VERSION + 1, tasks: [] });
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.errors.join(' ')).toContain('newer');
  });

  it('rejects malformed collection and object fields', () => {
    const result = validateBackup({
      version: 1,
      tasks: [],
      sessions: {},
      waterIntake: 'none',
      standingReminders: 3,
      settings: [],
      timerState: 'running',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const text = result.errors.join('\n');
      expect(text).toContain('"sessions" must be a list');
      expect(text).toContain('"waterIntake" must be a list');
      expect(text).toContain('"standingReminders" must be a list');
      expect(text).toContain('"settings" must be an object');
      expect(text).toContain('"timerState" must be an object');
    }
  });

  it('accepts a valid backup and summarises every collection', () => {
    const raw = {
      version: 1,
      tasks: [{ id: 't1' }, { id: 't2' }],
      sessions: [{ id: 's1' }],
      habits: [{ id: 'h1' }],
      habitEntries: [],
      journal: [{ date: '2026-12-26' }],
      goals: [{ id: 'g1' }],
      waterIntake: [{ id: 'w1' }],
      standingReminders: [{ id: 'r1' }],
      localizedOutputs: [{ id: 'legacy-ignored' }],
      settings: { workDuration: 1500 },
      timerState: { isRunning: false },
    };
    const result = validateBackup(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toBe(raw);
    expect(result.summary).toEqual({
      tasks: 2,
      sessions: 1,
      habits: 1,
      habitEntries: 0,
      journal: 1,
      goals: 1,
      waterIntake: 1,
      standingReminders: 1,
      hasSettings: true,
      hasTimerState: true,
    });
    const message = describeBackupSummary(result.summary);
    expect(message).toContain('2 tasks');
    expect(message).toContain('1 session');
    expect(message).toContain('1 journal entry');
    expect(message).toContain('1 water entry');
    expect(message).toContain('1 standing reminder');
    expect(message).toContain('app settings');
    expect(message).toContain('safety backup');
    expect(result.summary).not.toHaveProperty('localizedOutputs');
  });

  it('accepts older backups without newer collections and describes empty ones', () => {
    const summary = summariseBackup({ version: 1, sessions: [] });
    expect(summary).toEqual({
      tasks: 0,
      sessions: 0,
      habits: 0,
      habitEntries: 0,
      journal: 0,
      goals: 0,
      waterIntake: 0,
      standingReminders: 0,
      hasSettings: false,
      hasTimerState: false,
    });
    const message = describeBackupSummary(summary);
    expect(message).toContain('0 tasks');
    expect(message).not.toContain('water entry');
    expect(message).not.toContain('standing reminder');
    expect(message).not.toContain('app settings');
    expect(validateBackup({ version: 1, sessions: [] }).ok).toBe(true);
    expect(validateBackup({ version: 1, tasks: [], settings: null, timerState: null }).ok).toBe(
      true,
    );
  });

  it('localises validation errors and the import summary in German and French', () => {
    const summary = {
      tasks: 2,
      sessions: 1,
      habits: 1,
      habitEntries: 0,
      journal: 0,
      goals: 1,
      waterIntake: 0,
      standingReminders: 0,
      hasSettings: true,
      hasTimerState: false,
    };
    const de = describeBackupSummary(summary, 'de-DE');
    expect(de).toContain('2 Aufgaben');
    expect(de).toContain('App-Einstellungen');
    expect(de).toContain('Sicherungskopie');
    const fr = describeBackupSummary(summary, 'fr-FR');
    expect(fr).toContain('2 tâches');
    expect(fr).toContain('paramètres de l’application');
    expect(fr).toContain('sauvegarde');

    const malformed = validateBackup(
      { version: 1, tasks: [], sessions: {}, standingReminders: 'x' },
      'de-DE',
    );
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.errors.join('\n')).toContain('„sessions“ muss eine Liste sein');
      expect(malformed.errors.join('\n')).toContain('„standingReminders“');
    }
    const tooNew = validateBackup({ version: BACKUP_SCHEMA_VERSION + 2, tasks: [] }, 'fr-FR');
    expect(tooNew.ok).toBe(false);
    if (!tooNew.ok) expect(tooNew.errors[0]).toContain('version de schéma');
  });
});
