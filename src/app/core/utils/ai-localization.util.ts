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
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ hat eine ungültige Schätzung (${m[2]} Min.).`
        : locale === 'fr-FR'
          ? `« ${m[1]} » a une estimation invalide (${m[2]} min).`
          : null,
  },
  {
    pattern: /^Parent (.+) for "([\s\S]+?)" is missing or invalid\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Parent-ID ${m[1]} für „${m[2]}“ fehlt oder ist ungültig.`
        : locale === 'fr-FR'
          ? `L’ID parent ${m[1]} pour « ${m[2]} » est manquante ou invalide.`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" has no Parent ID linking it to a macro objective\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ hat keine Parent-ID, die es mit einem Makroziel verbindet.`
        : locale === 'fr-FR'
          ? `« ${m[1]} » n’a pas d’ID parent la reliant à un objectif macro.`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" depends on its own Session ID (.+)\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ hängt von seiner eigenen Session-ID ${m[2]} ab.`
        : locale === 'fr-FR'
          ? `« ${m[1]} » dépend de sa propre ID de session ${m[2]}.`
          : null,
  },
  {
    pattern: /^Dependency ID (.+) for "([\s\S]+?)" does not exist\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Abhängigkeits-ID ${m[1]} für „${m[2]}“ existiert nicht.`
        : locale === 'fr-FR'
          ? `L’ID de dépendance ${m[1]} pour « ${m[2]} » n’existe pas.`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" is waiting on (.+), which is not \[COMPLETED\]\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ wartet auf ${m[2]}, das nicht [ERLEDIGT] ist.`
        : locale === 'fr-FR'
          ? `« ${m[1]} » attend ${m[2]}, qui n’est pas [TERMINÉ].`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" is already \[COMPLETED\]\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ ist bereits [ERLEDIGT].`
        : locale === 'fr-FR'
          ? `« ${m[1]} » est déjà [TERMINÉ].`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" runs (\d+) minutes without a mandatory (\d+)-minute break\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ läuft ${m[2]} Minuten ohne die vorgeschriebene ${m[3]}-Minuten-Pause.`
        : locale === 'fr-FR'
          ? `« ${m[1]} » dure ${m[2]} minutes sans la pause obligatoire de ${m[3]} minutes.`
          : null,
  },
  {
    pattern: /^"([\s\S]+?)" \(([\d:]+)-([\d:]+)\) sits outside the planner day window\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `„${m[1]}“ (${m[2]}-${m[3]}) liegt außerhalb des Tagesfensters des Planers.`
        : locale === 'fr-FR'
          ? `« ${m[1]} » (${m[2]}-${m[3]}) se trouve hors de la fenêtre journalière du planificateur.`
          : null,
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
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} dauert ${m[2]} % länger als geschätzt (${m[3]} geplant vs. ${m[4]} tatsächlich).`
        : locale === 'fr-FR'
          ? `${m[1]} prend ${m[2]} % de plus que prévu (${m[3]} prévus contre ${m[4]} réels).`
          : null,
  },
  {
    pattern: /^([\s\S]+?) is overdue\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `${m[1]} ist überfällig.`
        : locale === 'fr-FR'
          ? `${m[1]} est en retard.`
          : null,
  },
  {
    pattern: /^Protect (.+)\/week or trim scope so the projection returns to target\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Schützen Sie ${m[1]}/Woche oder kürzen Sie den Umfang, damit die Prognose wieder auf das Ziel zuläuft.`
        : locale === 'fr-FR'
          ? `Protégez ${m[1]}/semaine ou réduisez le périmètre pour ramener la projection sur la cible.`
          : null,
  },
  {
    pattern: /^Complete - (.+) delivered\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Abgeschlossen - ${m[1]} geliefert.`
        : locale === 'fr-FR'
          ? `Terminé - ${m[1]} livrés.`
          : null,
  },
  {
    pattern:
      /^Target passed (\d+) days? ago - needs (.+)\/week\. Reschedule the remaining work or narrow the scope\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Ziel lag vor ${m[1]} ${m[1] === '1' ? 'Tag' : 'Tagen'} zurück - benötigt ${m[2]}/Woche. Planen Sie die verbleibende Arbeit neu oder verkleinern Sie den Umfang.`
        : locale === 'fr-FR'
          ? `Cible dépassée depuis ${m[1]} ${m[1] === '1' ? 'jour' : 'jours'} - nécessite ${m[2]}/semaine. Replanifiez le travail restant ou réduisez le périmètre.`
          : null,
  },
  {
    pattern:
      /^Needs (.+)\/week \((current|planned) pace (.+)\/week\)\. Projected (\d+) days? late - trim scope or extend the target to (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) => {
      const pace = m[2].toLowerCase() === 'current';
      if (locale === 'de-DE') {
        return `Benötigt ${m[1]}/Woche (${pace ? 'aktuelles' : 'geplantes'} Tempo ${m[3]}/Woche). Prognose ${m[4]} ${m[4] === '1' ? 'Tag' : 'Tage'} zu spät - Umfang kürzen oder das Ziel verlängern bis ${m[5]}.`;
      }
      if (locale === 'fr-FR') {
        return `Nécessite ${m[1]}/semaine (rythme ${pace ? 'actuel' : 'prévu'} ${m[3]}/semaine). Projection ${m[4]} ${m[4] === '1' ? 'jour' : 'jours'} en retard - réduisez le périmètre ou prolongez la cible jusqu’au ${m[5]}.`;
      }
      return null;
    },
  },
  {
    pattern: /^On pace at (.+)\/week - keep (.+)\/week to finish by (\d{4}-\d{2}-\d{2})\.$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Im Tempo mit ${m[1]}/Woche - halten Sie ${m[2]}/Woche, um bis ${m[3]} fertig zu werden.`
        : locale === 'fr-FR'
          ? `Dans les temps à ${m[1]}/semaine - gardez ${m[2]}/semaine pour finir avant le ${m[3]}.`
          : null,
  },
  // Adaptive rescheduling notices.
  {
    pattern:
      /^(.+?) \((.+?) - (.+?)\) (?:removes|reduces capacity to (\d+)% and removes) ([\d.,]+) focus days? from the remaining window\.$/i,
    render: (m, locale) => {
      const capacity = m[4];
      const label = translateText(m[1], locale);
      if (locale === 'de-DE') {
        const verb = capacity
          ? `reduziert die Kapazität auf ${capacity} % und entfernt`
          : 'entfernt';
        return `${label} (${m[2]} - ${m[3]}) ${verb} ${m[5]} ${m[5] === '1' ? 'Fokustag' : 'Fokustage'} aus dem verbleibenden Zeitfenster.`;
      }
      if (locale === 'fr-FR') {
        const verb = capacity ? `réduit la capacité à ${capacity} % et retire` : 'retire';
        return `${label} (${m[2]} - ${m[3]}) ${verb} ${m[5]} ${m[5] === '1' ? 'jour de concentration' : 'jours de concentration'} de la fenêtre restante.`;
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
      if (locale === 'de-DE') {
        return `„${m[1]}“ von ${m[2]} auf ${m[3]} verschieben (+${m[4]} ${m[4] === '1' ? 'Tag' : 'Tage'}); ${m[5]} ${m[5] === '1' ? 'Planungselement' : 'Planungselemente'} aktualisiert, ${m[6]} ${m[6] === '1' ? 'Sitzung' : 'Sitzungen'} verschoben, ${m[7]} ${m[7] === '1' ? 'abgeschlossener Block' : 'abgeschlossene Blöcke'} unverändert erhalten.${suffix}`;
      }
      if (locale === 'fr-FR') {
        return `Déplacer « ${m[1]} » du ${m[2]} au ${m[3]} (+${m[4]} ${m[4] === '1' ? 'jour' : 'jours'}) ; ${m[5]} ${m[5] === '1' ? 'élément de plan' : 'éléments de plan'} mis à jour, ${m[6]} ${m[6] === '1' ? 'session' : 'sessions'} déplacée${m[6] === '1' ? '' : 's'}, ${m[7]} ${m[7] === '1' ? 'bloc terminé' : 'blocs terminés'} conservé${m[7] === '1' ? '' : 's'} intact${m[7] === '1' ? '' : 's'}.${suffix}`;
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
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Als Nächstes: ${m[1]}. Beginnen Sie mit einem ${m[2]}-Minuten-Block.`
        : locale === 'fr-FR'
          ? `Ensuite : ${m[1]}. Commencez par un bloc de ${m[2]} minutes.`
          : null,
  },
  {
    pattern: /^Milestone check-in: ([\s\S]+)$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Meilenstein-Rückblick: ${m[1]}`
        : locale === 'fr-FR'
          ? `Point sur le jalon : ${m[1]}`
          : null,
  },
  {
    pattern: /^Deadline risk: ([\s\S]+)$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Fristrisiko: ${m[1]}`
        : locale === 'fr-FR'
          ? `Risque d’échéance : ${m[1]}`
          : null,
  },
  {
    pattern: /^Daily check-in: ([\s\S]+)$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Täglicher Rückblick: ${m[1]}`
        : locale === 'fr-FR'
          ? `Point quotidien : ${m[1]}`
          : null,
  },
  {
    pattern: /^Task deadline: ([\s\S]+)$/i,
    render: (m, locale) =>
      locale === 'de-DE'
        ? `Aufgabenfrist: ${m[1]}`
        : locale === 'fr-FR'
          ? `Échéance de tâche : ${m[1]}`
          : null,
  },
  {
    pattern: /^Start: ([\s\S]+)$/i,
    render: (m, locale) =>
      locale === 'de-DE' ? `Starten: ${m[1]}` : locale === 'fr-FR' ? `Démarrer : ${m[1]}` : null,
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
];

function translateRescheduleChangeNote(note: string, locale: SupportedLocale): string {
  if (locale === 'en-US') return note;
  const trimmed = note.trim().replace(/\.$/, '');
  if (trimmed === 'Schedule refreshed for the adapted window') {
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

  // 1. Exact static phrase / glossary lookup.
  const exact = exactIndex.get(normalizeAiPhraseKey(surface));
  if (exact) {
    const translated = exact.translations[locale];
    if (!translated) return exact.translations[FALLBACK_LOCALE] ?? text;
    return normalizeAiPhraseKey(translated) === normalizeAiPhraseKey(surface) ? text : translated;
  }

  // 2. Placeholder templates (e.g. `Define the finish line for “{subject}”`).
  for (const template of compiledTemplates) {
    const match = template.regex.exec(surface);
    if (!match) continue;
    if (template.sourceLocale === locale) return text;
    const params: Record<string, string> = {};
    template.placeholders.forEach((name, index) => {
      params[name] = match[index + 1] ?? '';
    });
    const translated = template.bucket.translations[locale];
    if (!translated) continue;
    return applyTemplate(translated, params);
  }

  // 3. Dynamic AI notice patterns (pluralised sentences with IDs/dates).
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

  // 4. Mask IDs/dates/URLs, then translate known phrases longest-first.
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
      reason: translateText(entry.reason, locale),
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

function localizeVelocityPeriodLabels<T extends { key: string; label: string }>(
  periods: T[],
  locale: SupportedLocale,
): T[] {
  return periods.map((period) => ({ ...period, label: translateText(period.label, locale) }));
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
  return {
    ...slice,
    label: translateText(slice.label, locale),
    ...(typeof (slice as { display?: unknown }).display === 'string'
      ? { display: translateText((slice as { display: string }).display, locale) }
      : {}),
  };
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
  let summary = translateText(record.summary, locale);
  if (locale !== 'en-US' && summary === record.summary && / [·—-] /.test(record.summary)) {
    const separator = record.summary.includes(' - ') ? ' - ' : ' · ';
    summary = record.summary
      .split(separator)
      .map((part) => translateText(part.trim(), locale))
      .join(' - ');
  }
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

/** Localise a proactive check-in message. */
export function localizeCheckInMessage(
  message: CheckInMessage,
  locale: SupportedLocale,
): CheckInMessage {
  return {
    ...message,
    title: translateText(message.title, locale),
    body: translateText(message.body, locale),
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
