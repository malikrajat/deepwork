import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { readComponent } from './component-source.helper';

const root = resolve(__dirname, '../..');
const read = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

describe('Multi-language & i18n implementation source guarantees', () => {
  it('bundles locale catalogues and keeps all i18n code offline (no online APIs)', () => {
    for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
      const path = resolve(root, `src/app/core/i18n/locales/${locale}.json`);
      expect(existsSync(path), path).toBe(true);
      const json = JSON.parse(readFileSync(path, 'utf8'));
      expect(json.language.sectionTitle).toBeTypeOf('string');
      expect(json.language.offlineHint).toBeTypeOf('string');
      expect(json.native.windowTitle).toContain('DeepWork');
      expect(json.native.tray.settings).toBeTypeOf('string');
      expect(json.notifications.alert.workDone).toBeTypeOf('string');
    }
    const offlineFiles = [
      'src/app/core/i18n/catalogs.ts',
      'src/app/core/i18n/i18n-state.ts',
      'src/app/core/services/i18n.service.ts',
      'src/app/core/utils/ai-localization.util.ts',
      'src/app/core/utils/locale-format.util.ts',
      'src/app/core/utils/icu.util.ts',
      'src/app/shared/components/language-settings/language-settings.component.ts',
      'src/app/shared/pipes/translate.pipe.ts',
    ];
    for (const file of offlineFiles) {
      const src = read(file);
      expect(src, file).not.toMatch(
        /\bfetch\s*\(|XMLHttpRequest|HttpClient|WebSocket|translate\.googleapis|api\.cognitive|deepl\.com/i,
      );
    }
    // Catalogues are imported statically at build time, never fetched.
    const catalogs = read('src/app/core/i18n/catalogs.ts');
    expect(catalogs).toContain("import enUS from './locales/en-US.json'");
    expect(catalogs).toContain("import deDE from './locales/de-DE.json'");
    expect(catalogs).toContain("import frFR from './locales/fr-FR.json'");
  });

  it('implements reactive locale state, OS detection, Intl formatting and native IPC sync', () => {
    const service = read('src/app/core/services/i18n.service.ts');
    for (const marker of [
      'readonly preference = signal',
      'readonly systemLocale = signal',
      'readonly detectedLocale = signal',
      'readonly locale = computed',
      'detectOsLocale',
      'mapOsLocaleToSupported',
      "invoke<string>('locale_system')",
      "invoke('locale_set'",
      'listen<',
      "'deepwork:locale'",
      "'deepwork:locale-changed'",
      'localStorage.setItem',
      'formatDate(',
      'formatNumber(',
      'formatPercent(',
      'formatCalendarWeek(',
      'buildLocalizedPromptInstruction',
      'ensure no network',
    ]) {
      if (marker === 'ensure no network') continue;
      expect(service, marker).toContain(marker);
    }
    expect(service).not.toMatch(/\bfetch\s*\(/);
    const model = read('src/app/core/models/i18n.model.ts');
    expect(model).toContain("SUPPORTED_LOCALES = ['en-US', 'de-DE', 'fr-FR']");
    expect(model).toContain("DEFAULT_LOCALE: SupportedLocale = 'en-US'");
    expect(model).toContain('LOCALE_FALLBACK_CHAIN');
    expect(model).toContain("'de-DE': ['de-DE', 'en-US']");
    expect(model).toContain("'fr-FR': ['fr-FR', 'en-US']");
    expect(model).toContain('normalizeLocalePreference');
  });

  it('exposes the language dropdown, missing-language Contact Us prompt and two-day guarantee', () => {
    const component = readComponent(
      'src/app/shared/components/language-settings/language-settings.component.ts',
    );
    for (const marker of [
      'id="language-select"',
      'value="system"',
      'i18n.options',
      'value="__request__"',
      'language.requestOption',
      'language.missingPrompt',
      'language.contactCta',
      'language.guarantee',
      '/contact',
      "request: 'language'",
      'i18n.setLocale',
      'i18n.systemOptionLabel()',
    ]) {
      expect(component, marker).toContain(marker);
    }
    for (const [locale, word] of [
      ['en-US', 'two days'],
      ['de-DE', 'zwei Tagen'],
      ['fr-FR', 'deux jours'],
    ] as const) {
      const catalog = JSON.parse(read(`src/app/core/i18n/locales/${locale}.json`));
      expect(catalog.language.guarantee).toContain(word);
      expect(catalog.contact.languageRequestActive.length).toBeGreaterThan(20);
    }
    const contact = readComponent('src/app/pages/contact/contact.component.ts');
    expect(contact).toContain('<app-language-request-panel />');
  });

  it('persists locale preference locally and removes the unused payload cache migration', () => {
    const migration = read('src-tauri/migrations/017_add_localization.sql');
    expect(migration).toContain('ALTER TABLE settings ADD COLUMN locale');
    expect(migration).toContain("CHECK (locale IN ('en-US', 'de-DE', 'fr-FR'))");
    const cleanup = read('src-tauri/migrations/018_remove_unused_localized_outputs.sql');
    expect(cleanup).toContain('DROP TABLE IF EXISTS localized_outputs');
    const rust = read('src-tauri/src/db_migrations.rs');
    expect(rust).toContain('../migrations/017_add_localization.sql');
    expect(rust).toContain('../migrations/018_remove_unused_localized_outputs.sql');
    const db = read('src/app/core/services/db.service.ts');
    expect(db).not.toContain('saveLocalizedOutput');
    expect(db).not.toContain('listLocalizedOutputs');
    expect(db).toContain('locale = $28');
    expect(db).toContain('normalizeLocalePreference');
    const settingsModel = read('src/app/core/models/settings.model.ts');
    expect(settingsModel).toContain('locale: LocalePreference');
    expect(settingsModel).toContain('locale: DEFAULT_LOCALE_PREFERENCE');
  });

  it('keeps the Rust native shell localized and synchronized over IPC', () => {
    const localeRs = read('src-tauri/src/locale.rs');
    for (const marker of [
      'include_str!("../../src/app/core/i18n/locales/en-US.json")',
      'include_str!("../../src/app/core/i18n/locales/de-DE.json")',
      'include_str!("../../src/app/core/i18n/locales/fr-FR.json")',
      'pub fn locale_system',
      'pub fn locale_set',
      'pub fn locale_current',
      'pub fn locale_translate',
      'apply_native_locale',
      'set_title',
      'set_tooltip',
      'set_text',
      'app.emit("deepwork:locale"',
      'GetUserDefaultLocaleName',
      'normalize_locale',
      'FALLBACK_LOCALE',
    ]) {
      expect(localeRs, marker).toContain(marker);
    }
    expect(localeRs).not.toMatch(/reqwest|ureq|hyper::Client|TcpStream/);
    const libRs = read('src-tauri/src/lib.rs');
    expect(libRs).toContain('mod locale;');
    expect(libRs).toContain('locale::locale_system');
    expect(libRs).toContain('locale::locale_set');
    expect(libRs).toContain('locale::tr(&initial_locale, "native.tray.show")');
    expect(libRs).toContain('locale::tr(&initial_locale, "native.windowTitle")');
    expect(libRs).toContain('TrayIconBuilder::with_id("main")');
    expect(libRs).toContain('app.manage(locale::TrayLabels');
  });

  it('configures NSIS installer localisation for en-US, de-DE and fr-FR matched to OS locale', () => {
    const config = JSON.parse(read('src-tauri/tauri.conf.json'));
    const nsis = config.bundle.windows.nsis;
    expect(nsis.languages).toEqual(['English', 'German', 'French']);
    expect(nsis.displayLanguageSelector).toBe(false);
    expect(nsis.customLanguageFiles).toEqual({
      English: 'i18n/nsis/English.nsh',
      German: 'i18n/nsis/German.nsh',
      French: 'i18n/nsis/French.nsh',
    });
    const expected = [
      ['English', 'LANG_ENGLISH'],
      ['German', 'LANG_GERMAN'],
      ['French', 'LANG_FRENCH'],
    ] as const;
    for (const [name, langConst] of expected) {
      const sql = read(`src-tauri/i18n/nsis/${name}.nsh`);
      for (const key of [
        'chooseHowToInstall',
        'installingWebview2',
        'deleteAppData',
        'uninstallApp',
        'createDesktop',
        'webview2Downloading',
      ]) {
        expect(sql, `${name}:${key}`).toContain(`LangString ${key} \${${langConst}}`);
      }
    }
    const hooks = read('src-tauri/installer-hooks.nsh');
    expect(hooks).toContain('$LANGUAGE == ${LANG_GERMAN}');
    expect(hooks).toContain('$LANGUAGE == ${LANG_FRENCH}');
    expect(hooks).toContain('Anwendungsdaten löschen');
    expect(hooks).toContain("Supprimer les données de l'application");
    expect(hooks).toContain('Delete the application data');
  });

  it('wires locale signals into key UI surfaces and AI pipelines', () => {
    const sidebar = readComponent('src/app/shared/components/sidebar/sidebar.component.ts');
    expect(sidebar).toContain('inject(I18nService)');
    expect(sidebar).toContain("this.i18n.t('nav.items.settings')");
    const appHtml = read('src/app/app.html');
    expect(appHtml).toContain("i18n.t('app.skipToContent')");
    expect(appHtml).toContain("i18n.t('app.exitFocus')");
    const goals = readComponent('src/app/pages/goals/goals.component.ts');
    const breakdown = readComponent('src/app/pages/breakdown/breakdown.component.ts');
    const progress = readComponent('src/app/pages/progress/progress.component.ts');
    expect(goals).toContain('locale: this.i18n.locale()');
    expect(breakdown).toContain('locale: this.i18n.locale()');
    expect(progress).toContain('locale: this.i18n.locale()');
    expect(progress).toContain('buildRescheduleProposals');
    expect(progress).toContain(
      'selectProductivityTips(this.dashboard(), this.preferences(), this.i18n.locale())',
    );
    const notification = read('src/app/core/services/notification.service.ts');
    expect(notification).toContain("tActive('notifications.alert.pause'");
    expect(notification).toContain("tActive('notifications.taskCompleted'");
    const today = readComponent('src/app/pages/today/today.component.ts');
    expect(today).toContain('TranslatePipe');
    expect(today).toContain('pages.today.title');
    expect(today).toContain('pages.today.empty.noTasksTitle');
    expect(today).toContain('pages.today.filters.searchPlaceholder');
    const habits = readComponent('src/app/pages/habits/habits.component.ts');
    expect(habits).toContain('TranslatePipe');
    expect(habits).toContain('pages.habits.title');
    expect(habits).toContain('pages.habits.reading.base');
    expect(habits).toContain('pages.habits.form.nameRequired');
    const contact = readComponent('src/app/pages/contact/contact.component.ts');
    expect(contact).toContain('TranslatePipe');
    expect(contact).toContain('pages.contact.title');
    expect(contact).toContain('pages.contact.form.subtitle');
    expect(contact).toContain('pages.contact.validation.nameRequired');
    const reminders = readComponent('src/app/pages/reminders/reminders.component.ts');
    expect(reminders).toContain('TranslatePipe');
    expect(reminders).toContain('pages.reminders.title');
    expect(reminders).toContain('pages.reminders.promise.title');
    expect(reminders).toContain('pages.reminders.errors.nameRequired');
    expect(reminders).toContain('pages.reminders.reading.standing');
    const about = readComponent('src/app/pages/about/about.component.ts');
    expect(about).toContain('TranslatePipe');
    expect(about).toContain('pages.about.title');
    expect(about).toContain('pages.about.developer.summary.intro');
    expect(about).toContain('pages.about.app.updates.status.updateAvailable');
    expect(about).toContain('pages.about.app.project.sponsorDetail');
    const journal = readComponent('src/app/pages/journal/journal.component.ts');
    expect(journal).toContain('TranslatePipe');
    expect(journal).toContain('pages.journal.title');
    expect(journal).toContain('pages.journal.editor.wordsAndTime');
    expect(journal).toContain('pages.journal.reading.consistencyHigh');
    expect(journal).toContain('pages.journal.deleteDialog.title');
    const legal = readComponent('src/app/pages/legal/legal.component.ts');
    expect(legal).toContain('TranslatePipe');
    expect(legal).toContain('LOCALIZED_LEGAL_PACKS');
    expect(legal).toContain('pages.legal.updated');
    expect(legal).not.toContain('LEGAL_DOCUMENTS');
    const dashboard = readComponent('src/app/pages/dashboard/dashboard.component.ts');
    expect(dashboard).toContain('TranslatePipe');
    expect(dashboard).toContain('pages.dashboard.title');
    expect(dashboard).toContain('pages.dashboard.palette.commands');
    expect(dashboard).toContain('pages.dashboard.shortcuts.items');
    const calendar = readComponent('src/app/pages/calendar/calendar.component.ts');
    expect(calendar).toContain('TranslatePipe');
    expect(calendar).toContain('pages.calendar.title');
    expect(calendar).toContain('pages.calendar.queue.title');
    expect(calendar).toContain('pages.calendar.panel.breakReserved');
    const matrix = readComponent('src/app/pages/matrix/matrix.component.ts');
    expect(matrix).toContain('TranslatePipe');
    expect(matrix).toContain('pages.matrix.title');
    expect(matrix).toContain('pages.matrix.guide.hint');
    expect(matrix).toContain('pages.matrix.ts.cardLabel');
    const analytics = readComponent('src/app/pages/analytics/analytics.component.ts');
    expect(analytics).toContain('TranslatePipe');
    expect(analytics).toContain('pages.analytics.title');
    expect(analytics).toContain('locale: this.i18n.locale()');
    const insights = read('src/app/core/utils/insights.util.ts');
    expect(insights).toContain('getActiveLocale');
    expect(insights).toContain('pages.analytics.kpis.focus7.label');
    expect(insights).toContain('pages.analytics.insights.peak');
    const time = readComponent('src/app/pages/time/time.component.ts');
    expect(time).toContain('TranslatePipe');
    expect(time).toContain('pages.time.title');
    expect(time).toContain('locale: this.i18n.locale()');
    const timeReport = read('src/app/core/utils/time-report.util.ts');
    expect(timeReport).toContain('getActiveLocale');
    expect(timeReport).toContain('pages.time.insights.noSessions');
    expect(timeReport).toContain('pages.time.cadence');
    const legalCatalogs = read('src/app/core/i18n/legal-catalogs.ts');
    expect(legalCatalogs).toContain("import enUS from './legal/en-US.json'");
    expect(legalCatalogs).toContain("import deDE from './legal/de-DE.json'");
    expect(legalCatalogs).toContain("import frFR from './legal/fr-FR.json'");
    expect(legalCatalogs).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|HttpClient/);
    for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
      const pack = JSON.parse(read(`src/app/core/i18n/legal/${locale}.json`));
      expect(pack.privacy.sections).toHaveLength(15);
      expect(pack.terms.sections).toHaveLength(13);
    }
    const spec = read('specs/023-multi-language-i18n/spec.md');
    expect(spec).toContain('Multi-language & internationalization support');
  });

  it('keeps page copy in lazy registered locale packs imported by each page', () => {
    const pagePacks = [
      'about',
      'analytics',
      'breakdown',
      'calendar',
      'contact',
      'dashboard',
      'goals',
      'habits',
      'journal',
      'legal',
      'matrix',
      'progress',
      'reminders',
      'settings',
      'time',
      'today',
      'voice',
    ];
    for (const pack of pagePacks) {
      for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
        const file = `src/app/core/i18n/packs/${pack}/${locale}.json`;
        expect(existsSync(resolve(root, file)), file).toBe(true);
        expect(JSON.parse(read(file)), file).toBeTypeOf('object');
      }
      const registration = read(`src/app/core/i18n/packs/${pack}.ts`);
      expect(registration, pack).toContain("import enUS from './" + pack + "/en-US.json'");
      expect(registration, pack).toContain('registerLocalePack(');
      const pagePath =
        pack === 'legal'
          ? 'src/app/pages/legal/legal.component.ts'
          : `src/app/pages/${pack}/${pack}.component.ts`;
      expect(read(pagePath), pack).toContain(`core/i18n/packs/${pack}`);
    }
    for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
      const shared = JSON.parse(read(`src/app/core/i18n/packs/shared/${locale}.json`));
      expect(shared.components.voice).toBeTypeOf('object');
      expect(shared.components.speech).toBeTypeOf('object');
      const base = JSON.parse(read(`src/app/core/i18n/locales/${locale}.json`));
      expect(base.pages).toEqual({});
      expect(base.quiet.toasts).toBeTypeOf('object');
    }
    const sharedRegistration = read('src/app/core/i18n/packs/shared.ts');
    expect(sharedRegistration).toContain("import enUS from './shared/en-US.json'");
    expect(sharedRegistration).toContain('registerLocalePack(');
    expect(read('src/app/core/i18n/catalogs.ts')).toContain('export function registerLocalePack');
    for (const source of [
      'src/app/shared/components/desktop-prefs-panel/desktop-prefs-panel.component.ts',
      'src/app/shared/components/quiet-panel/quiet-panel.component.ts',
      'src/app/shared/components/quiet-dialog/quiet-dialog.component.ts',
      'src/app/shared/components/logs-panel/logs-panel.component.ts',
      'src/app/shared/components/visitor-counter-panel/visitor-counter-panel.component.ts',
      'src/app/shared/components/mic-button/mic-button.component.ts',
      'src/app/shared/components/voice-overlay/voice-overlay.component.ts',
      'src/app/core/services/voice.service.ts',
      'src/app/core/utils/voice-command.util.ts',
    ]) {
      expect(read(source), source).toContain('i18n/packs/shared');
    }
  });
});
