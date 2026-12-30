import { describe, it, expect, beforeEach } from 'vitest';
import { DbService } from '../../src/app/core/services/db.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';

describe('DbService offline localisation storage', () => {
  let db: DbService;

  beforeEach(async () => {
    localStorage.clear();
    db = new DbService();
    await db.init();
  });

  it('round-trips the locale preference and repairs invalid stored values', async () => {
    expect((await db.getSettings()).locale).toBe('system');
    await db.saveSettings({ ...DEFAULT_SETTINGS, locale: 'de-DE' });
    expect((await db.getSettings()).locale).toBe('de-DE');
    await db.saveSettings({ ...DEFAULT_SETTINGS, locale: 'fr-FR' });
    expect((await db.getSettings()).locale).toBe('fr-FR');
    await db.saveSettings({ ...DEFAULT_SETTINGS, locale: 'system' });
    expect((await db.getSettings()).locale).toBe('system');

    localStorage.setItem(
      'deepwork_settings',
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'es-ES' }),
    );
    expect((await db.getSettings()).locale).toBe('system');
    localStorage.setItem(
      'deepwork_settings',
      JSON.stringify({ ...DEFAULT_SETTINGS, locale: 'de-DE' }),
    );
    expect((await db.getSettings()).locale).toBe('de-DE');
  });

  it('does not persist derived localised payloads and accepts legacy backup fields', async () => {
    const backup = await db.exportAll();
    expect(backup).not.toHaveProperty('localizedOutputs');
    expect(
      'saveLocalizedOutput' in (DbService.prototype as unknown as Record<string, unknown>),
    ).toBe(false);

    // Backups from builds that carried the removed cache field still import.
    await expect(
      db.importBackup({
        version: 1,
        tasks: [],
        localizedOutputs: [{ id: 'legacy-ignored', locale: 'de-DE', payload: {} }],
      }),
    ).resolves.toBeTypeOf('string');
    expect(await db.getTasks()).toEqual([]);
    expect(await db.exportAll()).not.toHaveProperty('localizedOutputs');
  });
});
