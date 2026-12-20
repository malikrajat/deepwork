import { describe, expect, it } from 'vitest';
import { runVoicePipeline } from '../../src/app/core/utils/voice-pipeline.util';
import {
  DEFAULT_VOICE_PREFERENCES,
  type VoicePreferences,
} from '../../src/app/core/models/voice.model';
import { builtInVocabularyEntries } from '../../src/app/core/utils/voice-vocabulary.util';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function prefs(overrides: Partial<VoicePreferences> = {}): VoicePreferences {
  return { ...DEFAULT_VOICE_PREFERENCES, ...overrides };
}

describe('offline voice pipeline', () => {
  it('normalises raw text and defaults to plain dictation', () => {
    const result = runVoicePipeline('  buy   milk  ', {
      preferences: prefs(),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(result.raw).toBe('buy milk');
    expect(result.text).toBe('buy milk');
    expect(result.translated).toBeNull();
    expect(result.targetLanguage).toBeNull();
    expect(result.intent).toEqual({ kind: 'dictate', text: 'buy milk' });
    expect(result.sourceLanguage).toBe('en');
    expect(result.detectedLanguage).toBe('en');
    expect(result.latencyMs).toBe(0);
    expect(result.commands).toEqual([]);
    expect(result.vocabularyCorrections).toEqual([]);
  });

  it('applies custom vocabulary corrections, punctuation, formatting and sentence casing', () => {
    const result = runVoicePipeline(
      'deep work session comma open quote focus close quote new line capitalize next ship it period',
      {
        preferences: prefs({ smartFormatting: true }),
        vocabulary: builtInVocabularyEntries(),
        now: NOW,
        latencyMs: 84,
      },
    );
    expect(result.vocabularyCorrections).toContain('deep work → DeepWork');
    expect(result.commands).toEqual([
      'comma',
      'open quote',
      'close quote',
      'new line',
      'capitalize next',
      'period',
    ]);
    expect(result.latencyMs).toBe(84);
    expect(result.raw).toContain('deep work session');
  });

  it('leaves corrections and commands off when their switches are disabled', () => {
    const result = runVoicePipeline('deep work comma new line ship it', {
      preferences: prefs({
        customVocabularyEnabled: false,
        punctuationCommands: false,
        formattingCommands: false,
        smartFormatting: false,
        handsFreeCommands: false,
      }),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(result.text).toBe('deep work comma new line ship it');
    expect(result.vocabularyCorrections).toEqual([]);
    expect(result.commands).toEqual([]);
    expect(result.intent).toEqual({ kind: 'dictate', text: 'deep work comma new line ship it' });
  });

  it('auto-detects language for translation when enabled', () => {
    const result = runVoicePipeline('revisar el informe mañana', {
      preferences: prefs({ translationEnabled: true, translationTarget: 'en' }),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(result.detectedLanguage).toBe('es');
    expect(result.sourceLanguage).toBe('es');
    expect(result.targetLanguage).toBe('en');
    expect(result.translated).toBe('review the report tomorrow');
    expect(result.translation?.networkRequests).toBe(0);
    expect(result.untranslated).toEqual([]);
  });

  it('uses the selected language when auto-detection is off', () => {
    const result = runVoicePipeline('Review the report tomorrow', {
      preferences: prefs({
        autoDetectLanguage: false,
        language: 'es',
        translationEnabled: true,
        translationTarget: 'fr',
      }),
      vocabulary: builtInVocabularyEntries(),
      activeLanguage: 'es',
      now: NOW,
    });
    expect(result.detectedLanguage).toBe('en');
    expect(result.sourceLanguage).toBe('es');
    expect(result.targetLanguage).toBe('fr');
    expect(result.translated).not.toBeNull();
  });

  it('falls back to the active language when detection has no signal', () => {
    const result = runVoicePipeline('12345', {
      preferences: prefs({ autoDetectLanguage: true, translationEnabled: false }),
      vocabulary: [],
      activeLanguage: 'de',
      now: NOW,
    });
    expect(result.detectedLanguage).toBe('de');
    expect(result.sourceLanguage).toBe('de');
    expect(result.translated).toBeNull();
  });

  it('does not translate meta commands such as translate/switch/stop', () => {
    const translate = runVoicePipeline('translate to Spanish', {
      preferences: prefs({ translationEnabled: true, translationTarget: 'fr' }),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(translate.intent).toEqual({ kind: 'translate', targetLanguage: 'es', text: '' });
    expect(translate.translated).toBeNull();
    expect(translate.targetLanguage).toBeNull();

    const stop = runVoicePipeline('stop listening', {
      preferences: prefs({ translationEnabled: true, translationTarget: 'fr' }),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(stop.intent.kind).toBe('stop');
    expect(stop.translated).toBeNull();

    const language = runVoicePipeline('switch language to Hindi', {
      preferences: prefs({ translationEnabled: true, translationTarget: 'fr' }),
      vocabulary: builtInVocabularyEntries(),
      now: NOW,
    });
    expect(language.intent).toEqual({ kind: 'set-language', language: 'hi' });
    expect(language.translated).toBeNull();
  });

  it('parses hands-free task intents alongside translation and preserves vocabulary terms', () => {
    const result = runVoicePipeline(
      'new task ship the DeepWork release by tomorrow high priority',
      {
        preferences: prefs({
          translationEnabled: true,
          translationTarget: 'es',
          smartFormatting: true,
        }),
        vocabulary: builtInVocabularyEntries(),
        now: NOW,
      },
    );
    expect(result.intent.kind).toBe('create-task');
    if (result.intent.kind === 'create-task') {
      expect(result.intent.draft).toEqual({
        title: 'Ship the DeepWork release',
        priority: 1,
        quadrant: null,
        deadline: '2026-12-18',
        tags: [],
      });
    }
    expect(result.targetLanguage).toBe('es');
    expect(result.translated).toContain('DeepWork');
    expect(result.sourceLanguage).toBe('en');
  });

  it('handles empty raw input safely', () => {
    const result = runVoicePipeline('', {
      preferences: prefs({ translationEnabled: true, translationTarget: 'es' }),
      vocabulary: [],
      now: NOW,
    });
    expect(result.raw).toBe('');
    expect(result.text).toBe('');
    expect(result.translated).toBeNull();
    expect(result.targetLanguage).toBe('es');
    expect(result.translation).toBeNull();
    expect(result.intent).toEqual({ kind: 'dictate', text: '' });
  });
});
