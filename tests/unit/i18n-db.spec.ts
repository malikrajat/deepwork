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

  it('stores, filters, updates, exports and clears localized AI payloads locally', async () => {
    const de = await db.saveLocalizedOutput({
      locale: 'de-DE',
      kind: 'goal',
      sourceId: 'goal-1',
      payload: { name: 'Den nächsten Produktmeilenstein ausliefern', id: 'goal-1' },
    });
    expect(de.id).toBe('goal:goal-1:de-DE');
    expect(de.createdAt).toBeTruthy();
    expect(de.updatedAt).toBeTruthy();

    const fr = await db.saveLocalizedOutput({
      locale: 'fr-FR',
      kind: 'daily-breakdown',
      sourceId: '2026-12-17',
      payload: { sessions: [{ sessionId: 'daily:g1:step:1', statusLabel: '[À_FAIRE]' }] },
    });
    expect(fr.id).toBe('daily-breakdown:2026-12-17:fr-FR');

    // Re-saving updates the same envelope and keeps its original createdAt.
    const updatedDe = await db.saveLocalizedOutput({
      id: de.id,
      locale: 'de-DE',
      kind: 'goal',
      sourceId: 'goal-1',
      payload: { name: 'Aktualisiert', id: 'goal-1' },
    });
    expect(updatedDe.createdAt).toBe(de.createdAt);
    expect(updatedDe.payload).toEqual({ name: 'Aktualisiert', id: 'goal-1' });

    const all = await db.listLocalizedOutputs();
    expect(all).toHaveLength(2);
    expect((await db.listLocalizedOutputs('de-DE')).map((entry) => entry.id)).toEqual([de.id]);
    expect(
      (await db.listLocalizedOutputs(undefined, 'daily-breakdown')).map((entry) => entry.id),
    ).toEqual([fr.id]);
    expect((await db.getLocalizedOutput(de.id))?.payload).toEqual({
      name: 'Aktualisiert',
      id: 'goal-1',
    });
    expect(await db.getLocalizedOutput('')).toBeNull();
    expect(await db.getLocalizedOutput('missing')).toBeNull();

    // Invalid locale falls back to en-US.
    const fallback = await db.saveLocalizedOutput({
      locale: 'xx-YY' as never,
      kind: 'tips',
      sourceId: null,
      payload: ['tip'],
    });
    expect(fallback.locale).toBe('en-US');
    expect(fallback.id).toBe('tips:payload:en-US');

    const backup = await db.exportAll();
    expect(backup.localizedOutputs).toHaveLength(3);

    await db.clearLocalizedOutputs();
    expect(await db.listLocalizedOutputs()).toEqual([]);

    await db.importBackup(backup);
    expect(await db.listLocalizedOutputs()).toHaveLength(3);
    expect((await db.getLocalizedOutput(fr.id))?.payload).toEqual({
      sessions: [{ sessionId: 'daily:g1:step:1', statusLabel: '[À_FAIRE]' }],
    });

    // Malformed backup entries are ignored; clearAllData drops the cache.
    await db.clearAllData();
    expect(await db.listLocalizedOutputs()).toEqual([]);
    await db.importBackup({
      localizedOutputs: [
        null,
        { id: 'bad', locale: 'es-ES', payload: {} },
        { id: 'ok', locale: 'en-US', kind: 'goal', payload: { a: 1 } },
      ],
    });
    expect((await db.listLocalizedOutputs()).map((entry) => entry.id)).toEqual(['ok']);

    // Corrupt stored JSON is skipped rather than crashing the store.
    localStorage.setItem(
      'deepwork_localized_outputs',
      JSON.stringify([{ id: 'x', locale: 'en-US', payload: '{broken', kind: 'goal' }]),
    );
    const parsed = await db.listLocalizedOutputs();
    expect(parsed[0]?.payload).toBeNull();
  });
});
