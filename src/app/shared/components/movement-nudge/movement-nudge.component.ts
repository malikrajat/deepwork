import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MOVEMENT_SNOOZE_MINUTES } from '../../../core/constants/movement.constants';
import { MovementReminderService } from '../../../core/services/movement-reminder.service';
import { UiService } from '../../../core/services/ui.service';

/**
 * The stand-and-walk reminder as the user meets it: one card, one quote, two
 * answers.
 *
 * This is a question, not an announcement — it never fades out on a timer, and
 * the only ways past it are **I'm up** and **Snooze 10 min**. Until one of them
 * is pressed the card stays, which is also what holds the cadence: the
 * reminder will not raise a second question on top of an unanswered one. The bell
 * that keeps ringing until an answer is the service's job, not the card's.
 *
 * The card never moves the window. A minimised or backgrounded app stays that
 * way; the desktop notification carries the question and the card waits inside
 * the app for when the user returns.
 */
@Component({
  selector: 'app-movement-nudge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './movement-nudge.component.html',
  styleUrl: './movement-nudge.component.css',
})
export class MovementNudgeComponent {
  protected readonly reminder = inject(MovementReminderService);
  protected readonly ui = inject(UiService);
  protected readonly snoozeMinutes = MOVEMENT_SNOOZE_MINUTES;

  /** The only ways out: walked, or a ten-minute deferral. */
  answer(action: 'done' | 'snooze'): void {
    void this.reminder.answerNudge(action);
  }
}
