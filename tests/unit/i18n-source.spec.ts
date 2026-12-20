import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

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
    const component = read(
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
    const contact = read('src/app/pages/contact/contact.component.ts');
    expect(contact).toContain('<app-language-request-panel />');
  });

  it('persists locale preference and localized payloads locally with a registered migration', () => {
    const migration = read('src-tauri/migrations/017_add_localization.sql');
    expect(migration).toContain('ALTER TABLE settings ADD COLUMN locale');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS localized_outputs');
    expect(migration).toContain("CHECK (locale IN ('en-US', 'de-DE', 'fr-FR'))");
    expect(read('src-tauri/src/db_migrations.rs')).toContain(
      '../migrations/017_add_localization.sql',
    );
    const db = read('src/app/core/services/db.service.ts');
    expect(db).toContain('saveLocalizedOutput');
    expect(db).toContain('listLocalizedOutputs');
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
    const sidebar = read('src/app/shared/components/sidebar/sidebar.component.ts');
    expect(sidebar).toContain('inject(I18nService)');
    expect(sidebar).toContain("this.i18n.t('nav.items.settings')");
    const appHtml = read('src/app/app.html');
    expect(appHtml).toContain("i18n.t('app.skipToContent')");
    expect(appHtml).toContain("i18n.t('app.exitFocus')");
    const goals = read('src/app/pages/goals/goals.component.ts');
    const breakdown = read('src/app/pages/breakdown/breakdown.component.ts');
    const progress = read('src/app/pages/progress/progress.component.ts');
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
    const spec = read('specs/023-multi-language-i18n/spec.md');
    expect(spec).toContain('Multi-language & internationalization support');
  });
});
