import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SUPPORT_EMAIL } from '../../../core/constants/about.constants';
import { LogService } from '../../../core/services/log.service';
import { SoftwareGcService } from '../../../core/services/software-gc.service';
import { I18nService } from '../../../core/services/i18n.service';
import { ExternalLinkDirective } from '../../directives/external-link.directive';
import '../../../core/i18n/packs/shared';

/** The map of the log folder, shown under the buttons. */
interface LogFile {
  id: string;
  name: string;
}

/**
 * "Where did DeepWork write down what went wrong?" — answered in Settings.
 *
 * One button opens the folder in Explorer/Finder/the Linux file manager, the
 * other copies the recent lines plus the environment they happened in. The list
 * below says what each file holds, so a future investigation starts with the
 * right file rather than the biggest one.
 */
@Component({
  selector: 'app-logs-panel',
  imports: [ExternalLinkDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './logs-panel.component.html',
  styleUrl: './logs-panel.component.css',
})
export class LogsPanelComponent {
  readonly log = inject(LogService);
  readonly softwareGc = inject(SoftwareGcService);
  protected readonly i18n = inject(I18nService);

  /** One plain-language line over the passive maintenance pass and its last result. */
  readonly memorySummary = computed(() => {
    const stats = this.softwareGc.stats();
    const rawReason = stats.lastReason ?? 'maintenance';
    const reason = ['hidden', 'interval', 'maintenance'].includes(rawReason)
      ? this.i18n.t(`components.logs.reasons.${rawReason}`)
      : rawReason;
    const when = stats.lastRunAt
      ? new Intl.DateTimeFormat(this.i18n.locale(), {
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(stats.lastRunAt))
      : '';
    const last =
      stats.runs === 0
        ? this.i18n.t('components.logs.memoryNoPass')
        : this.i18n.t('components.logs.memoryLastPass', {
            reason,
            at: when ? this.i18n.t('components.logs.memoryAt', { time: when }) : '',
            count: stats.releasedItems,
            bytes: formatBytes(stats.releasedBytes),
          });
    const counters = this.i18n.t('components.logs.memoryCounters', {
      tasks: stats.tasks,
      scopes: stats.activeScopes,
    });
    const heap =
      stats.heapUsedBytes !== null && stats.heapLimitBytes !== null
        ? this.i18n.t('components.logs.memoryHeap', {
            used: formatBytes(stats.heapUsedBytes),
            limit: formatBytes(stats.heapLimitBytes),
          })
        : '';
    return `${last} · ${counters}${heap}`;
  });

  /** Where a user sends the diagnostics when they want a person to look. */
  readonly supportEmail = SUPPORT_EMAIL;
  readonly supportUrl = `mailto:${SUPPORT_EMAIL}?subject=DeepWork%20support`;

  /**
   * The five files, in the order a reader should try them.
   *
   * Kept here rather than in Rust so the settings panel can describe them even
   * when the desktop layer is not answering.
   */
  protected readonly files: LogFile[] = [
    { id: 'deepwork', name: 'deepwork.log' },
    { id: 'system', name: 'system.log' },
    { id: 'flow', name: 'flow.log' },
    { id: 'crash', name: 'crash.log' },
    { id: 'network', name: 'network.log' },
  ];

  /** The folder path, or a sentence saying why there is none to show. */
  folderLabel(): string {
    if (this.log.folderPath()) return this.log.folderPath()!;
    return this.log.isDesktopApp
      ? this.i18n.t('components.logs.folderLooking')
      : this.i18n.t('components.logs.folderDesktopOnly');
  }
}

/** Human-readable byte count for the memory-maintenance line. */
function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1024;
    unit++;
  } while (value >= 1024 && unit < units.length - 1);
  const rounded = value >= 10 ? Math.round(value) : Number(value.toFixed(1));
  return `${rounded} ${units[unit]}`;
}
