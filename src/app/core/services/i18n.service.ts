import { Injectable, computed, inject, signal, type OnDestroy } from '@angular/core';
import { SettingsService } from './settings.service';
import {
  DEFAULT_LOCALE,
  LOCALE_DEFINITIONS,
  LOCALE_OPTIONS,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  normalizeLocalePreference,
  type LocaleDefinition,
  type LocalePreference,
  type SupportedLocale,
} from '../models/i18n.model';
import { translate } from '../i18n/catalogs';
import { setActiveLocale } from '../i18n/i18n-state';
import { formatIcuMessage, type IcuParams } from '../utils/icu.util';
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
  isBundledLocaleTag,
  mapOsLocaleToSupported,
  normalizeLocaleTag,
  type LocaleDateFormatOptions,
  type LocaleTimeFormatOptions,
} from '../utils/locale-format.util';
import { buildLocalizedPromptInstruction, translateText } from '../utils/ai-localization.util';

/** True inside the packaged Tauri desktop app. */
const IN_TAURI = typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis;

const LOCALE_PREFERENCE_STORAGE_KEY = 'deepwork_locale_preference';
const LOCALE_EFFECTIVE_STORAGE_KEY = 'deepwork_locale';

export interface LocaleChangeDetail {
  locale: SupportedLocale;
  preference: LocalePreference;
  systemLocale: string;
}

/**
 * Reactive, local-only localisation service for the Angular/Tauri application.
 *
 * - Holds the user's persisted preference (`system` or an explicit locale) and
 *   the resolved active locale as Angular signals, so every template reading
 *   `t()` re-renders instantly when the language changes — no reload needed.
 * - Reads only the pre-bundled catalogues imported in `catalogs.ts`; there is
 *   zero network activity, zero online translation API calls and zero cloud
 *   fallback.
 * - Detects the operating system's locale at startup (Tauri command when
 *   available, otherwise `navigator.language(s)` / `Intl`) and maps it to the
 *   closest bundled pack (`en-US`, `de-DE`, `fr-FR`) with `en-US` fallback.
 * - Broadcasts locale changes to the Rust/Tauri layer (`locale_set` →
 *   `deepwork:locale` event) and a DOM `CustomEvent` so native window titles,
 *   tray menus, notifications and any non-Angular listener stay synchronised.
 */
@Injectable({ providedIn: 'root' })
export class I18nService implements OnDestroy {
  private readonly settings = inject(SettingsService, { optional: true });

  private readonly initialDetection = detectOsLocale();

  /** Persisted preference: `system` follows the OS, otherwise a fixed locale. */
  readonly preference = signal<LocalePreference>(
    normalizeLocalePreference(this.settings?.settings?.().locale ?? 'system'),
  );

  /** Raw locale tag reported by the host OS (for diagnostics/UI). */
  readonly systemLocale = signal<string>(this.initialDetection.systemLocale);

  /** The closest bundled locale matched from the OS locale (fallback en-US). */
  readonly detectedLocale = signal<SupportedLocale>(this.initialDetection.supportedLocale);

  /** The locale currently applied to every lookup and formatter. */
  readonly locale = computed<SupportedLocale>(() => {
    const pref = this.preference();
    return pref === 'system' ? this.detectedLocale() : pref;
  });

  readonly definition = computed<LocaleDefinition>(() => LOCALE_DEFINITIONS[this.locale()]);
  readonly direction = computed<'ltr' | 'rtl'>(() => this.definition().direction);
  readonly language = computed(() => this.definition().language);
  readonly options = LOCALE_OPTIONS;
  readonly supportedLocales = SUPPORTED_LOCALES;
  readonly initialized = signal(false);

  private lastSyncedLocale: SupportedLocale | null = null;
  private unlistenNative: (() => void) | null = null;
  private initPromise: Promise<void> | null = null;

  constructor() {
    setActiveLocale(this.locale());
    this.applyDocumentLocale(this.locale(), this.preference());
  }

  /**
   * Resolve the OS locale and apply the stored preference. Safe to call more
   * than once (startup and tests share one promise).
   */
  init(): Promise<void> {
    this.initPromise ??= this.bootstrap();
    return this.initPromise;
  }

  private async bootstrap(): Promise<void> {
    let rawSystem: string | null = null;
    if (IN_TAURI) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const detected = await invoke<string>('locale_system');
        if (typeof detected === 'string' && detected.trim()) rawSystem = detected.trim();
      } catch {
        // Fall through to the WebView/navigator detection below.
      }
    }
    if (rawSystem) {
      this.systemLocale.set(rawSystem);
      this.detectedLocale.set(mapOsLocaleToSupported(rawSystem));
    } else {
      const detection = detectOsLocale();
      this.systemLocale.set(detection.systemLocale);
      this.detectedLocale.set(detection.supportedLocale);
    }

    const stored = normalizeLocalePreference(this.settings?.settings?.().locale ?? 'system');
    await this.applyLocale(stored, { persist: false, emitNative: true });
    await this.installNativeListener();
    this.initialized.set(true);
  }

  /** Manually override the language (or choose `system` to follow the OS). */
  async setLocale(
    preference: LocalePreference | SupportedLocale | string,
  ): Promise<SupportedLocale> {
    const next: LocalePreference =
      preference === 'system'
        ? 'system'
        : isSupportedLocale(preference)
          ? preference
          : mapOsLocaleToSupported(typeof preference === 'string' ? preference : '');
    await this.applyLocale(next, { persist: true, emitNative: true });
    return this.locale();
  }

  /** Use a different detected OS locale (e.g. OS language change). */
  updateSystemLocale(rawTag: string): SupportedLocale {
    const tag = typeof rawTag === 'string' && rawTag.trim() ? rawTag.trim() : 'en-US';
    this.systemLocale.set(tag);
    const mapped = mapOsLocaleToSupported(tag);
    this.detectedLocale.set(mapped);
    if (this.preference() === 'system') {
      void this.applyLocale('system', { persist: false, emitNative: true });
    }
    return mapped;
  }

  /** True when the current preference simply follows the OS language. */
  get isSystemControlled(): boolean {
    return this.preference() === 'system';
  }

  /**
   * True when the host OS locale is not one of the bundled languages and the
   * app is following the system default (so the graceful `en-US` fallback is
   * actually the active choice rather than a manual override).
   */
  get isOsLocaleUnsupported(): boolean {
    return !isBundledLocaleTag(this.systemLocale()) && this.preference() === 'system';
  }

  private async applyLocale(
    preference: LocalePreference,
    options: { persist: boolean; emitNative: boolean },
  ): Promise<void> {
    this.preference.set(preference);
    const effective = this.locale();
    setActiveLocale(effective);
    this.applyDocumentLocale(effective, preference);
    this.cacheOffline(effective, preference);

    if (options.persist && this.settings) {
      try {
        await this.settings.updateField('locale', preference);
      } catch {
        // The local storage cache still keeps the language for this device.
      }
    }

    if (options.emitNative) await this.syncNative(effective, preference);
    this.lastSyncedLocale = effective;
    this.dispatchChange(effective, preference);
  }

  /** Re-read the persisted preference from SettingsService (e.g. after import). */
  async refreshPreference(): Promise<SupportedLocale> {
    const stored = normalizeLocalePreference(this.settings?.settings?.().locale ?? 'system');
    if (stored !== this.preference()) {
      await this.applyLocale(stored, { persist: false, emitNative: true });
    }
    return this.locale();
  }

  private applyDocumentLocale(locale: SupportedLocale, preference: LocalePreference): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const def = LOCALE_DEFINITIONS[locale] ?? LOCALE_DEFINITIONS[DEFAULT_LOCALE];
    root.lang = locale;
    root.dir = def.direction;
    root.dataset['locale'] = locale;
    root.dataset['localePreference'] = preference;
    try {
      const meta = document.querySelector('meta[property="og:locale"]');
      if (meta instanceof HTMLMetaElement) meta.content = locale.replace('-', '_');
    } catch {
      /* non-DOM test environment */
    }
  }

  private cacheOffline(locale: SupportedLocale, preference: LocalePreference): void {
    try {
      localStorage.setItem(LOCALE_PREFERENCE_STORAGE_KEY, preference);
      localStorage.setItem(LOCALE_EFFECTIVE_STORAGE_KEY, locale);
    } catch {
      /* private mode / storage full — in-memory signals still work */
    }
  }

  private async syncNative(locale: SupportedLocale, preference: LocalePreference): Promise<void> {
    if (!IN_TAURI) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('locale_set', { locale, preference });
    } catch {
      // Native shell unavailable (dev browser / tests) — nothing else to do.
    }
  }

  private async installNativeListener(): Promise<void> {
    if (!IN_TAURI || this.unlistenNative) return;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      this.unlistenNative = await listen<
        | string
        | {
            locale?: string;
            preference?: string;
          }
      >('deepwork:locale', (event) => {
        const payload = event.payload;
        if (typeof payload === 'string') {
          // Bare locale broadcasts only affect system-controlled installs.
          if (
            isSupportedLocale(payload) &&
            payload !== this.locale() &&
            this.preference() === 'system'
          ) {
            this.detectedLocale.set(payload);
            void this.applyLocale('system', { persist: false, emitNative: false });
          }
          return;
        }
        if (!payload || typeof payload !== 'object') return;
        const locale = typeof payload.locale === 'string' ? payload.locale : '';
        const effective = isSupportedLocale(locale) ? locale : this.locale();
        const explicitPreference =
          payload.preference === 'system'
            ? 'system'
            : isSupportedLocale(payload.preference)
              ? payload.preference
              : null;
        if (!explicitPreference) {
          if (
            isSupportedLocale(locale) &&
            locale !== this.locale() &&
            this.preference() === 'system'
          ) {
            this.detectedLocale.set(locale);
            void this.applyLocale('system', { persist: false, emitNative: false });
          }
          return;
        }
        if (explicitPreference === this.preference() && effective === this.locale()) return;
        // A locale event originating from the native side: keep the stored
        // preference and the Angular signal in step without echoing it back.
        void this.applyLocale(explicitPreference, { persist: true, emitNative: false });
      });
    } catch {
      // Event API unavailable — the shell simply stays on its initial locale.
    }
  }

  private dispatchChange(locale: SupportedLocale, preference: LocalePreference): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
      window.dispatchEvent(
        new CustomEvent<LocaleChangeDetail>('deepwork:locale-changed', {
          detail: { locale, preference, systemLocale: this.systemLocale() },
        }),
      );
    } catch {
      /* CustomEvent unavailable in a minimal test harness */
    }
  }

  /**
   * Translate a catalogue key in the active locale. Reads the `locale` signal,
   * so any template calling `t()` updates reactively when the language
   * changes. Missing keys fall back through `en-US` and then the supplied
   * literal fallback / key itself.
   */
  t(key: string, paramsOrFallback?: IcuParams | string | null, fallback?: string): string {
    const locale = this.locale();
    let params: IcuParams = {};
    let literal = fallback;
    if (typeof paramsOrFallback === 'string') {
      literal = paramsOrFallback;
    } else if (paramsOrFallback) {
      params = paramsOrFallback;
    }
    return translate(locale, key, params, { fallback: literal });
  }

  /** Format an ICU message with parameters in the active locale. */
  formatMessage(template: string, params: IcuParams = {}): string {
    return formatIcuMessage(template, params, this.locale());
  }

  /** Localise arbitrary AI/user text through the offline phrase bank. */
  localizeText(text: string): string {
    return translateText(text, this.locale());
  }

  /** Prompt instruction block for the local LLM/AI stage in the active locale. */
  promptInstruction(context = 'macro-ai'): string {
    return buildLocalizedPromptInstruction(this.locale(), context);
  }

  /** Human-readable label for a locale option (`Deutsch (Deutschland)`). */
  localeLabel(code: SupportedLocale): string {
    return this.t(`language.packs.${code}`, LOCALE_DEFINITIONS[code]?.englishName ?? code);
  }

  /** Label for the system-default option including the detected OS locale. */
  systemOptionLabel(): string {
    return this.t('language.systemOption', { locale: this.localeLabel(this.detectedLocale()) });
  }

  /** Locale-aware formatting helpers bound to the active locale. */
  formatDate(value: Date | string | number, options?: LocaleDateFormatOptions): string {
    return formatLocaleDate(value, this.locale(), options);
  }

  formatTime(value: Date | string | number, options?: LocaleTimeFormatOptions): string {
    return formatLocaleTime(value, this.locale(), options);
  }

  formatDateTime(value: Date | string | number, options?: LocaleTimeFormatOptions): string {
    return formatLocaleDateTime(value, this.locale(), options);
  }

  formatClockMinutes(minutes: number, options?: LocaleTimeFormatOptions): string {
    return formatLocaleClockMinutes(minutes, this.locale(), options);
  }

  formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    return formatLocaleNumber(value, this.locale(), options);
  }

  formatDecimal(value: number, fractionDigits = 1): string {
    return formatLocaleDecimal(value, this.locale(), fractionDigits);
  }

  formatPercent(
    value: number,
    options?: Intl.NumberFormatOptions & { alreadyPercent?: boolean },
  ): string {
    return formatLocalePercent(value, this.locale(), options);
  }

  formatCalendarWeek(value: Date | string | number): string {
    return formatCalendarWeek(value, this.locale());
  }

  formatList(items: readonly string[]): string {
    return formatLocaleList(items, this.locale());
  }

  /** Normalise an arbitrary tag for diagnostics/tests. */
  normalizeTag(tag: string | null | undefined): string {
    return normalizeLocaleTag(tag);
  }

  ngOnDestroy(): void {
    this.unlistenNative?.();
    this.unlistenNative = null;
  }
}
