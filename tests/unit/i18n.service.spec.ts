import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, type LocaleChangeDetail } from '../../src/app/core/services/i18n.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import { getActiveLocale, setActiveLocale } from '../../src/app/core/i18n/i18n-state';

function makeSettings(locale: 'system' | 'en-US' | 'de-DE' | 'fr-FR' = 'system') {
  return {
    settings: signal({ ...DEFAULT_SETTINGS, locale }),
    updateField: vi.fn().mockResolvedValue(undefined),
  };
}

describe('I18nService', () => {
  let service: I18nService;
  let settings: ReturnType<typeof makeSettings>;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('lang');
    document.documentElement.removeAttribute('dir');
    setActiveLocale('en-US');
    settings = makeSettings('system');
    TestBed.configureTestingModule({
      providers: [I18nService, { provide: SettingsService, useValue: settings }],
    });
    service = TestBed.inject(I18nService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    delete (globalThis as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'];
  });

  it('starts with reactive signals and translates through the bundled catalogue', () => {
    expect(service.preference()).toBe('system');
    expect(service.supportedLocales).toEqual(['en-US', 'de-DE', 'fr-FR']);
    expect(service.options.map((entry) => entry.code)).toEqual(['en-US', 'de-DE', 'fr-FR']);
    expect(service.locale()).toBe('en-US');
    expect(service.direction()).toBe('ltr');
    expect(service.language()).toBe('en');
    expect(service.t('nav.items.settings')).toBe('Settings');
    expect(service.t('nav.items.missing', 'Fallback literal')).toBe('Fallback literal');
    expect(service.t('common.minutes', { count: 2 })).toBe('2 minutes');
    expect(service.t('common.minutes', { count: 1 }, 'ignored')).toBe('1 minute');
    expect(service.t('language.systemOption', { locale: 'Deutsch' })).toBe(
      'System default (Deutsch)',
    );
    expect(service.localeLabel('de-DE')).toBe('Deutsch (Deutschland)');
    expect(service.localeLabel('missing' as never)).toBe('missing');
    expect(service.systemOptionLabel()).toContain('System default');
    expect(service.formatMessage('{count, plural, one {# day} other {# days}}', { count: 3 })).toBe(
      '3 days',
    );
    expect(service.normalizeTag('de_AT.UTF-8')).toBe('de-at');
    expect(service.isSystemControlled).toBe(true);
    expect(typeof service.isOsLocaleUnsupported).toBe('boolean');
  });

  it('switches locale reactively, persists the preference and updates DOM/storage/events', async () => {
    const events: LocaleChangeDetail[] = [];
    const listener = (event: Event) =>
      events.push((event as CustomEvent<LocaleChangeDetail>).detail);
    window.addEventListener('deepwork:locale-changed', listener);
    try {
      const effective = await service.setLocale('de-DE');
      expect(effective).toBe('de-DE');
      expect(service.locale()).toBe('de-DE');
      expect(service.preference()).toBe('de-DE');
      expect(service.language()).toBe('de');
      expect(getActiveLocale()).toBe('de-DE');
      expect(service.t('nav.items.settings')).toBe('Einstellungen');
      expect(service.t('language.guarantee')).toContain('zwei Tagen');
      expect(settings.updateField).toHaveBeenCalledWith('locale', 'de-DE');
      expect(document.documentElement.lang).toBe('de-DE');
      expect(document.documentElement.dir).toBe('ltr');
      expect(document.documentElement.dataset['locale']).toBe('de-DE');
      expect(document.documentElement.dataset['localePreference']).toBe('de-DE');
      expect(localStorage.getItem('deepwork_locale_preference')).toBe('de-DE');
      expect(localStorage.getItem('deepwork_locale')).toBe('de-DE');
      expect(events.at(-1)?.locale).toBe('de-DE');
      expect(events.at(-1)?.preference).toBe('de-DE');

      expect(service.formatDate(new Date(2026, 11, 17))).toBe('17.12.2026');
      expect(service.formatTime(new Date(2026, 11, 17, 14, 5))).toBe('14:05');
      expect(service.formatDateTime(new Date(2026, 11, 17, 14, 5))).toBe('17.12.2026 14:05');
      expect(service.formatNumber(1234.5)).toBe('1.234,5');
      expect(service.formatDecimal(12.345, 2)).toBe('12,35');
      expect(service.formatPercent(0.42)).toBe('42 %');
      expect(service.formatCalendarWeek('2026-12-17')).toBe('KW 51');
      expect(service.formatClockMinutes(545)).toBe('09:05');
      expect(service.formatList(['A', 'B'])).toContain('und');
      expect(service.promptInstruction('goals')).toContain('de-DE');
      expect(service.localizeText('DeepWork focus block')).toBe('DeepWork-Fokusblock');

      await service.setLocale('fr-FR');
      expect(service.t('nav.items.tasks')).toBe('Tâches');
      expect(service.formatDate('2026-12-17')).toBe('17/12/2026');
      expect(service.formatNumber(1234.5)).toBe('1 234,5');
      expect(service.formatCalendarWeek('2026-12-17')).toBe('Semaine 51');
      expect(service.promptInstruction()).toContain('fr-FR');

      // Unsupported explicit tags fall back gracefully to en-US.
      await service.setLocale('es-ES');
      expect(service.locale()).toBe('en-US');
      // Region variants of supported languages map to their bundled pack.
      await service.setLocale('de-AT');
      expect(service.locale()).toBe('de-DE');
    } finally {
      window.removeEventListener('deepwork:locale-changed', listener);
    }
  });

  it('handles system locale detection, unsupported OS fallback and system override', async () => {
    expect(service.updateSystemLocale('de-AT')).toBe('de-DE');
    expect(service.systemLocale()).toBe('de-AT');
    expect(service.detectedLocale()).toBe('de-DE');
    expect(service.preference()).toBe('system');
    await Promise.resolve();
    expect(service.locale()).toBe('de-DE');
    expect(service.t('nav.items.settings')).toBe('Einstellungen');

    // Manual override survives OS locale changes.
    await service.setLocale('fr-FR');
    service.updateSystemLocale('de-DE');
    expect(service.locale()).toBe('fr-FR');
    expect(service.preference()).toBe('fr-FR');

    // Returning to system follows the latest OS locale.
    settings.settings.set({ ...DEFAULT_SETTINGS, locale: 'system' });
    await service.refreshPreference();
    expect(service.locale()).toBe('de-DE');

    // Unsupported OS locale falls back to en-US.
    expect(service.updateSystemLocale('ja-JP')).toBe('en-US');
    await Promise.resolve();
    expect(service.locale()).toBe('en-US');
    expect(service.isOsLocaleUnsupported).toBe(true);

    // Empty tags fall back safely too.
    expect(service.updateSystemLocale('')).toBe('en-US');
    expect(service.updateSystemLocale('fr-CA')).toBe('fr-FR');
    await service.setLocale('de-DE');
    settings.settings.set({ ...DEFAULT_SETTINGS, locale: 'de-DE' });
    expect(await service.refreshPreference()).toBe('de-DE');
    settings.settings.set({ ...DEFAULT_SETTINGS, locale: 'en-US' });
    expect(await service.refreshPreference()).toBe('en-US');
    expect(await service.setLocale('system')).toBe('fr-FR');
  });

  it('initialises from the detected browser/navigator locale and stored preference', async () => {
    TestBed.resetTestingModule();
    const stored = makeSettings('de-DE');
    TestBed.configureTestingModule({
      providers: [I18nService, { provide: SettingsService, useValue: stored }],
    });
    const second = TestBed.inject(I18nService);
    await second.init();
    await second.init(); // idempotent
    expect(second.initialized()).toBe(true);
    expect(second.locale()).toBe('de-DE');
    expect(second.t('common.save')).toBe('Speichern');
    expect(second.formatDate('2026-12-17')).toBe('17.12.2026');
  });
});
