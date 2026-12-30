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
  templateUrl: './language-request-panel.component.html',
  styleUrl: './language-request-panel.component.css',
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
