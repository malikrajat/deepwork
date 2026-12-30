import { beforeAll, describe, expect, it } from 'vitest';
import {
  flattenCatalog,
  getBaselineKeys,
  getFlatCatalog,
  hasTranslationKey,
  lookupMessage,
  translate,
} from '../../src/app/core/i18n/catalogs';
import { registerAllLocalePacksForTests } from './i18n-packs.helper';
import { formatIcuMessage, parseIcuBranches } from '../../src/app/core/utils/icu.util';
import {
  detectOsLocale,
  formatCalendarWeek,
  formatLocaleClockMinutes,
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleDecimal,
  formatLocaleList,
  formatLocaleNumber,
  formatLocalePercent,
  formatLocaleTime,
  getLocaleWeekStart,
  isBundledLocaleTag,
  isoWeekInfo,
  localeDefinition,
  mapOsLocaleToSupported,
  normalizeLocale,
  normalizeLocaleTag,
} from '../../src/app/core/utils/locale-format.util';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../../src/app/core/models/i18n.model';
import { getActiveLocale, setActiveLocale, tActive } from '../../src/app/core/i18n/i18n-state';

function placeholdersOf(message: string): string[] {
  const names = new Set<string>();
  for (const match of message.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,|\})/g)) {
    names.add(match[1]);
  }
  return [...names].toSorted();
}

describe('bundled locale catalogues', () => {
  beforeAll(() => registerAllLocalePacksForTests());

  it('ship the three supported locales with full key parity', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en-US', 'de-DE', 'fr-FR']);
    const baseline = getFlatCatalog('en-US');
    expect(Object.keys(flattenCatalog({ probe: { key: 'value' } }))).toEqual(['probe.key']);
    const baselineKeys = Object.keys(baseline).toSorted();
    expect(baselineKeys.length).toBeGreaterThan(80);
    expect(getBaselineKeys()).toEqual(baselineKeys);
    expect(getFlatCatalog('en-US')).toBe(getFlatCatalog('en-US'));

    for (const locale of SUPPORTED_LOCALES) {
      const flat = getFlatCatalog(locale);
      expect(Object.keys(flat).toSorted(), locale).toEqual(baselineKeys);
      for (const key of baselineKeys) {
        expect(flat[key].trim().length, `${locale}:${key}`).toBeGreaterThan(0);
        // Variables and ICU branch selectors keep the same argument names.
        expect(placeholdersOf(flat[key]), `${locale}:${key}`).toEqual(
          placeholdersOf(baseline[key]),
        );
      }
      expect(hasTranslationKey(locale, 'language.missingPrompt')).toBe(true);
      expect(hasTranslationKey(locale, 'does.not.exist')).toBe(false);
    }
  });

  it('keeps DeepWork/native/installer terminology localised and offline notices present', () => {
    expect(translate('en-US', 'language.missingPrompt')).toBe("Don't see your language?");
    expect(translate('de-DE', 'language.missingPrompt')).toBe('Ihre Sprache fehlt?');
    expect(translate('fr-FR', 'language.missingPrompt')).toBe("Votre langue n'est pas proposée ?");
    expect(translate('de-DE', 'language.guarantee')).toContain('zwei Tagen');
    expect(translate('fr-FR', 'language.guarantee')).toContain('deux jours');
    expect(translate('en-US', 'language.guarantee')).toContain('two days');
    for (const locale of SUPPORTED_LOCALES) {
      expect(translate(locale, 'language.offlineHint').toLowerCase()).toMatch(/offline|hors ligne/);
      expect(translate(locale, 'native.tray.settings').length).toBeGreaterThan(3);
      expect(translate(locale, 'native.windowTitle')).toContain('DeepWork');
    }
  });

  it('ships the extracted Today and Habits page copy with ICU plurals in every bundle', () => {
    expect(translate('de-DE', 'pages.today.title')).toBe('Heute');
    expect(translate('fr-FR', 'pages.habits.title')).toBe('Habitudes');
    expect(
      translate('de-DE', 'pages.habits.reading.base', {
        count: 1,
        average: 50,
        days: 30,
        checkIns: 10,
      }),
    ).toContain('1 Gewohnheit');
    expect(
      translate('fr-FR', 'pages.habits.reading.base', {
        count: 2,
        average: 50,
        days: 30,
        checkIns: 10,
      }),
    ).toContain('2 habitudes');
    expect(translate('en-US', 'pages.habits.card.allTime', { count: 1 })).toBe(
      '1 check-in all-time',
    );
    expect(translate('en-US', 'pages.habits.card.allTime', { count: 3 })).toBe(
      '3 check-ins all-time',
    );
    expect(translate('de-DE', 'pages.contact.title')).toBe('Kontakt');
    expect(translate('fr-FR', 'pages.contact.sent.body')).toContain('propriétaire');
    expect(translate('en-US', 'pages.contact.validation.nameMax', { max: 120 })).toBe(
      'Name must be 120 characters or fewer',
    );
    expect(translate('de-DE', 'pages.reminders.title')).toBe('Erinnerungen');
    expect(translate('fr-FR', 'pages.reminders.title')).toBe('Rappels');
    expect(translate('en-US', 'pages.reminders.row.askCount', { count: 2 })).toBe('2 asks');
    expect(translate('de-DE', 'pages.reminders.countdown.minutes', { count: 15 })).toBe(
      'in 15 Min.',
    );
  });

  it('ships the extracted About page copy in every bundle', () => {
    expect(translate('de-DE', 'pages.about.title')).toBe('Über');
    expect(translate('fr-FR', 'pages.about.tabs.developer')).toBe('À propos du développeur');
    expect(translate('de-DE', 'pages.about.app.devices.downloadSize', { size: '2 MB' })).toBe(
      'Herunterladen · 2 MB',
    );
    expect(
      translate('en-US', 'pages.about.app.updates.status.updateAvailable', { version: 'v1.1.0' }),
    ).toBe('Version v1.1.0 is available');
    expect(translate('fr-FR', 'pages.about.developer.summary.intro')).toContain('DeepWork');
  });

  it('ships the extracted Journal page copy with ICU plurals in every bundle', () => {
    expect(translate('de-DE', 'pages.journal.title')).toBe('Tagebuch');
    expect(translate('fr-FR', 'pages.journal.sidebar.today')).toBe('Aujourd’hui');
    expect(translate('en-US', 'pages.journal.editor.wordsAndTime', { words: 1, minutes: 1 })).toBe(
      '1 word · 1 min read',
    );
    expect(translate('de-DE', 'pages.journal.editor.wordsAndTime', { words: 2, minutes: 1 })).toBe(
      '2 Wörter · 1 Min. Lesezeit',
    );
    expect(translate('en-US', 'pages.journal.sidebar.noMatch', { query: 'river' })).toBe(
      'No entries match "river"',
    );
    expect(translate('en-US', 'pages.journal.reading.consistencyHigh', { percent: 75 })).toContain(
      '75% of the last 30 days',
    );
  });

  it('ships the extracted Legal page chrome in every bundle', () => {
    expect(translate('de-DE', 'pages.legal.back')).toBe('Zurück zu Über');
    expect(translate('fr-FR', 'pages.legal.updated', { date: '17 novembre 2026' })).toBe(
      'Dernière mise à jour le 17 novembre 2026',
    );
    expect(translate('en-US', 'pages.legal.questionsBefore')).toBe('Questions? Write to ');
    expect(translate('de-DE', 'pages.legal.privacy')).toBe('Datenschutzerklärung');
    expect(translate('fr-FR', 'pages.legal.terms')).toBe("Conditions d'utilisation");
  });

  it('ships Dashboard, Calendar, Matrix, Analytics and Time copy in every bundle', () => {
    expect(translate('de-DE', 'pages.dashboard.title')).toBe('Dashboard');
    expect(translate('fr-FR', 'pages.dashboard.quick.title')).toContain('concentration');
    expect(translate('de-DE', 'pages.dashboard.shortcuts.items.startPause')).toContain('Timer');
    expect(translate('fr-FR', 'pages.dashboard.palette.commands.resetLabel')).toContain(
      'Réinitialiser',
    );
    expect(
      translate('en-US', 'pages.calendar.subtitle', {
        date: 'Monday',
        tasks: 1,
        pomodoros: 2,
        focusMinutes: 25,
      }),
    ).toContain('1 task');
    expect(translate('de-DE', 'pages.calendar.queue.pomodoros', { count: 2 })).toBe('2× Pomodoro');
    expect(
      translate('fr-FR', 'pages.calendar.panel.newTaskHint', { quadrant: 'Q1', max: 120 }),
    ).toContain('Q1');
    expect(translate('fr-FR', 'pages.matrix.title')).toBe("Matrice d'Eisenhower");
    expect(translate('de-DE', 'pages.matrix.ts.foldedSummary', { count: 1 })).toContain(
      '1 Aufgabe ist',
    );
    expect(translate('de-DE', 'pages.analytics.title')).toBe('Analysen');
    expect(translate('fr-FR', 'pages.time.title')).toBe('Temps par tâche');
    expect(
      translate('en-US', 'pages.time.insights.repeatShare', {
        percent: 60,
        duration: '1h',
        sessions: 2,
      }),
    ).toBe('60% of this period went to work that repeats — 1h on 2 sessions.');
    expect(translate('de-DE', 'pages.analytics.kpis.streak.hint', { count: 1 })).toBe(
      '1 aktiver Tag bisher',
    );
    expect(translate('fr-FR', 'pages.time.cadence.daily')).toBe('Se répète chaque jour');
  });

  it('falls back through the locale chain and to the literal fallback/key', () => {
    expect(lookupMessage('de-DE', 'nav.items.today')?.locale).toBe('de-DE');
    expect(lookupMessage('de-DE', 'not.a.real.key')).toBeUndefined();
    expect(translate('de-DE', 'not.a.real.key')).toBe('not.a.real.key');
    expect(translate('fr-FR', 'not.a.real.key', {}, { fallback: 'Fallback' })).toBe('Fallback');
    expect(translate('en-US', '', {}, { fallback: 'Empty' })).toBe('Empty');
    // Simulate a key missing only in German by temporarily shadowing the flat table.
    const deFlat = getFlatCatalog('de-DE') as Record<string, string>;
    const original = deFlat['app.skipToContent'];
    delete deFlat['app.skipToContent'];
    try {
      expect(lookupMessage('de-DE', 'app.skipToContent')?.locale).toBe('en-US');
      expect(translate('de-DE', 'app.skipToContent')).toBe('Skip to content');
    } finally {
      deFlat['app.skipToContent'] = original;
    }
  });
});

describe('ICU message formatter', () => {
  it('interpolates arguments and formats locale-aware numbers, dates and times', () => {
    expect(
      formatIcuMessage('Hello {name}, you have {count} items', { name: 'Ada', count: 3 }),
    ).toBe('Hello Ada, you have 3 items');
    expect(formatIcuMessage('Missing {name} stays', {})).toBe('Missing {name} stays');
    expect(formatIcuMessage('', {})).toBe('');
    expect(formatIcuMessage('plain text')).toBe('plain text');
    expect(formatIcuMessage('{value, number}', { value: 1234.5 }, 'de-DE')).toBe('1.234,5');
    expect(formatIcuMessage('{value, number, integer}', { value: 1234.6 }, 'en-US')).toBe('1,235');
    expect(formatIcuMessage('{value, number, percent}', { value: 0.42 }, 'fr-FR')).toBe('42 %');
    expect(formatIcuMessage('{value, number}', { value: 'nope' })).toBe('nope');
    expect(formatIcuMessage('{value, number}', {})).toBe('');
    expect(formatIcuMessage('{value, unknown}', { value: 7 })).toBe('7');
    expect(formatIcuMessage('{when, date, medium}', { when: '2026-12-17' }, 'de-DE')).toContain(
      '17.12.2026',
    );
    expect(
      formatIcuMessage('{when, time, short}', { when: new Date(2026, 11, 17, 14, 5) }, 'de-DE'),
    ).toBe('14:05');
    expect(formatIcuMessage('{when, date, full}', { when: 'not-a-date' })).toBe('not-a-date');
    expect(formatIcuMessage('{when, date, medium}', { when: null })).toBe('');
  });

  it('selects plural branches with Intl.PluralRules and exact matches', () => {
    const message = '{count, plural, =0 {No items} one {# item} other {# items}}';
    expect(formatIcuMessage(message, { count: 0 }, 'en-US')).toBe('No items');
    expect(formatIcuMessage(message, { count: 1 }, 'en-US')).toBe('1 item');
    expect(formatIcuMessage(message, { count: 2 }, 'de-DE')).toBe('2 items');
    expect(
      formatIcuMessage('{count, plural, one {# minute} other {# minutes}}', { count: 2 }, 'fr-FR'),
    ).toBe('2 minutes');
    expect(
      formatIcuMessage('{count, plural, one {# minute} other {# minutes}}', { count: 0 }, 'fr-FR'),
    ).toBe('0 minute');
    expect(
      formatIcuMessage('{count, plural, one {eins} other {viele}}', { count: '3' }, 'de-DE'),
    ).toBe('viele');
    expect(formatIcuMessage('{count, plural, one {eins} other {viele}}', {}, 'de-DE')).toBe(
      'viele',
    );
    expect(formatIcuMessage('{n, plural, =1 {exact} other {rest}}', { n: 1.0 }, 'en-US')).toBe(
      'exact',
    );
  });

  it('supports select, selectordinal, nested messages and safe malformed fallbacks', () => {
    const select = '{kind, select, goal {Goal} task {Task} other {Item}}';
    expect(formatIcuMessage(select, { kind: 'goal' })).toBe('Goal');
    expect(formatIcuMessage(select, { kind: 'unknown' })).toBe('Item');
    expect(formatIcuMessage(select, {})).toBe('Item');
    expect(
      formatIcuMessage(
        '{rank, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
        { rank: 22 },
        'en-US',
      ),
    ).toBe('22nd');
    expect(
      formatIcuMessage('{a, plural, one {{b, select, x {X} other {O}}} other {many}}', {
        a: 1,
        b: 'x',
      }),
    ).toBe('X');
    expect(formatIcuMessage('Broken {unclosed', {})).toBe('Broken {unclosed');
    expect(formatIcuMessage('Stray } brace', {})).toBe('Stray } brace');
    expect(formatIcuMessage('{x, plural, broken}', { x: 1 })).toBe('{x, plural, broken}');
    expect(formatIcuMessage('{x, select, broken}', { x: 'a' })).toBe('{x, select, broken}');
    expect(formatIcuMessage('{x, plural, }', { x: 1 })).toBe('{x, plural, }');
    expect(parseIcuBranches('one {a} other {b}')).toHaveLength(2);
    expect(parseIcuBranches('bad')).toBeNull();
    expect(formatIcuMessage('{x, plural, one {a} other {b}}', { x: 2 })).toBe('b');
  });
});

describe('locale formatting utilities', () => {
  it('maps OS locales to the closest bundled pack with en-US fallback', () => {
    expect(mapOsLocaleToSupported('en-US')).toBe('en-US');
    expect(mapOsLocaleToSupported('de-DE')).toBe('de-DE');
    expect(mapOsLocaleToSupported('fr-FR')).toBe('fr-FR');
    expect(mapOsLocaleToSupported('de_AT.UTF-8')).toBe('de-DE');
    expect(mapOsLocaleToSupported('fr-CA')).toBe('fr-FR');
    expect(mapOsLocaleToSupported('en-GB')).toBe('en-US');
    expect(mapOsLocaleToSupported('es-ES')).toBe('en-US');
    expect(mapOsLocaleToSupported('ja-JP')).toBe('en-US');
    expect(mapOsLocaleToSupported('')).toBe('en-US');
    expect(mapOsLocaleToSupported(null)).toBe('en-US');
    expect(normalizeLocale('DE_de')).toBe('de-DE');
    expect(normalizeLocaleTag(' fr_FR.UTF-8 ')).toBe('fr-fr');
    expect(normalizeLocaleTag(undefined)).toBe('');
    expect(isBundledLocaleTag('de-CH')).toBe(true);
    expect(isBundledLocaleTag('es-MX')).toBe(false);
    expect(isBundledLocaleTag('')).toBe(false);
  });

  it('detects OS locale from candidates and falls back gracefully', () => {
    expect(detectOsLocale(['de-AT', 'en-US'])).toEqual({
      systemLocale: 'de-AT',
      supportedLocale: 'de-DE',
      supported: true,
    });
    expect(detectOsLocale(['es-ES', 'fr-CA'])).toEqual({
      systemLocale: 'es-ES',
      supportedLocale: 'en-US',
      supported: false,
    });
    expect(detectOsLocale(['es-ES'])).toEqual({
      systemLocale: 'es-ES',
      supportedLocale: 'en-US',
      supported: false,
    });
    expect(detectOsLocale(['   '])).toMatchObject({ supportedLocale: 'en-US' });
    const runtime = detectOsLocale();
    expect(SUPPORTED_LOCALES).toContain(runtime.supportedLocale);
    expect(runtime.systemLocale.length).toBeGreaterThan(0);
  });

  it('formats dates, times and datetimes with locale conventions', () => {
    const date = new Date(2026, 11, 17, 14, 5, 0);
    expect(formatLocaleDate('2026-12-17', 'en-US')).toBe('12/17/2026');
    expect(formatLocaleDate('2026-12-17', 'de-DE')).toBe('17.12.2026');
    expect(formatLocaleDate('2026-12-17', 'fr-FR')).toBe('17/12/2026');
    expect(
      formatLocaleDate(date, 'en-US', { year: '2-digit', month: 'short', weekday: 'short' }),
    ).toBeTruthy();
    expect(formatLocaleDate('not-a-date', 'en-US')).toBe('—');
    expect(formatLocaleDate(Number.NaN, 'en-US')).toBe('—');

    expect(formatLocaleTime(date, 'en-US')).toBe('02:05 PM');
    expect(formatLocaleTime(date, 'de-DE')).toBe('14:05');
    expect(formatLocaleTime(date, 'fr-FR', { seconds: true })).toBe('14:05:00');
    expect(formatLocaleTime(date, 'de-DE', { hour12: true })).toContain('02:05');
    expect(formatLocaleTime('bad', 'de-DE')).toBe('—');
    expect(formatLocaleTime(date, 'en-US', { hour12: false })).toBe('14:05');

    expect(formatLocaleClockMinutes(545, 'en-US')).toBe('09:05 AM');
    expect(formatLocaleClockMinutes(545, 'de-DE')).toBe('09:05');
    expect(formatLocaleClockMinutes(1440 + 545, 'fr-FR')).toBe('09:05');
    expect(formatLocaleClockMinutes(Number.NaN, 'en-US')).toBe('—');
    expect(formatLocaleDateTime(date, 'en-US')).toBe('12/17/2026 02:05 PM');
    expect(formatLocaleDateTime(date, 'de-DE')).toBe('17.12.2026 14:05');
  });

  it('formats numbers, decimals and percentages with locale separators', () => {
    expect(formatLocaleNumber(1234.5, 'en-US')).toBe('1,234.5');
    expect(formatLocaleNumber(1234.5, 'de-DE')).toBe('1.234,5');
    expect(formatLocaleNumber(1234.5, 'fr-FR')).toBe('1 234,5');
    expect(formatLocaleNumber(Number.POSITIVE_INFINITY, 'en-US')).toBe('—');
    expect(formatLocaleDecimal(12.345, 'de-DE', 2)).toBe('12,35');
    expect(formatLocaleDecimal(12, 'en-US', 0)).toBe('12');
    expect(formatLocaleDecimal(12, 'en-US', -3)).toBe('12');
    expect(formatLocalePercent(0.42, 'en-US')).toBe('42%');
    expect(formatLocalePercent(0.42, 'de-DE')).toBe('42 %');
    expect(formatLocalePercent(42, 'fr-FR', { alreadyPercent: true })).toBe('42 %');
    expect(formatLocalePercent(0.425, 'en-US', { maximumFractionDigits: 1 })).toBe('42.5%');
    expect(formatLocalePercent(Number.NaN, 'en-US')).toBe('—');
  });

  it('formats calendar weeks, week starts, lists and definitions', () => {
    expect(isoWeekInfo(new Date(2026, 11, 17))).toEqual({ week: 51, year: 2026 });
    expect(formatCalendarWeek('2026-12-17', 'en-US')).toBe('Week 51');
    expect(formatCalendarWeek('2026-12-17', 'de-DE')).toBe('KW 51');
    expect(formatCalendarWeek('2026-12-17', 'fr-FR')).toBe('Semaine 51');
    expect(formatCalendarWeek('bad', 'en-US')).toBe('—');
    expect(getLocaleWeekStart('en-US')).toBe(0);
    expect(getLocaleWeekStart('de-DE')).toBe(1);
    expect(formatLocaleList(['a', 'b', 'c'], 'en-US')).toMatch(/a.*b.*c/);
    expect(formatLocaleList(['a'], 'de-DE')).toBe('a');
    expect(formatLocaleList([], 'de-DE')).toBe('');
    expect(formatLocaleList(['a', 'b'], 'fr-FR')).toContain('et');
    expect(localeDefinition('de-AT').code).toBe('de-DE');
    expect(localeDefinition('xx-YY').code).toBe('en-US');
  });

  it('tracks the process-wide active locale with en-US default', () => {
    const previous = getActiveLocale();
    try {
      expect(previous).toBe('en-US');
      expect(tActive('nav.items.settings')).toBe('Settings');
      expect(setActiveLocale('de-DE')).toBe('de-DE');
      expect(tActive('nav.items.settings')).toBe('Einstellungen');
      expect(setActiveLocale('fr-FR')).toBe('fr-FR');
      expect(tActive('common.minutes', { count: 2 })).toBe('2 minutes');
      expect(setActiveLocale('es-ES' as SupportedLocale)).toBe('en-US');
    } finally {
      setActiveLocale(previous);
    }
  });
});
