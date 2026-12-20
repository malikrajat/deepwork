import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { I18nService } from '../../../core/services/i18n.service';
import type { LocalePreference, SupportedLocale } from '../../../core/models/i18n.model';
import { TranslatePipe } from '../../pipes/translate.pipe';

/**
 * Language & region settings card.
 *
 * - Reactive dropdown bound to the `I18nService` signal store; changing it
 *   re-renders every `t()` consumer immediately without a reload.
 * - `System default` follows the OS locale detected at startup (mapped to the
 *   closest bundled pack with en-US fallback); explicit choices are persisted
 *   locally and restored on future launches.
 * - Includes the missing-language prompt that sends the user to the Contact Us
 *   form with a guaranteed two-day turnaround for new language requests.
 * - Shows a live Intl formatting preview (date, time, number, percentage,
 *   calendar week) for the active locale.
 * - Flex/grid layout wraps and grows for 20–35 % longer German/French strings.
 */
@Component({
  selector: 'app-language-settings',
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      id="language-settings"
      class="language-settings"
      aria-labelledby="language-settings-title"
    >
      <div class="group-header">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path
            d="M3 12h18M12 3c2.5 2.7 3.8 6 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-6-3.8-9S9.5 5.7 12 3z"
          />
        </svg>
        <span id="language-settings-title">{{ 'language.sectionTitle' | t }}</span>
        <span class="offline-badge">{{ 'language.offlineBadge' | t }}</span>
      </div>

      <p class="language-subtitle">{{ 'language.subtitle' | t }}</p>

      <div class="language-control-row">
        <label class="language-label" for="language-select">{{ 'language.label' | t }}</label>
        <select
          id="language-select"
          class="language-select"
          [value]="i18n.preference()"
          [attr.aria-label]="'language.label' | t"
          (change)="onLanguageChange($event)"
        >
          <option value="system" [selected]="i18n.preference() === 'system'">
            {{ i18n.systemOptionLabel() }}
          </option>
          @for (option of i18n.options; track option.code) {
            <option [value]="option.code" [selected]="i18n.preference() === option.code">
              {{ i18n.localeLabel(option.code) }}
            </option>
          }
          <option value="__request__">{{ 'language.requestOption' | t }}</option>
        </select>
      </div>

      <div class="language-facts" role="status" aria-live="polite">
        <span class="fact-chip">
          {{ 'language.detected' | t: { locale: i18n.systemLocale() } }}
        </span>
        <span class="fact-chip fact-chip-active">
          {{ 'language.resolved' | t: { locale: i18n.locale() } }}
        </span>
        <span class="fact-chip">
          {{ 'language.detectedMapped' | t: { locale: i18n.localeLabel(i18n.detectedLocale()) } }}
        </span>
      </div>

      @if (i18n.isOsLocaleUnsupported) {
        <p class="language-note language-fallback" role="note">
          {{ 'language.fallback' | t: { locale: i18n.systemLocale() } }}
        </p>
      }

      <div class="language-request" role="note">
        <span class="request-copy">
          <strong>{{ 'language.missingPrompt' | t }}</strong>
          <span>{{ 'language.guarantee' | t }}</span>
        </span>
        <a
          class="request-link"
          routerLink="/contact"
          [queryParams]="{ request: 'language', locale: i18n.systemLocale() }"
        >
          {{ 'language.contactCta' | t }}
        </a>
      </div>

      <div class="language-preview" [attr.aria-label]="'language.previewTitle' | t">
        <span class="preview-title">{{ 'language.previewTitle' | t }}</span>
        <div class="preview-grid">
          <span class="preview-item">
            <span class="preview-key">{{ 'language.previewDate' | t }}</span>
            <span class="preview-value">{{ preview().date }}</span>
          </span>
          <span class="preview-item">
            <span class="preview-key">{{ 'language.previewTime' | t }}</span>
            <span class="preview-value">{{ preview().time }}</span>
          </span>
          <span class="preview-item">
            <span class="preview-key">{{ 'language.previewNumber' | t }}</span>
            <span class="preview-value">{{ preview().number }}</span>
          </span>
          <span class="preview-item">
            <span class="preview-key">{{ 'language.previewPercent' | t }}</span>
            <span class="preview-value">{{ preview().percent }}</span>
          </span>
          <span class="preview-item">
            <span class="preview-key">{{ 'language.previewWeek' | t }}</span>
            <span class="preview-value">{{ preview().week }}</span>
          </span>
        </div>
      </div>

      <div class="language-notes">
        <p class="language-note">{{ 'language.systemHint' | t }}</p>
        <p class="language-note">{{ 'language.overrideHint' | t }}</p>
        <p class="language-note">{{ 'language.offlineHint' | t }}</p>
        <p class="language-note">{{ 'language.expansionNote' | t }}</p>
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .language-settings {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
        container-type: inline-size;
      }
      .group-header {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        font-weight: 700;
        color: var(--color-text-primary);
      }
      .offline-badge {
        margin-inline-start: auto;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        white-space: normal;
        overflow-wrap: anywhere;
        color: var(--color-accent-secondary);
        border: 1px solid rgba(6, 182, 212, 0.3);
        background: rgba(6, 182, 212, 0.08);
      }
      .language-subtitle {
        margin: 0;
        font-size: 13px;
        line-height: 1.55;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }
      .language-control-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 14px;
        min-width: 0;
      }
      .language-label {
        flex: 0 1 auto;
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }
      .language-select {
        flex: 1 1 220px;
        min-width: 0;
        max-width: 100%;
        min-height: 40px;
        padding: 8px 12px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid var(--glass-border);
        background: var(--glass-bg);
        color: var(--color-text-primary);
        font: inherit;
        font-size: 14px;
        text-overflow: ellipsis;
      }
      .language-select:focus-visible,
      .request-link:focus-visible {
        outline: 2px solid var(--color-accent-secondary);
        outline-offset: 2px;
      }
      .language-facts {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
      .fact-chip {
        flex: 1 1 190px;
        min-width: 0;
        padding: 6px 10px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.03);
        font-size: 12px;
        line-height: 1.45;
        color: var(--color-text-muted);
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .fact-chip-active {
        color: var(--color-text-primary);
        border-color: rgba(139, 92, 246, 0.35);
        background: rgba(139, 92, 246, 0.1);
      }
      .language-request {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 14px;
        padding: 10px 12px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid rgba(139, 92, 246, 0.24);
        background: rgba(139, 92, 246, 0.07);
        min-width: 0;
      }
      .request-copy {
        display: flex;
        flex-direction: column;
        gap: 2px;
        flex: 1 1 240px;
        min-width: 0;
        font-size: 13px;
        line-height: 1.45;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }
      .request-copy strong {
        color: var(--color-text-primary);
      }
      .request-link {
        flex: 0 1 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 36px;
        padding: 6px 12px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid rgba(6, 182, 212, 0.35);
        color: var(--color-accent-secondary);
        text-decoration: none;
        font-size: 13px;
        font-weight: 600;
        white-space: normal;
        overflow-wrap: anywhere;
        text-align: center;
      }
      .request-link:hover {
        background: rgba(6, 182, 212, 0.12);
      }
      .language-preview {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid var(--glass-border);
        background: rgba(255, 255, 255, 0.02);
        min-width: 0;
      }
      .preview-title {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }
      .preview-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr));
        gap: 8px;
        min-width: 0;
      }
      .preview-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .preview-key {
        font-size: 12px;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }
      .preview-value {
        font-size: 14px;
        font-weight: 600;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }
      .language-notes {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .language-note {
        margin: 0;
        font-size: 12px;
        line-height: 1.5;
        color: var(--color-text-muted);
        overflow-wrap: anywhere;
      }
      .language-fallback {
        color: var(--color-warning, #fbbf24);
      }
      @container (max-width: 360px) {
        .language-select {
          flex-basis: 100%;
        }
        .language-request {
          align-items: stretch;
          flex-direction: column;
        }
        .request-link {
          width: 100%;
          min-height: 44px;
        }
      }
    `,
  ],
})
export class LanguageSettingsComponent {
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  /** Live Intl formatting preview for the active locale. */
  readonly preview = computed(() => {
    // Read the locale signal so the preview recomputes on every switch.
    const locale = this.i18n.locale();
    const sample = new Date(2026, 11, 17, 14, 5, 0);
    return {
      locale,
      date: this.i18n.formatDate(sample),
      time: this.i18n.formatTime(sample),
      number: this.i18n.formatNumber(1234.5),
      percent: this.i18n.formatPercent(0.42),
      week: this.i18n.formatCalendarWeek(sample),
    };
  });

  async onLanguageChange(event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement | null;
    const value = select?.value ?? '';
    if (value === '__request__') {
      // Restore the select to the real preference before leaving for Contact.
      if (select) select.value = this.i18n.preference();
      await this.requestNewLanguage();
      return;
    }
    const preference: LocalePreference = value === 'system' ? 'system' : (value as SupportedLocale);
    await this.i18n.setLocale(preference);
  }

  /** Open the Contact Us form pre-addressed with the missing language request. */
  async requestNewLanguage(): Promise<void> {
    await this.router.navigate(['/contact'], {
      queryParams: { request: 'language', locale: this.i18n.systemLocale() },
    });
  }
}
