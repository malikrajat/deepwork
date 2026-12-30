import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The names the app draws from its own icon set.
 *
 * Text glyphs (`⏸`, `⛶`, `▭`, `◐`…) are not icons: which font supplies them, and
 * whether it has the glyph at all, is up to the operating system. The dashboard
 * used to put those characters in the command palette and on the clock, and on
 * some machines two of them drew as empty boxes. These are strokes instead, so
 * they inherit the surrounding colour and render the same everywhere.
 */
export type IconName =
  | 'search'
  | 'help'
  | 'play'
  | 'pause'
  | 'stop'
  | 'skip'
  | 'reset'
  | 'mini'
  | 'fullscreen'
  | 'contract'
  | 'keyboard'
  | 'settings'
  | 'tasks'
  | 'chart'
  | 'sun'
  | 'target'
  | 'clock'
  | 'flame'
  | 'coffee'
  | 'moon'
  | 'check'
  | 'plus'
  | 'chevron-down'
  | 'x'
  | 'arrow-right'
  | 'sparkles'
  | 'edit'
  | 'mic'
  | 'dashboard'
  | 'today'
  | 'matrix'
  | 'calendar'
  | 'goals'
  | 'breakdown'
  | 'progress'
  | 'time'
  | 'reminders'
  | 'habits'
  | 'journal';

/**
 * One inline SVG, sized by the caller.
 *
 * The shell is stroke-only because most icons are outlines; the handful that
 * read better solid (play, pause, stop, skip) turn their own fill on. Everything
 * is `aria-hidden`: an icon always sits next to the word it stands for, so a
 * screen reader should hear the label once, not twice.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icon.component.html',
  styleUrl: './icon.component.css',
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input(18);
  readonly strokeWidth = input(2);
}
