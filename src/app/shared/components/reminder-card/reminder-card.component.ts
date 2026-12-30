import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReminderAnswer, ReminderService } from '../../../core/services/reminder.service';
import { UiService } from '../../../core/services/ui.service';
import { StandingReminder } from '../../../core/models/reminder.model';
import {
  askLabel,
  dueLabel,
  quoteForRing,
  reminderBody,
  rhythmLabel,
} from '../../../core/utils/reminder.util';

/**
 * The standing reminder as the user meets it: one card that will not go away.
 *
 * This is the feature's whole contract in one surface. There is no close cross,
 * no timeout and no click-away: the only ways past it are **Done**, **Snooze 10
 * min** and **Stop reminding**, exactly the three answers the OS notification
 * carries. That is deliberate — a reminder for a presentation that can be lost
 * by clicking the wrong pixel is a reminder the user cannot rely on, and the
 * point of writing it down was to stop relying on memory.
 *
 * It sits at the bottom centre rather than the top right because the water
 * nudge and the completion alert already live up there, and because a card that
 * asks to be dealt with should not cover the notification area it is paired
 * with. It never brings the window forward: the moments this exists for are
 * exactly the ones where the user is somewhere else, and interrupting a
 * presentation to remind someone about it would be the opposite of help.
 */
@Component({
  selector: 'app-reminder-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reminder-card.component.html',
  styleUrl: './reminder-card.component.css',
})
export class ReminderCardComponent {
  protected readonly reminders = inject(ReminderService);
  protected readonly ui = inject(UiService);

  protected askLabel(reminder: StandingReminder): string {
    return askLabel(reminder.fireCount);
  }

  protected body(reminder: StandingReminder): string {
    return reminderBody(reminder, this.reminders.now());
  }

  protected due(reminder: StandingReminder): string {
    return dueLabel(reminder.dueAt, this.reminders.now());
  }

  protected rhythm(reminder: StandingReminder): string {
    return rhythmLabel(reminder.rhythm);
  }

  protected quote(reminder: StandingReminder): string {
    // The notification was posted with the line the service drew, so the card
    // reads that one rather than computing a second answer from the ring count.
    // The list remains the fallback for a card painted before the first post.
    return this.reminders.activeQuote() ?? quoteForRing(reminder.fireCount);
  }

  protected answer(action: ReminderAnswer): void {
    void this.reminders.answer(action);
  }
}
