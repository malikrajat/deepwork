import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import {
  GOATCOUNTER_DASHBOARD_URL,
  GOATCOUNTER_ORIGIN,
  GOATCOUNTER_TOKENS_URL,
  VISITOR_KPIS,
  VISITOR_RANGES,
  VISITOR_STAT_SECTIONS,
  type VisitorKpiKey,
  type VisitorSectionKey,
} from '../../../core/constants/visitor.constants';
import type { VisitorStatRow } from '../../../core/models/visitor-stats.model';
import { VisitorCounterService } from '../../../core/services/visitor-counter.service';
import { VisitorStatsService } from '../../../core/services/visitor-stats.service';
import { formatCount, shortDay } from '../../../core/utils/visitor-stats.util';
import { ExternalLinkDirective } from '../../directives/external-link.directive';

/** One day in the sparkline, with the height its bar should be drawn at. */
interface SparkBar {
  day: string;
  label: string;
  visits: number;
  height: number;
}

/**
 * "Who is reading this, and where did they come from?" — answered in one place.
 *
 * The popup has two halves, and they are different in kind. The top half is
 * what GoatCounter knows: visitors over a range, the pages they read, and the
 * browsers, systems, countries, languages, screen sizes and referrers they
 * arrived with. That needs an API token, because those lists are not public —
 * the site's settings let anybody read a *count*, and nothing else.
 *
 * The bottom half needs nothing from anybody. It is what this page can see
 * about the person in front of it — their referrer, their campaign, their
 * screen, their language, their time zone — read from the browser as the popup
 * renders and sent nowhere. It is the honest answer to "what do you know about
 * me?", and it is here rather than in the dashboard on purpose.
 *
 * The shape follows the author's own site panel: a "private dashboard" heading,
 * four figures across the top, then the breakdowns as cards with a one-line
 * footnote each, and the way to the raw dashboard at the foot. DeepWork has a
 * GoatCounter site of its own, so the numbers are this app's alone — there is no
 * second app to separate out and no scope switch.
 */
@Component({
  selector: 'app-visitor-stats-dialog',
  imports: [ExternalLinkDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
    // The sidebar can be collapsed or opened while the panel is up, and the
    // window can be resized around it.
    '(window:resize)': 'measureSidebar()',
  },
  templateUrl: './visitor-stats-dialog.component.html',
  styleUrl: './visitor-stats-dialog.component.css',
})
export class VisitorStatsDialogComponent {
  protected readonly stats = inject(VisitorStatsService);
  protected readonly counter = inject(VisitorCounterService);

  protected readonly ranges = VISITOR_RANGES;
  protected readonly statSections = VISITOR_STAT_SECTIONS;
  protected readonly kpis = VISITOR_KPIS;
  protected readonly dashboardUrl = GOATCOUNTER_DASHBOARD_URL;
  protected readonly tokensUrl = GOATCOUNTER_TOKENS_URL;
  /** Which GoatCounter site these numbers came from, without the scheme. */
  protected readonly siteLabel = GOATCOUNTER_ORIGIN.replace('https://', '');

  /** Whether the pasted token is on screen or hidden. */
  protected readonly revealToken = signal(false);

  /**
   * Where the panel starts, in pixels from the left of the window.
   *
   * The panel covers the whole window *minus the sidebar*, and the sidebar owns
   * its own width — 240px open, 68px collapsed, and absent altogether in focus
   * mode — so the width is measured rather than guessed. A full-page report that
   * hides the way to every other page is a worse trade than a slightly smaller
   * one, and `100vw` cannot express "everything to the right of that element".
   */
  protected readonly panelLeft = signal(0);

  constructor() {
    // Measured when it opens rather than once at startup: there is no layout to
    // measure before the shell has rendered, and the sidebar can be collapsed in
    // between two openings.
    effect(() => {
      if (this.stats.dialogOpen()) this.measureSidebar();
    });
  }

  /** Put the panel's left edge wherever the sidebar's right edge is. */
  protected measureSidebar(): void {
    const sidebar = globalThis.document?.querySelector('.sidebar');
    this.panelLeft.set(sidebar ? Math.round(sidebar.getBoundingClientRect().right) : 0);
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  close(): void {
    this.stats.closeDialog();
  }

  /** Turn visit counting on or off — the switch is the app's, not the report's. */
  toggleCounting(): void {
    this.counter.setCounting(!this.counter.countingEnabled());
  }

  /** Save the pasted token, and let the service tell GoatCounter to check it. */
  async saveToken(value: string): Promise<void> {
    await this.stats.saveToken(value);
  }

  /**
   * The line under the title: where the numbers came from, and which of them are
   * live. The reference panel uses the same spot to say what the reader is
   * looking at, and it is the only place that can say it before the cards.
   */
  protected sourceNote(): string {
    if (!this.stats.hasToken()) {
      return 'The public counter is connected. Add a read-only token to see the full breakdown.';
    }
    if (this.stats.loading()) return `Reading ${this.siteLabel}…`;
    if (this.stats.error()) return 'Some figures could not be read — see the message below.';
    return `Live from ${this.siteLabel} · ${this.rangeLabel()} · the web app only.`;
  }

  /** The rows for one breakdown, or `null` while it is still on its way. */
  protected rowsFor(key: VisitorSectionKey): VisitorStatRow[] | null {
    return this.stats.bundle().sections[key] ?? null;
  }

  /** The token's name, as GoatCounter knows it. */
  protected tokenName(): string {
    const info = this.stats.tokenInfo();
    if (!info?.token) return 'saved (not checked yet)';
    return info.token.name || 'unnamed';
  }

  /** The range in words, for the headline's caption. */
  protected rangeLabel(): string {
    return VISITOR_RANGES.find((entry) => entry.key === this.stats.range())?.label ?? 'This range';
  }

  /**
   * One tile's figure, or `null` while it is still on the way.
   *
   * A string rather than a number so that a real `0` shows as `0`: a tile reading
   * "—" for a day nobody visited would be telling the reader it has no answer
   * when the answer is none.
   */
  protected kpiValue(key: VisitorKpiKey): string | null {
    const value = this.stats.kpis()[key];
    return value === null ? null : formatCount(value);
  }

  /**
   * A tile's footnote — and for the range tile, which range it covers, so the
   * four figures on screen cannot be mistaken for each other.
   */
  protected kpiNote(key: VisitorKpiKey, fallback: string): string {
    return key === 'range' ? `${this.rangeLabel()} · this app` : fallback;
  }

  /**
   * A card's rows, or one row saying there are none.
   *
   * Every list draws through this, so a range nobody visited in produces the same
   * card as any other one — with a `0` in it — instead of a shorter report. The
   * name says "Reading…" while the answer is still on its way, so the row never
   * claims to know something it does not.
   */
  protected rowsOrZero(rows: VisitorStatRow[] | null, loading = false): VisitorStatRow[] {
    if (rows?.length) return rows;
    return [{ name: loading ? 'Reading…' : 'No visitors yet', count: 0, share: 0 }];
  }

  /** A count for the line under the chart, or a dash where there is no answer. */
  protected countOrDash(value: number | null | undefined): string {
    return value === null || value === undefined ? '—' : formatCount(value);
  }

  /** The left end of the chart: its first day, or the name of the range. */
  protected sparkStart(): string {
    return this.sparkBars()[0]?.label ?? this.rangeLabel();
  }

  /** The right end: its last day, or the fact that it runs to now. */
  protected sparkEnd(): string {
    const bars = this.sparkBars();
    return bars.length ? bars[bars.length - 1].label : 'now';
  }

  /** The sparkline, scaled so the tallest day fills the box. */
  protected sparkBars(): SparkBar[] {
    const totals = this.stats.bundle().totals;
    if (!totals?.series.length) return [];

    const peak = totals.peak || 1;
    return totals.series.map((point) => ({
      day: point.day,
      label: shortDay(point.day),
      visits: point.visits,
      height: Math.max(3, Math.round((point.visits / peak) * 100)),
    }));
  }
}
