import { Component, input, computed, ChangeDetectionStrategy } from '@angular/core';
import { TimerType } from '../../../core/models/session.model';
import { TIMER_TYPE_CONFIG } from '../../../core/constants/theme.constants';

/**
 * The clock face is drawn from strokes, not from blurred copies of itself.
 *
 * The arc and the needle used to carry `feGaussianBlur` filters: a 4-unit blur
 * on the arc and a 2-unit one on the needle. On screen that turned the most
 * colourful shape in the app into a soft, muddy ring with a haze around it, and
 * the filter's rectangular region could read as a faint box. A wide, faint
 * duplicate of the arc gives the same sense of glow while keeping hard edges.
 *
 * The face is now a ring first: the time sits in the middle where the eye lands,
 * and a small lit dot rides the head of the arc. The old needle crossed the
 * middle at an angle and left the numbers stranded at the bottom of the dial.
 */
@Component({
  selector: 'app-animated-clock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './animated-clock.component.html',
  styleUrl: './animated-clock.component.css',
})
export class AnimatedClockComponent {
  displayTime = input.required<string>();
  progress = input<number>(0);
  timerType = input<TimerType>('work');

  readonly Math = Math;
  readonly tickMarks = Array.from({ length: 60 }, (_, i) => i);
  readonly circumference = 2 * Math.PI * 86;

  readonly arcColor = computed(() => {
    return TIMER_TYPE_CONFIG[this.timerType()].gradient;
  });

  /** Elapsed offset: fills clockwise as time passes */
  readonly elapsedOffset = computed(() => {
    return this.circumference * (1 - this.progress());
  });

  /** Where the head of the arc sits, in the 200×200 viewBox. */
  readonly tip = computed(() => {
    const angle = this.progress() * Math.PI * 2 - Math.PI / 2;
    return {
      x: 100 + 86 * Math.cos(angle),
      y: 100 + 86 * Math.sin(angle),
    };
  });

  readonly label = computed(() => {
    return TIMER_TYPE_CONFIG[this.timerType()].label;
  });

  /**
   * What a screen reader hears for the dial.
   *
   * The SVG and the digital face are decorative *to assistive technology*: this
   * one label says the same thing once. It changes with the clock, but `timer`
   * is not a live region, so a tick does not interrupt whatever else is being
   * read — the dashboard's status line is the thing that announces state.
   */
  readonly ariaLabel = computed(() => `${this.label()}: ${this.displayTime()}`);
}
