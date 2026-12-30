import { Component, input, output, ChangeDetectionStrategy, inject } from '@angular/core';
import { RouterLink, Router, NavigationEnd } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { IconComponent, type IconName } from '../icon/icon.component';
import { UpdateService } from '../../../core/services/update.service';
import { QuietService } from '../../../core/services/quiet.service';
import { CommandPaletteService } from '../../../core/services/command-palette.service';
import { I18nService } from '../../../core/services/i18n.service';
import { APP_VERSION } from '../../../core/constants/app-info.constants';
import { formatVersion } from '../../../core/utils/version.util';

interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** The section the row belongs to, printed once above its first row. */
  group: string;
}

/**
 * Pages that belong to the About section without being nav entries of their
 * own: they are opened from About, and Contact is also reachable from the two
 * policy pages. The About item stays lit while one of them is open, so walking
 * from About to Contact or a policy does not leave the navigation with nothing
 * selected.
 */
const ABOUT_SECTION_PATHS = new Set(['/contact', '/privacy', '/terms']);

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.mobile-open]': 'mobileOpen()' },
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
})
export class SidebarComponent {
  private readonly router = inject(Router);
  protected readonly updates = inject(UpdateService);
  protected readonly quiet = inject(QuietService);
  protected readonly i18n = inject(I18nService);
  private readonly palette = inject(CommandPaletteService);

  /** Opens quick jump and closes the drawer underneath it. */
  openPalette(): void {
    this.closeMobile.emit();
    this.palette.show();
  }

  /**
   * Opens the quiet panel, closing the drawer underneath it.
   *
   * The drawer is a navigation surface and the panel is a modal over it; leaving
   * the drawer open would mean dismissing the panel lands back on a menu the
   * user had already finished with.
   */
  openQuiet(): void {
    this.closeMobile.emit();
    this.quiet.open();
  }

  /** The running version, shown at the foot of the sidebar and linked to About. */
  readonly versionLabel = formatVersion(APP_VERSION);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  isActive(path: string): boolean {
    const currentPath = this.currentUrl().split(/[?#]/)[0];
    if (path === '') return currentPath === '/' || currentPath === '/dashboard';
    if (path === 'about') {
      return currentPath === '/about' || ABOUT_SECTION_PATHS.has(currentPath);
    }
    return currentPath === '/' + path || currentPath.startsWith('/' + path + '/');
  }

  collapsed = input<boolean>(false);

  /**
   * True while the shell has the drawer open.
   *
   * Only ever set in the compact layout, where the shell also stops passing
   * `collapsed` — an icon rail inside a 288px drawer is unusable, so the drawer
   * always renders the full labels.
   */
  mobileOpen = input<boolean>(false);

  toggleCollapse = output<void>();

  /** Asks the shell to close the mobile drawer. Inert in the wide layout. */
  closeMobile = output<void>();

  /**
   * Navigation rows resolved through the i18n catalogue. The English baseline
   * labels remain `label: 'Breakdown'`, `label: 'Progress'` and
   * `Voice & language` in `en-US.json` so source-level navigation checks stay
   * anchored to the same routes.
   */
  get navItems(): NavItem[] {
    return [
      {
        path: '',
        label: this.i18n.t('nav.items.dashboard'),
        group: this.i18n.t('nav.groups.overview'),
        icon: 'dashboard',
      },
      {
        path: 'today',
        label: this.i18n.t('nav.items.today'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'today',
      },
      {
        path: 'matrix',
        label: this.i18n.t('nav.items.matrix'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'matrix',
      },
      {
        path: 'calendar',
        label: this.i18n.t('nav.items.calendar'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'calendar',
      },
      {
        path: 'tasks',
        label: this.i18n.t('nav.items.tasks'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'tasks',
      },
      {
        path: 'goals',
        label: this.i18n.t('nav.items.goals'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'goals',
      },
      {
        path: 'breakdown',
        label: this.i18n.t('nav.items.breakdown'),
        group: this.i18n.t('nav.groups.plan'),
        icon: 'breakdown',
      },
      {
        path: 'progress',
        label: this.i18n.t('nav.items.progress'),
        group: this.i18n.t('nav.groups.review'),
        icon: 'progress',
      },
      {
        path: 'analytics',
        label: this.i18n.t('nav.items.analytics'),
        group: this.i18n.t('nav.groups.review'),
        icon: 'chart',
      },
      {
        path: 'time',
        label: this.i18n.t('nav.items.time'),
        group: this.i18n.t('nav.groups.review'),
        icon: 'time',
      },
      {
        path: 'reminders',
        label: this.i18n.t('nav.items.reminders'),
        group: this.i18n.t('nav.groups.rituals'),
        icon: 'reminders',
      },
      {
        path: 'habits',
        label: this.i18n.t('nav.items.habits'),
        group: this.i18n.t('nav.groups.rituals'),
        icon: 'habits',
      },
      {
        path: 'journal',
        label: this.i18n.t('nav.items.journal'),
        group: this.i18n.t('nav.groups.rituals'),
        icon: 'journal',
      },
      {
        path: 'voice',
        label: this.i18n.t('nav.items.voice'),
        group: this.i18n.t('nav.groups.app'),
        icon: 'mic',
      },
      {
        path: 'settings',
        label: this.i18n.t('nav.items.settings'),
        group: this.i18n.t('nav.groups.app'),
        icon: 'settings',
      },
      {
        path: 'about',
        label: this.i18n.t('nav.items.about'),
        group: this.i18n.t('nav.groups.app'),
        icon: 'help',
      },
    ];
  }
}
