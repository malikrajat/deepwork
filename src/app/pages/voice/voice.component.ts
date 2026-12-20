import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { MicButtonComponent } from '../../shared/components/mic-button/mic-button.component';
import { RouterLink } from '@angular/router';
import { VoiceService } from '../../core/services/voice.service';
import { SpeechService } from '../../core/services/speech.service';
import { VoiceCaptureService } from '../../core/services/voice-capture.service';
import { I18nService } from '../../core/services/i18n.service';
import { buildDictionaryCacheRows } from '../../core/services/voice.service';
import {
  VOICE_CACHE_RETENTION_OPTIONS,
  VOICE_ENGINES,
  VOICE_LANGUAGES,
  VOICE_MODELS,
  VOICE_STATE_DESCRIPTORS,
  VOICE_VOCABULARY_KINDS,
  voiceLanguage,
  type VoiceAudioInput,
  type VoiceEngineId,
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

/**
 * Offline voice & multi-language dictation studio.
 *
 * One page for the whole local stack: runtime status and local model folders,
 * live dictation pad with the universal overlay, an offline pipeline tester,
 * the embedded multi-language translator, custom vocabulary, CPU/accelerator
 * and quantization choices, the latency budget, privacy/cache controls and the
 * command cheat sheet. Nothing on this page calls a remote service.
 */
@Component({
  selector: 'app-voice',
  imports: [PageHeaderComponent, IconComponent, MicButtonComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Offline voice &amp; multi-language dictation -->
    <app-page-header
      [eyebrow]="i18n.t('pages.voice.eyebrow', 'On-device language')"
      [title]="i18n.t('pages.voice.title', 'Offline voice & multi-language dictation')"
      [subtitle]="
        i18n.t(
          'pages.voice.subtitle',
          'Local speech recognition, real-time dictation, custom DeepWork vocabulary and offline translation ? every audio frame, model and transcript stays on this device.'
        )
      "
    >
      <div class="header-stats">
        <div class="stat-pill">
          <span class="stat-value">0</span>
          <span class="stat-label">network calls</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ voice.runtime().engine.name }}</span>
          <span class="stat-label">local engine</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ voice.latency().estimatedMs }} ms</span>
          <span class="stat-label">latency budget</span>
        </div>
        <div class="stat-pill">
          <span class="stat-value">{{ languages.length }}</span>
          <span class="stat-label">languages</span>
        </div>
      </div>
    </app-page-header>

    @if (voice.notice()) {
      <p class="notice" role="status">{{ voice.notice() }}</p>
    }

    <nav class="chip-row" aria-label="Jump to a voice section">
      <button class="chip-link" type="button" (click)="jumpTo('voice-status')">
        Runtime status
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-dictation')">
        Dictation pad
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-pipeline')">
        Pipeline tester
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-translation')">
        Translation
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-vocabulary')">
        Vocabulary
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-engine')">
        Engine &amp; DSP
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-privacy')">
        Privacy &amp; cache
      </button>
      <button class="chip-link" type="button" (click)="jumpTo('voice-accessibility')">
        Accessibility
      </button>
    </nav>

    <section id="voice-status" class="panel" aria-labelledby="voice-status-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-status-title" class="panel-title">Local runtime status</h2>
          <p class="panel-note">
            Whisper.cpp, Vosk and native neural accelerators run inside the desktop app with no
            cloud fallback. The voice studio, pipeline, dictionaries and translation work offline in
            both builds.
          </p>
        </div>
        <button class="btn" type="button" (click)="refreshRuntime()">Refresh status</button>
      </div>

      <ul class="state-legend" aria-label="Dictation state indicators">
        @for (descriptor of states; track descriptor.state) {
          <li>
            <span [class]="'voice-chip state-' + descriptor.state" [title]="descriptor.description">
              <span class="chip-dot" aria-hidden="true"></span>{{ descriptor.label }}
            </span>
          </li>
        }
      </ul>

      <div class="status-grid">
        <div class="status-card">
          <h3 class="card-title">Active runtime</h3>
          <dl class="fact-list">
            <div>
              <dt>Mode</dt>
              <dd>{{ voice.isDesktop ? 'Tauri desktop' : 'Browser build' }}</dd>
            </div>
            <div>
              <dt>Engine</dt>
              <dd>{{ voice.runtime().engine.name }}</dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>{{ voice.runtime().modelName }}</dd>
            </div>
            <div>
              <dt>Quantization</dt>
              <dd>{{ voice.runtime().quantization.toUpperCase() }}</dd>
            </div>
            <div>
              <dt>Accelerator</dt>
              <dd>{{ acceleratorLabel(voice.runtime().accelerator) }}</dd>
            </div>
            <div>
              <dt>Latency budget</dt>
              <dd>
                {{ voice.latency().estimatedMs }} ms / {{ voice.latency().targetMs }} ms target
                <span class="mono-note" [class.over-budget]="!voice.latency().meetsTarget">
                  {{ voice.latency().meetsTarget ? 'within target' : 'over target' }}
                </span>
              </dd>
            </div>
            <div>
              <dt>Telemetry</dt>
              <dd>Disabled (local only)</dd>
            </div>
            <div>
              <dt>Network</dt>
              <dd>Disabled for voice</dd>
            </div>
          </dl>
        </div>

        <div class="status-card">
          <h3 class="card-title">Local model pack &amp; folders</h3>
          @if (!voice.isDesktop) {
            <p class="panel-note">
              Browser build: field microphones use the browser speech engine, while the pipeline
              tester, translation, vocabulary, commands and quote-aware cache run fully offline. The
              packaged Tauri app runs the embedded local Whisper.cpp engine.
            </p>
          } @else if (voice.localReady()) {
            <p class="ready-line">
              <app-icon name="check" [size]="15" /> Local speech runtime ready —
              {{ voice.nativeStatus()?.engine }} with {{ voice.nativeStatus()?.model }} ({{
                (voice.nativeStatus()?.quantization ?? 'int8').toUpperCase()
              }}).
            </p>
          } @else {
            <p class="warning-line">
              {{ voice.nativeStatus()?.reason || 'Checking the local runtime…' }}
            </p>
            @if (voice.nativeChecked() && voice.nativeStatus()?.installSteps?.length) {
              <ol class="steps-list">
                @for (step of voice.nativeStatus()?.installSteps; track step) {
                  <li>{{ step }}</li>
                }
              </ol>
            }
          }
          @if (voice.isDesktop && voice.nativeStatus(); as status) {
            <dl class="fact-list path-list">
              <div>
                <dt>Runtime</dt>
                <dd>
                  <code>{{ status.runtimeDir }}</code>
                </dd>
              </div>
              <div>
                <dt>Active model folder</dt>
                <dd>
                  <code>{{ status.modelsDir }}</code>
                </dd>
              </div>
              <div>
                <dt>Cache folder</dt>
                <dd>
                  <code>{{ status.cacheDir }}</code>
                </dd>
              </div>
            </dl>
          }
        </div>
      </div>
    </section>

    <section id="voice-dictation" class="panel" aria-labelledby="voice-dictation-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-dictation-title" class="panel-title">Live dictation pad</h2>
          <p class="panel-note">
            Press Dictate or use <kbd>Ctrl/Cmd+Shift+V</kbd> from any page. The overlay shows the
            waveform, interim preview, translation and state. Audio streams into the in-memory ring
            buffer and never leaves the device.
          </p>
        </div>
        <a class="btn ghost" routerLink="/tasks">Open tasks</a>
      </div>

      <div class="dictation-toolbar">
        <label class="inline-field">
          Dictation language
          <select
            [value]="voice.preferences().language"
            (change)="setLanguage($event)"
            aria-label="Dictation language"
          >
            @for (language of languages; track language.code) {
              <option
                [value]="language.code"
                [selected]="language.code === voice.preferences().language"
              >
                {{ language.name }} · {{ language.nativeName }}
              </option>
            }
          </select>
        </label>
        @if (voice.isDesktop) {
          <label class="inline-field">
            Microphone
            <select
              [value]="voice.preferences().microphoneId"
              (change)="setMicrophone($event)"
              (mousedown)="refreshMicrophones()"
              aria-label="Microphone"
            >
              <option value="auto" [selected]="voice.preferences().microphoneId === 'auto'">
                Automatic (built-in preferred)
              </option>
              @for (microphone of microphones(); track microphone.id) {
                <option
                  [value]="microphone.id"
                  [selected]="microphone.id === voice.preferences().microphoneId"
                >
                  {{ microphone.label }}
                </option>
              }
            </select>
          </label>
        }
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().translationEnabled"
            (change)="onBooleanChange('translationEnabled', $event)"
          />
          Translate while dictating
        </label>
        <label class="inline-field">
          Translate to
          <select
            [value]="voice.preferences().translationTarget"
            (change)="setVoiceTarget($event)"
            aria-label="Dictation translation target"
          >
            @for (language of languages; track language.code) {
              <option
                [value]="language.code"
                [selected]="language.code === voice.preferences().translationTarget"
              >
                {{ language.name }}
              </option>
            }
          </select>
        </label>
        <app-mic-button owner="voice-pad" label="Dictate" (dictation)="insertIntoPad($event)" />
      </div>
      @if (capture.activeDeviceLabel()) {
        <p class="panel-note" aria-live="polite">
          Microphone in use: {{ capture.activeDeviceLabel() }}
        </p>
      }

      <label class="field-label" for="voicePad">Dictation target</label>
      <textarea
        #padInput
        id="voicePad"
        class="pad-input"
        rows="6"
        [dir]="padDirection()"
        [value]="padText()"
        (input)="onPadInput($event)"
        placeholder="Press Dictate and speak, or type here. Try “new task review the quarterly report by tomorrow high priority”."
      ></textarea>
      <div class="pad-actions">
        <button class="btn" type="button" (click)="processPad()">
          Process with offline pipeline
        </button>
        <button class="btn" type="button" (click)="usePadForTranslation()">Translate pad</button>
        <button class="btn ghost" type="button" (click)="copyPad()" [disabled]="!padText()">
          Copy pad
        </button>
        <button class="btn ghost" type="button" (click)="clearPad()">Clear pad</button>
        @if (speech.listening() || speech.starting()) {
          <button class="btn btn-danger" type="button" (click)="speech.stop()">
            Stop dictation
          </button>
        }
      </div>

      <div class="live-preview" aria-live="polite">
        <div class="preview-row">
          <span class="preview-label">State</span>
          <span>
            <span [class]="'voice-chip state-' + voice.sessionState()">
              <span class="chip-dot" aria-hidden="true"></span>{{ voice.stateDescriptor().label }}
            </span>
            <span class="mono-note">{{ speech.engineLabel() }}</span>
          </span>
        </div>
        <div class="preview-row">
          <span class="preview-label">Interim</span>
          <span class="preview-value">{{ voice.interim() || '—' }}</span>
        </div>
        <div class="preview-row">
          <span class="preview-label">Transcript</span>
          <span class="preview-value">{{ voice.transcript() || '—' }}</span>
        </div>
        @if (voice.translated()) {
          <div class="preview-row">
            <span class="preview-label">Translation</span>
            <span class="preview-value is-translation">{{ voice.translated() }}</span>
          </div>
        }
        @if (voice.lastIntent(); as intent) {
          @if (intent.kind !== 'dictate') {
            <div class="preview-row">
              <span class="preview-label">Intent</span>
              <span class="intent-line">{{ describeIntent(intent) }}</span>
            </div>
          }
        }
        @if (voice.commandsApplied().length) {
          <div class="preview-row">
            <span class="preview-label">Commands</span>
            <span class="tag-row">
              @for (command of voice.commandsApplied(); track command) {
                <span class="mini-tag">{{ command }}</span>
              }
            </span>
          </div>
        }
        @if (speech.error(); as failure) {
          <p class="warning-line" role="alert">
            <strong>{{ failure.title }}:</strong> {{ failure.message }}
          </p>
        }
      </div>
    </section>

    <section id="voice-pipeline" class="panel" aria-labelledby="voice-pipeline-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-pipeline-title" class="panel-title">Offline pipeline tester</h2>
          <p class="panel-note">
            Feed a raw engine transcript through the same deterministic local pipeline used by
            dictation: custom vocabulary → spoken punctuation &amp; formatting → language detection
            → offline translation → hands-free intent parsing.
          </p>
        </div>
      </div>

      <div class="sample-row">
        @for (sample of studioSamples; track sample) {
          <button class="chip-btn" type="button" (click)="useStudioSample(sample)">
            {{ sample }}
          </button>
        }
      </div>
      <label class="field-label" for="voiceStudioInput">Raw engine transcript</label>
      <textarea
        id="voiceStudioInput"
        class="studio-input"
        rows="3"
        [value]="studioInput()"
        (input)="onStudioInput($event)"
      ></textarea>
      <div class="pad-actions">
        <button class="btn btn-primary" type="button" (click)="runStudio()">Process offline</button>
        <button class="btn ghost" type="button" (click)="clearStudio()">Clear result</button>
      </div>

      @if (studioResult(); as result) {
        <div class="pipeline-result" aria-live="polite">
          <div class="stage-grid">
            <div class="stage">
              <span class="stage-label">1 · Custom vocabulary</span>
              <span>{{
                result.vocabularyCorrections.join(', ') || 'No mis-recognitions to correct'
              }}</span>
            </div>
            <div class="stage">
              <span class="stage-label">2 · Punctuation &amp; formatting</span>
              <span>{{ result.commands.join(', ') || 'No spoken commands' }}</span>
            </div>
            <div class="stage is-wide">
              <span class="stage-label">3 · Processed text</span>
              <strong>{{ result.text || '—' }}</strong>
            </div>
            <div class="stage">
              <span class="stage-label">4 · Language detection</span>
              <span
                >{{ languageName(result.detectedLanguage) }} ({{ result.detectedLanguage }})</span
              >
            </div>
            <div class="stage">
              <span class="stage-label">5 · Offline translation</span>
              <span>
                {{ result.translated || 'Translation is off for this pass' }}
                @if (result.targetLanguage) {
                  · {{ languageName(result.targetLanguage) }}
                }
              </span>
            </div>
            <div class="stage is-wide">
              <span class="stage-label">6 · Hands-free intent</span>
              <span>{{ describeIntent(result.intent) }}</span>
            </div>
          </div>
          @if (result.intent.kind !== 'dictate') {
            <div class="card-actions">
              <button class="btn btn-primary" type="button" (click)="applyStudioIntent()">
                @switch (result.intent.kind) {
                  @case ('create-task') {
                    Create task
                  }
                  @case ('create-goal') {
                    Create goal
                  }
                  @default {
                    Apply intent
                  }
                }
              </button>
            </div>
          }
        </div>
      }
    </section>

    <section id="voice-translation" class="panel" aria-labelledby="voice-translation-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-translation-title" class="panel-title">Local multi-language translation</h2>
          <p class="panel-note">
            A lightweight offline NMT-style phrase engine built on an embedded dictionary, with
            phrase-first matching, script-aware detection, RTL handling and CJK spacing. Primary
            language pairs are cached in local SQLite (or a compact DWF1 binary buffer) — zero
            network lookups.
          </p>
        </div>
      </div>

      <div class="translate-controls">
        <label class="inline-field">
          From
          <select
            [value]="translateSource()"
            (change)="setTranslateSource($event)"
            aria-label="Translate from language"
          >
            <option value="auto" [selected]="translateSource() === 'auto'">Auto-detect</option>
            @for (language of languages; track language.code) {
              <option [value]="language.code" [selected]="language.code === translateSource()">
                {{ language.name }} · {{ language.nativeName }}
              </option>
            }
          </select>
        </label>
        <button class="btn ghost" type="button" (click)="swapTranslationLanguages()">⇄ Swap</button>
        <label class="inline-field">
          To
          <select
            [value]="translateTarget()"
            (change)="setWorkbenchTarget($event)"
            aria-label="Translate to language"
          >
            @for (language of languages; track language.code) {
              <option [value]="language.code" [selected]="language.code === translateTarget()">
                {{ language.name }} · {{ language.nativeName }}
              </option>
            }
          </select>
        </label>
      </div>

      <div class="translate-grid">
        <div>
          <label class="field-label" for="voiceTranslateInput">Text to translate</label>
          <textarea
            id="voiceTranslateInput"
            class="translate-input"
            rows="5"
            [value]="translateInput()"
            (input)="onTranslateInput($event)"
          ></textarea>
          <div class="pad-actions">
            <button class="btn btn-primary" type="button" (click)="runTranslation()">
              Translate offline
            </button>
            <button
              class="btn ghost"
              type="button"
              (click)="copyTranslation()"
              [disabled]="!translateOutput()"
            >
              Copy result
            </button>
          </div>
        </div>
        <div class="translate-output" aria-live="polite">
          @if (translateOutput(); as output) {
            <p class="translate-result" [dir]="directionOf(output.targetLanguage)">
              {{ output.text }}
            </p>
            <p class="translate-meta">
              {{ languageName(output.sourceLanguage) }} →
              {{ languageName(output.targetLanguage) }} · coverage {{ percent(output.coverage) }}% ·
              confidence {{ percent(output.confidence) }}% · detected
              {{ languageName(output.detectedLanguage) }}
            </p>
            @if (output.matchedPhrases.length) {
              <p class="translate-meta">
                <strong>Matched phrases:</strong> {{ output.matchedPhrases.join(', ') }}
              </p>
            }
            @if (output.untranslated.length) {
              <p class="translate-meta">
                <strong>Kept verbatim:</strong> {{ output.untranslated.join(', ') }}
              </p>
            }
            <p class="translate-meta">
              Engine: {{ output.engine }} · network requests: {{ output.networkRequests }}
            </p>
          } @else {
            <p class="panel-note">
              Type or paste text, then translate with the embedded offline dictionary. Try “Review
              the report tomorrow and buy groceries” or “नया कार्य कल”.
            </p>
          }
        </div>
      </div>

      <div class="dictionary-summary">
        <div class="summary-tile">
          <span class="summary-value">{{ embeddedDictionaryBytes }} B</span>
          <span class="summary-label">DWF1 binary pack ({{ dictionaryEntries }} concepts)</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">{{ voice.dictionaryCoverage() }}</span>
          <span class="summary-label"
            >entries for {{ languageName(voice.preferences().translationTarget) }}</span
          >
        </div>
        <div class="summary-tile">
          <span class="summary-value">{{ voice.dictionaryCacheCount() }}</span>
          <span class="summary-label">rows in local dictionary cache</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">{{
            voice.preferences().translationTarget === 'en' ? '—' : pairRowsForTarget()
          }}</span>
          <span class="summary-label"
            >rows for en → {{ voice.preferences().translationTarget }}</span
          >
        </div>
      </div>
      <div class="card-actions">
        <button class="btn" type="button" (click)="seedDictionaries()">
          Cache all primary dictionary packs
        </button>
        <button class="btn ghost" type="button" (click)="clearDictionaryCache()">
          Clear dictionary cache
        </button>
      </div>

      <div class="language-grid">
        @for (language of languages; track language.code) {
          <article class="language-card" [dir]="language.dir">
            <div class="language-head">
              <strong>{{ language.nativeName }}</strong>
              <span class="lang-code">{{ language.code }}</span>
            </div>
            <span class="language-name">{{ language.name }} · {{ language.script }}</span>
            <span class="language-sample">{{ language.sample }}</span>
            <span class="language-meta">
              {{ coverageFor(language.code) }} dictionary entries · STT
              {{ language.stt ? 'on-device' : '—' }}
            </span>
          </article>
        }
      </div>
    </section>

    <section id="voice-vocabulary" class="panel" aria-labelledby="voice-vocabulary-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-vocabulary-title" class="panel-title">
            Custom vocabulary &amp; domain adaptation
          </h2>
          <p class="panel-note">
            Bias the local language model toward DeepWork terms, project names, technical jargon and
            people. Phrases matching a variant are corrected after transcription; weights 1–10 feed
            the local LM bias prompt. Nothing is uploaded.
          </p>
        </div>
      </div>

      <div class="vocab-form">
        <label class="vocab-field">
          <span>Term</span>
          <input
            id="vocabTerm"
            class="field-input"
            type="text"
            maxlength="64"
            placeholder="e.g. Kubernetes, Q3 Roadmap"
            [value]="vocabTerm()"
            (input)="onVocabTermInput($event)"
          />
        </label>
        <label class="vocab-field is-narrow">
          <span>Weight (1–10)</span>
          <input
            id="vocabWeight"
            class="field-input narrow-input"
            type="number"
            min="1"
            max="10"
            [value]="vocabWeight()"
            (input)="onVocabWeightInput($event)"
          />
        </label>
        <label class="vocab-field">
          <span>Kind</span>
          <select
            id="vocabKind"
            class="field-input"
            [value]="vocabKind()"
            (change)="setVocabKind($event)"
          >
            @for (kind of vocabularyKinds; track kind.kind) {
              <option [value]="kind.kind" [selected]="kind.kind === vocabKind()">
                {{ kind.label }}
              </option>
            }
          </select>
        </label>
        <label class="vocab-field">
          <span>Language</span>
          <select
            id="vocabLanguage"
            class="field-input"
            [value]="vocabLanguage()"
            (change)="setVocabLanguage($event)"
          >
            @for (language of languages; track language.code) {
              <option [value]="language.code" [selected]="language.code === vocabLanguage()">
                {{ language.name }}
              </option>
            }
          </select>
        </label>
        <label class="vocab-field is-wide">
          <span>Mis-recognition variants (comma separated)</span>
          <input
            id="vocabVariants"
            class="field-input"
            type="text"
            placeholder="cube renetis, cooper netties"
            [value]="vocabVariants()"
            (input)="onVocabVariantsInput($event)"
          />
        </label>
        <button
          class="btn btn-primary"
          type="button"
          (click)="addVocabulary()"
          [disabled]="!vocabTerm().trim()"
        >
          Add term
        </button>
      </div>
      <div class="card-actions">
        <button class="btn" type="button" (click)="learnVocabulary()">
          Learn from tasks &amp; goals
        </button>
        <button
          class="btn ghost"
          type="button"
          (click)="clearUserVocabulary()"
          [disabled]="voice.userVocabulary().length === 0"
        >
          Clear custom terms
        </button>
        <span class="panel-note"
          >{{ voice.biasTokenCount() }} weighted bias tokens ready for the local language
          model.</span
        >
      </div>

      <div class="vocab-columns">
        <div>
          <h3 class="card-title">
            Built-in DeepWork vocabulary ({{ voice.builtInVocabulary().length }})
          </h3>
          <ul class="vocab-list">
            @for (entry of voice.builtInVocabulary(); track entry.id) {
              <li>
                <span class="vocab-term">{{ entry.term }}</span>
                <span class="vocab-meta"
                  >{{ entry.kind }} · weight {{ entry.weight }} ·
                  {{ entry.variants.join(', ') || 'no variants' }}</span
                >
              </li>
            }
          </ul>
        </div>
        <div>
          <h3 class="card-title">Your vocabulary ({{ voice.userVocabulary().length }})</h3>
          <ul class="vocab-list">
            @for (entry of voice.userVocabulary(); track entry.id) {
              <li>
                <span class="vocab-term">{{ entry.term }}</span>
                <span class="vocab-meta">
                  {{ entry.kind }} · {{ entry.language }} · weight {{ entry.weight }}
                  @if (entry.variants.length) {
                    · {{ entry.variants.join(', ') }}
                  }
                </span>
                <button
                  class="chip-remove"
                  type="button"
                  (click)="removeVocabulary(entry.id)"
                  [attr.aria-label]="'Remove ' + entry.term"
                >
                  Remove
                </button>
              </li>
            } @empty {
              <li class="empty-note">
                No custom terms yet. Add one above, or let DeepWork suggest terms from your tasks
                and goal names.
              </li>
            }
          </ul>
        </div>
      </div>
    </section>

    <section id="voice-engine" class="panel" aria-labelledby="voice-engine-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-engine-title" class="panel-title">
            Local speech engines, quantization &amp; DSP
          </h2>
          <p class="panel-note">
            Choose a local inference engine, model quantization and accelerator preference. INT8
            models keep the latency budget under 150 ms and reduce battery drain; audio frames pass
            through local noise suppression, echo gating, AGC and voice activity detection first.
          </p>
        </div>
      </div>

      <div class="engine-grid">
        <button
          class="engine-card"
          type="button"
          [class.selected]="voice.preferences().engineId === 'auto'"
          (click)="selectAutoEngine()"
        >
          <span class="engine-name">Auto-select</span>
          <span class="engine-runtime">Fastest compatible local engine</span>
          <span class="engine-desc"
            >Chooses the lowest-latency local model for your language and accelerator.</span
          >
          <span class="engine-tags"
            ><span class="mini-tag">offline</span><span class="mini-tag">auto</span></span
          >
        </button>
        @for (engine of engines; track engine.id) {
          <button
            class="engine-card"
            type="button"
            [class.selected]="isEngineSelected(engine.id)"
            (click)="selectEngine(engine.id)"
          >
            <span class="engine-name">{{ engine.name }}</span>
            <span class="engine-runtime">{{ engine.runtime }}</span>
            <span class="engine-desc">{{ engine.description }}</span>
            <span class="engine-tags">
              @for (accelerator of engine.accelerators; track accelerator) {
                <span class="mini-tag">{{ acceleratorLabel(accelerator) }}</span>
              }
              @for (quantization of engine.quantization; track quantization) {
                <span class="mini-tag">{{ quantization.toUpperCase() }}</span>
              }
            </span>
          </button>
        }
      </div>

      <div class="form-grid">
        <label class="inline-field">
          Quantization
          <select
            [value]="voice.preferences().quantization"
            (change)="setQuantization($event)"
            aria-label="Model quantization"
          >
            <option value="int8" [selected]="voice.preferences().quantization === 'int8'">
              INT8 · fastest, lowest battery
            </option>
            <option value="fp16" [selected]="voice.preferences().quantization === 'fp16'">
              FP16 · balanced accuracy
            </option>
            <option value="fp32" [selected]="voice.preferences().quantization === 'fp32'">
              FP32 · reference
            </option>
          </select>
        </label>
        <label class="inline-field">
          Accelerator
          <select
            [value]="voice.preferences().accelerator"
            (change)="setAccelerator($event)"
            aria-label="Neural accelerator preference"
          >
            <option value="auto" [selected]="voice.preferences().accelerator === 'auto'">
              Auto (best available)
            </option>
            <option value="coreml" [selected]="voice.preferences().accelerator === 'coreml'">
              CoreML · macOS / iOS
            </option>
            <option value="nnapi" [selected]="voice.preferences().accelerator === 'nnapi'">
              NNAPI · Android
            </option>
            <option value="vulkan" [selected]="voice.preferences().accelerator === 'vulkan'">
              Vulkan · Windows / Linux
            </option>
            <option value="cpu" [selected]="voice.preferences().accelerator === 'cpu'">
              CPU fallback
            </option>
          </select>
        </label>
        <label class="inline-field">
          VAD sensitivity
          <select
            [value]="voice.preferences().vadSensitivity"
            (change)="setVadSensitivity($event)"
            aria-label="Voice activity detection sensitivity"
          >
            <option value="low" [selected]="voice.preferences().vadSensitivity === 'low'">
              Low · noisy rooms
            </option>
            <option value="balanced" [selected]="voice.preferences().vadSensitivity === 'balanced'">
              Balanced
            </option>
            <option value="high" [selected]="voice.preferences().vadSensitivity === 'high'">
              High · quiet speech
            </option>
          </select>
        </label>
      </div>

      <div class="latency-box">
        <div class="latency-head">
          <strong>Transcription latency budget</strong>
          <span class="mono-note"
            >{{ voice.latency().estimatedMs }} ms estimated · target &lt;
            {{ voice.latency().targetMs }} ms</span
          >
        </div>
        <progress
          class="latency-bar"
          [value]="voice.latency().estimatedMs"
          [max]="voice.latency().targetMs"
          [attr.aria-label]="
            'Estimated latency ' +
            voice.latency().estimatedMs +
            ' milliseconds of ' +
            voice.latency().targetMs +
            ' millisecond target'
          "
        ></progress>
        <p class="panel-note">
          Estimated from {{ voice.runtime().modelName }} ({{
            voice.runtime().quantization.toUpperCase()
          }}, {{ acceleratorLabel(voice.runtime().accelerator) }}). Margin:
          {{ voice.latency().marginMs }} ms · real-time factor {{ voice.latency().realTimeFactor }}.
          Battery-saver and larger FP16/FP32 models trade latency for accuracy.
        </p>
      </div>

      <ul class="model-list">
        @for (model of models; track model.id) {
          <li>
            <button
              class="model-row"
              type="button"
              [class.selected]="isModelSelected(model)"
              (click)="selectModel(model)"
            >
              <span class="model-main">
                <strong>{{ model.name }}</strong>
                <span class="model-desc">{{ model.description }}</span>
              </span>
              <span class="model-tags">
                <span class="mini-tag">{{ model.quantization.toUpperCase() }}</span>
                <span class="mini-tag">{{ engineName(model.engineId) }}</span>
                <span class="mini-tag">{{ model.sizeMb }} MB</span>
                <span class="mini-tag">{{ model.latencyMs }} ms base</span>
                <span class="mini-tag">{{ model.tier }}</span>
                <span class="mini-tag">{{ model.battery }} battery</span>
              </span>
              <span class="model-status" [class.ready]="modelIsLocal(model)">{{
                modelStatusLabel(model)
              }}</span>
            </button>
          </li>
        }
      </ul>

      <div class="toggle-grid">
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().noiseSuppression"
            (change)="onBooleanChange('noiseSuppression', $event)"
          />
          Noise suppression
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().echoCancellation"
            (change)="onBooleanChange('echoCancellation', $event)"
          />
          Echo cancellation gate
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().voiceActivityDetection"
            (change)="onBooleanChange('voiceActivityDetection', $event)"
          />
          Voice activity detection (VAD)
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().streamingPreview"
            (change)="onBooleanChange('streamingPreview', $event)"
          />
          Streaming interim preview
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().cacheAudioEnabled"
            (change)="onBooleanChange('cacheAudioEnabled', $event)"
          />
          Cache temporary audio (encrypted)
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().customVocabularyEnabled"
            (change)="onBooleanChange('customVocabularyEnabled', $event)"
          />
          Apply custom vocabulary corrections
        </label>
      </div>
      <p class="panel-note">
        The local DSP tracks the noise floor, gates echo against a playback reference, applies
        smooth automatic gain control and only declares speech after hysteresis. Frames live in a
        12-second in-memory ring buffer; the raw buffer is never logged or sent anywhere.
      </p>
    </section>

    <section id="voice-privacy" class="panel" aria-labelledby="voice-privacy-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-privacy-title" class="panel-title">
            Zero-cloud privacy, cache &amp; history
          </h2>
          <p class="panel-note">
            DeepWork's voice stack is air-gapped by construction: no remote speech or translation
            service exists in the code path, no telemetry is attached, and temporary audio cache
            files are encrypted with XChaCha20 before touching disk.
          </p>
        </div>
        <button class="btn" type="button" (click)="refreshRuntime()">Re-verify local state</button>
      </div>

      <div class="privacy-stats">
        <div class="summary-tile">
          <span class="summary-value">{{ voice.privacy().networkRequests }}</span>
          <span class="summary-label">network requests</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">Off</span>
          <span class="summary-label">telemetry &amp; voice logging</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">Never</span>
          <span class="summary-label">audio leaves device</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">None</span>
          <span class="summary-label">cloud fallback</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">{{ cacheStats().files }}</span>
          <span class="summary-label">encrypted cache files</span>
        </div>
        <div class="summary-tile">
          <span class="summary-value">{{ formatBytes(cacheStats().bytes) }}</span>
          <span class="summary-label">cached audio on disk</span>
        </div>
      </div>

      <ul class="guarantee-list">
        @for (guarantee of voice.privacy().guarantees; track guarantee.title) {
          <li>
            <app-icon name="check" [size]="15" />
            <span
              ><strong>{{ guarantee.title }}.</strong> {{ guarantee.detail }}</span
            >
          </li>
        }
      </ul>

      <div class="cache-controls">
        <div class="form-grid">
          <label class="inline-field">
            Temporary audio cache retention
            <select
              [value]="voice.preferences().cacheRetentionMinutes"
              (change)="setRetention($event)"
              aria-label="Audio cache retention"
            >
              @for (minutes of retentionOptions; track minutes) {
                <option
                  [value]="minutes"
                  [selected]="minutes === voice.preferences().cacheRetentionMinutes"
                >
                  {{ minutes }} minute{{ minutes === 1 ? '' : 's' }}
                </option>
              }
            </select>
          </label>
        </div>
        <p class="panel-note">
          Cache: {{ cacheStats().files }} file{{ cacheStats().files === 1 ? '' : 's' }},
          {{ formatBytes(cacheStats().bytes) }}, {{ cacheStats().algorithm }} · TTL
          {{ cacheStats().ttlSecs }}s. Encrypted files live under the local app-data voice cache
          folder and are pruned automatically.
        </p>
        <div class="card-actions">
          <button class="btn" type="button" (click)="refreshCacheStats()">
            Refresh cache stats
          </button>
          <button class="btn btn-danger" type="button" (click)="clearAudioCache()">
            Clear encrypted audio cache
          </button>
          <button
            class="btn ghost"
            type="button"
            (click)="clearHistory()"
            [disabled]="voice.history().length === 0"
          >
            Clear transcript history
          </button>
        </div>
      </div>

      <div class="history-block">
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().saveHistory"
            (change)="onBooleanChange('saveHistory', $event)"
          />
          Keep a local transcript history (text only, never audio)
        </label>
        @if (voice.history().length) {
          <ul class="history-list">
            @for (entry of voice.history(); track entry.id) {
              <li>
                <div class="history-copy">
                  <span class="history-text">{{ entry.translated || entry.text }}</span>
                  @if (entry.translated) {
                    <span class="history-raw">Original: {{ entry.text }}</span>
                  }
                  <span class="history-meta">
                    {{ entry.sourceLanguage }} → {{ entry.targetLanguage || 'same' }} ·
                    {{ entry.engine }} · {{ entry.quantization.toUpperCase() }} ·
                    {{ entry.latencyMs }} ms · {{ entry.owner }}
                  </span>
                </div>
                <div class="history-actions">
                  <button class="chip-btn" type="button" (click)="copyFromHistory(entry)">
                    Copy
                  </button>
                  <button
                    class="chip-remove"
                    type="button"
                    (click)="removeHistory(entry.id)"
                    [attr.aria-label]="'Delete history entry ' + entry.text"
                  >
                    Delete
                  </button>
                </div>
              </li>
            }
          </ul>
        } @else {
          <p class="panel-note">
            No transcript history yet. When history is on, only processed text is stored locally —
            audio is never included.
          </p>
        }
      </div>
    </section>

    <section id="voice-accessibility" class="panel" aria-labelledby="voice-accessibility-title">
      <div class="panel-head">
        <div>
          <h2 id="voice-accessibility-title" class="panel-title">
            Accessibility, commands &amp; hands-free triggers
          </h2>
          <p class="panel-note">
            Keyboard shortcuts, visual state indicators, haptic cues and voice-activated
            punctuation, formatting and task/goal commands — all processed locally.
          </p>
        </div>
      </div>

      <div class="toggle-grid">
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().overlayEnabled"
            (change)="onBooleanChange('overlayEnabled', $event)"
          />
          Floating waveform overlay
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().hapticsEnabled"
            (change)="onBooleanChange('hapticsEnabled', $event)"
          />
          Haptic cues (where supported)
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().autoDetectLanguage"
            (change)="onBooleanChange('autoDetectLanguage', $event)"
          />
          Automatic language detection &amp; switching
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().punctuationCommands"
            (change)="onBooleanChange('punctuationCommands', $event)"
          />
          Voice-activated punctuation
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().formattingCommands"
            (change)="onBooleanChange('formattingCommands', $event)"
          />
          Formatting commands (new line, delete that, capitalize)
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().handsFreeCommands"
            (change)="onBooleanChange('handsFreeCommands', $event)"
          />
          Hands-free task &amp; goal creation triggers
        </label>
        <label class="check-row">
          <input
            type="checkbox"
            [checked]="voice.preferences().smartFormatting"
            (change)="onBooleanChange('smartFormatting', $event)"
          />
          Smart sentence casing
        </label>
      </div>

      <div class="shortcut-grid">
        <div class="shortcut-card">
          <kbd>Ctrl/Cmd + Shift + V</kbd>
          <span>Start or stop offline dictation from any page</span>
        </div>
        <div class="shortcut-card">
          <kbd>Esc</kbd>
          <span>Dismiss the dictation overlay (when no dialog is open)</span>
        </div>
        <div class="shortcut-card">
          <kbd>Ctrl/Cmd + N</kbd>
          <span>Open quick add to type or dictate a task</span>
        </div>
        <div class="shortcut-card">
          <kbd>Ctrl/Cmd + Shift + F</kbd>
          <span>Toggle focus mode while dictating a session</span>
        </div>
      </div>

      <div class="cheatsheet-grid">
        @for (group of cheatsheet; track group.category) {
          <article class="cheat-card">
            <h3 class="card-title">{{ group.category }}</h3>
            <p class="cheat-examples">{{ group.examples }}</p>
            <p class="panel-note">{{ group.detail }}</p>
          </article>
        }
      </div>
      <p class="panel-note">
        All nine bundled languages ship punctuation and command words: English, हिन्दी, Español,
        Français, Deutsch, Português, 日本語, 简体中文 and العربية. Haptic cues fire on listen,
        speech detection, completion and error when the platform exposes a vibrator.
      </p>
    </section>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-lg, 24px);
      }
      .panel {
        padding: 20px;
        border-radius: var(--radius-2xl, 20px);
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        backdrop-filter: blur(var(--glass-blur));
        -webkit-backdrop-filter: blur(var(--glass-blur));
        box-shadow: var(--glass-shadow);
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
      }
      .panel-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }
      .panel-title {
        margin: 0 0 4px;
        font-size: 17px;
        font-weight: 700;
        color: var(--color-text-primary);
      }
      .panel-note {
        margin: 0;
        color: var(--color-text-muted);
        font-size: 13px;
        line-height: 1.5;
      }
      .card-title {
        margin: 0 0 8px;
        font-size: 14px;
        font-weight: 700;
        color: var(--color-text-primary);
      }
      .notice {
        margin: 0;
        padding: 10px 14px;
        border-radius: var(--radius-lg, 12px);
        border: 1px solid rgba(52, 211, 153, 0.35);
        background: rgba(52, 211, 153, 0.1);
        color: #a7f3d0;
        font-size: 13px;
        font-weight: 600;
      }
      .chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .chip-link,
      .chip-btn,
      .chip-remove {
        appearance: none;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        color: var(--color-text-secondary);
        border-radius: 999px;
        padding: 6px 11px;
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        line-height: 1.3;
      }
      .chip-link:hover,
      .chip-btn:hover {
        border-color: var(--glass-border-accent);
        color: var(--color-text-primary);
        background: var(--glass-bg-hover);
      }
      .chip-remove:hover {
        border-color: rgba(248, 113, 113, 0.5);
        color: #fca5a5;
      }
      .chip-btn {
        text-align: left;
        border-radius: 10px;
      }
      .state-legend {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .voice-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        border-radius: 999px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.04);
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-secondary);
        white-space: nowrap;
      }
      .chip-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
        flex-shrink: 0;
      }
      .voice-chip.state-listening {
        color: #c4b5fd;
        border-color: rgba(139, 92, 246, 0.45);
        background: rgba(139, 92, 246, 0.14);
      }
      .voice-chip.state-processing {
        color: #fcd34d;
        border-color: rgba(251, 191, 36, 0.45);
        background: rgba(251, 191, 36, 0.12);
      }
      .voice-chip.state-completed {
        color: #6ee7b7;
        border-color: rgba(52, 211, 153, 0.45);
        background: rgba(52, 211, 153, 0.12);
      }
      .voice-chip.state-error {
        color: #fca5a5;
        border-color: rgba(248, 113, 113, 0.5);
        background: rgba(248, 113, 113, 0.12);
      }
      .status-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
        gap: 14px;
      }
      .status-card {
        padding: 14px;
        border-radius: var(--radius-xl, 16px);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        min-width: 0;
      }
      .fact-list {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .fact-list > div {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        font-size: 13px;
        line-height: 1.4;
      }
      .fact-list dt {
        color: var(--color-text-muted);
        flex-shrink: 0;
      }
      .fact-list dd {
        margin: 0;
        color: var(--color-text-primary);
        text-align: right;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .path-list > div {
        flex-direction: column;
        gap: 2px;
      }
      .path-list dd {
        text-align: left;
      }
      .path-list code {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        color: var(--color-text-secondary);
      }
      .mono-note {
        margin-left: 6px;
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        color: var(--color-text-muted);
      }
      .mono-note.over-budget {
        color: #fca5a5;
      }
      .ready-line {
        margin: 0 0 10px;
        display: flex;
        align-items: flex-start;
        gap: 7px;
        color: #6ee7b7;
        font-size: 13px;
        line-height: 1.45;
      }
      .warning-line {
        margin: 0;
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid rgba(251, 191, 36, 0.35);
        background: rgba(251, 191, 36, 0.09);
        color: #fde68a;
        font-size: 13px;
        line-height: 1.45;
      }
      .steps-list {
        margin: 0 0 10px;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }
      .dictation-toolbar,
      .translate-controls,
      .form-grid,
      .pad-actions,
      .card-actions,
      .sample-row,
      .tag-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      .inline-field {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 7px;
        max-width: 100%;
        min-width: 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--color-text-secondary);
      }
      .inline-field select,
      .vocab-form select {
        background: rgba(15, 11, 31, 0.55);
        border: 1px solid var(--glass-border);
        color: var(--color-text-primary);
        border-radius: 9px;
        padding: 6px 8px;
        font: inherit;
        font-size: 12px;
        max-width: min(220px, 100%);
        min-width: 0;
      }
      .check-row {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 12px;
        font-weight: 600;
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .check-row input {
        accent-color: var(--color-accent-primary);
        width: 15px;
        height: 15px;
      }
      .field-label {
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-secondary);
      }
      .pad-input,
      .studio-input,
      .translate-input,
      .field-input {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid var(--glass-border);
        border-radius: var(--radius-lg, 12px);
        background: rgba(8, 6, 19, 0.5);
        color: var(--color-text-primary);
        padding: 10px 12px;
        font: inherit;
        font-size: 14px;
        line-height: 1.5;
        resize: vertical;
      }
      .pad-input:focus,
      .studio-input:focus,
      .translate-input:focus,
      .field-input:focus {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 1px;
      }
      .live-preview,
      .translate-output,
      .pipeline-result {
        padding: 12px 14px;
        border-radius: var(--radius-xl, 16px);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-width: 0;
      }
      .preview-row {
        display: flex;
        gap: 12px;
        align-items: baseline;
        font-size: 13px;
        line-height: 1.45;
      }
      .preview-label {
        width: 84px;
        flex-shrink: 0;
        color: var(--color-text-muted);
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .preview-value {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .preview-value.is-translation {
        color: #a5f3fc;
      }
      .intent-line {
        display: inline-block;
        padding: 3px 8px;
        border-radius: 8px;
        background: rgba(139, 92, 246, 0.16);
        color: #ddd6fe;
        font-size: 12px;
        font-weight: 600;
      }
      .mini-tag {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 6px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.04);
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      .stage-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 10px;
      }
      .stage {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.03);
        font-size: 13px;
        line-height: 1.45;
        overflow-wrap: anywhere;
      }
      .stage.is-wide {
        grid-column: 1 / -1;
      }
      .stage-label {
        font-size: 12px;
        font-weight: 700;
        color: var(--color-text-muted);
      }
      .translate-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
        gap: 14px;
      }
      .translate-result {
        margin: 0;
        font-size: 16px;
        line-height: 1.5;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }
      .translate-meta {
        margin: 0;
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }
      .dictionary-summary,
      .privacy-stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
        gap: 10px;
      }
      .summary-tile {
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.03);
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .summary-value {
        font-size: 17px;
        font-weight: 700;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
      }
      .summary-label {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.35;
      }
      .language-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 10px;
      }
      .language-card {
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        display: flex;
        flex-direction: column;
        gap: 4px;
        text-align: start;
        min-width: 0;
      }
      .language-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 14px;
      }
      .lang-code {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        color: #c4b5fd;
        border: 1px solid rgba(139, 92, 246, 0.3);
        border-radius: 6px;
        padding: 1px 6px;
      }
      .language-name,
      .language-meta {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.4;
      }
      .language-sample {
        font-size: 13px;
        color: var(--color-text-secondary);
        line-height: 1.45;
        overflow-wrap: anywhere;
      }
      .vocab-form {
        display: grid;
        grid-template-columns:
          minmax(180px, 1.5fr) 120px minmax(130px, 1fr) minmax(130px, 1fr)
          minmax(200px, 1.6fr) auto;
        gap: 10px;
        align-items: end;
      }
      .vocab-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        font-weight: 600;
        color: var(--color-text-secondary);
        min-width: 0;
      }
      .vocab-field.is-wide {
        min-width: 180px;
      }
      .vocab-form select.field-input {
        background: rgba(8, 6, 19, 0.5);
      }
      .narrow-input {
        max-width: 120px;
      }
      .vocab-columns {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 16px;
      }
      .vocab-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 320px;
        overflow-y: auto;
      }
      .vocab-list li {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        font-size: 12px;
      }
      .vocab-list li.empty-note {
        display: block;
        color: var(--color-text-muted);
        line-height: 1.5;
        border-style: dashed;
      }
      .vocab-term {
        font-weight: 700;
        color: var(--color-text-primary);
        font-size: 13px;
      }
      .vocab-meta {
        color: var(--color-text-muted);
        flex: 1;
        min-width: 120px;
        line-height: 1.4;
      }
      .engine-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
        gap: 10px;
      }
      .engine-card {
        appearance: none;
        text-align: left;
        font: inherit;
        color: var(--color-text-primary);
        border: 1px solid var(--glass-border);
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.025);
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        cursor: pointer;
        min-width: 0;
      }
      .engine-card:hover,
      .engine-card.selected,
      .model-row:hover,
      .model-row.selected {
        border-color: var(--glass-border-accent);
        background: var(--glass-bg-active);
      }
      .engine-card.selected,
      .model-row.selected {
        box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.22);
      }
      .engine-name {
        font-size: 14px;
        font-weight: 700;
      }
      .engine-runtime {
        font-size: 12px;
        font-weight: 600;
        color: #a5f3fc;
      }
      .engine-desc {
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-muted);
        flex: 1;
      }
      .engine-tags,
      .model-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .latency-box {
        padding: 12px 14px;
        border-radius: 14px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .latency-head {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 13px;
      }
      .latency-bar {
        width: 100%;
        height: 10px;
        accent-color: var(--color-accent-primary);
      }
      .model-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .model-row {
        width: 100%;
        appearance: none;
        text-align: left;
        font: inherit;
        color: var(--color-text-primary);
        border: 1px solid var(--glass-border);
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.025);
        padding: 10px 12px;
        display: grid;
        grid-template-columns: minmax(180px, 1.4fr) minmax(180px, 2fr) auto;
        align-items: center;
        gap: 10px;
        cursor: pointer;
      }
      .model-main {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .model-desc {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.4;
      }
      .model-status {
        font-size: 12px;
        font-weight: 700;
        color: #fcd34d;
        white-space: nowrap;
      }
      .model-status.ready {
        color: #6ee7b7;
      }
      .toggle-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
        gap: 8px 12px;
      }
      .guarantee-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
        gap: 8px 14px;
      }
      .guarantee-list li {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-secondary);
      }
      .guarantee-list app-icon {
        color: #6ee7b7;
        margin-top: 1px;
      }
      .cache-controls,
      .history-block {
        padding: 12px 14px;
        border-radius: 14px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .history-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 7px;
        max-height: 320px;
        overflow-y: auto;
      }
      .history-list li {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 10px;
        border-radius: 10px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.02);
      }
      .history-copy {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .history-text {
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }
      .history-raw,
      .history-meta {
        font-size: 12px;
        color: var(--color-text-muted);
        line-height: 1.4;
        overflow-wrap: anywhere;
      }
      .history-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }
      .shortcut-grid,
      .cheatsheet-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
        gap: 10px;
      }
      .shortcut-card,
      .cheat-card {
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.025);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-muted);
      }
      .shortcut-card kbd {
        align-self: flex-start;
        font-family: var(--font-mono, monospace);
        font-size: 12px;
        font-weight: 700;
        color: #ede9fe;
        border: 1px solid rgba(139, 92, 246, 0.35);
        border-radius: 7px;
        padding: 3px 7px;
        background: rgba(139, 92, 246, 0.14);
      }
      .cheat-examples {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-primary);
      }
      .btn {
        appearance: none;
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        color: var(--color-text-primary);
        border-radius: 10px;
        padding: 8px 13px;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        line-height: 1.3;
      }
      .btn:hover:not(:disabled) {
        background: var(--glass-bg-hover);
        border-color: var(--glass-border-accent);
      }
      .btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .btn.btn-primary {
        background: var(--color-accent-gradient);
        border-color: transparent;
        color: #fff;
      }
      .btn.btn-ghost {
        background: transparent;
      }
      .btn.btn-danger {
        border-color: rgba(248, 113, 113, 0.45);
        background: rgba(248, 113, 113, 0.12);
        color: #fca5a5;
      }
      .btn:focus-visible,
      .chip-link:focus-visible,
      .chip-btn:focus-visible,
      .chip-remove:focus-visible,
      .engine-card:focus-visible,
      .model-row:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }
      @media (max-width: 1100px) {
        .vocab-form {
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          align-items: end;
        }
        .model-row {
          grid-template-columns: 1fr;
        }
        .model-status {
          justify-self: start;
        }
      }
      @media (max-width: 700px) {
        .panel {
          padding: 14px;
        }
        .preview-row {
          flex-direction: column;
          gap: 3px;
        }
        .preview-label {
          width: auto;
        }
      }
    `,
  ],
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
    return findLanguageByQuery(code)
      ? voiceLanguage(findLanguageByQuery(code) as VoiceLanguageCode).name
      : code;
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
    return VOICE_ENGINES.find((engine) => engine.id === engineId)?.name ?? engineId;
  }

  describeIntent(intent: VoiceIntent): string {
    return describeVoiceIntent(intent);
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

  async selectEngine(engineId: VoiceEngineId): Promise<void> {
    await this.voice.updatePreferences({ engineId, modelId: 'auto' });
  }

  isEngineSelected(engineId: VoiceEngineId): boolean {
    const prefs = this.voice.preferences();
    if (prefs.engineId === engineId) return true;
    return prefs.engineId === 'auto' && this.voice.runtime().engineId === engineId;
  }

  async selectModel(model: VoiceModelInfo): Promise<void> {
    await this.voice.updatePreferences({
      modelId: model.id,
      engineId: model.engineId,
      quantization: model.quantization,
    });
  }

  isModelSelected(model: VoiceModelInfo): boolean {
    return this.voice.runtime().modelId === model.id;
  }

  modelIsLocal(model: VoiceModelInfo): boolean {
    const status = this.voice.nativeStatus();
    if (!status?.available) return false;
    return status.engineId === model.engineId && status.quantization === model.quantization;
  }

  modelStatusLabel(model: VoiceModelInfo): string {
    return this.modelIsLocal(model) ? 'Installed locally' : 'Model pack needed';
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
