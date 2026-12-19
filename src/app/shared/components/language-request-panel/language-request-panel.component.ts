import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18nService } from '../../../core/services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/**
 * Language-support request panel on the Contact Us page.
 *
 * The language dropdown links here with `?request=language&locale=<tag>`; the
 * panel confirms the request path, lists the currently bundled offline packs
 * and states the two-day guarantee for adding requested languages.
 */
@Component({
  selector: 'app-language-request-panel',
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="language-request-panel"
      [class.is-active]="requestMode()"
      aria-labelledby="language-request-title"
    >
      <div class="request-panel-copy">
        <h2 id="language-request-title" class="request-panel-title">
          {{ 'contact.languageRequestTitle' | t }}
        </h2>
        <p class="request-panel-body">
          {{
            (requestMode() ? 'contact.languageRequestActive' : 'contact.languageRequestBody') | t
          }}
        </p>
        <p class="request-panel-supported">{{ 'contact.supportedLanguages' | t }}</p>
        @if (requestedLocale()) {
          <p class="request-panel-locale" role="status">
            {{ 'contact.requestedLocale' | t: { locale: requestedLocale() } }}
          </p>
        }
      </div>
      <div class="request-panel-meta">
        <span class="request-guarantee">{{ 'language.guarantee' | t }}</span>
        @if (!requestMode()) {
          <a
            class="request-panel-link"
            routerLink="/contact"
            [queryParams]="{ request: 'language', locale: i18n.systemLocale() }"
          >
            {{ 'language.contactCta' | t }}
          </a>
        }
      </div>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .language-request-panel {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 20px;
        max-width: 1180px;
        margin-bottom: var(--space-md, 16px);
        padding: 14px 16px;
        border-radius: 14px;
        border: 1px solid rgba(6, 182, 212, 0.25);
        background: rgba(6, 182, 212, 0.06);
        container-type: inline-size;
      }
      .language-request-panel.is-active {
        border-color: rgba(139, 92, 246, 0.45);
        background: rgba(139, 92, 246, 0.1);
      }
      .request-panel-copy {
        flex: 1 1 320px;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .request-panel-title {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
        color: var(--color-text-primary);
        overflow-wrap: anywhere;
      }
      .request-panel-body,
      .request-panel-supported,
      .request-panel-locale {
        margin: 0;
        font-size: 13px;
        line-height: 1.5;
        color: var(--color-text-secondary);
        overflow-wrap: anywhere;
      }
      .request-panel-supported,
      .request-panel-locale {
        color: var(--color-text-muted);
        font-size: 12px;
      }
      .request-panel-locale {
        color: var(--color-accent-secondary);
        font-weight: 600;
      }
      .request-panel-meta {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
        flex: 0 1 auto;
        min-width: 0;
      }
      .request-guarantee {
        font-size: 13px;
        font-weight: 700;
        color: var(--color-accent-secondary);
        overflow-wrap: anywhere;
      }
      .request-panel-link {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 36px;
        padding: 6px 12px;
        border-radius: var(--radius-sm, 8px);
        border: 1px solid rgba(139, 92, 246, 0.35);
        color: var(--color-text-primary);
        text-decoration: none;
        font-size: 13px;
        font-weight: 600;
        white-space: normal;
        overflow-wrap: anywhere;
        text-align: center;
      }
      .request-panel-link:hover {
        background: rgba(139, 92, 246, 0.14);
      }
      @container (max-width: 360px) {
        .request-panel-meta {
          align-items: stretch;
          width: 100%;
        }
        .request-panel-link {
          width: 100%;
          min-height: 44px;
        }
      }
    `,
  ],
})
export class LanguageRequestPanelComponent {
  readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);

  readonly requestMode = computed(() => {
    const snapshot = this.route.snapshot;
    return snapshot?.queryParamMap?.get('request') === 'language';
  });

  readonly requestedLocale = computed(() => {
    const snapshot = this.route.snapshot;
    const locale = snapshot?.queryParamMap?.get('locale');
    return locale && locale.trim() ? locale.trim() : '';
  });
}
