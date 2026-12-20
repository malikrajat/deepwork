import { DEFAULT_LOCALE, isSupportedLocale, type SupportedLocale } from '../models/i18n.model';
import { translate, type TranslateOptions } from './catalogs';
import type { IcuParams } from '../utils/icu.util';

/**
 * Process-wide active locale for pure helpers and background services.
 *
 * Angular components subscribe to `I18nService.locale()` for reactive renders;
 * deterministic utilities (goal extraction, daily breakdown, progress coach,
 * rescheduling and notification copy) read this value through
 * `getActiveLocale()` so their generated structured outputs follow the active
 * session language without threading a parameter through every call site.
 * The default is `en-US`, which keeps every existing test and stored payload
 * deterministic until a locale is explicitly chosen.
 */
let activeLocale: SupportedLocale = DEFAULT_LOCALE;

export function getActiveLocale(): SupportedLocale {
  return activeLocale;
}

export function setActiveLocale(
  locale: SupportedLocale | string | null | undefined,
): SupportedLocale {
  activeLocale = isSupportedLocale(locale) ? locale : DEFAULT_LOCALE;
  return activeLocale;
}

/** Translate a catalogue key in the currently active locale. */
export function tActive(
  key: string,
  paramsOrFallback: IcuParams | string | null = {},
  options: TranslateOptions = {},
): string {
  if (typeof paramsOrFallback === 'string') {
    return translate(activeLocale, key, {}, { ...options, fallback: paramsOrFallback });
  }
  return translate(activeLocale, key, paramsOrFallback ?? {}, options);
}
