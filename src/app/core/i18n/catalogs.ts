import enUS from './locales/en-US.json';
import deDE from './locales/de-DE.json';
import frFR from './locales/fr-FR.json';
import {
  FALLBACK_LOCALE,
  LOCALE_FALLBACK_CHAIN,
  SUPPORTED_LOCALES,
  type FlatTranslationCatalog,
  type SupportedLocale,
  type TranslationCatalog,
} from '../models/i18n.model';
import { formatIcuMessage, type IcuParams } from '../utils/icu.util';

/**
 * Pre-bundled locale catalogues.
 *
 * The base JSON files are imported at build time and embedded in the initial
 * bundle. Page-level copy lives in lazy-bundled packs under `i18n/packs/`,
 * registered by the page that imports them, so the initial bundle only carries
 * the shared shell vocabulary. There is deliberately no `fetch`, XHR, dynamic
 * import of a remote catalogue or fallback HTTP path in this module: switching
 * languages is a synchronous in-memory lookup over assets that already shipped
 * with the app.
 */
export const LOCALE_CATALOGS: Readonly<Record<SupportedLocale, TranslationCatalog>> = {
  'en-US': enUS as TranslationCatalog,
  'de-DE': deDE as TranslationCatalog,
  'fr-FR': frFR as TranslationCatalog,
};

const localePacks = new Map<SupportedLocale, TranslationCatalog[]>();

const flatCache = new Map<SupportedLocale, FlatTranslationCatalog>();

/**
 * Register one lazy-loaded page/feature pack for all three locales.
 *
 * Components call this from their module (a side-effect import of
 * `i18n/packs/<page>`), so the pack lands in that route's lazy chunk rather
 * than the initial bundle. Registering the same keys again is idempotent.
 */
export function registerLocalePack(
  pack: Readonly<Partial<Record<SupportedLocale, TranslationCatalog>>>,
): void {
  let changed = false;
  for (const locale of SUPPORTED_LOCALES) {
    const catalog = pack[locale];
    if (!catalog) continue;
    const existing = localePacks.get(locale);
    if (existing) existing.push(catalog);
    else localePacks.set(locale, [catalog]);
    changed = true;
  }
  if (changed) flatCache.clear();
}

/** Flatten a nested catalogue into dotted keys (`nav.items.today`). */
export function flattenCatalog(
  catalog: TranslationCatalog,
  prefix = '',
  output: Record<string, string> = {},
): Record<string, string> {
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      output[path] = value;
    } else if (value && typeof value === 'object') {
      flattenCatalog(value, path, output);
    }
  }
  return output;
}

/** Flattened lookup table for one locale (cached, base plus registered packs). */
export function getFlatCatalog(locale: SupportedLocale): FlatTranslationCatalog {
  const cached = flatCache.get(locale);
  if (cached) return cached;
  const flat = flattenCatalog(LOCALE_CATALOGS[locale]);
  for (const pack of localePacks.get(locale) ?? []) {
    flattenCatalog(pack, '', flat);
  }
  flatCache.set(locale, flat);
  return flat;
}

/** All keys available in the baseline English catalogue. */
export function getBaselineKeys(): string[] {
  return Object.keys(getFlatCatalog(FALLBACK_LOCALE)).toSorted();
}

/** True when the locale's own catalogue defines the key. */
export function hasTranslationKey(locale: SupportedLocale, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(getFlatCatalog(locale), key);
}

/**
 * Resolve one key through the locale's fallback chain (`de-DE → en-US`) and
 * return the raw ICU template, or `undefined` when nothing defines it.
 */
export function lookupMessage(
  locale: SupportedLocale,
  key: string,
): { message: string; locale: SupportedLocale } | undefined {
  for (const candidate of LOCALE_FALLBACK_CHAIN[locale] ?? [locale, FALLBACK_LOCALE]) {
    const flat = getFlatCatalog(candidate);
    if (Object.prototype.hasOwnProperty.call(flat, key)) {
      return { message: flat[key], locale: candidate };
    }
  }
  return undefined;
}

export interface TranslateOptions {
  /** Literal fallback when no catalogue defines the key. */
  fallback?: string;
}

/**
 * Translate a key with ICU parameter interpolation and automatic en-US
 * fallback. Missing keys return the supplied fallback, or the key itself, and
 * never throw.
 */
export function translate(
  locale: SupportedLocale,
  key: string,
  params: IcuParams = {},
  options: TranslateOptions = {},
): string {
  if (typeof key !== 'string' || !key) return options.fallback ?? '';
  const found = lookupMessage(locale, key);
  if (!found) return options.fallback ?? key;
  return formatIcuMessage(found.message, params, found.locale);
}
