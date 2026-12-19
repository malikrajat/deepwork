import { describe, expect, it } from 'vitest';
import {
  VOICE_LANGUAGE_ALIASES,
  detectLanguage,
  detectLanguageScores,
  dictionaryCoverageFor,
  dictionaryPairs,
  findLanguageByQuery,
  normalizeDictionaryKey,
  tokenizeTranslationText,
  translateLocally,
} from '../../src/app/core/utils/voice-translation.util';
import { VOICE_DICTIONARY } from '../../src/app/core/utils/voice-dictionary.data';
import { VOICE_LANGUAGES, type VoiceLanguageCode } from '../../src/app/core/models/voice.model';

const ALL_LANGUAGES: VoiceLanguageCode[] = ['en', 'hi', 'es', 'fr', 'de', 'pt', 'ja', 'zh', 'ar'];

describe('embedded offline dictionary', () => {
  it('covers every primary language with non-empty core entries', () => {
    expect(VOICE_LANGUAGES).toHaveLength(9);
    expect(new Set(VOICE_DICTIONARY.map((entry) => entry.id)).size).toBe(VOICE_DICTIONARY.length);
    for (const entry of VOICE_DICTIONARY) {
      for (const language of ALL_LANGUAGES) {
        expect(entry.translations[language], `${entry.id}:${language}`).toBeTypeOf('string');
      }
    }
    for (const language of ALL_LANGUAGES) {
      expect(dictionaryCoverageFor(language)).toBeGreaterThan(60);
    }
    expect(dictionaryPairs()).toHaveLength(9 * 8);
    expect(dictionaryPairs().every((pair) => pair.source !== pair.target)).toBe(true);
  });

  it('normalises keys and tokenises words with raw gaps', () => {
    expect(normalizeDictionaryKey('  New   TASK ’today’  ')).toBe("new task 'today'");
    expect(normalizeDictionaryKey('')).toBe('');
    const segments = tokenizeTranslationText('Hello, world! 42');
    expect(segments.map((segment) => `${segment.kind}:${segment.text}`)).toEqual([
      'word:Hello',
      'raw:, ',
      'word:world',
      'raw:! ',
      'word:42',
    ]);
    expect(tokenizeTranslationText('')).toEqual([]);
    expect(tokenizeTranslationText('  ?! ').every((segment) => segment.kind === 'raw')).toBe(true);
    expect(tokenizeTranslationText("aujourd'hui").map((segment) => segment.text)).toEqual([
      "aujourd'hui",
    ]);
  });
});

describe('offline language detection', () => {
  it('detects each primary language from its script or Latin stop-words', () => {
    expect(detectLanguage('Review the report tomorrow with my team')).toBe('en');
    expect(detectLanguage('नया कार्य कल')).toBe('hi');
    expect(detectLanguage('Nueva tarea mañana por favor')).toBe('es');
    expect(detectLanguage('Nouvelle tâche demain pour le client')).toBe('fr');
    expect(detectLanguage('Neue Aufgabe morgen bitte')).toBe('de');
    expect(detectLanguage('Nova tarefa amanhã por favor')).toBe('pt');
    expect(detectLanguage('新しいタスクを追加')).toBe('ja');
    expect(detectLanguage('请创建新任务明天')).toBe('zh');
    expect(detectLanguage('مهمة جديدة غدًا من فضلك')).toBe('ar');
  });

  it('uses the fallback when no signal is present and respects explicit fallbacks', () => {
    expect(detectLanguage('12345 !!!')).toBe('en');
    expect(detectLanguage('', 'es')).toBe('es');
    expect(detectLanguage('xyzzy', 'fr')).toBe('fr');
  });

  it('handles mixed scripts, kana plus Han and diacritic hints', () => {
    expect(detectLanguage('review 新しいタスク report')).toBe('ja');
    expect(detectLanguage('Kana かな and 漢字')).toBe('ja');
    expect(detectLanguage('漢字 only')).toBe('zh');
    expect(detectLanguage('mañana señor')).toBe('es');
    expect(detectLanguage('über die Straße')).toBe('de');
    expect(detectLanguage('Über die Straße')).toBe('de');
  });

  it('returns ranked scores for every supported language', () => {
    const ranked = detectLanguageScores('Nueva tarea mañana');
    expect(ranked).toHaveLength(9);
    expect(ranked[0].language).toBe('es');
    expect(ranked[0].score).toBeGreaterThan(0);
    expect(ranked.map((entry) => entry.language)).toContain('en');
    const zero = detectLanguageScores('   ');
    expect(zero.every((entry) => entry.score === 0)).toBe(true);
    // Multi-word stop words are scored too (worth two points each).
    const spanish = detectLanguageScores('por favor');
    expect(spanish.find((entry) => entry.language === 'es')?.score).toBeGreaterThanOrEqual(2);
    const french = detectLanguageScores("aujourd'hui");
    expect(french.find((entry) => entry.language === 'fr')?.score).toBe(1);
  });

  it('resolves spoken language names and aliases', () => {
    expect(findLanguageByQuery('Spanish')).toBe('es');
    expect(findLanguageByQuery('español')).toBe('es');
    expect(findLanguageByQuery('castellano')).toBe('es');
    expect(findLanguageByQuery('हिन्दी')).toBe('hi');
    expect(findLanguageByQuery('日本語')).toBe('ja');
    expect(findLanguageByQuery('Mandarin')).toBe('zh');
    expect(findLanguageByQuery('français')).toBe('fr');
    expect(findLanguageByQuery('Deutsch')).toBe('de');
    expect(findLanguageByQuery('العربية')).toBe('ar');
    expect(findLanguageByQuery('pt')).toBe('pt');
    expect(findLanguageByQuery('klingon')).toBeNull();
    expect(findLanguageByQuery('   ')).toBeNull();
    for (const [alias, code] of Object.entries(VOICE_LANGUAGE_ALIASES)) {
      expect(findLanguageByQuery(alias), alias).toBe(code);
    }
  });
});

describe('offline dictionary translation', () => {
  it('returns empty and same-language inputs unchanged', () => {
    const empty = translateLocally('   ', 'auto', 'es');
    expect(empty.text).toBe('   ');
    expect(empty.confidence).toBe(0);
    expect(empty.detectedLanguage).toBe('en');
    expect(empty.networkRequests).toBe(0);

    const same = translateLocally('  Review the report  ', 'en', 'en');
    expect(same.text).toBe('Review the report');
    expect(same.confidence).toBe(1);
    expect(same.detectedLanguage).toBe('en');
    expect(same.engine).toBe('offline-dictionary');
  });

  it('translates English to the primary languages with phrase-first matching', () => {
    const es = translateLocally('Review the report tomorrow', 'en', 'es');
    expect(es.text).toBe('Revisar el informe mañana');
    expect(es.coverage).toBe(1);
    expect(es.confidence).toBe(1);
    expect(es.targetLanguage).toBe('es');
    expect(es.matchedPhrases).toEqual(['Review the report', 'tomorrow']);
    expect(es.untranslated).toEqual([]);

    const hi = translateLocally('New task review the report tomorrow', 'en', 'hi');
    expect(hi.text).toBe('नया कार्य रिपोर्ट की समीक्षा करें कल');

    const fr = translateLocally('Call the client today', 'en', 'fr');
    expect(fr.text).toBe("Appeler le client aujourd'hui");

    const de = translateLocally('Plan the week', 'en', 'de');
    expect(de.text).toBe('Die Woche planen');

    const pt = translateLocally('Buy groceries', 'en', 'pt');
    expect(pt.text).toBe('Comprar mantimentos');

    const ja = translateLocally('Review the report tomorrow', 'en', 'ja');
    expect(ja.text).toBe('レポートを確認する明日');

    const zh = translateLocally('Review the report tomorrow', 'en', 'zh');
    expect(zh.text).toBe('审阅报告明天');

    const ar = translateLocally('New task', 'en', 'ar');
    expect(ar.text).toBe('مهمة جديدة');
  });

  it('translates back to English and auto-detects the source language', () => {
    const fromSpanish = translateLocally('Nueva tarea mañana', 'auto', 'en');
    expect(fromSpanish.sourceLanguage).toBe('es');
    expect(fromSpanish.detectedLanguage).toBe('es');
    expect(fromSpanish.text).toBe('New task tomorrow');

    const fromHindi = translateLocally('नया कार्य कल', 'auto', 'en');
    expect(fromHindi.sourceLanguage).toBe('hi');
    expect(fromHindi.text).toContain('new task');
    expect(fromHindi.text.toLowerCase()).toContain('tomorrow');

    const japanese = translateLocally('新しいタスク', 'ja', 'es');
    expect(japanese.text).toBe('nueva tarea');
  });

  it('preserves unknown words and numbers, reporting honest coverage', () => {
    const result = translateLocally('Review Kubernetes 42 tomorrow', 'en', 'es');
    expect(result.text).toBe('Revisar Kubernetes 42 mañana');
    expect(result.untranslated).toEqual(['Kubernetes']);
    // 4 words: review + tomorrow + 42 covered, Kubernetes unknown → 75%.
    expect(result.coverage).toBe(0.75);
    expect(result.confidence).toBe(0.75);
  });

  it('preserves supplied terms and leaves articles out where the target drops them', () => {
    const result = translateLocally('Review DeepWork tomorrow', 'en', 'es', {
      preserve: ['deepwork'],
    });
    expect(result.text).toBe('Revisar DeepWork mañana');
    expect(result.untranslated).toEqual([]);
    expect(result.coverage).toBe(1);

    const hindi = translateLocally('the report', 'en', 'hi');
    expect(hindi.text).toBe('रिपोर्ट');

    const spanish = translateLocally('the report', 'en', 'es');
    expect(spanish.text).toBe('el informe');
  });

  it('handles punctuation, newlines, case adaptation and sentence casing', () => {
    const punctuation = translateLocally('Report, please!', 'en', 'es');
    expect(punctuation.text).toBe('Informe, por favor!');

    const lines = translateLocally('Today\nReport', 'en', 'es');
    expect(lines.text).toBe('Hoy\nInforme');

    const paragraph = translateLocally('Today\n\nReport', 'en', 'de');
    expect(paragraph.text).toBe('Heute\n\nBericht');

    const caps = translateLocally('TODAY', 'en', 'es');
    expect(caps.text).toBe('HOY');

    const sentence = translateLocally('Call the client. Today', 'en', 'fr');
    expect(sentence.text.startsWith('Appeler le client')).toBe(true);
    expect(sentence.text).toContain("Aujourd'hui");
  });

  it('matches longer phrases before shorter words and avoids duplicate matches', () => {
    const result = translateLocally('review the plan and review', 'en', 'es');
    expect(result.text).toBe('revisar el plan y revisar');
    expect(new Set(result.matchedPhrases).size).toBe(result.matchedPhrases.length);
  });

  it('keeps custom fallback language for translation source when detection is ambiguous', () => {
    const result = translateLocally('xyzzy', 'auto', 'de', { fallbackLanguage: 'es' });
    expect(result.sourceLanguage).toBe('es');
    expect(result.detectedLanguage).toBe('es');
    expect(result.text).toBe('xyzzy');
    expect(result.coverage).toBe(0);
  });
});
