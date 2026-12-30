import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { QuietService } from '../../../core/services/quiet.service';
import { I18nService } from '../../../core/services/i18n.service';
import '../../../core/i18n/packs/shared';
import { QuietPanelComponent } from '../quiet-panel/quiet-panel.component';

/**
 * The quick quiet controls, as a dialog.
 *
 * It is a dialog rather than a drop-down menu because it is opened from three
 * different places — the sidebar, the phone's top bar and a keyboard shortcut —
 * and a popover anchored to whichever button was pressed has to be positioned
 * three ways and re-measured on every scroll. A small modal reads the same from
 * all three, and on a phone it becomes a bottom sheet, which is where a thumb
 * already is.
 *
 * It sits below the app's other dialogs (z-index 190) so a dialog that was
 * already open when it was summoned still covers it. It is not part of the
 * mini widget: the widget has its own 136x76 alert and no room for a sheet.
 */
@Component({
  selector: 'app-quiet-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QuietPanelComponent],
  host: {
    '(document:keydown.escape)': 'close()',
  },
  templateUrl: './quiet-dialog.component.html',
  styleUrl: './quiet-dialog.component.css',
})
export class QuietDialogComponent {
  protected readonly quiet = inject(QuietService);
  protected readonly i18n = inject(I18nService);

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  close(): void {
    this.quiet.close();
  }
}
