/**
 * DeepWork localisation model.
 *
 * The application ships three first-class, fully offline locale packs:
 * English (`en-US`, the canonical fallback), German (`de-DE`) and French
 * (`fr-FR`). Every user-facing string, AI output template and native shell
 * label is looked up from these bundled dictionaries — there is no online
 * translation service, no remote catalogue and no network fallback.
 */

export const SUPPORTED_LOCALES = ['en-US', 'de-DE', 'fr-FR'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** Persisted user preference: an explicit locale, or follow the OS at launch. */
export type LocalePreference = 'system' | SupportedLocale;

/** The canonical baseline schema, fallback locale and default system state. */
export const DEFAULT_LOCALE: SupportedLocale = 'en-US';

/**
 * Fresh installs follow the operating system's locale (mapped to the closest
 * bundled pack, falling back to `en-US`). A manual choice is stored explicitly
 * and restored on later launches.
 */
export const DEFAULT_LOCALE_PREFERENCE: LocalePreference = 'system';

export const FALLBACK_LOCALE: SupportedLocale = DEFAULT_LOCALE;

export interface LocaleDefinition {
  code: SupportedLocale;
  /** ISO 639-1 language code. */
  language: 'en' | 'de' | 'fr';
  /** ISO 3166-1 region code. */
  region: 'US' | 'DE' | 'FR';
  /** Name written in the language itself. */
  nativeName: string;
  englishName: string;
  direction: 'ltr' | 'rtl';
  /** Conventional short date pattern for UI hints and tests. */
  datePattern: string;
  /** Whether the locale conventionally uses a 12-hour clock. */
  hour12: boolean;
  decimalSeparator: ',' | '.';
  thousandsSeparator: ',' | '.' | ' ';
  /** First day of the working week: 0 = Sunday, 1 = Monday. */
  weekStart: 0 | 1;
  /** Label used for a calendar week number. */
  weekLabel: string;
  /** Default ICU/BCP 47 tag used for Intl formatting. */
  intlLocale: string;
}

export const LOCALE_DEFINITIONS: Readonly<Record<SupportedLocale, LocaleDefinition>> = {
  'en-US': {
    code: 'en-US',
    language: 'en',
    region: 'US',
    nativeName: 'English',
    englishName: 'English (United States)',
    direction: 'ltr',
    datePattern: 'MM/DD/YYYY',
    hour12: true,
    decimalSeparator: '.',
    thousandsSeparator: ',',
    weekStart: 0,
    weekLabel: 'Week',
    intlLocale: 'en-US',
  },
  'de-DE': {
    code: 'de-DE',
    language: 'de',
    region: 'DE',
    nativeName: 'Deutsch',
    englishName: 'German (Germany)',
    direction: 'ltr',
    datePattern: 'DD.MM.YYYY',
    hour12: false,
    decimalSeparator: ',',
    thousandsSeparator: '.',
    weekStart: 1,
    weekLabel: 'KW',
    intlLocale: 'de-DE',
  },
  'fr-FR': {
    code: 'fr-FR',
    language: 'fr',
    region: 'FR',
    nativeName: 'Français',
    englishName: 'French (France)',
    direction: 'ltr',
    datePattern: 'DD/MM/YYYY',
    hour12: false,
    decimalSeparator: ',',
    thousandsSeparator: ' ',
    weekStart: 1,
    weekLabel: 'Semaine',
    intlLocale: 'fr-FR',
  },
};

/** Ordered options presented in the language dropdown. */
export const LOCALE_OPTIONS: ReadonlyArray<{
  code: SupportedLocale;
  nativeName: string;
  englishName: string;
}> = SUPPORTED_LOCALES.map((code) => ({
  code,
  nativeName: LOCALE_DEFINITIONS[code].nativeName,
  englishName: LOCALE_DEFINITIONS[code].englishName,
}));

/** A nested translation catalogue. Leaves are ICU message strings. */
export interface TranslationCatalog {
  [key: string]: string | TranslationCatalog;
}

/** A flattened catalogue: dotted key -> ICU message. */
export type FlatTranslationCatalog = Readonly<Record<string, string>>;

/** Locale fallback chain. `en-US` is always the final entry. */
export const LOCALE_FALLBACK_CHAIN: Readonly<Record<SupportedLocale, readonly SupportedLocale[]>> =
  {
    'en-US': ['en-US'],
    'de-DE': ['de-DE', 'en-US'],
    'fr-FR': ['fr-FR', 'en-US'],
  };

/** A DeepWork domain term with its standardised translation per locale. */
export interface GlossaryTerm {
  /** Language-agnostic concept id (schema keys stay in English). */
  id: string;
  labels: Readonly<Record<SupportedLocale, string>>;
  /** When true the term is preserved verbatim in every locale. */
  keepLiteral?: boolean;
  note?: string;
}

/** One offline AI phrase/translation unit. */
export interface AiPhraseEntry {
  id: string;
  en: string;
  de: string;
  fr: string;
}

/** Envelope stored locally for a localised AI payload. */
export interface LocalizedPayloadEnvelope<T = unknown> {
  id: string;
  locale: SupportedLocale;
  kind:
    | 'goal'
    | 'goal-extraction'
    | 'goal-plan'
    | 'daily-breakdown'
    | 'progress'
    | 'reschedule'
    | 'tips'
    | 'task';
  sourceId: string | null;
  payload: T;
  createdAt: string;
  updatedAt: string;
}

/** Input/output of the offline mixed-language normalisation pipeline. */
export interface NormalizedLocalizedInput {
  /** Verbatim input, always preserved. */
  original: string;
  /** Trimmed/normalised text in the requested target locale. */
  normalized: string;
  /** Detected source locale, mapped to the bundled set. */
  sourceLocale: SupportedLocale;
  targetLocale: SupportedLocale;
  /** True when offline translation changed the text. */
  translated: boolean;
  /** Dictionary coverage confidence, 0..1. */
  confidence: number;
  /** Technical identifiers/dates that were preserved untouched. */
  preservedTerms: string[];
  /** True when tokens from more than one supported language were detected. */
  mixed: boolean;
}

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Normalise any persisted preference, falling back to the safe default. */
export function normalizeLocalePreference(value: unknown): LocalePreference {
  if (value === 'system') return 'system';
  if (isSupportedLocale(value)) return value;
  return DEFAULT_LOCALE_PREFERENCE;
}
