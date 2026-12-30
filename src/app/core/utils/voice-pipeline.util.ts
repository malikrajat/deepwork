import type {
  VoiceLanguageCode,
  VoicePipelineContext,
  VoicePipelineResult,
  VoiceTranslationResult,
} from '../models/voice.model';
import { normalizeDictation } from './dictation.util';
import {
  applySpokenPunctuation,
  formatDictationText,
  parseVoiceIntent,
} from './voice-command.util';
import { detectLanguage, translateLocally } from './voice-translation.util';
import { applyVocabularyCorrections } from './voice-vocabulary.util';

/**
 * The deterministic offline dictation pipeline.
 *
 * Raw engine text passes through six local stages: vocabulary correction,
 * spoken punctuation/formatting commands, smart sentence casing, language
 * detection, offline translation and hands-free intent parsing. The same input
 * and context always produce the same result.
 */
export function runVoicePipeline(
  rawText: string,
  context: VoicePipelineContext,
): VoicePipelineResult {
  const { preferences, vocabulary } = context;
  const raw = normalizeDictation(rawText ?? '');

  const vocabularyStep = preferences.customVocabularyEnabled
    ? applyVocabularyCorrections(raw, vocabulary)
    : { text: raw, corrections: [] as string[] };

  const commandStep = applySpokenPunctuation(vocabularyStep.text, {
    punctuation: preferences.punctuationCommands,
    formatting: preferences.formattingCommands,
  });

  const processedText = preferences.smartFormatting
    ? formatDictationText(commandStep.text)
    : commandStep.text.trim();

  const fallbackLanguage: VoiceLanguageCode = context.activeLanguage ?? preferences.language;
  const detectedLanguage = detectLanguage(processedText || raw, fallbackLanguage);
  const sourceLanguage: VoiceLanguageCode = preferences.autoDetectLanguage
    ? detectedLanguage
    : fallbackLanguage;

  const intent = preferences.handsFreeCommands
    ? parseVoiceIntent(processedText, context.now)
    : ({ kind: 'dictate', text: processedText } as const);

  const isMetaCommand =
    intent.kind === 'translate' || intent.kind === 'set-language' || intent.kind === 'stop';
  const translateTarget: VoiceLanguageCode | null =
    !isMetaCommand && preferences.translationEnabled ? preferences.translationTarget : null;

  let translation: VoiceTranslationResult | null = null;
  if (translateTarget && processedText.trim()) {
    translation = translateLocally(processedText, sourceLanguage, translateTarget, {
      preserve: vocabulary.map((entry) => entry.term),
      fallbackLanguage,
    });
  }

  const effectiveSource = translation?.sourceLanguage ?? sourceLanguage;
  return {
    raw,
    text: processedText,
    translated: translation?.text ?? null,
    sourceLanguage: effectiveSource,
    targetLanguage: translateTarget,
    detectedLanguage: translation?.detectedLanguage ?? detectedLanguage,
    translation,
    commands: commandStep.applied,
    commandApplications: commandStep.applications,
    vocabularyCorrections: vocabularyStep.corrections,
    intent,
    latencyMs: context.latencyMs ?? 0,
    untranslated: translation?.untranslated ?? [],
  };
}
