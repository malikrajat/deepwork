import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { MicButtonComponent } from '../../shared/components/mic-button/mic-button.component';
import { RouterLink } from '@angular/router';
import { VoiceService } from '../../core/services/voice.service';
import { SpeechService } from '../../core/services/speech.service';
import { VoiceCaptureService } from '../../core/services/voice-capture.service';
import { I18nService } from '../../core/services/i18n.service';
import { buildDictionaryCacheRows } from '../../core/services/voice.service';
import {
  VOICE_BUNDLED_MODEL_ID,
  VOICE_CACHE_RETENTION_OPTIONS,
  VOICE_ENGINES,
  VOICE_LANGUAGES,
  VOICE_MODELS,
  VOICE_STATE_DESCRIPTORS,
  VOICE_VOCABULARY_KINDS,
  voiceLanguage,
  type VoiceAudioInput,
  type VoiceEngineId,
  type VoiceEngineInfo,
  type VoiceHistoryEntry,
  type VoiceIntent,
  type VoiceLanguageCode,
  type VoiceLanguageSource,
  type VoiceModelInfo,
  type VoicePipelineResult,
  type VoicePreferences,
  type VoiceTranslationResult,
  type VoiceVocabularyKind,
} from '../../core/models/voice.model';
import { VOICE_COMMAND_CHEATSHEET, describeVoiceIntent } from '../../core/utils/voice-command.util';
import { VOICE_DICTIONARY } from '../../core/utils/voice-dictionary.data';
import {
  dictionaryCoverageFor,
  findLanguageByQuery,
} from '../../core/utils/voice-translation.util';
import { encodeDictionaryBuffer } from '../../core/utils/voice-dictionary-codec.util';
import '../../core/i18n/packs/voice';

/**
 * Offline voice & multi-language dictation studio.
 *
 * The page keeps the three things a person comes here to do — dictate,
 * translate and add their own words — with the essential behaviour and privacy
 * controls folded away. Runtime paths, engine catalogues, latency figures and
 * the pipeline workbench are deliberately not part of this screen. Nothing on
 * this page calls a remote service.
 */
@Component({
  selector: 'app-voice',
  imports: [PageHeaderComponent, MicButtonComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './voice.component.html',
  styleUrl: './voice.component.css',
})
export class VoiceComponent implements OnInit {
  readonly voice = inject(VoiceService);
  readonly speech = inject(SpeechService);
  readonly capture = inject(VoiceCaptureService);
  readonly i18n = inject(I18nService);
  readonly microphones = signal<ReadonlyArray<VoiceAudioInput>>([]);

  readonly languages = VOICE_LANGUAGES;
  readonly engines = VOICE_ENGINES;
  readonly models = VOICE_MODELS;
  readonly states = VOICE_STATE_DESCRIPTORS;
  readonly vocabularyKinds = VOICE_VOCABULARY_KINDS;
  readonly retentionOptions = VOICE_CACHE_RETENTION_OPTIONS;
  readonly cheatsheet = VOICE_COMMAND_CHEATSHEET;
  readonly dictionaryEntries = VOICE_DICTIONARY.length;
  readonly embeddedDictionaryBytes = encodeDictionaryBuffer(VOICE_DICTIONARY).length;
  readonly studioSamples: ReadonlyArray<string> = [
    'new task review the quarterly report by tomorrow high priority #work',
    'hello comma how are you question mark new paragraph capitalize next done period',
    'new goal ship the deep work release by 2027-01-15',
    'translate to Spanish review the report tomorrow',
    'terminar el informe mañana',
  ];

  readonly padText = signal('');
  readonly studioInput = signal(this.studioSamples[0]);
  readonly studioResult = signal<VoicePipelineResult | null>(null);

  readonly translateSource = signal<VoiceLanguageSource>('auto');
  readonly translateTarget = signal<VoiceLanguageCode>('es');
  readonly translateInput = signal('Review the report tomorrow and call the client.');
  readonly translateOutput = signal<VoiceTranslationResult | null>(null);

  readonly vocabTerm = signal('');
  readonly vocabWeight = signal(6);
  readonly vocabKind = signal<VoiceVocabularyKind>('project');
  readonly vocabLanguage = signal<VoiceLanguageCode>('en');
  readonly vocabVariants = signal('');

  readonly padDirection = computed(() => voiceLanguage(this.voice.detectedLanguage()).dir);
  readonly cacheStats = computed(() => this.voice.cacheStats());

  ngOnInit(): void {
    void this.voice.ensureLoaded();
    void this.refreshMicrophones();
  }

  async refreshMicrophones(): Promise<void> {
    this.microphones.set(await this.capture.listInputs());
  }

  async setMicrophone(event: Event): Promise<void> {
    const microphoneId = this.inputValue(event) || 'auto';
    await this.voice.updatePreferences({ microphoneId });
  }

  jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    const reduceMotion =
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }

  languageName(code: VoiceLanguageCode | string): string {
    const match =
      findLanguageByQuery(code) ??
      (VOICE_LANGUAGES.some((language) => language.code === code)
        ? (code as VoiceLanguageCode)
        : null);
    if (!match) return code;
    const language = voiceLanguage(match);
    return this.i18n.t(`components.voice.languages.${language.code}`, language.name);
  }

  stateLabel(state: string): string {
    return this.i18n.t(`components.voice.states.${state}.label`);
  }

  stateDescription(state: string): string {
    return this.i18n.t(`components.voice.states.${state}.description`);
  }

  kindLabel(kind: VoiceVocabularyKind): string {
    const fallback = VOICE_VOCABULARY_KINDS.find((item) => item.kind === kind)?.label ?? kind;
    return this.i18n.t(`pages.voice.vocabKinds.${kind}`, fallback);
  }

  private modelTranslationKey(id: string): string | null {
    if (id === VOICE_BUNDLED_MODEL_ID) return 'bundled';
    return VOICE_MODELS.some((model) => model.id === id) ? id : null;
  }

  modelTitle(model: VoiceModelInfo): string {
    const key = this.modelTranslationKey(model.id);
    return key ? this.i18n.t(`pages.voice.models.${key}.name`, model.name) : model.name;
  }

  modelDescription(model: VoiceModelInfo): string {
    const key = this.modelTranslationKey(model.id);
    return key
      ? this.i18n.t(`pages.voice.models.${key}.description`, model.description)
      : model.description;
  }

  modelDisplayName(id: string, fallback: string): string {
    const key = this.modelTranslationKey(id);
    return key ? this.i18n.t(`pages.voice.models.${key}.name`, fallback) : fallback;
  }

  tierLabel(tier: string): string {
    return this.i18n.t(`pages.voice.engine.tiers.${tier}`, tier);
  }

  batteryLabel(battery: string): string {
    return this.i18n.t(`pages.voice.engine.battery.${battery}`, battery);
  }

  directionOf(code: VoiceLanguageCode): 'ltr' | 'rtl' {
    return voiceLanguage(code).dir;
  }

  acceleratorLabel(accelerator: string): string {
    switch (accelerator) {
      case 'coreml':
        return 'CoreML';
      case 'nnapi':
        return 'NNAPI';
      case 'vulkan':
        return 'Vulkan';
      case 'cpu':
        return 'CPU';
      default:
        return 'Auto';
    }
  }

  engineName(engineId: VoiceEngineId): string {
    const fallback = VOICE_ENGINES.find((engine) => engine.id === engineId)?.name ?? engineId;
    return this.i18n.t(`pages.voice.engines.${engineId}.name`, fallback);
  }

  engineRuntime(engine: VoiceEngineInfo): string {
    return this.i18n.t(`pages.voice.engines.${engine.id}.runtime`, engine.runtime);
  }

  engineDescription(engine: VoiceEngineInfo): string {
    return this.i18n.t(`pages.voice.engines.${engine.id}.description`, engine.description);
  }

  describeIntent(intent: VoiceIntent): string {
    return describeVoiceIntent(intent, this.i18n.locale());
  }

  percent(value: number): number {
    return Math.round(Math.max(0, Math.min(1, value)) * 100);
  }

  formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  coverageFor(code: VoiceLanguageCode): number {
    return dictionaryCoverageFor(code);
  }

  pairRowsForTarget(): number {
    return buildDictionaryCacheRows('en', this.voice.preferences().translationTarget).length;
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
  }

  checkboxValue(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  onPadInput(event: Event): void {
    this.padText.set((event.target as HTMLTextAreaElement).value);
  }

  insertIntoPad(text: string): void {
    const phrase = text.replace(/\s+/g, ' ').trim();
    if (!phrase) return;
    this.padText.update((current) => (current ? `${current} ${phrase}` : phrase));
  }

  clearPad(): void {
    this.padText.set('');
  }

  processPad(): void {
    this.studioInput.set(this.padText().trim() || this.studioSamples[0]);
    this.runStudio();
    this.jumpTo('voice-pipeline');
  }

  usePadForTranslation(): void {
    this.translateInput.set(this.padText().trim() || this.studioSamples[0]);
    this.translateOutput.set(null);
    this.jumpTo('voice-translation');
  }

  copyPad(): void {
    const text = this.padText().trim();
    if (text) void this.voice.copyToClipboard(text);
  }

  // ── Pipeline tester ───────────────────────────────────────────────────────

  onStudioInput(event: Event): void {
    this.studioInput.set((event.target as HTMLTextAreaElement).value);
  }

  useStudioSample(sample: string): void {
    this.studioInput.set(sample);
    this.runStudio();
  }

  runStudio(): void {
    const raw = this.studioInput().trim();
    if (!raw) {
      this.studioResult.set(null);
      return;
    }
    this.studioResult.set(this.voice.previewPipeline(raw));
  }

  clearStudio(): void {
    this.studioResult.set(null);
  }

  async applyStudioIntent(): Promise<void> {
    const intent = this.studioResult()?.intent;
    if (!intent || intent.kind === 'dictate') return;
    await this.voice.executeIntent(intent);
  }

  // ── Translation workbench ─────────────────────────────────────────────────

  onTranslateInput(event: Event): void {
    this.translateInput.set((event.target as HTMLTextAreaElement).value);
  }

  setTranslateSource(event: Event): void {
    const value = this.inputValue(event);
    this.translateSource.set(value === 'auto' ? 'auto' : (value as VoiceLanguageCode));
  }

  setWorkbenchTarget(event: Event): void {
    const value = this.inputValue(event) as VoiceLanguageCode;
    this.translateTarget.set(value);
    void this.voice.ensureDictionaryCached('en', value);
  }

  swapTranslationLanguages(): void {
    const target = this.translateTarget();
    const currentSource = this.translateSource();
    const source = currentSource === 'auto' ? this.voice.preferences().language : currentSource;
    this.translateSource.set(target);
    this.translateTarget.set(source === target ? (source === 'en' ? 'es' : 'en') : source);
    const previousResult = this.translateOutput();
    if (previousResult) {
      this.translateInput.set(previousResult.text);
      this.translateOutput.set(null);
    }
  }

  runTranslation(): void {
    const text = this.translateInput().trim();
    if (!text) {
      this.translateOutput.set(null);
      return;
    }
    this.translateOutput.set(
      this.voice.translateText(text, this.translateTarget(), this.translateSource()),
    );
  }

  copyTranslation(): void {
    const text = this.translateOutput()?.text;
    if (text) void this.voice.copyToClipboard(text);
  }

  async seedDictionaries(): Promise<void> {
    await this.voice.seedAllDictionaryPacks();
  }

  async clearDictionaryCache(): Promise<void> {
    await this.voice.clearDictionaryCache();
  }

  // ── Preferences ───────────────────────────────────────────────────────────

  async setLanguage(event: Event): Promise<void> {
    const language = this.inputValue(event) as VoiceLanguageCode;
    await this.voice.updatePreferences({ language });
  }

  async setVoiceTarget(event: Event): Promise<void> {
    const translationTarget = this.inputValue(event) as VoiceLanguageCode;
    await this.voice.updatePreferences({ translationTarget });
    this.translateTarget.set(translationTarget);
  }

  async onBooleanChange(key: keyof VoicePreferences, event: Event): Promise<void> {
    const checked = this.checkboxValue(event);
    const patch: Partial<VoicePreferences> = {};
    (patch as Record<string, unknown>)[key] = checked;
    await this.voice.updatePreferences(patch);
    if (key === 'cacheAudioEnabled' || key === 'cacheRetentionMinutes') {
      await this.voice.refreshCacheStats();
    }
  }

  async selectAutoEngine(): Promise<void> {
    await this.voice.updatePreferences({ engineId: 'auto', modelId: 'auto' });
  }

  engineSelectable(engine: VoiceEngineInfo): boolean {
    return this.voice.isDesktop && engine.availability === 'available';
  }

  async selectEngine(engineId: VoiceEngineId): Promise<void> {
    const engine = VOICE_ENGINES.find((entry) => entry.id === engineId);
    if (!engine || !this.engineSelectable(engine)) return;
    await this.voice.updatePreferences({ engineId, modelId: 'auto' });
  }

  isEngineSelected(engineId: VoiceEngineId): boolean {
    if (!this.voice.isDesktop) return false;
    const prefs = this.voice.preferences();
    if (prefs.engineId === engineId) return true;
    return prefs.engineId === 'auto' && this.voice.runtime().engineId === engineId;
  }

  modelSelectable(model: VoiceModelInfo): boolean {
    return model.availability === 'bundled';
  }

  async selectModel(model: VoiceModelInfo): Promise<void> {
    if (!this.modelSelectable(model)) return;
    await this.voice.updatePreferences({
      modelId: model.id,
      engineId: model.engineId,
      quantization: model.quantization,
    });
  }

  isModelSelected(model: VoiceModelInfo): boolean {
    return (
      this.voice.isDesktop &&
      this.voice.runtime().modelId === model.id &&
      model.availability === 'bundled'
    );
  }

  modelIsLocal(model: VoiceModelInfo): boolean {
    if (model.availability !== 'bundled' || !this.voice.isDesktop) return false;
    const status = this.voice.nativeStatus();
    if (!status?.available) return false;
    return (
      status.modelId === model.id ||
      `${status.model ?? ''}`.toLowerCase().includes('ggml-small-q5_1')
    );
  }

  modelStatusLabel(model: VoiceModelInfo): string {
    if (model.availability === 'planned') {
      return this.i18n.t('pages.voice.engine.modelStatus.planned');
    }
    if (model.availability === 'reference') {
      return this.i18n.t('pages.voice.engine.modelStatus.reference');
    }
    if (!this.voice.isDesktop) return this.i18n.t('pages.voice.engine.modelStatus.desktopOnly');
    return this.i18n.t(
      this.modelIsLocal(model)
        ? 'pages.voice.engine.modelStatus.bundled'
        : 'pages.voice.engine.modelStatus.notInstalled',
    );
  }

  async setQuantization(event: Event): Promise<void> {
    const quantization = this.inputValue(event) as VoicePreferences['quantization'];
    await this.voice.updatePreferences({ quantization, modelId: 'auto' });
  }

  async setAccelerator(event: Event): Promise<void> {
    const accelerator = this.inputValue(event) as VoicePreferences['accelerator'];
    await this.voice.updatePreferences({ accelerator });
  }

  async setVadSensitivity(event: Event): Promise<void> {
    const vadSensitivity = this.inputValue(event) as VoicePreferences['vadSensitivity'];
    await this.voice.updatePreferences({ vadSensitivity });
  }

  async setRetention(event: Event): Promise<void> {
    const cacheRetentionMinutes = Number(this.inputValue(event));
    await this.voice.updatePreferences({ cacheRetentionMinutes });
    await this.voice.refreshCacheStats();
  }

  // ── Vocabulary ────────────────────────────────────────────────────────────

  onVocabTermInput(event: Event): void {
    this.vocabTerm.set(this.inputValue(event));
  }

  onVocabWeightInput(event: Event): void {
    const value = Number(this.inputValue(event));
    this.vocabWeight.set(Number.isFinite(value) ? Math.min(10, Math.max(1, Math.round(value))) : 6);
  }

  setVocabKind(event: Event): void {
    this.vocabKind.set(this.inputValue(event) as VoiceVocabularyKind);
  }

  setVocabLanguage(event: Event): void {
    this.vocabLanguage.set(this.inputValue(event) as VoiceLanguageCode);
  }

  onVocabVariantsInput(event: Event): void {
    this.vocabVariants.set(this.inputValue(event));
  }

  async addVocabulary(): Promise<void> {
    const term = this.vocabTerm().trim();
    if (!term) return;
    await this.voice.addVocabularyTerm({
      term,
      weight: this.vocabWeight(),
      kind: this.vocabKind(),
      language: this.vocabLanguage(),
      variants: this.vocabVariants(),
    });
    this.vocabTerm.set('');
    this.vocabVariants.set('');
  }

  async removeVocabulary(id: string): Promise<void> {
    await this.voice.removeVocabularyEntry(id);
  }

  async learnVocabulary(): Promise<void> {
    await this.voice.learnVocabularyFromWorkspace();
  }

  async clearUserVocabulary(): Promise<void> {
    await this.voice.clearUserVocabulary();
  }

  // ── Runtime, cache & history ──────────────────────────────────────────────

  async refreshRuntime(): Promise<void> {
    await this.voice.refreshNativeStatus();
    await this.voice.refreshCacheStats();
    await this.voice.refreshDictionaryCacheCount();
    await this.refreshMicrophones();
  }

  async refreshCacheStats(): Promise<void> {
    await this.voice.refreshCacheStats();
  }

  async clearAudioCache(): Promise<void> {
    await this.voice.clearAudioCache();
    await this.voice.refreshCacheStats();
  }

  async copyFromHistory(entry: VoiceHistoryEntry): Promise<void> {
    await this.voice.copyToClipboard(entry.translated || entry.text);
  }

  async removeHistory(id: string): Promise<void> {
    await this.voice.removeHistoryEntry(id);
  }

  async clearHistory(): Promise<void> {
    await this.voice.clearHistory();
  }
}
