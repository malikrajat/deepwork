import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceComponent } from '../../src/app/pages/voice/voice.component';
import { VoiceService } from '../../src/app/core/services/voice.service';
import { SpeechService } from '../../src/app/core/services/speech.service';
import { VoiceCaptureService } from '../../src/app/core/services/voice-capture.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { translate } from '../../src/app/core/i18n/catalogs';
import {
  VOICE_BUNDLED_MODEL,
  VOICE_ENGINES,
  type VoiceAudioInput,
  type VoicePreferences,
} from '../../src/app/core/models/voice.model';
import type { VoiceIntent } from '../../src/app/core/models/voice.model';

const preferences: VoicePreferences = {
  microphoneId: 'auto',
  language: 'en',
  autoDetectLanguage: true,
  translateEnabled: false,
  translationTarget: 'es',
  cacheAudioEnabled: false,
  cacheTtlSecs: 300,
  vocabularyEnabled: true,
  historyEnabled: true,
  historyLimit: 50,
  vadSensitivity: 'balanced',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  quantization: 'int8',
  engineId: 'auto',
  modelId: 'auto',
  accelerator: 'auto',
} as unknown as VoicePreferences;

type VoiceAccess = VoiceComponent & {
  percent(value: number): number;
  formatBytes(bytes: number): string;
  coverageFor(code: string): number;
  pairRowsForTarget(): number;
  directionOf(code: string): 'ltr' | 'rtl';
  acceleratorLabel(accelerator: string): string;
  engineName(id: string): string;
  languageName(code: string): string;
  kindLabel(kind: string): string;
  inputValue(event: Event): string;
  checkboxValue(event: Event): boolean;
  stateLabel(state: string): string;
  stateDescription(state: string): string;
  modelTitle(model: unknown): string;
  modelDescription(model: unknown): string;
  modelDisplayName(id: string, fallback: string): string;
  tierLabel(tier: string): string;
  batteryLabel(battery: string): string;
  engineRuntime(engine: unknown): string;
  engineDescription(engine: unknown): string;
  describeIntent(intent: VoiceIntent): string;
  padText(): string;
  studioInput(): string;
  studioResult(): { intent?: VoiceIntent } | null;
  translateSource(): string;
  translateTarget(): string;
  translateInput(): string;
  translateOutput(): { text: string } | null;
  vocabTerm(): string;
  vocabWeight(): number;
  vocabKind(): string;
  vocabLanguage(): string;
  vocabVariants(): string;
  onPadInput(event: Event): void;
  insertIntoPad(text: string): void;
  clearPad(): void;
  processPad(): void;
  usePadForTranslation(): void;
  copyPad(): void;
  onStudioInput(event: Event): void;
  useStudioSample(sample: string): void;
  runStudio(): void;
  clearStudio(): void;
  applyStudioIntent(): Promise<void>;
  onTranslateInput(event: Event): void;
  setTranslateSource(event: Event): void;
  setWorkbenchTarget(event: Event): void;
  swapTranslationLanguages(): void;
  runTranslation(): void;
  copyTranslation(): void;
  seedDictionaries(): Promise<void>;
  clearDictionaryCache(): Promise<void>;
  setLanguage(event: Event): Promise<void>;
  setVoiceTarget(event: Event): Promise<void>;
  onBooleanChange(key: keyof VoicePreferences, event: Event): Promise<void>;
  selectAutoEngine(): Promise<void>;
  engineSelectable(engine: unknown): boolean;
  selectEngine(engineId: string): Promise<void>;
  isEngineSelected(engineId: string): boolean;
  modelSelectable(model: unknown): boolean;
  selectModel(model: unknown): Promise<void>;
  isModelSelected(model: unknown): boolean;
  modelIsLocal(model: unknown): boolean;
  modelStatusLabel(model: unknown): string;
  setQuantization(event: Event): Promise<void>;
  setAccelerator(event: Event): Promise<void>;
  setVadSensitivity(event: Event): Promise<void>;
  setRetention(event: Event): Promise<void>;
  onVocabTermInput(event: Event): void;
  onVocabWeightInput(event: Event): void;
  setVocabKind(event: Event): void;
  setVocabLanguage(event: Event): void;
  onVocabVariantsInput(event: Event): void;
  addVocabulary(): Promise<void>;
  removeVocabulary(id: string): Promise<void>;
  learnVocabulary(): Promise<void>;
  clearUserVocabulary(): Promise<void>;
  refreshRuntime(): Promise<void>;
  refreshCacheStats(): Promise<void>;
  clearAudioCache(): Promise<void>;
  copyFromHistory(entry: { text: string; translated?: string }): Promise<void>;
  removeHistory(id: string): Promise<void>;
  clearHistory(): Promise<void>;
  jumpTo(id: string): void;
};

function valueEvent(value: string): Event {
  return { target: { value } } as unknown as Event;
}

function checkedEvent(checked: boolean): Event {
  return { target: { checked } } as unknown as Event;
}

describe('VoiceComponent runtime behavior', () => {
  let voice: {
    detectedLanguage: ReturnType<typeof signal<string>>;
    cacheStats: ReturnType<typeof signal<Record<string, unknown>>>;
    preferences: ReturnType<typeof signal<VoicePreferences>>;
    isDesktop: boolean;
    nativeStatus: ReturnType<typeof signal<Record<string, unknown> | null>>;
    runtime: ReturnType<typeof signal<Record<string, unknown>>>;
    ensureLoaded: ReturnType<typeof vi.fn>;
    updatePreferences: ReturnType<typeof vi.fn>;
    refreshNativeStatus: ReturnType<typeof vi.fn>;
    refreshCacheStats: ReturnType<typeof vi.fn>;
    refreshDictionaryCacheCount: ReturnType<typeof vi.fn>;
    copyToClipboard: ReturnType<typeof vi.fn>;
    previewPipeline: ReturnType<typeof vi.fn>;
    executeIntent: ReturnType<typeof vi.fn>;
    ensureDictionaryCached: ReturnType<typeof vi.fn>;
    translateText: ReturnType<typeof vi.fn>;
    seedAllDictionaryPacks: ReturnType<typeof vi.fn>;
    clearDictionaryCache: ReturnType<typeof vi.fn>;
    addVocabularyTerm: ReturnType<typeof vi.fn>;
    removeVocabularyEntry: ReturnType<typeof vi.fn>;
    learnVocabularyFromWorkspace: ReturnType<typeof vi.fn>;
    clearUserVocabulary: ReturnType<typeof vi.fn>;
    clearAudioCache: ReturnType<typeof vi.fn>;
    removeHistoryEntry: ReturnType<typeof vi.fn>;
    clearHistory: ReturnType<typeof vi.fn>;
  };
  let capture: { listInputs: ReturnType<typeof vi.fn> };
  let component: VoiceAccess;

  beforeEach(() => {
    voice = {
      detectedLanguage: signal('en'),
      cacheStats: signal({ files: 0, bytes: 0, encrypted: true, algorithm: '', ttlSecs: 300 }),
      preferences: signal(preferences),
      isDesktop: true,
      nativeStatus: signal({
        available: true,
        modelId: VOICE_BUNDLED_MODEL.id,
        model: 'ggml-small-q5_1.bin',
      }),
      runtime: signal({ engineId: 'whisper-cpp', modelId: VOICE_BUNDLED_MODEL.id }),
      ensureLoaded: vi.fn().mockResolvedValue(undefined),
      updatePreferences: vi.fn().mockResolvedValue(preferences),
      refreshNativeStatus: vi.fn().mockResolvedValue(undefined),
      refreshCacheStats: vi.fn().mockResolvedValue(undefined),
      refreshDictionaryCacheCount: vi.fn().mockResolvedValue(undefined),
      copyToClipboard: vi.fn().mockResolvedValue(undefined),
      previewPipeline: vi.fn().mockReturnValue({
        intent: { kind: 'create-task', title: 'Review report' },
      }),
      executeIntent: vi.fn().mockResolvedValue(undefined),
      ensureDictionaryCached: vi.fn().mockResolvedValue(undefined),
      translateText: vi.fn().mockReturnValue({ text: 'Informe revisado', source: 'en' }),
      seedAllDictionaryPacks: vi.fn().mockResolvedValue(undefined),
      clearDictionaryCache: vi.fn().mockResolvedValue(undefined),
      addVocabularyTerm: vi.fn().mockResolvedValue(undefined),
      removeVocabularyEntry: vi.fn().mockResolvedValue(undefined),
      learnVocabularyFromWorkspace: vi.fn().mockResolvedValue(undefined),
      clearUserVocabulary: vi.fn().mockResolvedValue(undefined),
      clearAudioCache: vi.fn().mockResolvedValue(undefined),
      removeHistoryEntry: vi.fn().mockResolvedValue(undefined),
      clearHistory: vi.fn().mockResolvedValue(undefined),
    };
    capture = { listInputs: vi.fn().mockResolvedValue([]) };
    const i18n = {
      locale: signal('en-US'),
      t: vi.fn((key: string, paramsOrFallback?: unknown, fallback?: string) => {
        if (typeof paramsOrFallback === 'string') {
          return translate('en-US', key, {}, { fallback: paramsOrFallback });
        }
        return translate(
          'en-US',
          key,
          (paramsOrFallback as Record<string, string | number> | undefined) ?? {},
          { fallback },
        );
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: VoiceService, useValue: voice },
        { provide: SpeechService, useValue: {} },
        { provide: VoiceCaptureService, useValue: capture },
        { provide: I18nService, useValue: i18n },
      ],
    });
    component = TestBed.runInInjectionContext(() => new VoiceComponent()) as unknown as VoiceAccess;
  });

  afterEach(() => TestBed.resetTestingModule());

  it('formats percentages, byte sizes and language direction', () => {
    expect(component.percent(0.456)).toBe(46);
    expect(component.percent(-1)).toBe(0);
    expect(component.percent(2)).toBe(100);
    expect(component.formatBytes(0)).toBe('0 B');
    expect(component.formatBytes(512)).toBe('512 B');
    expect(component.formatBytes(1536)).toBe('1.5 KB');
    expect(component.formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
    expect(component.directionOf('ar')).toBe('rtl');
    expect(component.directionOf('en')).toBe('ltr');
  });

  it('reports dictionary coverage, cache pairs and accelerator/engine labels', () => {
    expect(component.coverageFor('en')).toBeGreaterThan(0);
    expect(component.coverageFor('hi')).toBeGreaterThan(0);
    expect(component.pairRowsForTarget()).toBeGreaterThan(0);
    expect(component.acceleratorLabel('coreml')).toBe('CoreML');
    expect(component.acceleratorLabel('nnapi')).toBe('NNAPI');
    expect(component.acceleratorLabel('vulkan')).toBe('Vulkan');
    expect(component.acceleratorLabel('cpu')).toBe('CPU');
    expect(component.acceleratorLabel('other')).toBe('Auto');
    const whisper = VOICE_ENGINES.find((engine) => engine.id === 'whisper-cpp')!;
    expect(component.engineName(whisper.id)).toBeTruthy();
  });

  it('localizes language and model labels with sensible fallbacks', () => {
    expect(component.languageName('en')).toBeTruthy();
    expect(component.languageName('unknown-code')).toBe('unknown-code');
    expect(component.kindLabel('project')).toBeTruthy();
    expect(component.modelTitle(VOICE_BUNDLED_MODEL)).toBeTruthy();
    expect(component.modelTitle({ ...VOICE_BUNDLED_MODEL, id: 'custom:local.bin' })).toBe(
      VOICE_BUNDLED_MODEL.name,
    );
  });

  it('reads inputs and refreshes microphones through the capture service', async () => {
    const inputs: VoiceAudioInput[] = [{ id: 'mic-1', label: 'Built-in microphone' }];
    capture.listInputs.mockResolvedValueOnce(inputs);

    await component.refreshMicrophones();
    expect(component.microphones()).toEqual(inputs);

    const event = new Event('change');
    Object.defineProperty(event, 'target', { value: { value: 'mic-1' } });
    await component.setMicrophone(event);
    expect(voice.updatePreferences).toHaveBeenCalledWith({ microphoneId: 'mic-1' });

    expect(component.inputValue(event)).toBe('mic-1');
    const checkbox = new Event('change');
    Object.defineProperty(checkbox, 'target', { value: { checked: true } });
    expect(component.checkboxValue(checkbox)).toBe(true);
  });

  it('loads voice preferences and microphones on init', () => {
    component.ngOnInit();
    expect(voice.ensureLoaded).toHaveBeenCalledTimes(1);
    expect(capture.listInputs).toHaveBeenCalledTimes(1);
  });

  it('fills and processes the dictation pad, studio tester and translation workbench', async () => {
    component.onPadInput(valueEvent('  hello   world  '));
    expect(component.padText()).toBe('  hello   world  ');
    component.insertIntoPad('   more    text  ');
    expect(component.padText()).toBe('  hello   world   more text');
    component.copyPad();
    expect(voice.copyToClipboard).toHaveBeenCalledWith('hello   world   more text');
    component.clearPad();
    expect(component.padText()).toBe('');
    component.copyPad();
    expect(voice.copyToClipboard).toHaveBeenCalledTimes(1);

    component.insertIntoPad('   ');
    expect(component.padText()).toBe('');

    const target = document.createElement('div');
    target.id = 'voice-pipeline';
    const scroll = vi.fn();
    const focus = vi.fn();
    target.scrollIntoView = scroll;
    target.focus = focus;
    document.body.appendChild(target);
    component.insertIntoPad('prepare pipeline');
    component.processPad();
    expect(voice.previewPipeline).toHaveBeenCalledWith('prepare pipeline');
    expect(component.studioResult()).not.toBeNull();
    expect(scroll).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();

    await component.applyStudioIntent();
    expect(voice.executeIntent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'create-task' }),
    );

    component.onStudioInput(valueEvent('   '));
    component.runStudio();
    expect(component.studioResult()).toBeNull();
    component.useStudioSample('sample text');
    expect(component.studioInput()).toBe('sample text');
    expect(voice.previewPipeline).toHaveBeenLastCalledWith('sample text');
    component.clearStudio();
    expect(component.studioResult()).toBeNull();
    voice.previewPipeline.mockReturnValueOnce({ intent: { kind: 'dictate' } });
    component.runStudio();
    await component.applyStudioIntent();
    expect(voice.executeIntent).toHaveBeenCalledTimes(1);

    component.usePadForTranslation();
    expect(component.translateInput()).toBe('prepare pipeline');
    component.onTranslateInput(valueEvent('Review the report'));
    component.setTranslateSource(valueEvent('en'));
    component.setWorkbenchTarget(valueEvent('es'));
    expect(component.translateSource()).toBe('en');
    expect(component.translateTarget()).toBe('es');
    expect(voice.ensureDictionaryCached).toHaveBeenCalledWith('en', 'es');
    component.runTranslation();
    expect(component.translateOutput()?.text).toBe('Informe revisado');
    component.copyTranslation();
    expect(voice.copyToClipboard).toHaveBeenLastCalledWith('Informe revisado');
    component.swapTranslationLanguages();
    expect(component.translateSource()).toBe('es');
    expect(component.translateTarget()).toBe('en');
    expect(component.translateInput()).toBe('Informe revisado');
    expect(component.translateOutput()).toBeNull();
    component.setTranslateSource(valueEvent('auto'));
    component.setTranslateSource(valueEvent('de'));
    expect(component.translateSource()).toBe('de');

    component.onTranslateInput(valueEvent('   '));
    component.runTranslation();
    expect(component.translateOutput()).toBeNull();
    component.setTranslateSource(valueEvent('es'));
    component.setWorkbenchTarget(valueEvent('es'));
    component.swapTranslationLanguages();
    expect(component.translateTarget()).toBe('en');
    component.jumpTo('missing-target');

    await component.seedDictionaries();
    await component.clearDictionaryCache();
    expect(voice.seedAllDictionaryPacks).toHaveBeenCalledTimes(1);
    expect(voice.clearDictionaryCache).toHaveBeenCalledTimes(1);

    component.onPadInput(valueEvent(''));
    component.usePadForTranslation();
    expect(component.translateInput()).toBeTruthy();
    target.remove();
  });

  it('updates language, target, engine, model and cache preferences', async () => {
    await component.setLanguage(valueEvent('de'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ language: 'de' });
    await component.setVoiceTarget(valueEvent('fr'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ translationTarget: 'fr' });
    expect(component.translateTarget()).toBe('fr');

    await component.onBooleanChange('cacheAudioEnabled', checkedEvent(true));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ cacheAudioEnabled: true });
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(1);
    await component.onBooleanChange('autoDetectLanguage', checkedEvent(false));
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(1);

    await component.selectAutoEngine();
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ engineId: 'auto', modelId: 'auto' });

    const whisper = VOICE_ENGINES.find((engine) => engine.id === 'whisper-cpp')!;
    const planned = VOICE_ENGINES.find((engine) => engine.availability !== 'available')!;
    expect(component.engineSelectable(whisper)).toBe(true);
    expect(component.engineSelectable(planned)).toBe(false);
    voice.isDesktop = false;
    expect(component.engineSelectable(whisper)).toBe(false);
    expect(component.isEngineSelected(whisper.id)).toBe(false);
    await component.selectEngine(whisper.id);
    expect(voice.updatePreferences).toHaveBeenCalledTimes(5);
    voice.isDesktop = true;
    await component.selectEngine(planned.id);
    expect(voice.updatePreferences).toHaveBeenCalledTimes(5);
    await component.selectEngine(whisper.id);
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({
      engineId: whisper.id,
      modelId: 'auto',
    });
    expect(component.isEngineSelected(whisper.id)).toBe(true);
    expect(component.isEngineSelected(planned.id)).toBe(false);

    expect(component.modelSelectable(VOICE_BUNDLED_MODEL)).toBe(true);
    expect(component.modelSelectable({ ...VOICE_BUNDLED_MODEL, availability: 'planned' })).toBe(
      false,
    );
    await component.selectModel({ ...VOICE_BUNDLED_MODEL, availability: 'planned' });
    expect(voice.updatePreferences).toHaveBeenCalledTimes(6);
    await component.selectModel(VOICE_BUNDLED_MODEL);
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({
      modelId: VOICE_BUNDLED_MODEL.id,
      engineId: VOICE_BUNDLED_MODEL.engineId,
      quantization: VOICE_BUNDLED_MODEL.quantization,
    });
    expect(component.isModelSelected(VOICE_BUNDLED_MODEL)).toBe(true);
    expect(component.modelIsLocal(VOICE_BUNDLED_MODEL)).toBe(true);
    voice.nativeStatus.set({ available: false, modelId: '', model: '' });
    expect(component.modelIsLocal(VOICE_BUNDLED_MODEL)).toBe(false);
    expect(component.modelStatusLabel(VOICE_BUNDLED_MODEL)).toBeTruthy();
    expect(
      component.modelStatusLabel({ ...VOICE_BUNDLED_MODEL, availability: 'planned' }),
    ).toBeTruthy();
    expect(
      component.modelStatusLabel({ ...VOICE_BUNDLED_MODEL, availability: 'reference' }),
    ).toBeTruthy();
    voice.isDesktop = false;
    expect(component.modelStatusLabel(VOICE_BUNDLED_MODEL)).toBeTruthy();
    expect(component.modelIsLocal(VOICE_BUNDLED_MODEL)).toBe(false);

    await component.setQuantization(valueEvent('fp16'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({
      quantization: 'fp16',
      modelId: 'auto',
    });
    await component.setAccelerator(valueEvent('cpu'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ accelerator: 'cpu' });
    await component.setVadSensitivity(valueEvent('high'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ vadSensitivity: 'high' });
    await component.setRetention(valueEvent('120'));
    expect(voice.updatePreferences).toHaveBeenLastCalledWith({ cacheRetentionMinutes: 120 });
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(2);
  });

  it('manages custom vocabulary terms with clamping and clearing', async () => {
    component.onVocabTermInput(valueEvent('DeepWork'));
    component.onVocabWeightInput(valueEvent('99'));
    expect(component.vocabWeight()).toBe(10);
    component.onVocabWeightInput(valueEvent('-3'));
    expect(component.vocabWeight()).toBe(1);
    component.onVocabWeightInput(valueEvent('not-a-number'));
    expect(component.vocabWeight()).toBe(6);
    component.onVocabWeightInput(valueEvent('7'));
    component.setVocabKind(valueEvent('project'));
    component.setVocabLanguage(valueEvent('en'));
    component.onVocabVariantsInput(valueEvent('deep work, deepwork'));
    expect(component.vocabTerm()).toBe('DeepWork');
    expect(component.vocabKind()).toBe('project');
    expect(component.vocabLanguage()).toBe('en');
    expect(component.vocabVariants()).toBe('deep work, deepwork');

    await component.addVocabulary();
    expect(voice.addVocabularyTerm).toHaveBeenCalledWith({
      term: 'DeepWork',
      weight: 7,
      kind: 'project',
      language: 'en',
      variants: 'deep work, deepwork',
    });
    expect(component.vocabTerm()).toBe('');
    expect(component.vocabVariants()).toBe('');

    component.onVocabTermInput(valueEvent('   '));
    await component.addVocabulary();
    expect(voice.addVocabularyTerm).toHaveBeenCalledTimes(1);

    await component.removeVocabulary('id-1');
    expect(voice.removeVocabularyEntry).toHaveBeenCalledWith('id-1');
    await component.learnVocabulary();
    expect(voice.learnVocabularyFromWorkspace).toHaveBeenCalledTimes(1);
    await component.clearUserVocabulary();
    expect(voice.clearUserVocabulary).toHaveBeenCalledTimes(1);
  });

  it('refreshes runtime, cache and history operations and labels', async () => {
    await component.refreshRuntime();
    expect(voice.refreshNativeStatus).toHaveBeenCalledTimes(1);
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(1);
    expect(voice.refreshDictionaryCacheCount).toHaveBeenCalledTimes(1);
    expect(capture.listInputs).toHaveBeenCalledTimes(1);

    await component.refreshCacheStats();
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(2);
    await component.clearAudioCache();
    expect(voice.clearAudioCache).toHaveBeenCalledTimes(1);
    expect(voice.refreshCacheStats).toHaveBeenCalledTimes(3);

    await component.copyFromHistory({ text: 'plain' });
    expect(voice.copyToClipboard).toHaveBeenLastCalledWith('plain');
    await component.copyFromHistory({ text: 'plain', translated: 'traducido' });
    expect(voice.copyToClipboard).toHaveBeenLastCalledWith('traducido');
    await component.removeHistory('h1');
    expect(voice.removeHistoryEntry).toHaveBeenCalledWith('h1');
    await component.clearHistory();
    expect(voice.clearHistory).toHaveBeenCalledTimes(1);

    expect(component.stateLabel('listening')).toBeTruthy();
    expect(component.stateDescription('listening')).toBeTruthy();
    expect(component.modelDescription(VOICE_BUNDLED_MODEL)).toBeTruthy();
    expect(component.modelDisplayName('unknown-model', 'Fallback')).toBe('Fallback');
    expect(component.tierLabel('balanced')).toBeTruthy();
    expect(component.batteryLabel('low')).toBeTruthy();
    const whisper = VOICE_ENGINES.find((engine) => engine.id === 'whisper-cpp')!;
    expect(component.engineRuntime(whisper)).toBeTruthy();
    expect(component.engineDescription(whisper)).toBeTruthy();
    expect(component.describeIntent({ kind: 'dictate' } as VoiceIntent)).toBeTruthy();
  });
});
