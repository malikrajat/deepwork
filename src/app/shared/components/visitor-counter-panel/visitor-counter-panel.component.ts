import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { VisitorCounterService } from '../../../core/services/visitor-counter.service';
import { VisitorStatsService } from '../../../core/services/visitor-stats.service';
import { I18nService } from '../../../core/services/i18n.service';
import '../../../core/i18n/packs/shared';

/**
 * The settings row for the visitor counter, and the door to the details popup.
 *
 * One number and one button, deliberately: the figure is the only thing worth a
 * row here, and everything else the counter can say is a click away in the popup
 * — including whether to be counted at all, which is a decision about the app
 * rather than a setting to be read at a glance.
 *
 * The popup itself is rendered by the app shell, not by this row: see `app.html`
 * for why. This component only opens it.
 *
 * This is a web-only feature, and the desktop app says so rather than hiding the
 * group: a setting that vanishes looks like a bug, while a line explaining that
 * the packaged app has no web address to report looks like an answer. The
 * counting itself refuses to run there as well — the panel is the explanation,
 * not the enforcement.
 */
@Component({
  selector: 'app-visitor-counter-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visitor-counter-panel.component.html',
  styleUrl: './visitor-counter-panel.component.css',
})
export class VisitorCounterPanelComponent implements OnInit {
  protected readonly counter = inject(VisitorCounterService);
  protected readonly stats = inject(VisitorStatsService);
  protected readonly i18n = inject(I18nService);

  ngOnInit(): void {
    void this.counter.loadTotal();
    void this.stats.loadHeadline();
  }

  /**
   * The number to show, in order of how much it is worth.
   *
   * With a token it is this app's own visitors over the last seven days, which
   * is the number somebody actually wants. Without one the public counter
   * answers for the app's own GoatCounter site, which is this app alone — a
   * truthful figure rather than a figure that quietly belongs to two apps at
   * once.
   */
  protected visitorCount(): string {
    const headline = this.stats.headline();
    if (headline) return String(headline.visitors);
    if (this.stats.headlineLoading()) return '…';
    if (this.counter.total() !== null) return this.counter.total() as string;
    if (this.counter.counterLoading()) return '…';
    return '—';
  }

  /** What the number above is, in one line. */
  protected countNote(): string {
    if (this.stats.headline()) {
      const rangeKey = this.stats.range();
      const rangeLabel = this.i18n.t(`components.visitorCounter.ranges.${rangeKey}`);
      return this.i18n.t('components.visitorCounter.rangeNote', {
        range:
          rangeLabel === `components.visitorCounter.ranges.${rangeKey}`
            ? this.i18n.t('components.visitorCounter.ranges.7d')
            : rangeLabel,
      });
    }
    if (this.stats.headlineLoading()) {
      return this.i18n.t('components.visitorCounter.headlineLoading');
    }

    const failure = this.stats.failures()['totals'];
    if (failure) return failure;

    if (!this.counter.token()) {
      return this.i18n.t('components.visitorCounter.publicNote');
    }
    return this.i18n.t('components.visitorCounter.tokenNote');
  }
}
