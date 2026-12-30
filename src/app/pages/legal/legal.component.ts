import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CONTACT_EMAIL } from '../../core/constants/about.constants';
import { type LegalDocumentId } from '../../core/constants/legal.constants';
import { LOCALIZED_LEGAL_PACKS } from '../../core/i18n/legal-catalogs';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/legal';

/**
 * One page for the two documents that answer "what does this app do with my
 * data" and "what am I agreeing to".
 *
 * Both are prose, read top to bottom, and share the same shape: a title, a
 * last-updated line, headed sections, and a way from one document to the other.
 * The canonical English source and structure live in `legal.constants.ts`; the
 * translated documents live in `core/i18n/legal/*.json` (bundled into the lazy
 * page chunk via `legal-catalogs.ts`), and the route decides which one to show.
 */
@Component({
  selector: 'app-legal',
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './legal.component.html',
  styleUrl: './legal.component.css',
})
export class LegalComponent {
  private readonly route = inject(ActivatedRoute);
  protected readonly i18n = inject(I18nService);

  readonly document = computed(() => {
    const requested = this.route.snapshot.data['document'];
    const id: LegalDocumentId = requested === 'terms' ? 'terms' : 'privacy';
    return { id, ...LOCALIZED_LEGAL_PACKS[this.i18n.locale()][id] };
  });

  readonly contactEmail = CONTACT_EMAIL;
  readonly mailto = `mailto:${CONTACT_EMAIL}`;
}
