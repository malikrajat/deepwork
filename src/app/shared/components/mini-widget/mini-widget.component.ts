import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NotificationService } from '../../../core/services/notification.service';
import { TimerService } from '../../../core/services/timer.service';
import { UiService } from '../../../core/services/ui.service';
import { TimerType } from '../../../core/models/session.model';
import { alertTheme } from '../../../core/constants/alert.constants';

/**
 * Countdown ring geometry.
 *
 * The SVG is 60x60 CSS pixels and its viewBox is the same 60 units, so one unit
 * is one pixel and nothing is resampled on the way to the screen. (The ring used
 * to be drawn in a 100-unit box and scaled down to 60px — the browser then
 * refilters the circle, which is part of why it looked soft.) The radius (24)
 * leaves room for the 10px halo inside the 60px box, and the 6px stroke is an
 * even number, so both of its edges land on a whole pixel instead of half of one.
 */
const RING_SIZE = 60;
const RING_RADIUS = 24;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * One swing of the alert's shake, in milliseconds.
 *
 * The shake is a vibration, and what makes a vibration is the tempo rather than
 * the distance: about eight swings a second is fast enough to read as "this,
 * again" from across a desk, and slow enough to see as motion rather than as a
 * blur on a 60Hz screen. The length the user chose is *divided* into swings of
 * this size — see {@link MiniWidgetComponent.shake} — so choosing four seconds
 * buys four seconds of the same quick shake, not one long lean.
 */
const SHAKE_SWING_MS = 120;

/**
 * One gradient per session type, so focus and breaks stay tellable apart at a
 * glance — and stay bright against the widget's dark background.
 */
const RING_GRADIENT: Record<TimerType, string> = {
  work: 'url(#mini-ring-work)',
  'short-break': 'url(#mini-ring-short)',
  'long-break': 'url(#mini-ring-long)',
};

/**
 * The mini widget: the whole of DeepWork once the window has been shrunk.
 *
 * It is chrome-free by design — the native title bar (and with it minimise,
 * maximise and close) is switched off while it is open, so what the user sees is
 * only the timer, a colourful countdown ring that fills as the session runs,
 * and the controls that matter: start/pause, skip, stop and expand.
 *
 * Those last two are not decoration. While the window is the widget the user is
 * working somewhere else, so this is the *only* place a finished session can be
 * answered — the full window's toast is not on screen to be closed, and the
 * alert rings on its tone until something answers it. So every control here
 * counts as that answer, and while an alert is ringing the ring pulses and the
 * one button that silences it without touching the timer sits inside the circle
 * — see `NotificationService.ringing`.
 *
 * Every part of the surface is picked for sharpness rather than glow:
 *
 * - The card is rounded, and the window behind it is transparent, in every build.
 *   The radius belongs to the *surface* and not to what it holds — `overflow:
 *   hidden` clips the ring, the bell and the buttons to the rounded frame rather
 *   than rounding four separate things.
 *
 *   The card is also the **whole window**, edge to edge, and the window itself is
 *   clipped to the card's rounded outline (`SetWindowRgn`, see
 *   `paint_widget_frame` in `src-tauri/src/lib.rs`). Both halves matter: a window
 *   bigger than the card leaves a strip for the desktop shell to fill (a frame
 *   material, the window's background, a shadow), and a rectangular window
 *   holding a rounded card leaves four corner lunes for it to fill. There is
 *   neither a strip nor a lune left, so the corners are simply not there.
 *
 *   (It once filled a square window on purpose: rounding the card then left the
 *   desktop at the corners *inside* the hairline Windows draws around every
 *   window, which read as a rounded widget wearing a square outline — the one
 *   shape worse than either.)
 * - No border and no outer glow on the card itself: the only edge is a 1px inset
 *   hairline, so nothing draws a second rectangle around the ring.
 * - The window's own border is taken away while the widget is up, not painted
 *   around it: Windows draws a hairline frame around every top-level window and
 *   colours it from the OS, which on a light setup came out as a white outline —
 *   and an outline is exactly what a rounded card cannot have, since it squares
 *   off the four corners the radius just opened. `UiService` has the shell drop
 *   that band and ask Windows 11 for rounded window corners of its own — see
 *   `paint_widget_frame` in `src-tauri/src/lib.rs`.
 * - A finished session turns the whole widget one colour (`alerting`) — surface,
 *   ring, bell and buttons — and settles back to the default over 450ms when the
 *   user answers: an alert worth stopping whatever you are doing has to be
 *   visible from across the desk, not only to someone already looking at a 136x76
 *   rectangle. The colour is not fixed: it walks `ALERT_COLOURS`, one entry per
 *   repeat, because an alert that wears the same colour again is an alert the
 *   eye can stop seeing. See `alertTheme`.
 * - The alert also *moves*, once per tone, and it is the **whole widget** that
 *   moves: the surface, the ring and all four buttons shake together on the beat
 *   of the sound the user is hearing, which is the one thing a colour cannot do —
 *   re-announce itself where they are already looking. Moving the whole window's
 *   worth of surface rather than the ring inside it is what makes the repeat
 *   visible from across the desk rather than only from in front of it. See
 *   `shakeB` and `alert-shake-a` / `alert-shake-b`.
 * - The ring is drawn at its own size with a wide, faint halo stroke instead of
 *   an SVG Gaussian-blur filter, which softened the ring, its colours and the
 *   square filter region it was painted into.
 * - The countdown is a whole 12px with tabular figures, so the digits sit on the
 *   pixel grid and do not shift sideways while they count.
 */
@Component({
  selector: 'app-mini-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:mousemove)': 'onDrag($event)',
    '(window:mouseup)': 'onDragEnd()',
  },
  templateUrl: './mini-widget.component.html',
  styleUrl: './mini-widget.component.css',
})
export class MiniWidgetComponent {
  readonly timer = inject(TimerService);
  private readonly ui = inject(UiService);
  private readonly notifications = inject(NotificationService);

  /**
   * True while a finished session is still unanswered.
   *
   * This is the widget's alert state: the ring pulses, the time gives way to the
   * silence button, and every control in the widget doubles as an answer — which
   * is the whole point, because the full window's toast is not on screen while
   * the window is this widget.
   */
  readonly ringing = this.notifications.ringing;

  /**
   * Which of the two identical shake animations the widget wears for the tone
   * that just played.
   *
   * The alert re-announces itself every time the tone repeats, and the widget
   * has to move again each time it does — a colour that is already on screen
   * cannot say "this, again", and neither can a widget that is standing still.
   * A CSS animation only restarts when its name changes, so the two names
   * alternate on every pulse the service publishes and the shake replays on the
   * exact beat of the sound.
   */
  readonly shakeB = computed(() => this.notifications.alertPulse() % 2 === 1);

  /**
   * The colour the alert wears right now: one entry of `ALERT_COLOURS` per
   * tone, handed to the stylesheet as custom properties.
   *
   * A repeat that only moved would be a repeat the user can miss by looking away;
   * a repeat that only changed colour would be a repeat they can miss by looking
   * at it a moment too late. Both come off the same pulse — the one the service
   * raises with the tone — so what is heard, what moves and what changes colour
   * are one event rather than three clocks that slowly drift apart.
   */
  readonly alertTheme = computed(() => alertTheme(this.notifications.alertPulse()));

  /**
   * The palette variables — or nothing at all when there is no alert to paint.
   *
   * Handing a surface the alert's colours only while it is alerting keeps the
   * colours a property of the state rather than of the element: an idle widget
   * carries no `--alert-accent` for a later rule to pick up by accident.
   */
  readonly alertVars = computed<Record<string, string> | null>(() =>
    this.ringing()
      ? {
          ...this.alertTheme().cssVars,
          // How the shake is played, from Settings. It rides with the colours
          // because it is the same kind of thing: a property of the alert the
          // stylesheet cannot work out on its own.
          '--alert-shake-swings': String(this.shake().swings),
          '--alert-shake-swing-ms': `${this.shake().swingMs}ms`,
        }
      : null,
  );

  /**
   * The shake divided into fast swings.
   *
   * The length is the user's (`Alert shake` in Settings); the *tempo* is not,
   * because a slow shake is not the thing the setting is about. So the length is
   * cut into whole swings of {@link SHAKE_SWING_MS} — rounded to a whole number
   * of them, then re-spread so the total is the chosen length to the millisecond
   * — and the stylesheet repeats one swing that many times. 0.7s is six fast
   * swings; 4s is thirty-three of the same.
   */
  readonly shake = computed(() => {
    const total = Math.max(1, this.notifications.alertShakeMs());
    const swings = Math.max(1, Math.round(total / SHAKE_SWING_MS));
    return { swings, swingMs: Number((total / swings).toFixed(2)) };
  });

  /** The native build owns the window; the browser build moves a floating panel. */
  readonly isTauri = this.ui.isTauriEnv;

  readonly radius = RING_RADIUS;
  readonly circumference = RING_CIRCUMFERENCE;
  /** ViewBox and rendered size agree, so the ring is never resampled. */
  readonly ringSize = RING_SIZE;
  readonly viewBox = `0 0 ${RING_SIZE} ${RING_SIZE}`;

  /** Browser-only position of the floating panel. */
  readonly pos = signal({ x: 20, y: 20 });
  private dragging = false;
  private dragOffset = { x: 0, y: 0 };

  /**
   * Ring fill: 0 offset means a complete circle, the full circumference means
   * none of it is drawn yet.
   *
   * Exactly the Dashboard clock's arc, from exactly the same value
   * (`TimerService.progress`): empty when a session starts, whole when the time
   * is up, filling clockwise at the same speed as the full window's clock. The
   * ring used to count the other way, which made the widget look like it was
   * running backwards next to the app.
   */
  readonly ringOffset = computed(() => RING_CIRCUMFERENCE * (1 - this.timer.progress()));

  readonly ringGradient = computed(() => RING_GRADIENT[this.timer.timerType()]);

  /**
   * What the ring is painted with: the session's own gradient, or the alert's
   * accent while a finished session is unanswered.
   *
   * The ring's colour is how the widget says *which* session is running, and it
   * goes back to saying that the moment the alert is answered — see `alertTheme`
   * for why the alert takes it over in the meantime, and why the colour it takes
   * it over with changes on every repeat. The stroke's own 0.4s transition
   * crossfades between the two.
   */
  readonly ringStroke = computed(() =>
    this.ringing() ? this.alertTheme().accent : this.ringGradient(),
  );

  readonly ariaLabel = computed(() => {
    const label = this.timer.timerType() === 'work' ? 'Focus timer' : 'Break timer';
    if (this.ringing()) {
      return `${label}, ${this.timer.displayTime()} remaining, alert ringing`;
    }
    const state = this.timer.isRunning() ? 'running' : 'paused';
    return `${label}, ${this.timer.displayTime()} remaining, ${state}`;
  });

  /**
   * Start or pause without having to expand back to the full window.
   *
   * Pressing it while a session has just finished is also how the next one
   * begins, so it answers the alert on the way: the user has clearly heard it.
   */
  toggleTimer(): void {
    this.notifications.dismiss();
    if (this.timer.isRunning()) this.timer.pause();
    else this.timer.start();
  }

  /** Jump to the next session type — another answer to a finished session. */
  skipTimer(): void {
    this.notifications.dismiss();
    this.timer.skip();
  }

  /** End the session cycle — the answer for "that is enough for now". */
  stopTimer(): void {
    this.notifications.dismiss();
    this.timer.stop();
  }

  /**
   * Stop the tone without touching the timer.
   *
   * The one thing the widget could not do before: a user who has heard the alert
   * and wants silence — not a started break, not a skipped session — had to
   * bring the whole window back just to close the card.
   */
  silence(): void {
    this.notifications.dismiss();
  }

  /**
   * Hand the window back to the full app.
   *
   * Deliberately *not* an answer to the alert: this is the user coming to the
   * app, and what they should find there is the card they came to read — with its
   * own way to dismiss it — rather than a ring that stopped for no visible
   * reason.
   */
  async restore(): Promise<void> {
    await this.ui.exitMiniMode();
  }

  /** Drags the native window, or slides the browser panel. */
  async beginDrag(event: MouseEvent): Promise<void> {
    if (event.button !== 0) return;
    // Buttons handle their own clicks; dragging starts from the widget body only.
    if ((event.target as HTMLElement | null)?.closest('button')) return;

    if (this.isTauri) {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().startDragging();
      } catch (e) {
        console.warn('Tauri startDragging failed', e);
      }
      return;
    }

    this.dragging = true;
    this.dragOffset = { x: event.clientX - this.pos().x, y: event.clientY - this.pos().y };
  }

  onDrag(event: MouseEvent): void {
    if (!this.dragging) return;
    this.pos.set({ x: event.clientX - this.dragOffset.x, y: event.clientY - this.dragOffset.y });
  }

  onDragEnd(): void {
    this.dragging = false;
  }
}
