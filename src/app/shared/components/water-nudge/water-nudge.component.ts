import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { UiService } from '../../../core/services/ui.service';
import { WaterReminderService } from '../../../core/services/water-reminder.service';

/**
 * The water reminder as the user meets it: one card, one quote, two answers.
 *
 * This is not the Pomodoro toast. That one announces something and leaves; this
 * one *asks* — so it never fades out on a timer, and the only ways past it are
 * the two buttons. **Yes, I drank …** logs a glass at the size the settings
 * chose; **Not now** closes the card without logging anything. Until one of them
 * is pressed it stays on screen, which is also what holds the cadence: the
 * reminder will not raise a second question on top of an unanswered one.
 *
 * The sound is not the card's business: the reminder rings the alert tone the
 * user chose as it raises this card, so the two always arrive together.
 *
 * The card never moves the window. If the app is minimised or behind another
 * window it stays that way; the desktop notification carries the question, and
 * the card is simply there if the user returns to DeepWork.
 */
@Component({
  selector: 'app-water-nudge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './water-nudge.component.html',
  styleUrl: './water-nudge.component.css',
})
export class WaterNudgeComponent {
  protected readonly reminder = inject(WaterReminderService);
  protected readonly ui = inject(UiService);

  /** The only way out of the card: **Yes** logs the glass, **Not now** does not. */
  answer(answer: 'yes' | 'no'): void {
    void this.reminder.answerNudge(answer);
  }
}
