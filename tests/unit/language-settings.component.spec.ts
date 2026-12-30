import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, ActivatedRoute, convertToParamMap } from '@angular/router';
import { LanguageSettingsComponent } from '../../src/app/shared/components/language-settings/language-settings.component';
import { LanguageRequestPanelComponent } from '../../src/app/shared/components/language-request-panel/language-request-panel.component';
import { TranslatePipe } from '../../src/app/shared/pipes/translate.pipe';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import { readComponent } from './component-source.helper';

const root = resolve(__dirname, '../..');
const read = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

function makeI18nMock() {
  const locale = signal<'en-US' | 'de-DE' | 'fr-FR'>('en-US');
  const preference = signal<'system' | 'en-US' | 'de-DE' | 'fr-FR'>('system');
  const detectedLocale = signal<'en-US' | 'de-DE' | 'fr-FR'>('en-US');
  const systemLocale = signal('en-US');
  return {
    locale,
    preference,
    detectedLocale,
    systemLocale,
    options: [
      { code: 'en-US', nativeName: 'English', englishName: 'English (United States)' },
      { code: 'de-DE', nativeName: 'Deutsch', englishName: 'German (Germany)' },
      { code: 'fr-FR', nativeName: 'Français', englishName: 'French (France)' },
    ],
    t: vi.fn((key: string, params?: Record<string, unknown> | string, fallback?: string) => {
      if (typeof params === 'string') return params;
      const template: Record<string, string> = {
        'language.sectionTitle': 'Language & region',
        'language.previewTitle': 'Locale formatting preview',
        'language.detected': 'Operating system language: {locale}',
        'language.resolved': 'Active language: {locale}',
        'language.detectedMapped': 'Closest bundled pack: {locale}',
        'language.fallback': '{locale} is not bundled yet — English (en-US) is used.',
        'language.subtitle': 'Choose the language',
        'language.label': 'Display language',
        'language.systemOption': 'System default ({locale})',
        'language.requestOption': "My language isn't listed — request it…",
        'language.missingPrompt': "Don't see your language?",
        'language.guarantee': 'We add requested languages within two days.',
        'language.contactCta': 'Contact us to request it',
        'language.previewDate': 'Date',
        'language.previewTime': 'Time',
        'language.previewNumber': 'Number',
        'language.previewPercent': 'Percentage',
        'language.previewWeek': 'Calendar week',
        'common.language': 'Language',
      };
      let value = template[key] ?? fallback ?? key;
      if (params && typeof params === 'object') {
        for (const [name, replacement] of Object.entries(params)) {
          value = value.replace(`{${name}}`, String(replacement));
        }
      }
      return value;
    }),
    systemOptionLabel: vi.fn(() => 'System default (English (United States))'),
    localeLabel: vi.fn(
      (code: string) =>
        ({
          'en-US': 'English (United States)',
          'de-DE': 'Deutsch (Deutschland)',
          'fr-FR': 'Français (France)',
        })[code] ?? code,
    ),
    isOsLocaleUnsupported: false,
    setLocale: vi.fn().mockResolvedValue('de-DE'),
    formatDate: vi.fn(() => '12/17/2026'),
    formatTime: vi.fn(() => '02:05 PM'),
    formatNumber: vi.fn(() => '1,234.5'),
    formatPercent: vi.fn(() => '42%'),
    formatCalendarWeek: vi.fn(() => 'Week 51'),
  };
}

describe('LanguageSettingsComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => TestBed.resetTestingModule());

  it('binds the dropdown to reactive locale signals and exposes the Contact Us prompt', () => {
    const src = readComponent(
      'src/app/shared/components/language-settings/language-settings.component.ts',
    );
    expect(src).toContain('export class LanguageSettingsComponent');
    expect(src).not.toContain('standalone: true');
    for (const marker of [
      'i18n.preference()',
      'i18n.setLocale',
      'routerLink="/contact"',
      "request: 'language'",
      'language.requestOption',
      'language.guarantee',
      'language.missingPrompt',
      'language.contactCta',
      'language.offlineHint',
      'language.previewDate',
      'flex-wrap: wrap',
      'overflow-wrap: anywhere',
      'container-type: inline-size',
      'grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr))',
    ]) {
      expect(src, marker).toContain(marker);
    }
    expect(src).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|HttpClient|WebSocket/);
  });

  it('switches locale from the dropdown and routes language requests to Contact', async () => {
    const i18n = makeI18nMock();
    const router = { navigate: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: i18n },
        { provide: Router, useValue: router },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new LanguageSettingsComponent());
    expect(component.i18n).toBe(i18n);
    expect(component.preview().date).toBe('12/17/2026');
    expect(component.preview().week).toBe('Week 51');

    const select = { value: 'de-DE' } as HTMLSelectElement;
    await component.onLanguageChange({ target: select } as unknown as Event);
    expect(i18n.setLocale).toHaveBeenCalledWith('de-DE');

    await component.onLanguageChange({ target: { value: 'system' } } as unknown as Event);
    expect(i18n.setLocale).toHaveBeenCalledWith('system');

    const requestSelect = { value: '__request__' } as HTMLSelectElement;
    await component.onLanguageChange({ target: requestSelect } as unknown as Event);
    expect(requestSelect.value).toBe('system');
    expect(router.navigate).toHaveBeenCalledWith(['/contact'], {
      queryParams: { request: 'language', locale: 'en-US' },
    });

    await component.requestNewLanguage();
    expect(router.navigate).toHaveBeenCalledTimes(2);
  });

  it('recomputes the formatting preview when the locale signal changes', () => {
    const i18n = makeI18nMock();
    i18n.formatDate.mockImplementation(() =>
      i18n.locale() === 'de-DE' ? '17.12.2026' : '12/17/2026',
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: I18nService, useValue: i18n },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new LanguageSettingsComponent());
    expect(component.preview().date).toBe('12/17/2026');
    i18n.locale.set('de-DE');
    expect(component.preview().locale).toBe('de-DE');
    expect(component.preview().date).toBe('17.12.2026');
  });
});

describe('LanguageRequestPanelComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => TestBed.resetTestingModule());

  const setup = (query: Record<string, string>) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
        {
          provide: I18nService,
          useValue: { systemLocale: signal('en-US'), locale: signal('en-US'), t: makeI18nMock().t },
        },
        {
          provide: SettingsService,
          useValue: { settings: signal({ ...DEFAULT_SETTINGS }), updateField: vi.fn() },
        },
      ],
    });
    return TestBed.runInInjectionContext(() => new LanguageRequestPanelComponent());
  };

  it('shows the request confirmation when opened from the language dropdown', () => {
    const src = readComponent(
      'src/app/shared/components/language-request-panel/language-request-panel.component.ts',
    );
    for (const marker of [
      'contact.languageRequestTitle',
      'contact.languageRequestActive',
      'contact.supportedLanguages',
      'contact.requestedLocale',
      'language.guarantee',
      'requestMode',
      'requestedLocale',
    ]) {
      expect(src, marker).toContain(marker);
    }
    const active = setup({ request: 'language', locale: 'de-AT' });
    expect(active.requestMode()).toBe(true);
    expect(active.requestedLocale()).toBe('de-AT');

    const plain = setup({});
    expect(plain.requestMode()).toBe(false);
    expect(plain.requestedLocale()).toBe('');
  });
});

describe('TranslatePipe and app wiring', () => {
  it('translates keys with params and fallbacks through the injected I18nService', () => {
    const i18n = makeI18nMock();
    TestBed.configureTestingModule({
      providers: [{ provide: I18nService, useValue: i18n }],
    });
    const pipe = TestBed.runInInjectionContext(() => new TranslatePipe());
    expect(pipe.transform('language.sectionTitle')).toBe('Language & region');
    expect(pipe.transform('language.detected', { locale: 'de-DE' })).toBe(
      'Operating system language: de-DE',
    );
    expect(pipe.transform('missing.key', 'Fallback')).toBe('Fallback');
    expect(pipe.transform('missing.key', null, 'Other fallback')).toBe('Other fallback');
  });

  it('wires language settings into Settings and the request panel into Contact', () => {
    const settings = readComponent('src/app/pages/settings/settings.component.ts');
    expect(settings).toContain('LanguageSettingsComponent');
    expect(settings).toContain('<app-language-settings />');
    expect(settings).toContain('jumpToLanguage()');
    const contact = readComponent('src/app/pages/contact/contact.component.ts');
    expect(contact).toContain('LanguageRequestPanelComponent');
    expect(contact).toContain('<app-language-request-panel />');
    // Existing contact markers stay intact.
    expect(contact).toContain('pages.contact.sent.body');
    const appConfig = read('src/app/app.config.ts');
    expect(appConfig).toContain('i18n.init()');
    const appHtml = read('src/app/app.html');
    expect(appHtml).toContain("i18n.t('app.skipToContent')");
    expect(appHtml).toContain("i18n.t('app.exitFocus')");
  });
});
