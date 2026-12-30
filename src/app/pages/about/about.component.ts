import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  APP_ISSUES_URL,
  APP_NAME,
  APP_RELEASES_URL,
  APP_SPONSOR_URL,
  APP_WEB_APP_URL,
} from '../../core/constants/app-info.constants';
import { AVAILABILITY, CONTACT_LINKS, DEVELOPER } from '../../core/constants/about.constants';
import { DOWNLOAD_TARGETS } from '../../core/constants/downloads.constants';
import type { DownloadTarget } from '../../core/constants/downloads.constants';
import { UpdateService } from '../../core/services/update.service';
import { UpdatePromptService } from '../../core/services/update-prompt.service';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { ExternalLinkDirective } from '../../shared/directives/external-link.directive';
import { formatBytes, formatReleaseDate } from '../../core/utils/release.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import '../../core/i18n/packs/about';

/** The two things the page answers: who made this, and is there a newer build. */
type Tab = 'developer' | 'app';

/** Stable keys for the availability list, in the same order as the source data. */
const AVAILABILITY_KEYS = [
  'fullTime',
  'contract',
  'partTime',
  'hourly',
  'speaking',
  'delivery',
] as const;

/** Stable keys for the offline-analysis notes, in the same order as the source data. */
const OFFLINE_AI_KEYS = ['offline', 'leaves', 'checkable'] as const;

/** The browser address without its scheme or trailing slash, for the web row. */
const WEB_ADDRESS = APP_WEB_APP_URL.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** One download row, with its link already resolved against the newest release. */
interface DownloadRow extends DownloadTarget {
  /** What the button says: open the web app, take the file, or go to the releases. */
  action: string;
  url: string;
  /** True for the platform this copy of the app is running on. */
  current: boolean;
}

/**
 * About: the developer, and the app.
 *
 * A user who wants to know who wrote DeepWork and a user who wants to know
 * whether they are running the latest release are asking different questions, so
 * they get a tab each rather than one long scroll — but they live on the same
 * page, because both answers belong to "about this app".
 */
@Component({
  selector: 'app-about',
  imports: [ExternalLinkDirective, RouterLink, PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './about.component.html',
  styleUrl: './about.component.css',
})
export class AboutComponent implements OnInit {
  protected readonly updates = inject(UpdateService);
  protected readonly prompt = inject(UpdatePromptService);
  protected readonly i18n = inject(I18nService);

  readonly tab = signal<Tab>('developer');

  // Content from the constants files, exposed for the template. Names, handles,
  // addresses and URLs are language-neutral; the prose and labels come from the
  // bundled catalogues and switch live with the locale signal.
  readonly appName = APP_NAME;
  readonly currentVersionLabel = this.updates.currentVersionLabel;
  readonly releasesUrl = APP_RELEASES_URL;
  readonly issuesUrl = APP_ISSUES_URL;
  readonly sponsorUrl = APP_SPONSOR_URL;
  readonly tagline = computed(() => this.i18n.t('pages.about.app.tagline'));

  readonly developer = computed(() => ({
    name: DEVELOPER.name,
    initials: DEVELOPER.initials,
    role: this.i18n.t('pages.about.developer.role'),
    location: this.i18n.t('pages.about.developer.location'),
    status: this.i18n.t('pages.about.developer.status'),
    summary: [
      this.i18n.t('pages.about.developer.summary.intro'),
      this.i18n.t('pages.about.developer.summary.scope'),
      this.i18n.t('pages.about.developer.summary.contact'),
    ],
    replyNote: this.i18n.t('pages.about.developer.replyNote'),
  }));

  readonly availability = computed(() =>
    AVAILABILITY.map((_, index) => {
      const key = AVAILABILITY_KEYS[index];
      return {
        title: this.i18n.t(`pages.about.help.options.${key}.title`),
        description: this.i18n.t(`pages.about.help.options.${key}.description`),
      };
    }),
  );

  readonly contacts = computed(() =>
    CONTACT_LINKS.map((link) => ({
      ...link,
      label: this.i18n.t(`pages.about.contact.links.${link.kind}`),
    })),
  );

  readonly offlineAi = computed(() => ({
    headline: this.i18n.t('pages.about.app.offlineAi.headline'),
    summary: this.i18n.t('pages.about.app.offlineAi.summary'),
    notes: OFFLINE_AI_KEYS.map((key) => ({
      title: this.i18n.t(`pages.about.app.offlineAi.notes.${key}.title`),
      detail: this.i18n.t(`pages.about.app.offlineAi.notes.${key}.detail`),
    })),
  }));

  readonly latest = this.updates.latest;
  readonly platformAsset = this.updates.platformAsset;
  readonly releaseNotes = this.updates.releaseNotes;

  /** The two links used in more than one place on the page. */
  readonly emailLink = computed(() => this.contacts().find((link) => link.kind === 'email')!);
  readonly websiteLink = computed(() => this.contacts().find((link) => link.kind === 'website')!);

  readonly year = new Date().getFullYear();

  /** Everything in the release except the installer for this machine. */
  readonly otherAssets = computed(() => {
    const release = this.latest();
    if (!release) return [];
    const primary = this.platformAsset();
    return release.assets.filter((asset) => asset.downloadUrl !== primary?.downloadUrl);
  });

  /** The size of the file the primary download button points at, as text. */
  readonly assetSize = computed(() => formatBytes(this.prompt.downloadAsset()?.size ?? 0));

  /**
   * Everywhere else DeepWork runs, with each link resolved against the release
   * that has already been fetched.
   *
   * A platform whose installer is in the newest release links straight to the
   * file; a platform that release carries nothing for — or a release that has
   * not been read yet — links to the releases page rather than guessing an
   * address for a file that may not exist.
   */
  readonly downloads = computed<DownloadRow[]>(() =>
    DOWNLOAD_TARGETS.map((target): DownloadRow => {
      const name = this.i18n.t(`pages.about.app.devices.targets.${target.kind}.name`);
      const detail = this.i18n.t(`pages.about.app.devices.targets.${target.kind}.detail`, {
        address: WEB_ADDRESS,
      });
      if (target.kind === 'web') {
        return {
          kind: target.kind,
          name,
          detail,
          url: APP_WEB_APP_URL,
          action: this.i18n.t('pages.about.app.devices.openInBrowser'),
          current: false,
        };
      }

      const asset = this.updates.assetFor(target.kind);
      return {
        kind: target.kind,
        name,
        detail,
        url: asset?.downloadUrl ?? this.releasesUrl,
        action: asset
          ? this.i18n.t('pages.about.app.devices.downloadSize', {
              size: formatBytes(asset.size),
            })
          : this.i18n.t('pages.about.app.devices.findInReleases'),
        current: target.kind === this.updates.platform,
      };
    }),
  );

  /** The release date, ready to read. */
  readonly releaseDate = computed(() => formatReleaseDate(this.latest()?.publishedAt ?? null));

  ngOnInit(): void {
    // Opening the page counts as asking: a stored answer is shown immediately and
    // refreshed in the background when it is older than the check interval.
    void this.updates.start();
  }

  show(tab: Tab): void {
    this.tab.set(tab);
  }

  /** One line saying what the current state means for this build. */
  statusTitle(): string {
    switch (this.updates.status()) {
      case 'checking':
        return this.i18n.t('pages.about.app.updates.status.checking');
      case 'update-available':
        return this.i18n.t('pages.about.app.updates.status.updateAvailable', {
          version: this.updates.latestVersion() ?? '',
        });
      case 'up-to-date':
        return this.i18n.t('pages.about.app.updates.status.upToDate', {
          version: this.currentVersionLabel,
        });
      case 'ahead':
        return this.i18n.t('pages.about.app.updates.status.ahead', {
          version: this.currentVersionLabel,
        });
      case 'unavailable':
        return this.i18n.t('pages.about.app.updates.status.unavailable');
      default:
        return this.i18n.t('pages.about.app.updates.status.running', {
          version: this.currentVersionLabel,
        });
    }
  }

  /** The second line: version details, the failure reason, or what happens next. */
  statusDetail(): string {
    const status = this.updates.status();
    const latest = this.updates.latestVersion();

    if (status === 'checking') return this.i18n.t('pages.about.app.updates.detail.checking');
    if (status === 'unavailable') {
      return this.updates.error() ?? this.i18n.t('pages.about.app.updates.detail.fallbackError');
    }
    if (status === 'up-to-date') {
      return latest
        ? this.i18n.t('pages.about.app.updates.detail.latestIs', { version: latest })
        : this.i18n.t('pages.about.app.updates.detail.nothingNewer');
    }
    if (status === 'ahead') {
      return latest
        ? this.i18n.t('pages.about.app.updates.detail.latestIsNewerBuild', { version: latest })
        : this.i18n.t('pages.about.app.updates.detail.buildNewer');
    }
    if (status === 'update-available') {
      const version = this.currentVersionLabel;
      const install = this.prompt.installAsset();
      if (install) {
        return this.i18n.t('pages.about.app.updates.detail.installs', {
          version,
          asset: install.name,
        });
      }
      const download = this.prompt.downloadAsset();
      return download
        ? this.i18n.t('pages.about.app.updates.detail.noInstaller', {
            version,
            asset: download.name,
          })
        : this.i18n.t('pages.about.app.updates.detail.pickInstaller', { version });
    }
    return this.i18n.t('pages.about.app.updates.detail.prompt');
  }

  /** The button: always a real check, even when the cached answer is fresh. */
  async checkForUpdates(): Promise<void> {
    await this.updates.check();
  }

  /** What the install button says while it is working. */
  readonly installLabel = computed(() => {
    switch (this.prompt.state()) {
      case 'downloading':
        return this.i18n.t('pages.about.app.updates.downloading', {
          percent: this.prompt.percent(),
        });
      case 'installing':
        return this.i18n.t('pages.about.app.updates.startingInstaller');
      case 'started':
        return this.i18n.t('pages.about.app.updates.installerStarted');
      default:
        return this.i18n.t('pages.about.app.updates.updateNow');
    }
  });

  /** What the OS did with the installer, once it has been handed over. */
  readonly installNote = computed(() =>
    this.prompt.state() === 'started' ? this.prompt.note() : null,
  );

  formatSize(bytes: number): string {
    return formatBytes(bytes);
  }
}
