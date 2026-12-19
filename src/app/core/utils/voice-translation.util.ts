import {
  VOICE_LANGUAGES,
  type VoiceDictionaryEntry,
  type VoiceLanguageCode,
  type VoiceLanguageSource,
  type VoiceTranslationResult,
} from '../models/voice.model';
import { VOICE_DIACRITIC_HINTS, VOICE_DICTIONARY, VOICE_STOPWORDS } from './voice-dictionary.data';

/**
 * Deterministic offline translation and language detection.
 *
 * The dictionary is embedded in the app; lookups never leave memory. Phrases
 * are matched longest-first so "review the report" becomes one idiomatic unit
 * instead of three word-by-word guesses, and unknown words (names, numbers,
 * jargon) are preserved rather than mangled.
 */

const LATIN_LANGUAGES: ReadonlyArray<VoiceLanguageCode> = ['en', 'es', 'fr', 'de', 'pt'];
const NO_SPACE_LANGUAGES = new Set<VoiceLanguageCode>(['ja', 'zh']);

interface TextSegment {
  kind: 'word' | 'raw';
  text: string;
  lower: string;
}

interface TranslatedPiece {
  kind: 'word' | 'raw';
  text: string;
}

interface PhraseIndex {
  map: Map<string, VoiceDictionaryEntry>;
  maxWords: number;
}

const indexes = new Map<VoiceLanguageCode, PhraseIndex>();

/** Normalise text into the key shape used by the phrase index. */
export function normalizeDictionaryKey(text: string): string {
  return text.normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Split text into word tokens and the raw gaps (spaces, punctuation) between them. */
export function tokenizeTranslationText(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const pattern = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      const gap = text.slice(cursor, index);
      segments.push({ kind: 'raw', text: gap, lower: gap });
    }
    const token = match[0];
    segments.push({ kind: 'word', text: token, lower: normalizeDictionaryKey(token) });
    cursor = index + token.length;
  }
  if (cursor < text.length) {
    const tail = text.slice(cursor);
    segments.push({ kind: 'raw', text: tail, lower: tail });
  }
  return segments;
}

function indexFor(language: VoiceLanguageCode): PhraseIndex {
  const existing = indexes.get(language);
  if (existing) return existing;

  const map = new Map<string, VoiceDictionaryEntry>();
  let maxWords = 1;
  for (const entry of VOICE_DICTIONARY) {
    const translation = entry.translations[language];
    if (!translation.trim()) continue;
    const key = normalizeDictionaryKey(translation);
    if (!map.has(key)) map.set(key, entry);
    const wordCount = key.split(' ').filter(Boolean).length;
    if (wordCount > maxWords) maxWords = wordCount;
  }
  const index: PhraseIndex = { map, maxWords };
  indexes.set(language, index);
  return index;
}

/** Number of canonical concepts translated into a language (non-empty entries). */
export function dictionaryCoverageFor(language: VoiceLanguageCode): number {
  return VOICE_DICTIONARY.filter((entry) => entry.translations[language].trim().length > 0).length;
}

/** Every canonical `source → target` pair available in the embedded dictionary. */
export function dictionaryPairs(): Array<{ source: VoiceLanguageCode; target: VoiceLanguageCode }> {
  const pairs: Array<{ source: VoiceLanguageCode; target: VoiceLanguageCode }> = [];
  for (const source of VOICE_LANGUAGES) {
    for (const target of VOICE_LANGUAGES) {
      if (source.code !== target.code) pairs.push({ source: source.code, target: target.code });
    }
  }
  return pairs;
}

/** Spoken language names in the bundled languages, mapped to their codes. */
export const VOICE_LANGUAGE_ALIASES: Readonly<Record<string, VoiceLanguageCode>> = {
  castellano: 'es',
  español: 'es',
  espanol: 'es',
  spanish: 'es',
  ingles: 'en',
  inglés: 'en',
  english: 'en',
  francés: 'fr',
  frances: 'fr',
  francais: 'fr',
  français: 'fr',
  french: 'fr',
  alemán: 'de',
  aleman: 'de',
  german: 'de',
  deutsch: 'de',
  portugués: 'pt',
  portugues: 'pt',
  português: 'pt',
  portuguese: 'pt',
  japonés: 'ja',
  japones: 'ja',
  japanese: 'ja',
  日本語: 'ja',
  chino: 'zh',
  chinese: 'zh',
  中文: 'zh',
  mandarin: 'zh',
  árabe: 'ar',
  arabe: 'ar',
  arabic: 'ar',
  العربية: 'ar',
  hindi: 'hi',
  हिंदी: 'hi',
  हिन्दी: 'hi',
  // Spanish names for the other bundled languages.
  // French names.
  anglais: 'en',
  espagnol: 'es',
  allemand: 'de',
  portugais: 'pt',
  japonais: 'ja',
  chinois: 'zh',
  // German names.
  englisch: 'en',
  spanisch: 'es',
  französisch: 'fr',
  portugiesisch: 'pt',
  japanisch: 'ja',
  chinesisch: 'zh',
  arabisch: 'ar',
  // Hindi names written in Devanagari.
  अंग्रेज़ी: 'en',
  अंग्रेजी: 'en',
  स्पेनिश: 'es',
  फ्रेंच: 'fr',
  जर्मन: 'de',
  पुर्तगाली: 'pt',
  जापानी: 'ja',
  चीनी: 'zh',
  अरबी: 'ar',
};

/** Resolve a spoken or typed language name to one of the embedded languages. */
export function findLanguageByQuery(query: string): VoiceLanguageCode | null {
  const key = normalizeDictionaryKey(query);
  if (!key) return null;
  if (VOICE_LANGUAGE_ALIASES[key]) return VOICE_LANGUAGE_ALIASES[key];
  for (const language of VOICE_LANGUAGES) {
    if (
      key === language.code ||
      key === normalizeDictionaryKey(language.name) ||
      key === normalizeDictionaryKey(language.nativeName)
    ) {
      return language.code;
    }
  }
  return null;
}

function countMatches(text: string, pattern: RegExp): number {
  let count = 0;
  for (const _ of text.matchAll(pattern)) count++;
  return count;
}

/**
 * Ranked language candidates for the supplied text.
 *
 * Script counts decide non-Latin text (Devanagari, Arabic, Kana/Han). Latin text
 * is scored from the embedded stop-word lists and language-specific diacritics.
 */
export function detectLanguageScores(
  text: string,
): Array<{ language: VoiceLanguageCode; score: number }> {
  const value = (text ?? '').normalize('NFC');
  const scores = new Map<VoiceLanguageCode, number>();
  for (const language of VOICE_LANGUAGES) scores.set(language.code, 0);

  const devanagari = countMatches(value, /\p{Script=Devanagari}/gu);
  const arabic = countMatches(value, /\p{Script=Arabic}/gu);
  const kana = countMatches(value, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = countMatches(value, /\p{Script=Han}/gu);
  const latin = countMatches(value, /\p{Script=Latin}/gu);

  if (devanagari > 0) scores.set('hi', (scores.get('hi') ?? 0) + devanagari * 2);
  if (arabic > 0) scores.set('ar', (scores.get('ar') ?? 0) + arabic * 2);
  if (kana > 0) scores.set('ja', (scores.get('ja') ?? 0) + kana * 3);
  if (han > 0) {
    // Han characters alone are Chinese; alongside Kana they read as Japanese.
    const target: VoiceLanguageCode = kana > 0 ? 'ja' : 'zh';
    scores.set(target, (scores.get(target) ?? 0) + han * 2);
  }

  if (latin > 0) {
    const words = tokenizeTranslationText(value)
      .filter((segment) => segment.kind === 'word')
      .map((segment) => segment.lower);
    for (const language of LATIN_LANGUAGES) {
      let score = 0;
      const stopwords = VOICE_STOPWORDS[language];
      for (const stopword of stopwords) {
        if (stopword.includes(' ')) {
          if (` ${words.join(' ')} `.includes(` ${normalizeDictionaryKey(stopword)} `)) score += 2;
        } else if (words.includes(normalizeDictionaryKey(stopword))) {
          score += 1;
        }
      }
      const hint = VOICE_DIACRITIC_HINTS[language];
      if (hint?.test(value)) score += 2;
      if (language === 'de' && /[ÄÖÜ]/.test(value)) score += 1;
      scores.set(language, (scores.get(language) ?? 0) + score);
    }
  }

  return [...scores.entries()]
    .map(([language, score]) => ({ language, score }))
    .toSorted((a, b) => b.score - a.score || a.language.localeCompare(b.language));
}

/** Detect the language of a phrase, falling back when no signal is present. */
export function detectLanguage(
  text: string,
  fallback: VoiceLanguageCode = 'en',
): VoiceLanguageCode {
  const ranked = detectLanguageScores(text);
  const top = ranked[0];
  if (!top || top.score <= 0) return fallback;
  return top.language;
}

function matchCase(source: string, translated: string): string {
  if (!translated) return translated;
  const letters = source.replace(/[^\p{L}]/gu, '');
  const isAllCaps =
    letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  if (isAllCaps && translated === translated.toLowerCase()) return translated.toUpperCase();
  const first = source.trimStart()[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return translated[0].toUpperCase() + translated.slice(1);
  }
  return translated;
}

function appendWord(result: string, text: string, target: VoiceLanguageCode): string {
  if (!text) return result;
  if (NO_SPACE_LANGUAGES.has(target)) return result + text;
  if (!result) return text;
  const last = result[result.length - 1];
  if (/\s/.test(last) || /[([{"'“‘\-/]/.test(last)) return result + text;
  return `${result} ${text}`;
}

function reconstruct(pieces: ReadonlyArray<TranslatedPiece>, target: VoiceLanguageCode): string {
  const noSpace = NO_SPACE_LANGUAGES.has(target);
  let result = '';
  for (const piece of pieces) {
    if (piece.kind === 'raw') {
      if (piece.text.includes('\n')) {
        const breaks = (piece.text.match(/\n/g) ?? []).length;
        result = result.replace(/[ \t]+$/g, '');
        result += breaks > 1 ? '\n\n' : '\n';
      } else if (/^\s+$/.test(piece.text)) {
        // Whitespace is re-inserted only where the target language wants it.
        if (noSpace) continue;
        if (result && !/\s$/.test(result)) result += ' ';
      } else {
        // Punctuation attaches to the previous word; spaces already present
        // elsewhere keep their order.
        result += piece.text;
        if (!noSpace && piece.text.includes(' ') && result.endsWith(' ')) {
          result = result.replace(/[ \t]+$/g, ' ');
        }
      }
      continue;
    }
    result = appendWord(result, piece.text, target);
  }
  return result
    .replace(/[ \t]+([,.;:!?%…)\]}])/g, '$1')
    .replace(/([([{])[ \t]+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

function emptyTranslationResult(
  text: string,
  sourceLanguage: VoiceLanguageCode,
  targetLanguage: VoiceLanguageCode,
): VoiceTranslationResult {
  return {
    text,
    sourceLanguage,
    targetLanguage,
    detectedLanguage: sourceLanguage,
    confidence: text.trim() ? 1 : 0,
    coverage: text.trim() ? 1 : 0,
    matchedPhrases: [],
    untranslated: [],
    engine: 'offline-dictionary',
    networkRequests: 0,
  };
}

export interface TranslateOptions {
  /** Terms that must pass through untouched (DeepWork, names, task ids). */
  preserve?: ReadonlyArray<string>;
  /** Used when automatic detection finds no signal. */
  fallbackLanguage?: VoiceLanguageCode;
}

/**
 * Translate text entirely from the embedded dictionary.
 *
 * Supports any pair among the nine primary languages. Empty source or a
 * same-language pair returns the input unchanged. Words not in the dictionary
 * are kept verbatim and listed in `untranslated`, giving the UI an honest
 * coverage figure instead of pretending to know them.
 */
export function translateLocally(
  text: string,
  source: VoiceLanguageSource,
  target: VoiceLanguageCode,
  options: TranslateOptions = {},
): VoiceTranslationResult {
  const fallback = options.fallbackLanguage ?? 'en';
  const detectedLanguage = detectLanguage(text, fallback);
  const sourceLanguage: VoiceLanguageCode = source === 'auto' ? detectedLanguage : source;

  if (!text.trim()) return emptyTranslationResult(text, sourceLanguage, target);
  if (sourceLanguage === target) {
    return { ...emptyTranslationResult(text.trim(), sourceLanguage, target), detectedLanguage };
  }

  const preserve = new Set(
    (options.preserve ?? []).map((term) => normalizeDictionaryKey(term)).filter(Boolean),
  );
  const index = indexFor(sourceLanguage);
  const segments = tokenizeTranslationText(text);
  const pieces: TranslatedPiece[] = [];
  const matchedPhrases: string[] = [];
  const untranslated: string[] = [];

  let totalWords = 0;
  let coveredWords = 0;

  const wordsFrom = (start: number, maxWords: number): number[] => {
    const indices: number[] = [];
    for (let i = start; i < segments.length && indices.length < maxWords; i++) {
      const segment = segments[i];
      if (segment.kind === 'word') {
        indices.push(i);
        continue;
      }
      // A punctuation mark or newline ends a phrase; plain spaces do not.
      const gap = segment.text;
      if (!/^[ \t]+$/.test(gap)) break;
    }
    return indices;
  };

  let i = 0;
  while (i < segments.length) {
    const segment = segments[i];
    if (segment.kind === 'raw') {
      pieces.push({ kind: 'raw', text: segment.text });
      i++;
      continue;
    }

    totalWords++;
    const wordIndices = wordsFrom(i, index.maxWords);
    let matched = false;
    for (let take = wordIndices.length; take >= 1; take--) {
      const chosen = wordIndices.slice(0, take);
      const key = chosen.map((idx) => (segments[idx] as TextSegment).lower).join(' ');
      const entry = index.map.get(key);
      if (!entry) continue;
      const lastIndex = chosen[chosen.length - 1];
      const sourcePhrase = chosen.map((idx) => (segments[idx] as TextSegment).text).join(' ');
      const translated = matchCase(sourcePhrase, entry.translations[target] ?? '');
      matchedPhrases.push(sourcePhrase);
      coveredWords += take;
      totalWords += take - 1;
      if (translated) pieces.push({ kind: 'word', text: translated });
      i = lastIndex + 1;
      matched = true;
      break;
    }
    if (matched) continue;

    if (
      segment.lower.split('-').every((part) => preserve.has(part)) ||
      preserve.has(segment.lower)
    ) {
      pieces.push({ kind: 'word', text: segment.text });
      coveredWords++;
    } else if (/\p{N}/u.test(segment.text)) {
      pieces.push({ kind: 'word', text: segment.text });
      coveredWords++;
    } else {
      pieces.push({ kind: 'word', text: segment.text });
      untranslated.push(segment.text);
    }
    i++;
  }

  const translatedText = reconstruct(pieces, target);
  const coverage = totalWords > 0 ? Math.min(1, coveredWords / totalWords) : 1;
  return {
    text: translatedText,
    sourceLanguage,
    targetLanguage: target,
    detectedLanguage,
    confidence: Math.round(coverage * 100) / 100,
    coverage: Math.round(coverage * 100) / 100,
    matchedPhrases: [...new Set(matchedPhrases)],
    untranslated: [...new Set(untranslated)],
    engine: 'offline-dictionary',
    networkRequests: 0,
  };
}
