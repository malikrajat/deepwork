import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { QuietService } from '../../../core/services/quiet.service';
import { AttentionService } from '../../../core/services/attention.service';
import { I18nService } from '../../../core/services/i18n.service';
import '../../../core/i18n/packs/shared';

/**
 * Pause, mute and focus — the same three controls everywhere.
 *
 * This is the panel itself, without a frame around it. It is drawn twice: inside
 * the dialog the sidebar and the mobile top bar open, and as a card on the
 * Settings page. One component means the wording, the options and the state can
 * never drift between the quick control and the page someone reads when they
 * want to understand it.
 *
 * The rules it follows are the same ones the tray's menu follows, because it is
 * the same service behind both: a pause covers the timer, the cards and the
 * system notifications; a mute covers the sound and always has an end; focus
 * mode changes the view and leaves the reminders running.
 */
@Component({
  selector: 'app-quiet-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quiet-panel.component.html',
  styleUrl: './quiet-panel.component.css',
})
export class QuietPanelComponent {
  protected readonly quiet = inject(QuietService);
  protected readonly i18n = inject(I18nService);
  /** Read for the two countdown labels, which belong to the attention state. */
  protected readonly attention = inject(AttentionService);
}
