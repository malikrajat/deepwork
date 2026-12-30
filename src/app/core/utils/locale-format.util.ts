import {
  DEFAULT_LOCALE,
  LOCALE_DEFINITIONS,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  type LocaleDefinition,
  type SupportedLocale,
} from '../models/i18n.model';

/**
 * Locale-aware formatting helpers backed entirely by the browser/WebView's
 * built-in `Intl` APIs.
 *
 * Nothing here fetches a locale file or contacts a service: the platform's
 * ECMA-402 data ships with the runtime, which keeps formatting deterministic
 * and available offline. Tests pin the conventional outputs per locale:
 * `en-US` → MM/DD/YYYY, `de-DE` → DD.MM.YYYY, `fr-FR` → DD/MM/YYYY.
 */

const SUPPORTED_LANGUAGE_PREFIXES: Readonly<Record<string, SupportedLocale>> = {
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
};

/** Normalise a raw BCP 47 / POSIX locale tag (`de_AT.UTF-8` → `de-at`). */
export function normalizeLocaleTag(tag: string | null | undefined): string {
  if (typeof tag !== 'string') return '';
  return tag
    .trim()
    .replace(/\.(UTF-8|utf8|utf-8)$/i, '')
    .replace(/_/g, '-')
    .toLowerCase();
}

/** True when a tag's language is one of the three bundled packs. */
export function isBundledLocaleTag(tag: string | null | undefined): boolean {
  const normalized = normalizeLocaleTag(tag);
  if (!normalized) return false;
  const language = normalized.split('-')[0];
  return Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGE_PREFIXES, language);
}

/**
 * Map an arbitrary OS locale tag to the closest pre-bundled locale pack.
 *
 * Exact bundled tags win; other regions of a supported language (`de-AT`,
 * `fr-CA`, `en-GB`) map to that language's bundled pack; every unsupported
 * language falls back gracefully to `en-US`.
 */
export function mapOsLocaleToSupported(tag: string | null | undefined): SupportedLocale {
  const normalized = normalizeLocaleTag(tag);
  if (!normalized) return DEFAULT_LOCALE;
  if (isSupportedLocale(normalized)) return normalized;
  for (const locale of SUPPORTED_LOCALES) {
    if (normalizeLocaleTag(locale) === normalized) return locale;
  }
  const language = normalized.split('-')[0];
  return SUPPORTED_LANGUAGE_PREFIXES[language] ?? DEFAULT_LOCALE;
}

/** Map any tag to a supported locale (alias used for persisted preferences). */
export function normalizeLocale(tag: string | null | undefined): SupportedLocale {
  return mapOsLocaleToSupported(tag);
}

export interface OsLocaleDetection {
  /** First raw candidate reported by the OS/webview, or `en-US`. */
  systemLocale: string;
  /** Closest supported pack (en-US fallback). */
  supportedLocale: SupportedLocale;
  /** False when the host locale is not one of the bundled languages. */
  supported: boolean;
}

function runtimeLocaleCandidates(): string[] {
  const candidates: string[] = [];
  try {
    const navigatorRef = typeof navigator !== 'undefined' ? navigator : undefined;
    // `navigator.language` is the user's primary OS/browser locale; the ordered
    // preference list follows it, then Intl's resolved locale as a safety net.
    if (navigatorRef && typeof navigatorRef.language === 'string' && navigatorRef.language.trim()) {
      candidates.push(navigatorRef.language);
    }
    const languages = (navigatorRef as (Navigator & { languages?: readonly string[] }) | undefined)
      ?.languages;
    if (Array.isArray(languages)) {
      for (const language of languages) {
        if (typeof language === 'string' && language.trim()) candidates.push(language);
      }
    }
  } catch {
    /* restricted webviews can throw on navigator access */
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().locale;
    if (typeof resolved === 'string' && resolved.trim()) candidates.push(resolved);
  } catch {
    /* Intl unavailable — caller falls back to en-US */
  }
  return candidates;
}

/**
 * Detect the host operating system's locale from explicit candidates, or from
 * `navigator.language`, `navigator.languages` and `Intl` when none are given.
 * The primary OS locale is mapped to the closest bundled pack; an unsupported
 * primary locale falls back gracefully to `en-US`.
 */
export function detectOsLocale(candidates?: readonly string[]): OsLocaleDetection {
  const list = (candidates && candidates.length > 0 ? candidates : runtimeLocaleCandidates())
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map((entry) => entry.trim());

  if (list.length === 0) {
    return { systemLocale: 'en-US', supportedLocale: DEFAULT_LOCALE, supported: true };
  }

  const primary = list[0];
  const supported = isBundledLocaleTag(primary);
  return {
    systemLocale: primary,
    supportedLocale: supported ? mapOsLocaleToSupported(primary) : DEFAULT_LOCALE,
    supported,
  };
}

/** Locale definition for any tag (normalised/fallback safe). */
export function localeDefinition(locale: string | null | undefined): LocaleDefinition {
  return LOCALE_DEFINITIONS[mapOsLocaleToSupported(locale)];
}

function toDate(value: Date | string | number): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const dayKey = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dayKey) {
      const date = new Date(Number(dayKey[1]), Number(dayKey[2]) - 1, Number(dayKey[3]));
      return Number.isNaN(date.getTime()) ? null : date;
    }
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/** Replace the unicode spaces `Intl` emits with a plain space where needed. */
function plainSpaces(text: string): string {
  return text.replace(/[\u00a0\u202f\u2009]/g, ' ');
}

export interface LocaleDateFormatOptions {
  year?: 'numeric' | '2-digit';
  month?: 'numeric' | '2-digit' | 'long' | 'short';
  day?: 'numeric' | '2-digit';
  weekday?: 'long' | 'short' | 'narrow';
}

/**
 * Format a date according to the active locale's conventions.
 * Defaults produce `MM/DD/YYYY`, `DD.MM.YYYY` and `DD/MM/YYYY`.
 */
export function formatLocaleDate(
  value: Date | string | number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: LocaleDateFormatOptions = {},
): string {
  const date = toDate(value);
  if (!date) return '—';
  const def = localeDefinition(locale);
  const formatter = new Intl.DateTimeFormat(def.intlLocale, {
    year: options.year ?? 'numeric',
    month: options.month ?? '2-digit',
    day: options.day ?? '2-digit',
    ...(options.weekday ? { weekday: options.weekday } : {}),
  });
  return plainSpaces(formatter.format(date));
}

export interface LocaleTimeFormatOptions {
  hour12?: boolean;
  seconds?: boolean;
}

/** Format a clock time using 12h (en-US) or 24h (de-DE, fr-FR) conventions. */
export function formatLocaleTime(
  value: Date | string | number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: LocaleTimeFormatOptions = {},
): string {
  const date = toDate(value);
  if (!date) return '—';
  const def = localeDefinition(locale);
  const hour12 = options.hour12 ?? def.hour12;
  const formatter = new Intl.DateTimeFormat(def.intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    ...(options.seconds ? { second: '2-digit' } : {}),
    hour12,
    hourCycle: hour12 ? 'h12' : 'h23',
  });
  return plainSpaces(formatter.format(date));
}

/** Format minutes since midnight as a locale-aware clock time. */
export function formatLocaleClockMinutes(
  minutes: number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: LocaleTimeFormatOptions = {},
): string {
  if (!Number.isFinite(minutes)) return '—';
  const rounded = Math.round(minutes);
  const dayMinutes = ((rounded % 1440) + 1440) % 1440;
  const date = new Date(Date.UTC(2000, 0, 1, Math.floor(dayMinutes / 60), dayMinutes % 60, 0, 0));
  const def = localeDefinition(locale);
  const hour12 = options.hour12 ?? def.hour12;
  const formatter = new Intl.DateTimeFormat(def.intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12,
    hourCycle: hour12 ? 'h12' : 'h23',
    timeZone: 'UTC',
  });
  return plainSpaces(formatter.format(date));
}

/** Combined locale-aware date and time. */
export function formatLocaleDateTime(
  value: Date | string | number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: LocaleTimeFormatOptions = {},
): string {
  return `${formatLocaleDate(value, locale)} ${formatLocaleTime(value, locale, options)}`;
}

/** Format a number with locale decimal and grouping separators. */
export function formatLocaleNumber(
  value: number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: Intl.NumberFormatOptions = {},
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const def = localeDefinition(locale);
  const formatter = new Intl.NumberFormat(def.intlLocale, options);
  return plainSpaces(formatter.format(value));
}

/** Format a decimal with a fixed number of fractional digits. */
export function formatLocaleDecimal(
  value: number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  fractionDigits = 1,
): string {
  const digits = Math.max(0, Math.min(20, Math.round(fractionDigits)));
  return formatLocaleNumber(value, locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Format a ratio (`0.42`) as a locale-aware percentage (`42%`).
 * Values already greater than 1 are treated as percentage points only when
 * `alreadyPercent` is true; by default the input is a 0..1 ratio.
 */
export function formatLocalePercent(
  value: number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: Intl.NumberFormatOptions & { alreadyPercent?: boolean } = {},
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const def = localeDefinition(locale);
  const { alreadyPercent, ...numberOptions } = options;
  const ratio = alreadyPercent ? value / 100 : value;
  const formatter = new Intl.NumberFormat(def.intlLocale, {
    style: 'percent',
    maximumFractionDigits: 0,
    ...numberOptions,
  });
  return plainSpaces(formatter.format(ratio));
}

/** ISO-8601 week number and week-year for a local calendar date. */
export function isoWeekInfo(date: Date): { week: number; year: number } {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // ISO week: Thursday determines the week-year.
  const day = target.getDay() || 7;
  target.setDate(target.getDate() + 4 - day);
  const yearStart = new Date(target.getFullYear(), 0, 1);
  const diffDays = Math.floor((target.getTime() - yearStart.getTime()) / 86_400_000);
  return { week: Math.floor(diffDays / 7) + 1, year: target.getFullYear() };
}

/** Localized calendar-week label, e.g. `Week 51`, `KW 51`, `Semaine 51`. */
export function formatCalendarWeek(
  value: Date | string | number,
  locale: SupportedLocale = DEFAULT_LOCALE,
): string {
  const date = toDate(value);
  if (!date) return '—';
  const { week } = isoWeekInfo(date);
  const def = localeDefinition(locale);
  return `${def.weekLabel} ${week}`;
}

/** First day of the working week for a locale (0 Sunday, 1 Monday). */
export function getLocaleWeekStart(locale: SupportedLocale = DEFAULT_LOCALE): 0 | 1 {
  return localeDefinition(locale).weekStart;
}

/** Join items with a locale-aware conjunction (`A, B and C` / `A, B und C`). */
export function formatLocaleList(
  items: readonly string[],
  locale: SupportedLocale = DEFAULT_LOCALE,
): string {
  const values = items.filter((item) => typeof item === 'string' && item.length > 0);
  if (values.length === 0) return '';
  const def = localeDefinition(locale);
  try {
    const ListFormatCtor = (Intl as typeof Intl & { ListFormat?: typeof Intl.ListFormat })
      .ListFormat;
    if (ListFormatCtor) {
      return new ListFormatCtor(def.intlLocale, { style: 'long', type: 'conjunction' }).format(
        values,
      );
    }
  } catch {
    /* fall through to deterministic join */
  }
  return values.length === 1
    ? values[0]
    : `${values.slice(0, -1).join(', ')}${values.length > 2 ? ',' : ''} ${
        def.language === 'de' ? 'und' : def.language === 'fr' ? 'et' : 'and'
      } ${values[values.length - 1]}`;
}
