import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { InstallService } from '../../../core/services/install.service';
import { FloatingTimerService } from '../../../core/services/floating-timer.service';

/**
 * The one dialog that explains installation and, afterwards, starting at login.
 *
 * It is opened from three places — the banner's **How**, Settings, and by the
 * app itself when it has just been installed — and it says different things in
 * each of the two modes the web app has:
 *
 * - **Not installed.** How this particular browser installs a web app. Chromium
 *   offers a button, Safari installs from its File menu, a phone installs from
 *   the Share sheet, and Firefox cannot install one at all. One instruction for
 *   all four would send three readers looking for a control that is not there,
 *   so the sentence comes from `installSupport` and the layout follows it.
 * - **Installed.** A web app cannot write a login item or raise its own window
 *   above other applications — those belong to the browser and the OS. What it
 *   can do is say exactly where the setting is, and offer the one always-on-top
 *   it *can* have: a floating timer window, where the browser supports it.
 *
 * Every step of that is different on Windows, macOS, Linux and a phone, which is
 * why the steps are generated from `InstallService.os` rather than written once.
 */
@Component({
  selector: 'app-install-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
  },
  templateUrl: './install-dialog.component.html',
  styleUrl: './install-dialog.component.css',
})
export class InstallDialogComponent {
  protected readonly install = inject(InstallService);
  protected readonly floating = inject(FloatingTimerService);

  protected readonly isInstallView = computed(
    () => this.install.dialogView() === 'install' && !this.install.isInstalled(),
  );

  /** The three reasons, filtered by what the device can actually do. */
  protected readonly benefits = computed(() => {
    if (this.install.isMobile()) {
      return [
        'A home-screen icon that opens full screen, without the browser bars.',
        'Works offline — the timer and your tasks do not need a connection.',
        'Your data stays on this device, as it does in the tab.',
      ];
    }
    return [
      'Its own window and its own icon, without a browser tab to find.',
      'Works offline — the timer and your tasks do not need a connection.',
      'Opens in a window you can keep beside the app you are working in.',
    ];
  });

  protected readonly installIntro = computed(() => {
    if (this.install.canInstall()) {
      return this.install.isMobile()
        ? 'One tap, and DeepWork sits on your home screen like any other app.'
        : 'One click, and DeepWork becomes an app on this computer.';
    }
    return this.install.support.supported
      ? `This browser installs web apps from its own menu.`
      : 'This browser cannot install web apps — the desktop app is the way to get an installed DeepWork.';
  });

  /** The login-item steps for this computer, or none on a phone. */
  protected readonly showsStartupSteps = computed(
    () =>
      this.install.os === 'windows' || this.install.os === 'macos' || this.install.os === 'linux',
  );

  protected readonly startupSteps = computed<string[]>(() => {
    switch (this.install.os) {
      case 'windows':
        return [
          'Open the Start menu, find DeepWork, right-click it and choose “Open file location”.',
          'Press Win+R, type shell:startup and press Enter.',
          'Copy the DeepWork shortcut into the folder that opens.',
        ];
      case 'macos':
        return [
          'Open System Settings → General → Login Items.',
          'Click the + under “Open at Login”.',
          'Choose DeepWork (in Applications) and click Add.',
        ];
      case 'linux':
        return [
          'Open your desktop’s startup settings — Startup Applications in GNOME, Autostart in KDE.',
          'Add DeepWork as the command, or copy its .desktop launcher into ~/.config/autostart.',
        ];
      default:
        return [];
    }
  });

  async toggleFloat(): Promise<void> {
    await this.floating.toggle();
  }

  acknowledge(): void {
    this.install.acknowledgeStartup();
    this.close();
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  close(): void {
    this.install.closeDialog();
  }
}
