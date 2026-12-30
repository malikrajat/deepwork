import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { NotificationService } from '../../../core/services/notification.service';
import type { ToastAction } from '../../../core/services/notification.service';
import { alertTheme } from '../../../core/constants/alert.constants';

/**
 * The full window's half of the completion alert.
 *
 * The card is not only a message about the alert: while the alert is unanswered
 * the card *is* the alert, on this side of the window — it wears the same
 * `ALERT_COLOURS` entry the mini widget is wearing and shakes on the same beat,
 * so a user who is looking at the app and a user who is looking at the widget see
 * the same thing happening at the same moment.
 *
 * The repeat itself comes from the service, which takes the card down and raises
 * it again on every tone (`NotificationService.showToast`). Because the card is a
 * new element each time, one entry animation is all it takes for the repeat to be
 * visible: it animates in — and, while the alert is ringing, shakes off that
 * entry — every time the tone plays, without the two classes-by-name the widget
 * needs to restart an animation on an element that stays where it is.
 */
@Component({
  selector: 'app-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './toast.component.html',
  styleUrl: './toast.component.css',
})
export class ToastComponent {
  readonly notifications = inject(NotificationService);

  /** The same palette entry the widget is on: both read one pulse. */
  readonly alertTheme = computed(() => alertTheme(this.notifications.alertPulse()));

  /**
   * The palette variables while the alert is unanswered, and nothing otherwise.
   *
   * The card is also the surface for one-off messages — task added, task
   * completed — and those are not alerts: leaving the variables off means the
   * ordinary card carries no alert colour for a later rule to paint from.
   */
  readonly alertVars = computed(() =>
    this.notifications.ringing() ? this.alertTheme().cssVars : null,
  );

  dismiss(): void {
    this.notifications.dismiss();
  }

  /**
   * Runs what a button promised.
   *
   * The action decides what happens to the card: "turn it on" answers the
   * question and closes it, while "remind me later" may simply close it. A
   * failure is logged rather than thrown at the template, which has no way to
   * show it and would leave the card stuck on screen.
   */
  async runAction(action: ToastAction): Promise<void> {
    try {
      await action.run();
    } catch (error) {
      console.warn('toast action failed', error);
    }
  }
}
