import {
  VOICE_LANGUAGE_CODES,
  VOICE_VOCABULARY_KINDS,
  type VoiceLanguageCode,
  type VoiceVocabularyEntry,
  type VoiceVocabularyKind,
} from '../models/voice.model';

/**
 * Custom vocabulary and domain adaptation for local speech recognition.
 *
 * DeepWork already has its own jargon — DeepWork, Pomodoro, Eisenhower Matrix,
 * quadrants, breakdown, reschedule — and a user's projects add more. Entries
 * are turned into weighted bias tokens for the local language model and into
 * deterministic whole-phrase corrections after transcription.
 */

interface BuiltInTerm {
  term: string;
  variants: string[];
  weight: number;
  kind: VoiceVocabularyKind;
}

export const BUILT_IN_VOCABULARY_TERMS: ReadonlyArray<BuiltInTerm> = [
  {
    term: 'DeepWork',
    variants: ['deep work app', 'deep work', 'deep-work'],
    weight: 10,
    kind: 'deepwork',
  },
  {
    term: 'Pomodoro',
    variants: ['pomodoro timer', 'pomodoro technique'],
    weight: 9,
    kind: 'deepwork',
  },
  {
    term: 'Eisenhower Matrix',
    variants: ['eisenhower matrix', 'eisenhower'],
    weight: 9,
    kind: 'deepwork',
  },
  { term: 'Do First', variants: ['do first quadrant', 'q1 do first'], weight: 7, kind: 'deepwork' },
  { term: 'Schedule', variants: ['schedule quadrant', 'q2 schedule'], weight: 6, kind: 'deepwork' },
  { term: 'Delegate', variants: ['delegate quadrant', 'q3 delegate'], weight: 6, kind: 'deepwork' },
  {
    term: 'Eliminate',
    variants: ['eliminate quadrant', 'q4 eliminate'],
    weight: 6,
    kind: 'deepwork',
  },
  { term: 'deep work', variants: ['deep-work session'], weight: 8, kind: 'deepwork' },
  { term: 'focus session', variants: ['focus sessions'], weight: 7, kind: 'deepwork' },
  { term: 'breakdown', variants: ['break down', 'task breakdown'], weight: 7, kind: 'deepwork' },
  { term: 'milestone', variants: ['mile stone', 'mill stone'], weight: 7, kind: 'deepwork' },
  { term: 'reschedule', variants: ['re schedule', 'rescheduling'], weight: 7, kind: 'deepwork' },
  { term: 'quick add', variants: ['quick-add', 'quick add task'], weight: 6, kind: 'deepwork' },
  { term: 'mini widget', variants: ['mini-widget'], weight: 5, kind: 'deepwork' },
  { term: 'task board', variants: ['task-board'], weight: 5, kind: 'deepwork' },
  {
    term: 'progress check-in',
    variants: ['progress check in', 'check-in'],
    weight: 5,
    kind: 'deepwork',
  },
  { term: 'vocabulary', variants: ['vocab'], weight: 4, kind: 'technical' },
  {
    term: 'transcription',
    variants: ['transcription', 'transcript'],
    weight: 4,
    kind: 'technical',
  },
];

const KIND_VALUES = new Set<VoiceVocabularyKind>(VOICE_VOCABULARY_KINDS.map((entry) => entry.kind));
const MAX_VOCABULARY_ENTRIES = 200;
const MAX_VARIANTS = 8;
const PRIVATE_USE = /[\uE000-\uF8FF]/g;

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

/** Fresh copies of the built-in DeepWork vocabulary. */
export function builtInVocabularyEntries(): VoiceVocabularyEntry[] {
  return BUILT_IN_VOCABULARY_TERMS.map((term) => ({
    id: `builtin:${slug(term.term)}`,
    term: term.term,
    weight: term.weight,
    kind: term.kind,
    language: 'en' as VoiceLanguageCode,
    variants: [...term.variants],
    builtIn: true,
  }));
}

function normalizeTerm(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(PRIVATE_USE, '').replace(/\s+/g, ' ').trim().slice(0, 64);
}

/** Validate one vocabulary entry from persisted state or a form. */
export function sanitizeVocabularyEntry(
  raw: unknown,
  index = 0,
  builtIn = false,
): VoiceVocabularyEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<VoiceVocabularyEntry>;
  const term = normalizeTerm(candidate.term);
  if (!term) return null;
  const weightInput =
    typeof candidate.weight === 'number' && Number.isFinite(candidate.weight)
      ? Math.round(candidate.weight)
      : 6;
  const weight = Math.min(10, Math.max(1, weightInput));
  const kind = KIND_VALUES.has(candidate.kind as VoiceVocabularyKind)
    ? (candidate.kind as VoiceVocabularyKind)
    : 'custom';
  const language = VOICE_LANGUAGE_CODES.includes(candidate.language as VoiceLanguageCode)
    ? (candidate.language as VoiceLanguageCode)
    : 'en';
  const variants: string[] = [];
  const seenVariants = new Set<string>();
  if (Array.isArray(candidate.variants)) {
    for (const item of candidate.variants) {
      const variant = normalizeTerm(item);
      const key = variant.toLowerCase();
      if (!variant || key === term.toLowerCase() || seenVariants.has(key)) continue;
      seenVariants.add(key);
      variants.push(variant);
      if (variants.length >= MAX_VARIANTS) break;
    }
  }
  const id =
    typeof candidate.id === 'string' && candidate.id.trim()
      ? candidate.id.trim().slice(0, 100)
      : `vocab:${slug(term) || 'term'}:${index}`;
  return { id, term, weight, kind, language, variants, builtIn };
}

/** Sanitise persisted user vocabulary: valid entries only, unique terms, capped. */
export function sanitizeVocabulary(raw: unknown): VoiceVocabularyEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: VoiceVocabularyEntry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && result.length < MAX_VOCABULARY_ENTRIES; i++) {
    const entry = sanitizeVocabularyEntry(raw[i], i, false);
    if (!entry) continue;
    const key = entry.term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return result;
}

/**
 * Built-in terms plus the user's own, with user entries replacing a built-in
 * term of the same name so editing its weight or variants takes effect.
 */
export function allVocabularyEntries(
  userEntries: ReadonlyArray<VoiceVocabularyEntry>,
): VoiceVocabularyEntry[] {
  const merged = new Map<string, VoiceVocabularyEntry>();
  for (const entry of builtInVocabularyEntries()) merged.set(entry.term.toLowerCase(), entry);
  for (const entry of userEntries) {
    if (!entry || entry.builtIn) continue;
    const key = entry.term.toLowerCase();
    const builtIn = merged.get(key);
    merged.set(key, builtIn ? { ...entry, id: builtIn.id, builtIn: true } : entry);
  }
  return [...merged.values()];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Correct known mis-recognitions and casing using whole-phrase matching.
 *
 * Replacements are parked behind private-use placeholders while the pass runs,
 * so one entry's canonical spelling can never be rewritten by another entry.
 */
export function applyVocabularyCorrections(
  text: string,
  entries: ReadonlyArray<VoiceVocabularyEntry>,
): { text: string; corrections: string[] } {
  if (!text.trim() || entries.length === 0) return { text, corrections: [] };

  const pairs: Array<{ from: string; to: string }> = [];
  const seenFrom = new Set<string>();
  for (const entry of entries) {
    const target = normalizeTerm(entry.term);
    if (!target) continue;
    for (const variant of entry.variants ?? []) {
      const from = normalizeTerm(variant);
      const key = from.toLowerCase();
      if (!from || key === target.toLowerCase() || seenFrom.has(key)) continue;
      seenFrom.add(key);
      pairs.push({ from, to: target });
    }
  }
  pairs.sort((a, b) => b.from.length - a.from.length || a.from.localeCompare(b.from));

  let working = text;
  const replacements: Array<{ token: string; to: string; label: string }> = [];
  for (const pair of pairs) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(pair.from)}(?![\\p{L}\\p{N}])`,
      'giu',
    );
    if (!pattern.test(working)) continue;
    const token = `\uE000${replacements.length}\uE001`;
    working = working.replace(pattern, token);
    replacements.push({ token, to: pair.to, label: `${pair.from} → ${pair.to}` });
  }

  const corrections: string[] = [];
  for (const replacement of replacements) {
    if (working.includes(replacement.token)) {
      working = working.split(replacement.token).join(replacement.to);
      corrections.push(replacement.label);
    }
  }
  return { text: working, corrections };
}

export interface VocabularyBiasToken {
  token: string;
  weight: number;
  kind: VoiceVocabularyKind;
}

/**
 * Weighted tokens handed to the local language model as a biasing prompt.
 * Deterministic order: strongest weight first, then alphabetical.
 */
export function buildVocabularyBiasTokens(
  entries: ReadonlyArray<VoiceVocabularyEntry>,
): VocabularyBiasToken[] {
  const seen = new Set<string>();
  const tokens: VocabularyBiasToken[] = [];
  for (const entry of entries) {
    const term = normalizeTerm(entry.term);
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    tokens.push({ token: term, weight: entry.weight, kind: entry.kind });
  }
  return tokens.toSorted((a, b) => b.weight - a.weight || a.token.localeCompare(b.token));
}

/**
 * Compact comma-separated prompt built from the strongest vocabulary terms.
 *
 * Keeps the highest-weight terms first and stays within `maxChars`, which is
 * small enough for Whisper's 224-token prompt budget without crowding out the
 * decoder context.
 */
export function buildVocabularyBiasPrompt(
  entries: ReadonlyArray<VoiceVocabularyEntry>,
  maxChars = 400,
): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return '';
  const parts: string[] = [];
  let length = 0;
  for (const entry of buildVocabularyBiasTokens(entries)) {
    const separator = parts.length > 0 ? 2 : 0;
    if (length + separator + entry.token.length > maxChars) break;
    parts.push(entry.token);
    length += separator + entry.token.length;
  }
  return parts.join(', ');
}

const GENERIC_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'from',
  'into',
  'today',
  'tomorrow',
  'week',
  'weekend',
  'task',
  'tasks',
  'goal',
  'goals',
  'project',
  'plan',
  'review',
  'finish',
  'complete',
  'create',
  'write',
  'read',
  'call',
  'send',
  'check',
  'prepare',
  'start',
  'make',
  'my',
  'new',
  'draft',
  'final',
  'notes',
  'note',
  'meeting',
  'report',
  'update',
  'follow',
  'about',
  'after',
  'before',
  'next',
  'high',
  'low',
  'medium',
  'priority',
  'morning',
  'evening',
  'daily',
  'weekly',
  'monthly',
]);

/**
 * Suggest custom vocabulary from the words that keep appearing in task titles
 * and goal names — project names, product codenames, acronyms and jargon.
 */
export function extractVocabularySuggestions(
  tasks: ReadonlyArray<{ title: string }>,
  goals: ReadonlyArray<{ name: string }>,
  existingTerms: ReadonlyArray<string> = [],
  limit = 12,
): VoiceVocabularyEntry[] {
  const existing = new Set(existingTerms.map((term) => term.trim().toLowerCase()).filter(Boolean));
  const counts = new Map<string, { count: number; original: string; capitalized: boolean }>();
  const texts = [...tasks.map((task) => task.title), ...goals.map((goal) => goal.name)];

  for (const text of texts) {
    for (const match of (text ?? '').matchAll(/[\p{L}\p{M}][\p{L}\p{M}\p{N}+#._-]*/gu)) {
      const word = match[0].replace(/[._-]+$/g, '');
      const key = word.toLowerCase();
      if (word.length < 3 || word.length > 40 || GENERIC_WORDS.has(key) || existing.has(key))
        continue;
      if (/^\p{N}+$/u.test(word)) continue;
      const current = counts.get(key);
      const capitalized = /^\p{Lu}/u.test(word) || /[A-Z]{2,}/.test(word);
      if (current) {
        current.count++;
        if (capitalized) current.capitalized = true;
      } else {
        counts.set(key, { count: 1, original: word, capitalized });
      }
    }
  }

  const ranked = [...counts.entries()]
    .filter(([, info]) => info.capitalized || info.count > 1 || info.original.length >= 5)
    .toSorted(
      (a, b) =>
        b[1].count - a[1].count ||
        Number(b[1].capitalized) - Number(a[1].capitalized) ||
        b[0].length - a[0].length ||
        a[0].localeCompare(b[0]),
    )
    .slice(0, Math.max(0, Math.floor(limit)));

  return ranked.map(([, info], index) => {
    const term = info.capitalized
      ? info.original[0].toUpperCase() + info.original.slice(1)
      : info.original;
    const kind: VoiceVocabularyKind = /^[\p{Lu}\p{N}]{2,}$/u.test(info.original)
      ? 'technical'
      : 'project';
    return {
      id: `suggested:${slug(term) || 'term'}:${index}`,
      term,
      weight: Math.min(8, 5 + Math.max(0, info.count - 1)),
      kind,
      language: 'en',
      variants: [],
      builtIn: false,
    };
  });
}
