import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { UpdatePromptService } from '../../../core/services/update-prompt.service';
import { ExternalLinkDirective } from '../../directives/external-link.directive';

/**
 * "There is a newer DeepWork" — the card that offers to install it.
 *
 * The card is the part the user acts on, and it exists on every platform: the
 * system notification that arrives with it can only say that a release exists,
 * because a desktop notification has no button the app can hear. So the
 * notification brings the user to the app, and this is what they press.
 *
 * What the primary button *is* depends on the release, and it is a different
 * button on purpose:
 *
 * - **Update** when the release carries an installer for this machine, which
 *   replaces the copy the user already has.
 * - **Download** when it carries only a portable build — a `.zip`, say. The app
 *   cannot start one (Windows answers with `os error 193`), so it says so and
 *   downloads it instead of pretending.
 *
 * It stands down entirely in the browser build, where there is nothing to
 * install — there the same button hands the download to the browser.
 *
 * There are three ways to leave it, and they are three different answers: the
 * primary button acts on the release, **Skip this version** stops this release
 * from being offered ever again, **Remind me later** and the corner **close**
 * button both put the card away until the snooze runs out.
 */
@Component({
  selector: 'app-update-prompt',
  imports: [ExternalLinkDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './update-prompt.component.html',
  styleUrl: './update-prompt.component.css',
})
export class UpdatePromptComponent {
  protected readonly prompt = inject(UpdatePromptService);

  /** `DeepWork v2.1.0 is available`. */
  readonly title = computed(() => {
    const version = this.prompt.version();
    return version ? `DeepWork ${version} is available` : 'A DeepWork update is available';
  });

  /** The second line: what the button does, or what is happening. */
  readonly detail = computed(() => {
    switch (this.prompt.state()) {
      case 'downloading':
        return `Downloading the installer… ${this.prompt.percent()}%`;
      case 'installing':
        return 'Starting the installer…';
      case 'started':
        return this.prompt.note() ?? 'The installer is running.';
      case 'error':
        return 'The update could not be installed automatically.';
      default:
        if (this.prompt.installAsset()) {
          return 'Download and install it now — nothing on this machine is touched until you press Update.';
        }
        if (this.prompt.downloadAsset()) {
          return 'This release has no installer the app can verify for your system. Download the file and check it against SHA256SUMS.txt on the release page, or unpack the portable build.';
        }
        return 'This release has no file for your system; the release page has every file.';
    }
  });

  /** The installer for this machine, downloaded and started by the app. */
  readonly showInstallButton = computed(
    () =>
      this.prompt.isDesktopApp &&
      this.prompt.installAsset() !== null &&
      this.prompt.state() !== 'started',
  );

  /** The fallback: a plain download, in the browser and anywhere without one. */
  readonly showDownloadLink = computed(
    () =>
      this.prompt.state() !== 'started' &&
      (!this.prompt.isDesktopApp || this.prompt.installAsset() === null),
  );

  /**
   * Where the fallback download goes.
   *
   * The best file for this machine rather than the installer alone: when there
   * is no installer, the portable build is still the file the user wants.
   */
  readonly downloadUrl = computed(
    () => this.prompt.downloadAsset()?.downloadUrl ?? this.prompt.releasesUrl,
  );
}
