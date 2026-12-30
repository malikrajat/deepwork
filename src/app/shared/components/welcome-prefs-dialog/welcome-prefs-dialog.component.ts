import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DesktopPrefsService } from '../../../core/services/desktop-prefs.service';
import { DesktopPrefsPanelComponent } from '../desktop-prefs-panel/desktop-prefs-panel.component';
import { ReminderPrefsPanelComponent } from '../reminder-prefs-panel/reminder-prefs-panel.component';
import { MINI_WIDGET_HELP } from '../../../core/constants/desktop-prefs.constants';

/**
 * One-time "here is what these options do" dialog, shown the first time the
 * desktop app runs.
 *
 * This dialog is the *only* place startup is offered, on every platform alike: a
 * `.dmg`, a `.deb` and an `.AppImage` have nowhere to put a checkbox, and the
 * Windows installer deliberately does not write the entry either — a per-user
 * `Run` value written by a fresh, unsigned installer is what antivirus
 * heuristics call persistence, and Defender quarantined that installer for it
 * (see `src-tauri/src/autostart.rs`). Asking here, after the app is installed
 * and running, is the same question without the shape. It is also the only place
 * that explains the mini widget before the user discovers it by accident.
 */
@Component({
  selector: 'app-welcome-prefs-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DesktopPrefsPanelComponent, ReminderPrefsPanelComponent],
  host: {
    '(document:keydown.escape)': 'dismiss()',
  },
  templateUrl: './welcome-prefs-dialog.component.html',
  styleUrl: './welcome-prefs-dialog.component.css',
})
export class WelcomePrefsDialogComponent {
  protected readonly prefs = inject(DesktopPrefsService);
  protected readonly miniHelp = MINI_WIDGET_HELP;

  /**
   * Only after preferences have loaded, only in the desktop app, and only once.
   */
  visible(): boolean {
    return this.prefs.ready() && this.prefs.isDesktopApp && !this.prefs.prompted();
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) void this.dismiss();
  }

  async dismiss(): Promise<void> {
    await this.prefs.markPrompted();
  }
}
