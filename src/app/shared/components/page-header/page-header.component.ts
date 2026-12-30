import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

/**
 * The page header every section shares.
 *
 * The dashboard grew a header that says three things at a glance — a small
 * uppercase eyebrow that names the kind of page, a large title, and one line of
 * context underneath — with its actions pushed to the right. Every other page
 * still opened with a bare `<h1>`, so the app read as a dashboard bolted onto a
 * set of older screens.
 *
 * This component is that header, once. Pages pass their three strings and
 * project their own controls into the action slot; spacing, type scale, the
 * gradient title, wrapping and the phone layout all come from here, so a page
 * cannot drift out of step by being written on a different afternoon.
 */
@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.css',
})
export class PageHeaderComponent {
  /**
   * The small line above the title: "Plan the day", "Reflect", "Tune it".
   *
   * Plain `@Input()` rather than a signal input on purpose. This component is
   * the one child that the About page's unit tests render through Angular's JIT
   * compiler, which cannot resolve signal inputs; the page would otherwise
   * arrive in that suite with a blank title and a required-input error. The
   * six lines of projection below are all it does, so there is no reactivity
   * here worth paying that cost for.
   */
  @Input() eyebrow = '';
  /** The page name. This is the `.page-title` every test and screen reader reads. */
  @Input({ required: true }) title = '';
  /** One line of context: the date, a count, or what the page is for. */
  @Input() subtitle = '';
}
