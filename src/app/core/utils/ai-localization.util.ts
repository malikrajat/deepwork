import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALE_DEFINITIONS,
  type AiPhraseEntry,
  type NormalizedLocalizedInput,
  type SupportedLocale,
} from '../models/i18n.model';
import {
  AI_GLOSSARY,
  AI_PHRASES,
  AI_TIP_TRANSLATIONS,
  type LocalizedTipData,
} from '../i18n/ai-glossary.data';
import type { Goal, GoalMilestone } from '../models/goal.model';
import type {
  BreakdownPlanResult,
  GoalPlan,
  GoalPlanItem,
  GoalPlanRow,
  PlanChipInfo,
  PlanIssue,
  PlanValidation,
} from '../models/goal-plan.model';
import type {
  DailyBreakdownResult,
  DailyFocusSession,
  DailyIssue,
  DailyPriorityQuadrant,
  DailySprint,
  DailyStatusChip,
} from '../models/daily-breakdown.model';
import type {
  AppliedReschedule,
  Bottleneck,
  CheckInMessage,
  GoalProgressAnalytics,
  PieSlice,
  BarPoint,
  ProductivityTip,
  ProgressDashboard,
  ProgressEntityAnalytics,
  ProgressStatusChip,
  ProgressTrigger,
  RankedTip,
  RescheduleChange,
  RescheduleProposal,
  TaskDeadlineShift,
  TailoredSuggestion,
  FeedbackRefinement,
  VelocityProjection,
} from '../models/progress.model';
import type { Task } from '../models/task.model';
import { formatLocaleDecimal, formatLocaleNumber } from './locale-format.util';
import { translateLocally } from './voice-translation.util';

/**
 * Offline multi-language pipeline for DeepWork's macro-AI outputs.
 *
 * Everything here is deterministic and runs in-process over pre-bundled
 * dictionaries and glossaries. No function builds a URL, calls `fetch`, or
 * contacts a translation service. The pipeline:
 *
 *   1. detects the active locale / mixed-language input,
 *   2. translates known DeepWork workflow phrases and dynamic notice patterns
 *      using the embedded en-US / de-DE / fr-FR phrase bank + glossary,
 *   3. preserves schema keys, relational IDs, ISO-8601 timestamps, dates and
 *      unknown user phrasing verbatim,
 *   4. falls back to the canonical English text whenever a phrase has no safe
 *      translation — never altering JSON/structured shape.
 */

type LocaleText = Record<SupportedLocale, string>;

interface PhraseBucket {
  id: string;
  translations: LocaleText;
}

const LOCALE_KEYS: readonly SupportedLocale[] = ['en-US', 'de-DE', 'fr-FR'];

/** Normalise text for matching without changing its display casing. */
function normalizeSurface(text: string): string {
  return (text ?? '')
    .normalize('NFC')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—·]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lower-cased dictionary key for a phrase. */
export function normalizeAiPhraseKey(text: string): string {
  return normalizeSurface(text).toLowerCase();
}

const ENGLISH_MONTH_TOKENS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const localizedMonthCache = new Map<SupportedLocale, string[]>();

function localizedShortMonths(locale: SupportedLocale): string[] {
  const cached = localizedMonthCache.get(locale);
  if (cached) return cached;
  const formatted = ENGLISH_MONTH_TOKENS.map((_, month) =>
    new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, month, 1)),
  );
  localizedMonthCache.set(locale, formatted);
  return formatted;
}

/** Replace English `17 Dec` month tokens in generated notices with locale names. */
function localizeMonthAbbreviations(text: string, locale: SupportedLocale): string {
  if (locale === 'en-US' || !text) return text;
  const months = localizedShortMonths(locale);
  return text.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (token) => {
    const index = ENGLISH_MONTH_TOKENS.indexOf(token as (typeof ENGLISH_MONTH_TOKENS)[number]);
    return index >= 0 ? months[index] : token;
  });
}

function toLocaleText(entry: AiPhraseEntry): LocaleText {
  return { 'en-US': entry.en, 'de-DE': entry.de, 'fr-FR': entry.fr };
}

const phraseBuckets: PhraseBucket[] = [
  ...AI_PHRASES.map((entry) => ({ id: entry.id, translations: toLocaleText(entry) })),
  ...AI_GLOSSARY.map((term) => ({ id: `glossary.${term.id}`, translations: { ...term.labels } })),
];

/** Normalised phrase (in every bundled language) → canonical translations. */
const exactIndex = new Map<string, PhraseBucket>();
for (const bucket of phraseBuckets) {
  for (const locale of LOCALE_KEYS) {
    const value = bucket.translations[locale];
    if (!value) continue;
    const key = normalizeAiPhraseKey(value);
    if (key && !exactIndex.has(key)) exactIndex.set(key, bucket);
  }
}

interface CompiledTemplate {
  bucket: PhraseBucket;
  sourceLocale: SupportedLocale;
  regex: RegExp;
  placeholders: string[];
  weight: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileTemplate(
  template: string,
  bucket: PhraseBucket,
  sourceLocale: SupportedLocale,
): CompiledTemplate | null {
  const placeholders: string[] = [];
  const parts = normalizeSurface(template).split(/(\{\w+\})/g);
  if (parts.length <= 1) return null;
  let source = '';
  for (const part of parts) {
    if (!part) continue;
    const placeholder = /^\{(\w+)\}$/.exec(part);
    if (placeholder) {
      placeholders.push(placeholder[1]);
      source += '(.+?)';
    } else {
      source += escapeRegExp(part);
    }
  }
  if (placeholders.length === 0) return null;
  try {
    const regex = new RegExp(`^${source}$`, 'iu');
    const weight = source.replace(/\(\.\+\?\)/g, '').length;
    return { bucket, sourceLocale, regex, placeholders, weight };
  } catch {
    return null;
  }
}

const compiledTemplates: CompiledTemplate[] = [];
for (const bucket of phraseBuckets) {
  for (const locale of LOCALE_KEYS) {
    const value = bucket.translations[locale];
    if (!value || !value.includes('{')) continue;
    const compiled = compileTemplate(value, bucket, locale);
    if (compiled) compiledTemplates.push(compiled);
  }
}
compiledTemplates.sort((a, b) => b.weight - a.weight);

function applyTemplate(template: string, params: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? params[name] : match,
  );
}

// Longest-first phrase replacement index (static, non-template phrases only).
const replacementEntries = [...exactIndex.entries()]
  .filter(([key]) => key.length >= 3 && !key.includes('{') && !key.includes('}'))
  .toSorted((a, b) => b[0].length - a[0].length);

function phraseNeedsBoundary(phrase: string, edge: 'start' | 'end'): boolean {
  const char = edge === 'start' ? phrase[0] : phrase[phrase.length - 1];
  return Boolean(char && /[\p{L}\p{N}]/u.test(char));
}

let replacementRegex: RegExp | null = null;
function getReplacementRegex(): RegExp {
  if (replacementRegex) return replacementRegex;
  const sources = replacementEntries.map(([phrase]) => {
    const escaped = escapeRegExp(phrase);
    const prefix = phraseNeedsBoundary(phrase, 'start') ? '(?<![\\p{L}\\p{N}])' : '';
    const suffix = phraseNeedsBoundary(phrase, 'end') ? '(?![\\p{L}\\p{N}])' : '';
    return `${prefix}${escaped}${suffix}`;
  });
  replacementRegex = new RegExp(sources.join('|'), 'giu');
  return replacementRegex;
}

function matchCase(source: string, translated: string): string {
  if (!translated) return translated;
  const letters = source.replace(/[^\p{L}]/gu, '');
  const isAllCaps =
    letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  if (isAllCaps && translated === translated.toLowerCase()) return translated.toUpperCase();
  if (/^\p{Lu}/u.test(source) && /^\p{Ll}/u.test(translated)) {
    return translated.charAt(0).toUpperCase() + translated.slice(1);
  }
  return translated;
}

const PRESERVED_PATTERNS: readonly RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g,
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\bhttps?:\/\/[^\s)]+/gi,
  /\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,
  /\b(?:daily|goal|ms|extracted|reschedule|session|task|disruption|feedback|applied|plan|deepwork):[^\s,;)]+/gi,
  /#[\p{L}\p{N}_-]+/gu,
];

/** Extract technical identifiers, dates, URLs and tags that must stay verbatim. */
export function extractPreservedTerms(text: string): string[] {
  const found = new Set<string>();
  for (const pattern of PRESERVED_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match[0]) found.add(match[0]);
    }
  }
  return [...found];
}

function maskPreserved(text: string): {
  masked: string;
  terms: string[];
  restore: (value: string) => string;
} {
  const terms: string[] = [];
  let masked = normalizeSurface(text);
  for (const pattern of PRESERVED_PATTERNS) {
    pattern.lastIndex = 0;
    masked = masked.replace(pattern, (match) => {
      const index = terms.length;
      terms.push(match);
      return `\uE000${index}\uE001`;
    });
  }
  return {
    masked,
    terms,
    restore: (value: string) =>
      value.replace(/\uE000(\d+)\uE001/g, (match, index: string) => terms[Number(index)] ?? match),
  };
}

const DYNAMIC_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  render: (match: RegExpExecArray, locale: SupportedLocale) => string | null;
}> = [
  // Daily breakdown step labels.
  {
    pattern: /^"?([\s\S]+?)"? - step (\d+)\/(\d+)$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      if (locale === 'de-DE') return `"${title}" - Schritt ${m[2]}/${m[3]}`;
      if (locale === 'fr-FR') return `« ${title} » - étape ${m[2]}/${m[3]}`;
      return `"${title}" - step ${m[2]}/${m[3]}`;
    },
  },
  // Goal extraction breakdown notes.
  {
    pattern:
      /^(\d+) milestones across (\d+) days? - each sized to fit a protected DeepWork block\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE')
        return `${m[1]} Meilensteine über ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tage'} - jeder passend für einen geschützten DeepWork-Fokusblock.`;
      if (locale === 'fr-FR')
        return `${m[1]} jalons sur ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'} - chacun dimensionné pour un bloc de concentration DeepWork protégé.`;
      return null;
    },
  },
  {
    pattern:
      /^(\d+) weekly checkpoints so the goal keeps moving without daily deadline pressure\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE')
        return `${m[1]} wöchentliche Prüfpunkte, damit das Ziel ohne täglichen Termindruck vorankommt.`;
      if (locale === 'fr-FR')
        return `${m[1]} points de contrôle hebdomadaires pour que l’objectif avance sans pression quotidienne.`;
      return null;
    },
  },
  {
    pattern: /^(\d+) milestones anchored to the End Date, with a checkpoint at each one\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE')
        return `${m[1]} Meilensteine am Enddatum verankert, jeweils mit einem Prüfpunkt.`;
      if (locale === 'fr-FR')
        return `${m[1]} jalons ancrés à la date de fin, avec un point de contrôle pour chacun.`;
      return null;
    },
  },
  // Daily breakdown validation messages.
  {
    pattern: /^"([\s\S]+?)" has an invalid estimate \((\d+) min\)\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ hat eine ungültige Schätzung (${m[2]} Min.).`
        : locale === 'fr-FR'
          ? `« ${title} » a une estimation invalide (${m[2]} min).`
          : null;
    },
  },
  {
    pattern: /^Parent (.+) for "([\s\S]+?)" is missing or invalid\.$/i,
    render: (m, locale) => {
      const title = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Parent-ID ${m[1]} für „${title}“ fehlt oder ist ungültig.`
        : locale === 'fr-FR'
          ? `L’ID parent ${m[1]} pour « ${title} » est manquante ou invalide.`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" has no Parent ID linking it to a macro objective\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ hat keine Parent-ID, die es mit einem Makroziel verbindet.`
        : locale === 'fr-FR'
          ? `« ${title} » n’a pas d’ID parent la reliant à un objectif macro.`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" depends on its own Session ID (.+)\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ hängt von seiner eigenen Session-ID ${m[2]} ab.`
        : locale === 'fr-FR'
          ? `« ${title} » dépend de sa propre ID de session ${m[2]}.`
          : null;
    },
  },
  {
    pattern: /^Dependency ID (.+) for "([\s\S]+?)" does not exist\.$/i,
    render: (m, locale) => {
      const title = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Abhängigkeits-ID ${m[1]} für „${title}“ existiert nicht.`
        : locale === 'fr-FR'
          ? `L’ID de dépendance ${m[1]} pour « ${title} » n’existe pas.`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" is waiting on (.+), which is not \[COMPLETED\]\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      const dependency = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `„${title}“ wartet auf ${dependency}, das nicht [ERLEDIGT] ist.`
        : locale === 'fr-FR'
          ? `« ${title} » attend ${dependency}, qui n’est pas [TERMINÉ].`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" is already \[COMPLETED\]\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ ist bereits [ERLEDIGT].`
        : locale === 'fr-FR'
          ? `« ${title} » est déjà [TERMINÉ].`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" runs (\d+) minutes without a mandatory (\d+)-minute break\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ läuft ${m[2]} Minuten ohne die vorgeschriebene ${m[3]}-Minuten-Pause.`
        : locale === 'fr-FR'
          ? `« ${title} » dure ${m[2]} minutes sans la pause obligatoire de ${m[3]} minutes.`
          : null;
    },
  },
  {
    pattern: /^"([\s\S]+?)" \(([\d:]+)-([\d:]+)\) sits outside the planner day window\.$/i,
    render: (m, locale) => {
      const title = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `„${title}“ (${m[2]}-${m[3]}) liegt außerhalb des Tagesfensters des Planers.`
        : locale === 'fr-FR'
          ? `« ${title} » (${m[2]}-${m[3]}) se trouve hors de la fenêtre journalière du planificateur.`
          : null;
    },
  },
  // Progress roll-ups, charts and forecasts.
  {
    pattern: /^Other goals \((\d+)\)$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Weitere Ziele (${m[1]})`
        : locale === 'fr-FR'
          ? `Autres objectifs (${m[1]})`
          : null,
  },
  {
    pattern: /^([\d.,]+) (units?)$/i,
    render: (m, locale) => {
      if (locale === 'de-DE')
        return `${m[1]} ${Number(m[1].replace(',', '.')) === 1 ? 'Einheit' : 'Einheiten'}`;
      if (locale === 'fr-FR')
        return `${m[1]} ${Number(m[1].replace(',', '.')) === 1 ? 'unité' : 'unités'}`;
      return null;
    },
  },
  {
    pattern: /^(\d+) (goals?)$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') return `${m[1]} ${Number(m[1]) === 1 ? 'Ziel' : 'Ziele'}`;
      if (locale === 'fr-FR') return `${m[1]} ${Number(m[1]) === 1 ? 'objectif' : 'objectifs'}`;
      return null;
    },
  },
  {
    pattern: /^([\d.,]+) done$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') return `${m[1]} erledigt`;
      if (locale === 'fr-FR') return `${m[1]} terminés`;
      return null;
    },
  },
  {
    pattern: /^([\d.,]+) planned$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') return `${m[1]} geplant`;
      if (locale === 'fr-FR') return `${m[1]} prévus`;
      return null;
    },
  },
  {
    pattern: /^Progress is (\d+(?:\.\d+)?)% against (\d+(?:\.\d+)?)% expected\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Fortschritt liegt bei ${formatLocaleDecimal(Number(m[1]), locale, 0)} % gegenüber ${formatLocaleDecimal(Number(m[2]), locale, 0)} % erwartet.`
        : locale === 'fr-FR'
          ? `La progression est de ${formatLocaleDecimal(Number(m[1]), locale, 0)} % contre ${formatLocaleDecimal(Number(m[2]), locale, 0)} % attendu.`
          : null,
  },
  {
    pattern:
      /^([\s\S]+?) is taking (\d+)% longer than estimated \((.+?) planned vs (.+?) actual\)\.$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      const planned = translateText(m[3], locale);
      const actual = translateText(m[4], locale);
      return locale === 'de-DE'
        ? `${name} dauert ${m[2]} % länger als geschätzt (${planned} geplant vs. ${actual} tatsächlich).`
        : locale === 'fr-FR'
          ? `${name} prend ${m[2]} % de plus que prévu (${planned} prévus contre ${actual} réels).`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+?) is overdue\.$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${name} ist überfällig.`
        : locale === 'fr-FR'
          ? `${name} est en retard.`
          : null;
    },
  },
  {
    pattern: /^Protect (.+)\/week or trim scope so the projection returns to target\.$/i,
    render: (m, locale) => {
      const pace = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Schützen Sie ${pace}/Woche oder kürzen Sie den Umfang, damit die Prognose wieder auf das Ziel zuläuft.`
        : locale === 'fr-FR'
          ? `Protégez ${pace}/semaine ou réduisez le périmètre pour ramener la projection sur la cible.`
          : null;
    },
  },
  {
    pattern: /^Complete - (.+) delivered\.$/i,
    render: (m, locale) => {
      const count = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Abgeschlossen - ${count} geliefert.`
        : locale === 'fr-FR'
          ? `Terminé - ${count} au total.`
          : null;
    },
  },
  {
    pattern:
      /^Target passed (\d+) days? ago - needs (.+)\/week\. Reschedule the remaining work or narrow the scope\.$/i,
    render: (m, locale) => {
      const pace = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Ziel lag vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} zurück - benötigt ${pace}/Woche. Planen Sie die verbleibende Arbeit neu oder verkleinern Sie den Umfang.`
        : locale === 'fr-FR'
          ? `Cible dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} - nécessite ${pace}/semaine. Replanifiez le travail restant ou réduisez le périmètre.`
          : null;
    },
  },
  {
    pattern:
      /^Needs (.+)\/week \((current|planned) pace (.+)\/week\)\. Projected (\d+) days? late - trim scope or extend the target to (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) => {
      const pace = m[2].toLowerCase() === 'current';
      const needed = translateText(m[1], locale);
      const existing = translateText(m[3], locale);
      if (locale === 'de-DE') {
        return `Benötigt ${needed}/Woche (${pace ? 'aktuelles' : 'geplantes'} Tempo ${existing}/Woche). Prognose ${m[4]} ${m[4] === '1' ? 'Tag' : 'Tage'} zu spät - Umfang kürzen oder das Ziel verlängern bis ${m[5]}.`;
      }
      if (locale === 'fr-FR') {
        return `Nécessite ${needed}/semaine (rythme ${pace ? 'actuel' : 'prévu'} ${existing}/semaine). Projection ${m[4]} ${m[4] === '1' ? 'jour' : 'jours'} en retard - réduisez le périmètre ou prolongez la cible jusqu’au ${m[5]}.`;
      }
      return null;
    },
  },
  {
    pattern: /^On pace at (.+)\/week - keep (.+)\/week to finish by (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) => {
      const atPace = translateText(m[1], locale);
      const keep = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Im Tempo mit ${atPace}/Woche - halten Sie ${keep}/Woche, um bis ${m[3]} fertig zu werden.`
        : locale === 'fr-FR'
          ? `Dans les temps à ${atPace}/semaine - gardez ${keep}/semaine pour finir avant le ${m[3]}.`
          : null;
    },
  },
  // Adaptive rescheduling notices.
  {
    pattern:
      /^(.+?) \((.+?) - (.+?)\) (?:removes|reduces capacity to (\d+)% and removes) ([\d.,]+) focus days? from the remaining window\.$/i,
    render: (m, locale) => {
      const capacity = m[4];
      const label = translateText(m[1], locale);
      const start = localizeMonthAbbreviations(m[2], locale);
      const end = localizeMonthAbbreviations(m[3], locale);
      if (locale === 'de-DE') {
        const verb = capacity
          ? `reduziert die Kapazität auf ${capacity} % und entfernt`
          : 'entfernt';
        return `${label} (${start} - ${end}) ${verb} ${m[5]} ${m[5] === '1' ? 'Fokustag' : 'Fokustage'} aus dem verbleibenden Zeitfenster.`;
      }
      if (locale === 'fr-FR') {
        const verb = capacity ? `réduit la capacité à ${capacity} % et retire` : 'retire';
        return `${label} (${start} - ${end}) ${verb} ${m[5]} ${m[5] === '1' ? 'jour de concentration' : 'jours de concentration'} de la fenêtre restante.`;
      }
      return null;
    },
  },
  {
    pattern: /^Target date passed (\d+) days? ago\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Das Zieldatum lag vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} zurück.`
        : locale === 'fr-FR'
          ? `La date cible est dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}.`
          : null,
  },
  {
    pattern:
      /^At the current pace, completion projects to (\d{4}-\d{2}-\d{2}) \((\d+) days? after the original target\)\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Beim aktuellen Tempo wird der Abschluss auf ${m[1]} prognostiziert (${m[2]} ${m[2] === '1' ? 'Tag' : 'Tage'} nach dem ursprünglichen Ziel).`
        : locale === 'fr-FR'
          ? `Au rythme actuel, la fin est projetée au ${m[1]} (${m[2]} ${m[2] === '1' ? 'jour' : 'jours'} après la cible initiale).`
          : null,
  },
  {
    pattern: /^Remaining work needs (\d+) more days? to stay realistic\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Die verbleibende Arbeit benötigt ${m[1]} weitere ${m[1] === '1' ? 'Tag' : 'Tage'}, um realistisch zu bleiben.`
        : locale === 'fr-FR'
          ? `Le travail restant nécessite ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} de plus pour rester réaliste.`
          : null,
  },
  {
    pattern:
      /^Deadline passed (\d+) days? ago - moved to the next available day \((\d{4}-\d{2}-\d{2})\)\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Frist lag vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} zurück - auf den nächsten verfügbaren Tag (${m[2]}) verschoben.`
        : locale === 'fr-FR'
          ? `Échéance dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} - déplacée au prochain jour disponible (${m[2]}).`
          : null,
  },
  {
    pattern:
      /^(\d+) focus days? lost to disruption - deadline moved from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Fokustag' : 'Fokustage'} durch Störung verloren - Frist von ${m[2]} auf ${m[3]} verschoben.`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'jour de concentration perdu' : 'jours de concentration perdus'} à cause de l’imprévu - échéance déplacée du ${m[2]} au ${m[3]}.`
          : null,
  },
  {
    pattern:
      /^Move "([\s\S]+?)" from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \(\+(\d+) days?\); (\d+) plan items? updated, (\d+) sessions? moved, (\d+) finished blocks? kept untouched\.(.*)$/i,
    render: (m, locale) => {
      const tail = m[9] ? translateText(m[9].trim(), locale) : '';
      const suffix = tail ? ` ${tail}` : '';
      const goalName = translateText(m[1], locale);
      if (locale === 'de-DE') {
        return `„${goalName}“ von ${m[2]} auf ${m[3]} verschieben (+${m[4]} ${m[4] === '1' ? 'Tag' : 'Tage'}); ${m[5]} ${m[5] === '1' ? 'Planungselement' : 'Planungselemente'} aktualisiert, ${m[6]} ${m[6] === '1' ? 'Sitzung' : 'Sitzungen'} verschoben, ${m[7]} ${m[7] === '1' ? 'abgeschlossener Block' : 'abgeschlossene Blöcke'} unverändert erhalten.${suffix}`;
      }
      if (locale === 'fr-FR') {
        return `Déplacer « ${goalName} » du ${m[2]} au ${m[3]} (+${m[4]} ${m[4] === '1' ? 'jour' : 'jours'}) ; ${m[5]} ${m[5] === '1' ? 'élément de plan' : 'éléments de plan'} mis à jour, ${m[6]} ${m[6] === '1' ? 'session' : 'sessions'} déplacée${m[6] === '1' ? '' : 's'}, ${m[7]} ${m[7] === '1' ? 'bloc terminé' : 'blocs terminés'} conservé${m[7] === '1' ? '' : 's'} intact${m[7] === '1' ? '' : 's'}.${suffix}`;
      }
      return null;
    },
  },
  {
    pattern: /^Reserved focus time is now (\d+) minutes\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Reservierte Fokuszeit beträgt jetzt ${m[1]} Minuten.`
        : locale === 'fr-FR'
          ? `Le temps de concentration réservé est maintenant de ${m[1]} minutes.`
          : null,
  },
  // Check-ins and reminders.
  {
    pattern: /^Today's focus plan: (\d+)\/(\d+) blocks? done$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Heutiger Fokusplan: ${m[1]}/${m[2]} ${m[2] === '1' ? 'Block' : 'Blöcke'} erledigt`
        : locale === 'fr-FR'
          ? `Plan de concentration du jour : ${m[1]}/${m[2]} ${m[2] === '1' ? 'bloc terminé' : 'blocs terminés'}`
          : null,
  },
  {
    pattern: /^Next up: ([\s\S]+?)\. Start with one (\d+)-minute box\.$/i,
    render: (m, locale) => {
      const next = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Als Nächstes: ${next}. Beginnen Sie mit einem ${m[2]}-Minuten-Block.`
        : locale === 'fr-FR'
          ? `Ensuite : ${next}. Commencez par un bloc de ${m[2]} minutes.`
          : null;
    },
  },
  {
    pattern: /^Milestone check-in: ([\s\S]+)$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Meilenstein-Rückblick: ${name}`
        : locale === 'fr-FR'
          ? `Point sur le jalon : ${name}`
          : null;
    },
  },
  {
    pattern: /^Deadline risk: ([\s\S]+)$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Fristrisiko: ${name}`
        : locale === 'fr-FR'
          ? `Risque d’échéance : ${name}`
          : null;
    },
  },
  {
    pattern: /^Daily check-in: ([\s\S]+)$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Täglicher Rückblick: ${name}`
        : locale === 'fr-FR'
          ? `Point quotidien : ${name}`
          : null;
    },
  },
  {
    pattern: /^Task deadline: ([\s\S]+)$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Aufgabenfrist: ${name}`
        : locale === 'fr-FR'
          ? `Échéance de tâche : ${name}`
          : null;
    },
  },
  {
    pattern: /^Start: ([\s\S]+)$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Starten: ${name}`
        : locale === 'fr-FR'
          ? `Démarrer : ${name}`
          : null;
    },
  },
  {
    pattern: /^Start a (\d+)-minute deep-work block$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Einen ${m[1]}-minütigen Deep-Work-Block starten`
        : locale === 'fr-FR'
          ? `Démarrer un bloc de travail profond de ${m[1]} minutes`
          : null,
  },
  // Applied reschedule summaries.
  {
    pattern: /^(\d+) goals? rescheduled$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Ziel' : 'Ziele'} neu geplant`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'objectif replanifié' : 'objectifs replanifiés'}`
          : null,
  },
  {
    pattern: /^(\d+) task deadlines? moved$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Aufgabenfrist' : 'Aufgabenfristen'} verschoben`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'échéance de tâche déplacée' : 'échéances de tâche déplacées'}`
          : null,
  },
  {
    pattern: /^(\d+) goals? rescheduled - (\d+) task deadlines? moved$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') {
        return `${m[1]} ${m[1] === '1' ? 'Ziel' : 'Ziele'} neu geplant - ${m[2]} ${m[2] === '1' ? 'Aufgabenfrist' : 'Aufgabenfristen'} verschoben`;
      }
      if (locale === 'fr-FR') {
        return `${m[1]} ${m[1] === '1' ? 'objectif replanifié' : 'objectifs replanifiés'} - ${m[2]} ${m[2] === '1' ? 'échéance de tâche déplacée' : 'échéances de tâche déplacées'}`;
      }
      return null;
    },
  },
  // Counts, units and compact durations embedded in generated copy.
  {
    pattern: /^(\d+) days?$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'}`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`
          : null,
  },
  {
    pattern: /^(\d+)m$/i,
    render: (m, locale) =>
      locale === 'de-DE' ? `${m[1]} Min.` : locale === 'fr-FR' ? `${m[1]} min` : null,
  },
  {
    pattern: /^(\d+)h(?: (\d+)m)?$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') {
        return `${m[1]} Std.${m[2] ? ` ${m[2]} Min.` : ''}`;
      }
      if (locale === 'fr-FR') {
        return `${m[1]} h${m[2] ? ` ${m[2]} min` : ''}`;
      }
      return null;
    },
  },
  // Progress bottlenecks and roll-up notices.
  {
    pattern: /^Target date passed (\d+) days? ago with (.+) remaining\.$/i,
    render: (m, locale) => {
      const remaining = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Zieldatum lag vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} zurück, mit ${remaining} verbleibend.`
        : locale === 'fr-FR'
          ? `Date cible dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} avec ${remaining} à réaliser.`
          : null;
    },
  },
  {
    pattern: /^Projected (\d+) days? late with (.+) remaining\.$/i,
    render: (m, locale) => {
      const remaining = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Prognose ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} zu spät mit ${remaining} verbleibend.`
        : locale === 'fr-FR'
          ? `Projection ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} en retard avec ${remaining} à réaliser.`
          : null;
    },
  },
  {
    pattern: /^Projected (\d+) days? late at the current pace \((.+)\/week\)\.$/i,
    render: (m, locale) => {
      const pace = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Prognose ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} zu spät beim aktuellen Tempo (${pace}/Woche).`
        : locale === 'fr-FR'
          ? `Projection ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} en retard au rythme actuel (${pace}/semaine).`
          : null;
    },
  },
  // Productivity-tip ranking reasons.
  {
    pattern:
      /^(\d+) goals? behind or at risk - (\d+)-minute boxes make the next step startable\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') {
        return `${m[1]} ${m[1] === '1' ? 'Ziel' : 'Ziele'} zurück oder gefährdet - ${m[2]}-Minuten-Blöcke machen den nächsten Schritt startbar.`;
      }
      if (locale === 'fr-FR') {
        return `${m[1]} ${m[1] === '1' ? 'objectif' : 'objectifs'} en retard ou à risque - des blocs de ${m[2]} minutes rendent la prochaine étape facile à démarrer.`;
      }
      return null;
    },
  },
  {
    pattern:
      /^Your focus blocks are set to (\d+) minutes; bounded boxes keep the first move small\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Ihre Fokusblöcke sind auf ${m[1]} Minuten gesetzt; klar begrenzte Blöcke halten den ersten Schritt klein.`
        : locale === 'fr-FR'
          ? `Vos blocs de concentration sont réglés sur ${m[1]} minutes ; des blocs bornés gardent la première étape légère.`
          : null,
  },
  {
    pattern:
      /^Several goals need attention at once - cap the day at the three blocks that matter most\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Mehrere Ziele brauchen gleichzeitig Aufmerksamkeit - begrenzen Sie den Tag auf die drei wichtigsten Blöcke.'
        : locale === 'fr-FR'
          ? 'Plusieurs objectifs demandent votre attention en même temps - limitez la journée aux trois blocs les plus importants.'
          : null,
  },
  {
    pattern:
      /^Planning intensity is (gentle|balanced|ambitious); keeping the day to three key blocks protects follow-through\.$/i,
    render: (m, locale) => {
      const intensity = translateText(m[1], locale);
      if (locale === 'de-DE') {
        return `Planungsintensität ist ${intensity}; den Tag auf drei Schlüsselblöcke zu begrenzen schützt die Umsetzung.`;
      }
      if (locale === 'fr-FR') {
        return `L’intensité de planification est ${intensity} ; limiter la journée à trois blocs clés protège le suivi.`;
      }
      return null;
    },
  },
  {
    pattern:
      /^(\d+)% of focus sessions were interrupted - removing cues to distraction helps most\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} % der Fokussitzungen wurden unterbrochen - Hinweisreize auf Ablenkungen zu entfernen hilft am meisten.`
        : locale === 'fr-FR'
          ? `${m[1]} % des sessions de concentration ont été interrompues - supprimer les sources de distraction aide le plus.`
          : null,
  },
  {
    pattern: /^You work in (.+?); a two-minute reset prepares it for one task\.$/i,
    render: (m, locale) => {
      const environment = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Sie arbeiten in ${environment}; ein Zurücksetzen in zwei Minuten bereitet darauf für eine Aufgabe vor.`
        : locale === 'fr-FR'
          ? `Vous travaillez dans ${environment} ; une remise à zéro de deux minutes le prépare pour une tâche.`
          : null;
    },
  },
  {
    pattern: /^You are on a (\d+)-day focus streak - a stable cue protects the habit\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Sie sind auf einer ${m[1]}-Tage-Fokus-Serie - ein stabiler Auslöser schützt die Gewohnheit.`
        : locale === 'fr-FR'
          ? `Vous êtes sur une série de concentration de ${m[1]} jours - un signal stable protège l’habitude.`
          : null,
  },
  {
    pattern: /^A repeatable start ritual makes focus easier to enter in (.+?)\.$/i,
    render: (m, locale) => {
      const environment = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Ein wiederholbares Startritual erleichtert den Fokus in ${environment}.`
        : locale === 'fr-FR'
          ? `Un rituel de démarrage répétable facilite l’entrée en concentration dans ${environment}.`
          : null;
    },
  },
  {
    pattern:
      /^Shallow-work batching is off - grouping messages and admin reduces context switches\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Bündeln flacher Arbeit ist aus - Nachrichten und Verwaltung zu gruppieren reduziert Kontextwechsel.'
        : locale === 'fr-FR'
          ? 'Le regroupement du travail superficiel est désactivé - regrouper messages et administration réduit les changements de contexte.'
          : null,
  },
  {
    pattern:
      /^(\d+)% of sessions were interrupted; batching shallow work cuts the biggest source of switches\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} % der Sitzungen wurden unterbrochen; flache Arbeit zu bündeln senkt die größte Wechselquelle.`
        : locale === 'fr-FR'
          ? `${m[1]} % des sessions ont été interrompues ; regrouper le travail superficiel réduit la principale source de bascules.`
          : null,
  },
  {
    pattern:
      /^Batching shallow work into two windows protects the blocks between them from context switching\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Flache Arbeit in zwei Zeitfenster zu bündeln schützt die Blöcke dazwischen vor Kontextwechseln.'
        : locale === 'fr-FR'
          ? 'Regrouper le travail superficiel en deux créneaux protège les blocs entre eux contre les changements de contexte.'
          : null,
  },
  {
    pattern:
      /^Interruptions are showing up in your sessions - capturing stray thoughts keeps them from taking over\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Unterbrechungen tauchen in Ihren Sitzungen auf - flüchtige Gedanken festzuhalten hindert sie daran, die Kontrolle zu übernehmen.'
        : locale === 'fr-FR'
          ? 'Les interruptions apparaissent dans vos sessions - noter les pensées parasites les empêche de prendre le dessus.'
          : null,
  },
  {
    pattern:
      /^Writing down stray thoughts keeps open loops from pulling attention away mid-block\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Flüchtige Gedanken aufzuschreiben verhindert, dass offene Schleifen mitten im Block Aufmerksamkeit abziehen.'
        : locale === 'fr-FR'
          ? 'Noter les pensées parasites empêche les boucles ouvertes de détourner l’attention en plein bloc.'
          : null,
  },
  {
    pattern:
      /^Most focus time lands around (\d{2}):00, outside your (morning|afternoon|evening) peak\.$/i,
    render: (m, locale) => {
      const peak = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Die meiste Fokuszeit liegt gegen ${m[1]}:00 Uhr, außerhalb Ihres Energiehochs (${peak}).`
        : locale === 'fr-FR'
          ? `L’essentiel du temps de concentration se situe vers ${m[1]}h00, en dehors de votre pic d’énergie (${peak}).`
          : null;
    },
  },
  {
    pattern:
      /^Your energy peak is set to (morning|afternoon|evening); put the hardest block inside it\.$/i,
    render: (m, locale) => {
      const peak = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Ihr Energiehoch ist auf ${peak} gesetzt; legen Sie den schwierigsten Block hinein.`
        : locale === 'fr-FR'
          ? `Votre pic d’énergie est réglé sur ${peak} ; placez-y le bloc le plus exigeant.`
          : null;
    },
  },
  {
    pattern:
      /^Recovery is set every (\d+) minutes of focus; take the break before attention drains\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Erholung ist alle ${m[1]} Minuten Fokus eingestellt; nehmen Sie die Pause, bevor die Aufmerksamkeit nachlässt.`
        : locale === 'fr-FR'
          ? `La récupération est réglée toutes les ${m[1]} minutes de concentration ; prenez la pause avant que l’attention ne s’épuise.`
          : null,
  },
  {
    pattern: /^(\d+) consecutive focus days - protect recovery so the streak stays sustainable\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} aufeinanderfolgende Fokustage - schützen Sie die Erholung, damit die Serie nachhaltig bleibt.`
        : locale === 'fr-FR'
          ? `${m[1]} jours de concentration consécutifs - protégez la récupération pour que la série reste durable.`
          : null,
  },
  {
    pattern: /^A steady daily ceiling beats occasional marathon days for long-running goals\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Eine stetige Tagesobergrenze schlägt gelegentliche Marathontage bei langfristigen Zielen.'
        : locale === 'fr-FR'
          ? 'Un plafond quotidien régulier vaut mieux que des journées marathon occasionnelles pour les objectifs de long terme.'
          : null,
  },
  {
    pattern: /^(\d+) tasks? overdue - a written shutdown plan reduces next-morning friction\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Aufgabe' : 'Aufgaben'} überfällig - ein schriftlicher Abschlussplan senkt die Reibung am nächsten Morgen.`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'tâche en retard' : 'tâches en retard'} - un plan de clôture écrit réduit les frictions du lendemain matin.`
          : null,
  },
  {
    pattern: /^A short shutdown ritual closes open loops and sets up tomorrow's first block\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Ein kurzes Abschlussritual schließt offene Schleifen und bereitet den ersten Block für morgen vor.'
        : locale === 'fr-FR'
          ? 'Un court rituel de clôture ferme les boucles ouvertes et prépare le premier bloc de demain.'
          : null,
  },
  // Tailored suggestion titles, rationales and feedback refinements.
  {
    pattern: /^Align energy peak with (morning|afternoon|evening) focus$/i,
    render: (m, locale) => {
      const peak = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Energiehoch auf ${peak}-Fokus ausrichten`
        : locale === 'fr-FR'
          ? `Aligner le pic d’énergie sur la concentration du ${peak}`
          : null;
    },
  },
  {
    pattern:
      /^Most of your focus time lands around (\d{2}):00, while your energy peak is set to (morning|afternoon|evening)\.$/i,
    render: (m, locale) => {
      const peak = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Der Großteil Ihrer Fokuszeit liegt gegen ${m[1]}:00 Uhr, während Ihr Energiehoch auf ${peak} gesetzt ist.`
        : locale === 'fr-FR'
          ? `L’essentiel de votre temps de concentration se situe vers ${m[1]}h00, alors que votre pic d’énergie est réglé sur ${peak}.`
          : null;
    },
  },
  {
    pattern:
      /^(\d+)% of focus sessions were interrupted\. Batching messages and admin into two windows protects deep-work blocks\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} % der Fokussitzungen wurden unterbrochen. Nachrichten und Verwaltung in zwei Zeitfenstern zu bündeln schützt Deep-Work-Blöcke.`
        : locale === 'fr-FR'
          ? `${m[1]} % des sessions de concentration ont été interrompues. Regrouper messages et administration en deux créneaux protège les blocs de travail profond.`
          : null,
  },
  {
    pattern:
      /^(\d+) goals? behind or at risk\. Starting risk reminders (\d+) days? before the target leaves room to adapt\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') {
        return `${m[1]} ${m[1] === '1' ? 'Ziel' : 'Ziele'} zurück oder gefährdet. Risikoerinnerungen ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tage'} vor dem Ziel zu starten schafft Raum zum Anpassen.`;
      }
      if (locale === 'fr-FR') {
        return `${m[1]} ${m[1] === '1' ? 'objectif' : 'objectifs'} en retard ou à risque. Lancer les rappels de risque ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'} avant la cible laisse le temps de s’adapter.`;
      }
      return null;
    },
  },
  {
    pattern:
      /^(\d+) overdue tasks? and (\d+) at-risk goals? suggest a gentler daily load is more sustainable right now\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} überfällige ${m[1] === '1' ? 'Aufgabe' : 'Aufgaben'} und ${m[2]} gefährdete ${m[2] === '1' ? 'Ziel' : 'Ziele'} legen nahe, dass eine sanftere Tageslast gerade nachhaltiger ist.`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'tâche en retard' : 'tâches en retard'} et ${m[2]} ${m[2] === '1' ? 'objectif à risque' : 'objectifs à risque'} suggèrent qu’une charge quotidienne plus douce est plus durable en ce moment.`
          : null,
  },
  {
    pattern:
      /^(\d+) disruptions? fall in the next 30 days; risk reminders help you spot slipped deadlines early\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Störung fällt' : 'Störungen fallen'} in die nächsten 30 Tage; Risikoerinnerungen helfen, gerutschte Fristen früh zu erkennen.`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'imprévu tombe' : 'imprévus tombent'} dans les 30 prochains jours ; les rappels de risque aident à repérer tôt les échéances décalées.`
          : null,
  },
  {
    pattern: /^Captured from your workflow notes: ([\s\S]+)$/i,
    render: (m, locale) => {
      const rationale = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Aus Ihren Workflow-Notizen übernommen: ${rationale}`
        : locale === 'fr-FR'
          ? `Repris de vos notes de flux de travail : ${rationale}`
          : null;
    },
  },
  {
    pattern:
      /^You marked (schedule|energy|environment|notifications|breakdown|routine) as working well(?: \((\d)\/5\))? - current settings stay unchanged\.$/i,
    render: (m, locale) => {
      const target = translateText(m[1], locale);
      const rating = m[2] ? ` (${m[2]}/5)` : '';
      if (locale === 'de-DE') {
        return `Sie haben „${target}“ als gut funktionierend markiert${rating} - die aktuellen Einstellungen bleiben unverändert.`;
      }
      if (locale === 'fr-FR') {
        return `Vous avez marqué « ${target} » comme fonctionnant bien${rating} - les réglages actuels restent inchangés.`;
      }
      return null;
    },
  },
  {
    pattern: /^([\s\S]+) Based on: "([\s\S]+)"\.$/,
    render: (m, locale) => {
      const base = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${base} Basierend auf: „${m[2]}“.`
        : locale === 'fr-FR'
          ? `${base} D’après : « ${m[2]} ».`
          : null;
    },
  },
  // Tailored routine steps.
  {
    pattern: /^(.+?) reset, phone away, first block picked from Breakdown\.$/i,
    render: (m, locale) => {
      const environment = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Reset in ${environment}, Telefon weg, erster Block aus Breakdown gewählt.`
        : locale === 'fr-FR'
          ? `Remise à zéro dans ${environment}, téléphone éloigné, premier bloc choisi dans Breakdown.`
          : null;
    },
  },
  {
    pattern: /^Deep-work block (\d+) - ([\dhm ]+)$/i,
    render: (m, locale) => {
      const duration = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `Deep-Work-Block ${m[1]} · ${duration}`
        : locale === 'fr-FR'
          ? `Bloc de travail profond ${m[1]} · ${duration}`
          : null;
    },
  },
  {
    pattern:
      /^Hardest open step first - matches your (morning peak|afternoon peak|evening peak)\.$/i,
    render: (m, locale) => {
      const peak = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Der schwierigste offene Schritt zuerst - passt zu Ihrem ${peak}.`
        : locale === 'fr-FR'
          ? `L’étape ouverte la plus difficile d’abord - correspond à votre ${peak}.`
          : null;
    },
  },
  {
    pattern: /^Recovery break - ([\dhm ]+)$/i,
    render: (m, locale) => {
      const duration = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Erholungspause · ${duration}`
        : locale === 'fr-FR'
          ? `Pause de récupération · ${duration}`
          : null;
    },
  },
  {
    pattern:
      /^Note one thing that moved - (\d+)-day streak protected; pick tomorrow's first block\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Notieren Sie eine Sache, die vorangekommen ist - ${m[1]}-Tage-Serie geschützt; wählen Sie den ersten Block für morgen.`
        : locale === 'fr-FR'
          ? `Notez une chose qui a avancé - série de ${m[1]} jours protégée ; choisissez le premier bloc de demain.`
          : null,
  },
  {
    pattern: /^Note one thing that moved; pick tomorrow's first block\.$/i,
    render: (_m, locale) =>
      locale === 'de-DE'
        ? 'Notieren Sie eine Sache, die vorangekommen ist; wählen Sie den ersten Block für morgen.'
        : locale === 'fr-FR'
          ? 'Notez une chose qui a avancé ; choisissez le premier bloc de demain.'
          : null,
  },
  // Check-in bodies, trigger bodies and reminder reasons.
  {
    pattern: /^target passed (\d+) days? ago$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Ziel vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} überschritten`
        : locale === 'fr-FR'
          ? `cible dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`
          : null,
  },
  {
    pattern: /^due in (\d+) days?$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `in ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} fällig`
        : locale === 'fr-FR'
          ? `dans ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`
          : null,
  },
  {
    pattern:
      /^([\s\S]+) - (\d+)% complete \((\d+)\/(\d+) units\), (no target date yet|target passed \d+ days? ago|due today|due in \d+ days?)\.$/i,
    render: (m, locale) => {
      const goalName = translateText(m[1], locale);
      const due = localizeDuePhrase(m[5], locale);
      return locale === 'de-DE'
        ? `${goalName} - ${m[2]} % abgeschlossen (${m[3]}/${m[4]} Einheiten), ${due}.`
        : locale === 'fr-FR'
          ? `${goalName} - ${m[2]} % terminé (${m[3]}/${m[4]} unités), ${due}.`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+)\. ([\d.,]+)h of deep work logged all-time\.$/i,
    render: (m, locale) => {
      const hours = formatLocaleDecimal(Number(m[2].replace(',', '.')), locale, 1);
      const parts = m[1].split(' - ').map((part) => localizeMomentumPart(part.trim(), locale));
      const joined = parts.join(' · ');
      return locale === 'de-DE'
        ? `${joined}. ${hours} Std. tiefer Arbeit insgesamt protokolliert.`
        : locale === 'fr-FR'
          ? `${joined}. ${hours} h de travail profond enregistrées au total.`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+) - ([\dhm ]+) focus block at (\d{2}:\d{2})\.$/i,
    render: (m, locale) => {
      const goalName = translateText(m[1], locale);
      const duration = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `${goalName} · ${duration} Fokusblock um ${m[3]}.`
        : locale === 'fr-FR'
          ? `${goalName} · bloc de concentration de ${duration} à ${m[3]}.`
          : null;
    },
  },
  {
    pattern: /^(.+?) - next open step: (.+?)\.$/i,
    render: (m, locale) => {
      const goalName = translateText(m[1], locale);
      const step = translateText(m[2], locale);
      return locale === 'de-DE'
        ? `${goalName} - nächster offener Schritt: ${step}.`
        : locale === 'fr-FR'
          ? `${goalName} - prochaine étape ouverte : ${step}.`
          : null;
    },
  },
  {
    pattern: /^(\d+) active goals? - (\d+)% overall completion - (\d+) behind or at risk\.$/i,
    render: (m, locale) => {
      if (locale === 'de-DE') {
        return `${m[1]} aktive ${m[1] === '1' ? 'Ziel' : 'Ziele'} · ${m[2]} % Gesamtfortschritt · ${m[3]} im Rückstand oder gefährdet.`;
      }
      if (locale === 'fr-FR') {
        return `${m[1]} ${m[1] === '1' ? 'objectif actif' : 'objectifs actifs'} · ${m[2]} % d’avancement global · ${m[3]} en retard ou à risque.`;
      }
      return null;
    },
  },
  {
    pattern: /^([\s\S]+) - (\d+)% done \((\d+)\/(\d+) units\), target (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) => {
      const goalName = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${goalName} - ${m[2]} % erledigt (${m[3]}/${m[4]} Einheiten), Ziel ${m[5]}.`
        : locale === 'fr-FR'
          ? `${goalName} - ${m[2]} % terminé (${m[3]}/${m[4]} unités), cible ${m[5]}.`
          : null;
    },
  },
  {
    pattern: /^Milestone check-ins open (\d+) days? before the target date\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Meilenstein-Rückblicke öffnen ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} vor dem Zieldatum.`
        : locale === 'fr-FR'
          ? `Les points sur les jalons s’ouvrent ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} avant la date cible.`
          : null,
  },
  {
    pattern: /^(\d+)% complete \((\d+)\/(\d+) units\)\. ([\s\S]+)$/i,
    render: (m, locale) => {
      const rest = translateText(m[4], locale);
      return locale === 'de-DE'
        ? `${m[1]} % abgeschlossen (${m[2]}/${m[3]} Einheiten). ${rest}`
        : locale === 'fr-FR'
          ? `${m[1]} % terminé (${m[2]}/${m[3]} unités). ${rest}`
          : null;
    },
  },
  {
    pattern: /^Next: ([\s\S]+)\.$/i,
    render: (m, locale) => {
      const name = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Als Nächstes: ${name}.`
        : locale === 'fr-FR'
          ? `Ensuite : ${name}.`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+?) Target passed (\d+) days? ago\.$/i,
    render: (m, locale) => {
      const base = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${base} Zieldatum lag vor ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tagen'} zurück.`
        : locale === 'fr-FR'
          ? `${base} La date cible est dépassée depuis ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'}.`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+?) Target is today\.$/i,
    render: (m, locale) => {
      const base = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${base} Das Ziel ist heute.`
        : locale === 'fr-FR'
          ? `${base} La cible est aujourd’hui.`
          : null;
    },
  },
  {
    pattern: /^([\s\S]+?) Due in (\d+) days?\.$/i,
    render: (m, locale) => {
      const base = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `${base} Fällig in ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tagen'}.`
        : locale === 'fr-FR'
          ? `${base} À échéance dans ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'}.`
          : null;
    },
  },
  {
    pattern: /^Status is (.+); deadline-risk reminders are on with a (\d+)-day lead\.$/i,
    render: (m, locale) => {
      const status = translateText(m[1], locale);
      return locale === 'de-DE'
        ? `Status ist ${status}; Fristrisiko-Erinnerungen sind mit ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tagen'} Vorlauf aktiv.`
        : locale === 'fr-FR'
          ? `Le statut est ${status} ; les rappels de risque d’échéance sont actifs avec ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'} d’avance.`
          : null;
    },
  },
  {
    pattern:
      /^Was due (\d{4}-\d{2}-\d{2}) \((\d+) days? ago\)\. Reschedule it or finish one small step\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `War fällig am ${m[1]} (vor ${m[2]} ${m[2] === '1' ? 'Tag' : 'Tagen'}). Planen Sie sie neu oder schließen Sie einen kleinen Schritt ab.`
        : locale === 'fr-FR'
          ? `Était due le ${m[1]} (il y a ${m[2]} ${m[2] === '1' ? 'jour' : 'jours'}). Replanifiez-la ou terminez une petite étape.`
          : null,
  },
  {
    pattern: /^Due today \((\d{4}-\d{2}-\d{2})\)\. Protect a focus block for it\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Heute fällig (${m[1]}). Schützen Sie einen Fokusblock dafür.`
        : locale === 'fr-FR'
          ? `À échéance aujourd’hui (${m[1]}). Protégez un bloc de concentration pour cela.`
          : null,
  },
  {
    pattern: /^Due in (\d+) days? \((\d{4}-\d{2}-\d{2})\)\. ([\s\S]+)$/i,
    render: (m, locale) => {
      const recommendation = translateText(m[3], locale);
      return locale === 'de-DE'
        ? `Fällig in ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} (${m[2]}). ${recommendation}`
        : locale === 'fr-FR'
          ? `À échéance dans ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} (${m[2]}). ${recommendation}`
          : null;
    },
  },
  {
    pattern: /^Deadline is within the (\d+)-day reminder lead window\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Die Frist liegt im ${m[1]}-Tage-Erinnerungsvorlauf.`
        : locale === 'fr-FR'
          ? `L’échéance se trouve dans la fenêtre de rappel de ${m[1]} jours.`
          : null,
  },
];

function localizeDuePhrase(raw: string, locale: SupportedLocale): string {
  const text = raw.trim();
  if (locale === 'en-US') return text;
  if (text === 'no target date yet') {
    return locale === 'de-DE' ? 'noch kein Zieldatum' : 'pas encore de date cible';
  }
  if (text === 'due today') {
    return locale === 'de-DE' ? 'heute fällig' : 'pour aujourd’hui';
  }
  let m = /^target passed (\d+) days? ago$/i.exec(text);
  if (m) {
    return locale === 'de-DE'
      ? `Ziel vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} überschritten`
      : `cible dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`;
  }
  m = /^due in (\d+) days?$/i.exec(text);
  if (m) {
    return locale === 'de-DE'
      ? `in ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} fällig`
      : `dans ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`;
  }
  return translateText(text, locale);
}

function localizeMomentumPart(part: string, locale: SupportedLocale): string {
  let m = /^You are on a (\d+)-day focus streak$/i.exec(part);
  if (m) {
    return locale === 'de-DE'
      ? `Sie sind auf einer ${m[1]}-Tage-Fokus-Serie`
      : `Vous êtes sur une série de concentration de ${m[1]} jours`;
  }
  m = /^(\d+) goals? ahead of plan$/i.exec(part);
  if (m) {
    if (locale === 'de-DE') {
      return `${m[1]} ${m[1] === '1' ? 'Ziel' : 'Ziele'} vor dem Plan`;
    }
    return `${m[1]} ${m[1] === '1' ? 'objectif' : 'objectifs'} en avance sur le plan`;
  }
  return translateText(part, locale);
}

function translateRescheduleChangeNote(note: string, locale: SupportedLocale): string {
  if (locale === 'en-US') return note;
  const trimmed = note.trim().replace(/\.$/, '');
  if (
    trimmed === 'Schedule refreshed for the adapted window' ||
    trimmed === 'New action block added by the extended breakdown'
  ) {
    return translateText(note, locale);
  }
  const segments = trimmed.split('; ').map((segment) => segment.trim());
  const translated = segments.map((segment) => {
    let m = /^Window extended by (\d+) days?$/i.exec(segment);
    if (m) {
      return locale === 'de-DE'
        ? `Zeitfenster um ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} verlängert`
        : locale === 'fr-FR'
          ? `Fenêtre prolongée de ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`
          : segment;
    }
    m = /^Window shortened by (\d+) days?$/i.exec(segment);
    if (m) {
      return locale === 'de-DE'
        ? `Zeitfenster um ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} verkürzt`
        : locale === 'fr-FR'
          ? `Fenêtre raccourcie de ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'}`
          : segment;
    }
    m = /^starts (\d+) days? later$/i.exec(segment);
    if (m) {
      return locale === 'de-DE'
        ? `beginnt ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} später`
        : locale === 'fr-FR'
          ? `commence ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} plus tard`
          : segment;
    }
    m = /^starts (\d+) days? earlier$/i.exec(segment);
    if (m) {
      return locale === 'de-DE'
        ? `beginnt ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tage'} früher`
        : locale === 'fr-FR'
          ? `commence ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} plus tôt`
          : segment;
    }
    m = /^(\d+) sessions? re-placed around the disruption$/i.exec(segment);
    if (m) {
      return locale === 'de-DE'
        ? `${m[1]} ${m[1] === '1' ? 'Sitzung' : 'Sitzungen'} rund um die Störung neu platziert`
        : locale === 'fr-FR'
          ? `${m[1]} ${m[1] === '1' ? 'session replacée' : 'sessions replacées'} autour de l’imprévu`
          : segment;
    }
    return translateText(segment, locale);
  });
  return `${translated.join('; ')}.`;
}

/**
 * Translate one text unit to `targetLocale` using only the bundled offline
 * dictionaries and dynamic templates. Unknown text is preserved verbatim, and
 * technical identifiers/dates/tags are masked out and restored untouched.
 */
export function translateText(text: string, targetLocale: SupportedLocale): string {
  if (typeof text !== 'string' || !text) return text ?? '';
  const locale = targetLocale ?? DEFAULT_LOCALE;
  const surface = normalizeSurface(text);
  if (!surface) return text;
  if (
    locale !== 'en-US' &&
    surface.includes('; ') &&
    /(?:window (?:extended|shortened) by|starts \d+ days? (?:later|earlier)|sessions? re-placed around the disruption)/i.test(
      surface,
    )
  ) {
    const composite = translateRescheduleChangeNote(surface, locale);
    if (composite !== surface) return composite;
  }

  // 1. Exact static phrase / glossary lookup.
  const exact = exactIndex.get(normalizeAiPhraseKey(surface));
  if (exact) {
    const translated = exact.translations[locale];
    if (!translated) return exact.translations[FALLBACK_LOCALE] ?? text;
    return normalizeAiPhraseKey(translated) === normalizeAiPhraseKey(surface) ? text : translated;
  }

  // 2. Dynamic AI notice patterns (pluralised sentences with IDs/dates).
  // English is the canonical source language for these generated sentences;
  // return them untouched so en-US output stays byte-for-byte stable.
  if (locale !== 'en-US') {
    for (const dynamic of DYNAMIC_PATTERNS) {
      const match = dynamic.pattern.exec(surface);
      if (!match) continue;
      const rendered = dynamic.render(match, locale);
      if (rendered !== null) return rendered;
    }
  }

  // 3. Placeholder templates (e.g. `Define the finish line for “{subject}”`).
  for (const template of compiledTemplates) {
    const match = template.regex.exec(surface);
    if (!match) continue;
    if (template.sourceLocale === locale) return text;
    const params: Record<string, string> = {};
    template.placeholders.forEach((name, index) => {
      const raw = match[index + 1] ?? '';
      params[name] = translateText(raw, locale);
    });
    const translated = template.bucket.translations[locale];
    if (!translated) continue;
    return applyTemplate(translated, params);
  }

  // 4. Mask IDs/dates/URLs, then translate known phrases longest-first.
  // An English source sentence is already canonical; skip fragment replacement
  // so French/German glossary words that happen to match English tokens (for
  // example "stable") are not rewritten inside English prose.
  if (locale === 'en-US' && detectTextLocale(surface) === 'en-US') return text;
  const { masked, restore } = maskPreserved(surface);
  let matched = false;
  const replaced = masked.replace(getReplacementRegex(), (match) => {
    const bucket = exactIndex.get(normalizeAiPhraseKey(match));
    if (!bucket) return match;
    const translated = bucket.translations[locale];
    if (!translated) return match;
    if (normalizeAiPhraseKey(translated) === normalizeAiPhraseKey(match)) return match;
    matched = true;
    return matchCase(match, translated);
  });

  if (!matched) {
    // 5. Validation/summary sentences can contain sub-parts separated by an em dash.
    if (surface.includes(' - ')) {
      const parts = surface.split(' - ');
      const translatedParts = parts.map((part) => translateText(part, locale));
      if (translatedParts.some((part, index) => part !== parts[index])) {
        return translatedParts.join(' - ');
      }
    }
    return text;
  }
  return restore(replaced);
}

/** Translate a text and report how much of it the offline dictionary covered. */
export function translateTextDetailed(
  text: string,
  targetLocale: SupportedLocale,
): { text: string; confidence: number; matched: boolean } {
  if (typeof text !== 'string' || !text.trim()) {
    return { text: text ?? '', confidence: 0, matched: false };
  }
  const surface = normalizeSurface(text);
  const translated = translateText(text, targetLocale);
  const matched = normalizeSurface(translated) !== surface && translated !== text;
  // Re-running the exact/template paths without a change still means a known
  // same-language phrase (e.g. English → English) was recognised.
  const known =
    matched ||
    exactIndex.has(normalizeAiPhraseKey(surface)) ||
    compiledTemplates.some((template) => template.regex.test(surface)) ||
    DYNAMIC_PATTERNS.some((dynamic) => dynamic.pattern.test(surface));
  if (!known) return { text, confidence: 0, matched: false };

  const words = surface.split(/\s+/).filter(Boolean).length || 1;
  const translatedWords = normalizeSurface(translated).split(/\s+/).filter(Boolean).length || 0;
  const exactPattern = sourceEqualsTarget(surface, translated)
    ? 1
    : Math.min(1, Math.max(0.25, (translatedWords - 2) / Math.max(1, words - 2)));
  return { text: translated, confidence: exactPattern, matched: true };
}

function sourceEqualsTarget(surface: string, translated: string): boolean {
  return normalizeAiPhraseKey(surface) === normalizeAiPhraseKey(translated);
}

// ── Mixed-language detection & normalisation ─────────────────────────────────

const STOPWORDS: Readonly<Record<SupportedLocale, ReadonlySet<string>>> = {
  'en-US': new Set([
    'the',
    'and',
    'is',
    'are',
    'not',
    'with',
    'for',
    'this',
    'that',
    'you',
    'to',
    'of',
    'in',
    'on',
    'it',
    'be',
    'my',
    'review',
    'tomorrow',
    'please',
    'task',
    'goal',
    'new',
    'add',
  ]),
  'de-DE': new Set([
    'der',
    'die',
    'das',
    'und',
    'ist',
    'nicht',
    'mit',
    'für',
    'auf',
    'ein',
    'eine',
    'einen',
    'dem',
    'den',
    'des',
    'im',
    'zu',
    'von',
    'sich',
    'auch',
    'es',
    'wir',
    'ich',
    'du',
    'bitte',
    'aufgabe',
    'morgen',
    'neu',
    'ziel',
    'meine',
    'mein',
  ]),
  'fr-FR': new Set([
    'le',
    'la',
    'les',
    'et',
    'est',
    'pas',
    'avec',
    'pour',
    'dans',
    'une',
    'un',
    'des',
    'du',
    'au',
    'aux',
    'ce',
    'cette',
    'qui',
    'que',
    'je',
    'tu',
    'il',
    'elle',
    'nous',
    'vous',
    'ils',
    'elles',
    'sur',
    'tache',
    'tâche',
    'demain',
    'nouvelle',
    'nouveau',
    'objectif',
    'ma',
    'mon',
    'mes',
    'de',
    'à',
  ]),
};

function languageScores(text: string): Record<SupportedLocale, number> {
  const surface = normalizeSurface(text);
  const words = surface
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
  const scores: Record<SupportedLocale, number> = { 'en-US': 0, 'de-DE': 0, 'fr-FR': 0 };
  for (const word of words) {
    for (const locale of LOCALE_KEYS) {
      if (STOPWORDS[locale].has(word)) scores[locale] += 1;
    }
  }
  if (/[äöüß]/i.test(surface)) scores['de-DE'] += 2;
  if (/[éèêëàâçùûôîïœ]/i.test(surface)) scores['fr-FR'] += 2;
  return scores;
}

/**
 * Detect the locale of arbitrary text across the bundled languages. Falls back
 * to `en-US` when no signal is present.
 */
export function detectTextLocale(text: string): SupportedLocale {
  const scores = languageScores(text);
  let best: SupportedLocale = DEFAULT_LOCALE;
  let bestScore = 0;
  for (const locale of LOCALE_KEYS) {
    if (scores[locale] > bestScore) {
      best = locale;
      bestScore = scores[locale];
    }
  }
  return best;
}

/**
 * Normalise mixed-language user input (typed notes or dictation) into the
 * target locale while preserving the verbatim original. Technical identifiers
 * and dates are kept intact; if a phrase has no offline translation the user's
 * phrasing is kept rather than discarded.
 */
const VOICE_CODE: Readonly<Record<SupportedLocale, 'en' | 'de' | 'fr'>> = {
  'en-US': 'en',
  'de-DE': 'de',
  'fr-FR': 'fr',
};

export function normalizeMixedLanguageInput(
  input: string,
  targetLocale: SupportedLocale,
): NormalizedLocalizedInput {
  const original = typeof input === 'string' ? input : '';
  const trimmed = original.replace(/\s+/g, ' ').trim();
  const scores = languageScores(trimmed);
  const activeLanguages = LOCALE_KEYS.filter((locale) => scores[locale] > 0);
  const sourceLocale = trimmed ? detectTextLocale(trimmed) : DEFAULT_LOCALE;
  const detailed = trimmed
    ? translateTextDetailed(trimmed, targetLocale)
    : { text: '', confidence: 0, matched: false };

  let normalized = trimmed;
  let confidence = 0;
  let translated = false;
  if (trimmed && sourceLocale === targetLocale) {
    normalized = trimmed;
    confidence = 1;
  } else if (trimmed && detailed.matched) {
    normalized = normalizeSurface(detailed.text);
    confidence = detailed.confidence;
    translated = normalized !== trimmed;
  } else if (trimmed) {
    // Fall back to the bundled voice/task dictionary for generic notes and
    // dictation phrases (still 100% offline, same embedded asset family).
    const generic = translateLocally(trimmed, VOICE_CODE[sourceLocale], VOICE_CODE[targetLocale]);
    if (generic.text && normalizeSurface(generic.text) !== trimmed && generic.coverage > 0) {
      normalized = normalizeSurface(generic.text);
      translated = true;
      confidence = Math.min(1, Math.max(0, generic.confidence));
    } else {
      // Preserve the original user phrasing when no offline translation is safe.
      normalized = trimmed;
      confidence = 0;
    }
  }

  return {
    original,
    normalized,
    sourceLocale,
    targetLocale,
    translated,
    confidence: Math.round(confidence * 100) / 100,
    preservedTerms: trimmed ? extractPreservedTerms(trimmed) : [],
    mixed: activeLanguages.length > 1,
  };
}

/** Localise a structured task draft while keeping tags/ids and original text. */
export function localizeTaskDraft(
  task: Pick<Task, 'title' | 'description' | 'tags'> & Partial<Task>,
  targetLocale: SupportedLocale,
): Pick<Task, 'title' | 'description' | 'tags'> & Partial<Task> {
  return {
    ...task,
    title: translateText(task.title, targetLocale),
    description: translateText(task.description ?? '', targetLocale),
    tags: [...(task.tags ?? [])],
  };
}

// ── Local LLM instruction builder ────────────────────────────────────────────

/**
 * Build the deterministic instruction block the local LLM/AI stage receives.
 * It pins the target locale, the offline glossary and the schema-preservation
 * guardrails so every structured output is generated in the active language.
 */
export function buildLocalizedPromptInstruction(
  locale: SupportedLocale,
  context: string = 'macro-ai',
): string {
  const def = LOCALE_DEFINITIONS[locale] ?? LOCALE_DEFINITIONS[DEFAULT_LOCALE];
  const glossaryLines = AI_GLOSSARY.filter((term) => !term.keepLiteral)
    .slice(0, 10)
    .map(
      (term) => `- "${term.labels['en-US']}" => "${term.labels[locale] ?? term.labels['en-US']}"`,
    )
    .join('\n');
  return [
    `DeepWork local LLM instruction (${context})`,
    `Target locale: ${def.code} (${def.nativeName}). Detect the user's language preference or active session locale and generate every user-facing field in ${def.code}.`,
    'Translate goals, milestones, daily task breakdowns, Pomodoro labels, progress roll-ups, adaptive rescheduling notices and productivity tips using only the pre-bundled offline dictionaries and glossaries.',
    'Standardised DeepWork domain glossary:',
    glossaryLines,
    'Preserve internal relational IDs, Parent IDs, Session IDs, ISO 8601 timestamps, YYYY-MM-DD dates, schema keys and enum values language-agnostically and byte-for-byte.',
    'Keep JSON keys, field structure and numeric values unchanged. For mixed-language user input, normalise into the structured entity while preserving the original phrasing in the original field.',
    `Fallback guardrail: if a phrase is untranslated, ambiguous or a technical identifier, fall back to ${FALLBACK_LOCALE} for that value only without breaking schema integrity or confidence reporting.`,
    'Never call an online translation API, remote service or cloud fallback. All dictionaries are local and pre-loaded.',
  ].join('\n');
}

// ── Structured output localisers ─────────────────────────────────────────────

function localizeMilestone(milestone: GoalMilestone, locale: SupportedLocale): GoalMilestone {
  const title = translateText(milestone.title, locale);
  return title === milestone.title ? milestone : { ...milestone, title };
}

/** Localise a Goal without touching IDs, dates, enums or timestamps. */
export function localizeGoal(goal: Goal, locale: SupportedLocale): Goal {
  if (!goal) return goal;
  const name = translateText(goal.name, locale);
  const why = translateText(goal.why, locale);
  const breakdownNote = translateText(goal.breakdownNote, locale);
  const note = goal.frequency?.note ? translateText(goal.frequency.note, locale) : '';
  const milestones = (goal.milestones ?? []).map((milestone) =>
    localizeMilestone(milestone, locale),
  );
  const changed =
    name !== goal.name ||
    why !== goal.why ||
    breakdownNote !== goal.breakdownNote ||
    note !== (goal.frequency?.note ?? '') ||
    milestones.some((milestone, index) => milestone !== goal.milestones[index]);
  if (!changed) return goal;
  return {
    ...goal,
    name,
    why,
    breakdownNote,
    frequency: { ...goal.frequency, note },
    milestones,
  };
}

export interface GoalExtractionResultLike {
  candidates: Goal[];
  alignmentGrade: string;
  alignmentReading: string;
  immediatePriorities: Array<{
    rank: number;
    goalId: string;
    name: string;
    domain: string;
    score: number;
    reason: string;
  }>;
}

/** Localise a goal-extraction result (candidates, alignment reading, priorities). */
export function localizeGoalExtractionResult<T extends GoalExtractionResultLike>(
  result: T,
  locale: SupportedLocale,
): T {
  if (!result) return result;
  return {
    ...result,
    candidates: (result.candidates ?? []).map((goal) => localizeGoal(goal, locale)),
    alignmentGrade: translateText(result.alignmentGrade, locale),
    alignmentReading: translateText(result.alignmentReading, locale),
    immediatePriorities: (result.immediatePriorities ?? []).map((entry) => ({
      ...entry,
      name: translateText(entry.name, locale),
      reason:
        locale === 'en-US'
          ? entry.reason
          : entry.reason
              .split(' · ')
              .map((part) => matchCase(part.trim(), translateText(part.trim(), locale)))
              .join(' · '),
    })),
  } as T;
}

function localizePlanIssue(issue: PlanIssue, locale: SupportedLocale): PlanIssue {
  const message = translateText(issue.message, locale);
  const suggestion = translateText(issue.suggestion, locale);
  return message === issue.message && suggestion === issue.suggestion
    ? issue
    : { ...issue, message, suggestion };
}

function localizePlanValidation(
  validation: PlanValidation,
  locale: SupportedLocale,
): PlanValidation {
  if (!validation) return validation;
  const issues = validation.issues.map((issue) => localizePlanIssue(issue, locale));
  const errors = validation.errors.map((issue) => localizePlanIssue(issue, locale));
  const warnings = validation.warnings.map((issue) => localizePlanIssue(issue, locale));
  return { ...validation, issues, errors, warnings };
}

/** Localise one plan status chip (`On Track`, descriptions). */
export function localizePlanChip(chip: PlanChipInfo, locale: SupportedLocale): PlanChipInfo {
  if (!chip) return chip;
  const label = translateText(chip.label, locale);
  const description = translateText(chip.description, locale);
  return label === chip.label && description === chip.description
    ? chip
    : { ...chip, label, description };
}

function localizeGoalPlanItemWithMemo(
  item: GoalPlanItem,
  locale: SupportedLocale,
  memo: Map<string, GoalPlanItem>,
): GoalPlanItem {
  const cached = memo.get(item.id);
  if (cached) return cached;
  const name = translateText(item.name, locale);
  const parentName = translateText(item.parentName ?? '', locale);
  const dependencyNames = (item.dependencyNames ?? []).map((name) => translateText(name, locale));
  const issues = (item.issues ?? []).map((issue) => localizePlanIssue(issue, locale));
  const rollupIssues = (item.rollupIssues ?? []).map((issue) => localizePlanIssue(issue, locale));
  const validation = localizePlanValidation(item.validation, locale);
  const chip = localizePlanChip(item.chip, locale);
  const frequencyNote = item.frequency?.note
    ? translateText(item.frequency.note, locale)
    : item.frequency?.note;
  // Insert a placeholder first so cyclic references cannot recurse forever.
  const localised: GoalPlanItem = {
    ...item,
    name,
    parentName,
    dependencyNames,
    issues,
    rollupIssues,
    validation,
    chip,
    frequency: item.frequency ? { ...item.frequency, note: frequencyNote ?? '' } : item.frequency,
    children: [],
  };
  memo.set(item.id, localised);
  localised.children = (item.children ?? []).map((child) =>
    localizeGoalPlanItemWithMemo(child, locale, memo),
  );
  return localised;
}

/** Localise one goal plan while preserving plan item ids, edges and sessions. */
export function localizeGoalPlan(plan: GoalPlan, locale: SupportedLocale): GoalPlan {
  if (!plan) return plan;
  const memo = new Map<string, GoalPlanItem>();
  const roots = (plan.roots ?? []).map((item) => localizeGoalPlanItemWithMemo(item, locale, memo));
  const items = (plan.items ?? []).map((item) => localizeGoalPlanItemWithMemo(item, locale, memo));
  const leaves = (plan.leaves ?? []).map((item) =>
    localizeGoalPlanItemWithMemo(item, locale, memo),
  );
  return {
    ...plan,
    goal: localizeGoal(plan.goal, locale),
    parentGoalName: plan.parentGoalName
      ? translateText(plan.parentGoalName, locale)
      : plan.parentGoalName,
    roots,
    items,
    leaves,
    validation: localizePlanValidation(plan.validation, locale),
    chip: localizePlanChip(plan.chip, locale),
  };
}

/** Localise a full breakdown plan result (all plans, rows and lookup map). */
export function localizeBreakdownPlanResult(
  result: BreakdownPlanResult,
  locale: SupportedLocale,
): BreakdownPlanResult {
  if (!result) return result;
  const plans = result.plans.map((plan) => localizeGoalPlan(plan, locale));
  const planByGoalId = new Map(plans.map((plan) => [plan.goal.id, plan]));
  const rows: GoalPlanRow[] = result.rows.map((row) => ({
    ...row,
    plan: planByGoalId.get(row.plan.goal.id) ?? localizeGoalPlan(row.plan, locale),
  }));
  const allItems = plans.flatMap((plan) => plan.items);
  return { ...result, plans, rows, planByGoalId, allItems };
}

function localizeDailyIssue(issue: DailyIssue, locale: SupportedLocale): DailyIssue {
  const message = translateText(issue.message, locale);
  const suggestion = translateText(issue.suggestion, locale);
  return message === issue.message && suggestion === issue.suggestion
    ? issue
    : { ...issue, message, suggestion };
}

/** Localise a daily Pomodoro breakdown (labels, status chips, quadrant cells, issues). */
export function localizeDailyBreakdown(
  result: DailyBreakdownResult,
  locale: SupportedLocale,
): DailyBreakdownResult {
  if (!result) return result;
  const sessionMap = new Map<string, DailyFocusSession>();
  const sessions = result.sessions.map((session) => {
    const localised: DailyFocusSession = {
      ...session,
      title: translateText(session.title, locale),
      parentTitle: translateText(session.parentTitle, locale),
      statusLabel: translateText(session.statusLabel, locale),
      issues: (session.issues ?? []).map((issue) => localizeDailyIssue(issue, locale)),
    };
    sessionMap.set(session.sessionId, localised);
    return localised;
  });
  const issues = result.issues.map((issue) => localizeDailyIssue(issue, locale));
  const validation = {
    ...result.validation,
    issues,
    errors: result.validation.errors.map((issue) => localizeDailyIssue(issue, locale)),
    warnings: result.validation.warnings.map((issue) => localizeDailyIssue(issue, locale)),
  };
  const sprints: DailySprint[] = result.sprints.map((sprint) => ({
    ...sprint,
    title: translateText(sprint.title, locale),
    statusLabel: translateText(sprint.statusLabel, locale),
    sessions: sprint.sessions.map((session) => sessionMap.get(session.sessionId) ?? session),
    issues: sprint.issues.map((issue) => localizeDailyIssue(issue, locale)),
    validation: {
      ...sprint.validation,
      issues: sprint.validation.issues.map((issue) => localizeDailyIssue(issue, locale)),
      errors: sprint.validation.errors.map((issue) => localizeDailyIssue(issue, locale)),
      warnings: sprint.validation.warnings.map((issue) => localizeDailyIssue(issue, locale)),
    },
  }));
  const matrix: DailyPriorityQuadrant[] = result.matrix.map((cell) => ({
    ...cell,
    label: translateText(cell.label, locale),
    description: translateText(cell.description, locale),
    sessions: cell.sessions.map((session) => sessionMap.get(session.sessionId) ?? session),
  }));
  return { ...result, sessions, sprints, matrix, issues, validation };
}

/** Localise a status chip (`To do`, `In progress`, `Completed`). */
export function localizeDailyStatusChip(
  chip: DailyStatusChip,
  locale: SupportedLocale,
): DailyStatusChip {
  return {
    ...chip,
    label: translateText(chip.label, locale),
    description: translateText(chip.description, locale),
  };
}

function localizeProgressStatus(
  chip: ProgressStatusChip,
  locale: SupportedLocale,
): ProgressStatusChip {
  return {
    ...chip,
    label: translateText(chip.label, locale),
    description: translateText(chip.description, locale),
  };
}

function localizeForecast(
  forecast: VelocityProjection,
  locale: SupportedLocale,
): VelocityProjection {
  return { ...forecast, recommendation: translateText(forecast.recommendation, locale) };
}

function localizePeriodLabel(
  period: { key: string; label: string },
  locale: SupportedLocale,
): string {
  if (locale !== 'en-US') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(period.key)) {
      const date = new Date(
        Number(period.key.slice(0, 4)),
        Number(period.key.slice(5, 7)) - 1,
        Number(period.key.slice(8, 10)),
      );
      return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
    }
    if (/^\d{4}-\d{2}$/.test(period.key)) {
      const date = new Date(Number(period.key.slice(0, 4)), Number(period.key.slice(5, 7)) - 1, 1);
      return new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(date);
    }
  }
  return translateText(period.label, locale);
}

function localizeVelocityPeriodLabels<T extends { key: string; label: string }>(
  periods: T[],
  locale: SupportedLocale,
): T[] {
  return periods.map((period) => ({ ...period, label: localizePeriodLabel(period, locale) }));
}

function localizeEntityAnalytics(
  entity: ProgressEntityAnalytics,
  locale: SupportedLocale,
  memo: Map<string, ProgressEntityAnalytics>,
): ProgressEntityAnalytics {
  const cached = memo.get(entity.id);
  if (cached) return cached;
  const localised: ProgressEntityAnalytics = {
    ...entity,
    name: translateText(entity.name, locale),
    parentName: entity.parentName ? translateText(entity.parentName, locale) : entity.parentName,
    status: localizeProgressStatus(entity.status, locale),
    forecast: localizeForecast(entity.forecast, locale),
    weekly: localizeVelocityPeriodLabels(entity.weekly, locale),
    monthly: localizeVelocityPeriodLabels(entity.monthly, locale),
    velocity: {
      ...entity.velocity,
      weekly: localizeVelocityPeriodLabels(entity.velocity.weekly, locale),
    },
    bottleneck: entity.bottleneck ? translateText(entity.bottleneck, locale) : entity.bottleneck,
  };
  memo.set(entity.id, localised);
  return localised;
}

function localizeGoalAnalytics(
  ga: GoalProgressAnalytics,
  locale: SupportedLocale,
  memo: Map<string, ProgressEntityAnalytics>,
): GoalProgressAnalytics {
  return {
    ...ga,
    goal: localizeGoal(ga.goal, locale),
    entity: localizeEntityAnalytics(ga.entity, locale, memo),
    items: ga.items.map((item) => localizeEntityAnalytics(item, locale, memo)),
    leaves: ga.leaves.map((item) => localizeEntityAnalytics(item, locale, memo)),
  };
}

function localizeChartSlice<T extends { label: string; display?: string }>(
  slice: T,
  locale: SupportedLocale,
): T {
  const withKey = slice as T & { key?: string };
  const label =
    typeof withKey.key === 'string'
      ? localizePeriodLabel({ key: withKey.key, label: slice.label }, locale)
      : translateText(slice.label, locale);
  const result: T & { secondaryDisplay?: unknown } = { ...slice, label };
  if (typeof (slice as { display?: unknown }).display === 'string') {
    result.display = translateText((slice as { display: string }).display, locale);
  }
  const secondary = (slice as { secondaryDisplay?: unknown }).secondaryDisplay;
  if (typeof secondary === 'string') {
    result.secondaryDisplay = translateText(secondary, locale);
  }
  return result;
}

function localizeBottleneck(bottleneck: Bottleneck, locale: SupportedLocale): Bottleneck {
  return {
    ...bottleneck,
    message: translateText(bottleneck.message, locale),
    suggestion: translateText(bottleneck.suggestion, locale),
  };
}

/** Localise the progress dashboard: chips, roll-ups, chart labels, bottlenecks. */
export function localizeProgressDashboard(
  dashboard: ProgressDashboard,
  locale: SupportedLocale,
): ProgressDashboard {
  if (!dashboard) return dashboard;
  const memo = new Map<string, ProgressEntityAnalytics>();
  const goals = dashboard.goals.map((ga) => localizeGoalAnalytics(ga, locale, memo));
  const tasks = dashboard.tasks.map((ta) => ({
    ...ta,
    entity: localizeEntityAnalytics(ta.entity, locale, memo),
  }));
  const goalAnalyticsById: Record<string, ProgressEntityAnalytics> = {};
  for (const [id, entity] of Object.entries(dashboard.goalAnalyticsById ?? {})) {
    goalAnalyticsById[id] = localizeEntityAnalytics(entity, locale, memo);
  }
  const charts = {
    ...dashboard.charts,
    completionPie: dashboard.charts.completionPie.map((slice: PieSlice) =>
      localizeChartSlice(slice, locale),
    ),
    statusPie: dashboard.charts.statusPie.map((slice: PieSlice) =>
      localizeChartSlice(slice, locale),
    ),
    timeAllocationPie: dashboard.charts.timeAllocationPie.map((slice: PieSlice) =>
      localizeChartSlice(slice, locale),
    ),
    weeklyDeepWorkBars: dashboard.charts.weeklyDeepWorkBars.map((bar: BarPoint) =>
      localizeChartSlice(bar, locale),
    ),
    velocityBars: dashboard.charts.velocityBars.map((bar: BarPoint) =>
      localizeChartSlice(bar, locale),
    ),
  };
  return {
    ...dashboard,
    macro: {
      ...dashboard.macro,
      weeklyHours: localizeVelocityPeriodLabels(
        dashboard.macro.weeklyHours,
        locale,
      ) as typeof dashboard.macro.weeklyHours,
      monthlyHours: localizeVelocityPeriodLabels(
        dashboard.macro.monthlyHours,
        locale,
      ) as typeof dashboard.macro.monthlyHours,
      weeklyVelocity: localizeVelocityPeriodLabels(dashboard.macro.weeklyVelocity, locale),
    },
    goals,
    tasks,
    charts,
    bottlenecks: dashboard.bottlenecks.map((entry) => localizeBottleneck(entry, locale)),
    goalAnalyticsById,
  };
}

function localizedTip(tip: ProductivityTip, locale: SupportedLocale): ProductivityTip {
  if (locale === 'en-US') {
    const translated = translateText(tip.title, locale);
    return translated === tip.title ? tip : { ...tip, title: translated };
  }
  const dict = AI_TIP_TRANSLATIONS[locale];
  const data: LocalizedTipData | undefined = dict?.[tip.id];
  if (!data) {
    return {
      ...tip,
      title: translateText(tip.title, locale),
      summary: translateText(tip.summary, locale),
      evidence: translateText(tip.evidence, locale),
      action: translateText(tip.action, locale),
    };
  }
  return { ...tip, ...data };
}

/** Localise productivity tips (title, summary, evidence, action and ranking reason). */
export function localizeProductivityTips<T extends ProductivityTip>(
  tips: readonly T[],
  locale: SupportedLocale,
): T[] {
  return tips.map((tip) => {
    const localised = localizedTip(tip, locale) as T;
    if ('reason' in tip && typeof (tip as { reason?: unknown }).reason === 'string') {
      return {
        ...localised,
        reason: translateText((tip as unknown as RankedTip).reason, locale),
      };
    }
    return localised;
  });
}

/** Localise an adaptive rescheduling proposal (reasons, notes, summary, shift titles). */
export function localizeRescheduleProposal(
  proposal: RescheduleProposal,
  locale: SupportedLocale,
): RescheduleProposal {
  if (!proposal) return proposal;
  const changes: RescheduleChange[] = proposal.changes.map((change) => ({
    ...change,
    itemName: translateText(change.itemName, locale),
    note: translateRescheduleChangeNote(change.note, locale),
  }));
  return {
    ...proposal,
    goalName: translateText(proposal.goalName, locale),
    reasons: proposal.reasons.map((reason) => translateText(reason, locale)),
    milestoneShifts: proposal.milestoneShifts.map((shift) => ({
      ...shift,
      title: translateText(shift.title, locale),
    })),
    changes,
    summary: translateText(proposal.summary, locale),
  };
}

/** Localise a task deadline shift reason while keeping dates and ids. */
export function localizeTaskDeadlineShift(
  shift: TaskDeadlineShift,
  locale: SupportedLocale,
): TaskDeadlineShift {
  return {
    ...shift,
    title: translateText(shift.title, locale),
    reason: translateText(shift.reason, locale),
  };
}

/** Localise an applied reschedule audit record's summary and labels. */
export function localizeAppliedReschedule(
  record: AppliedReschedule,
  locale: SupportedLocale,
): AppliedReschedule {
  if (!record) return record;
  const summary = translateAppliedSummary(record.summary, locale);
  return {
    ...record,
    summary,
    goalAdjustments: record.goalAdjustments.map((item) => ({
      ...item,
      goalName: translateText(item.goalName, locale),
    })),
    taskAdjustments: record.taskAdjustments.map((item) => ({
      ...item,
      title: translateText(item.title, locale),
    })),
  };
}

function translateAppliedSummary(summary: string, locale: SupportedLocale): string {
  if (locale === 'en-US') return summary;
  const separator = / [·—-] /;
  if (separator.test(summary)) {
    return summary
      .split(separator)
      .map((part) => translateText(part.trim(), locale))
      .join(' - ');
  }
  return translateText(summary, locale);
}

/** Localise a proactive check-in message. */
export function localizeCheckInMessage(
  message: CheckInMessage,
  locale: SupportedLocale,
): CheckInMessage {
  let body = translateText(message.body, locale);
  if (locale !== 'en-US' && message.kind === 'reschedule') {
    const match = /^([\s\S]+) \((\d{4}-\d{2}-\d{2})\)\.$/.exec(normalizeSurface(message.body));
    if (match) {
      body = `${translateAppliedSummary(match[1], locale)} (${match[2]}).`;
    }
  }
  return {
    ...message,
    title: translateText(message.title, locale),
    body,
    entityName: message.entityName ? translateText(message.entityName, locale) : message.entityName,
  };
}

/** Localise a proactive notification trigger. */
export function localizeProgressTrigger(
  trigger: ProgressTrigger,
  locale: SupportedLocale,
): ProgressTrigger {
  return {
    ...trigger,
    title: translateText(trigger.title, locale),
    body: translateText(trigger.body, locale),
    entityName: trigger.entityName ? translateText(trigger.entityName, locale) : trigger.entityName,
    reason: translateText(trigger.reason, locale),
  };
}

/** Localise a tailored suggestion / feedback refinement. */
export function localizeSuggestion<T extends TailoredSuggestion | FeedbackRefinement>(
  suggestion: T,
  locale: SupportedLocale,
): T {
  return {
    ...suggestion,
    title: translateText(suggestion.title, locale),
    rationale: translateText(suggestion.rationale, locale),
  };
}

/** Convert an English value into the exact localised glossary term. */
export function localizeGlossaryTerm(termId: string, locale: SupportedLocale): string {
  const id = termId.replace(/^glossary\./, '');
  const bucket = exactIndex.get(normalizeAiPhraseKey(id));
  if (bucket) return bucket.translations[locale] ?? bucket.translations[FALLBACK_LOCALE] ?? termId;
  const glossary = AI_GLOSSARY.find((term) => term.id === id);
  return glossary?.labels[locale] ?? glossary?.labels[FALLBACK_LOCALE] ?? termId;
}

/** Render a localised number using locale separators (used by AI labels). */
export function localizeMetricValue(value: number, locale: SupportedLocale, digits = 1): string {
  return formatLocaleDecimal(value, locale, digits);
}

/** Convenience: localise a percentage metric as an integer percent string. */
export function localizeMetricPercent(value: number, locale: SupportedLocale): string {
  return `${formatLocaleNumber(Math.round(value), locale)} %`;
}
