import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DesktopPrefsService } from '../../../core/services/desktop-prefs.service';
import { InstallService } from '../../../core/services/install.service';
import { FloatingTimerService } from '../../../core/services/floating-timer.service';
import { I18nService } from '../../../core/services/i18n.service';
import { InfoTipComponent } from '../info-tip/info-tip.component';
import '../../../core/i18n/packs/shared';

/**
 * The three desktop switches — "Start with system", "Always on top" and
 * "Keep running in the tray" — and, where Windows can do it, the pin row.
 *
 * Deliberately one component shown in several places (Settings, the dashboard,
 * and the first-run dialog) so the wording, the behaviour and the error handling
 * cannot drift apart. The system tray offers the desktop switches from Rust as
 * well, and its own **Exit** is what the close behaviour depends on.
 *
 * The pin row is not a switch because pinning is not the app's to give: it asks
 * the shell, the shell asks the user, and the row then reports what the shell
 * said. It is absent — not disabled — where Windows has no way to answer.
 */
@Component({
  selector: 'app-desktop-prefs-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InfoTipComponent],
  templateUrl: './desktop-prefs-panel.component.html',
  styleUrl: './desktop-prefs-panel.component.css',
})
export class DesktopPrefsPanelComponent {
  /** Optional card heading; omit for a bare list of switches. */
  readonly title = input<string>('');

  readonly prefs = inject(DesktopPrefsService);
  readonly install = inject(InstallService);
  readonly floating = inject(FloatingTimerService);
  protected readonly i18n = inject(I18nService);

  protected get startHelp() {
    return this.help('start');
  }
  protected get pinHelp() {
    return this.help('pin');
  }
  protected get onTopHelp() {
    return this.help('onTop');
  }
  protected get closeHelp() {
    return this.help('close');
  }
  protected get miniHelp() {
    return this.help('mini');
  }

  private help(id: 'start' | 'onTop' | 'close' | 'pin' | 'mini') {
    return {
      heading: this.i18n.t(`components.desktopPrefs.help.${id}.heading`),
      body: this.i18n.t(`components.desktopPrefs.help.${id}.body`),
      hint: this.i18n.t(`components.desktopPrefs.help.${id}.hint`),
    };
  }

  /** The word for the machine this copy is running on. */
  protected computerWord(): string {
    // "Start with Linux" is not something anybody says; on the two platforms
    // whose name is a product name, it is, and everywhere else the sentence is
    // about the user's computer.
    if (this.install.os === 'windows')
      return this.i18n.t('components.desktopPrefs.targets.windows');
    if (this.install.os === 'macos') return this.i18n.t('components.desktopPrefs.targets.macos');
    return this.i18n.t('components.desktopPrefs.targets.computer');
  }

  /** Switches are inert without a desktop shell. */
  disabled(): boolean {
    return !this.prefs.isDesktopApp || this.prefs.busy();
  }

  async toggleStartWithSystem(): Promise<void> {
    await this.prefs.setStartWithSystem(!this.prefs.startWithSystem());
  }

  /** Puts the pin question on the desktop; the answer comes back as a button press. */
  async askToPin(): Promise<void> {
    await this.prefs.askToPin();
  }

  async toggleAlwaysOnTop(): Promise<void> {
    await this.prefs.setAlwaysOnTop(!this.prefs.alwaysOnTop());
  }

  async toggleCloseToTray(): Promise<void> {
    await this.prefs.setCloseToTray(!this.prefs.closeToTray());
  }

  async toggleFloat(): Promise<void> {
    await this.floating.toggle();
  }
}
