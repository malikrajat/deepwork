import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MovementReminderService } from '../../../core/services/movement-reminder.service';
import { SettingsService } from '../../../core/services/settings.service';
import { WaterReminderService } from '../../../core/services/water-reminder.service';
import { movementWhyFor } from '../../../core/utils/movement.util';

/**
 * The two health reminders, one click from the dashboard.
 *
 * The water card answers "how much have I drunk"; this card answers "are the
 * reminders that make me drink and move actually on?" — the question a user asks
 * when one of them interrupts them, and the one that used to require a walk to
 * Settings. Both switches write through `SettingsService` and re-tick the owning
 * scheduler, so the card cannot drift from the Settings page: it is the same two
 * booleans, seen from a shorter path.
 *
 * The line above the switches is not decoration. It is the reason the feature
 * exists, chosen by the local day so the card does not repeat itself, and it is
 * deliberately not drawn from the notification quote deck — showing a quote here
 * would consume the line the next reminder was meant to carry.
 */
@Component({
  selector: 'app-desk-health-card',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './desk-health-card.component.html',
  styleUrl: './desk-health-card.component.css',
})
export class DeskHealthCardComponent {
  protected readonly water = inject(WaterReminderService);
  protected readonly movement = inject(MovementReminderService);
  private readonly settingsService = inject(SettingsService);

  /** One line of why, fixed for the day rather than re-drawn on every render. */
  readonly why = movementWhyFor(new Date());

  async toggleWater(): Promise<void> {
    await this.settingsService.updateField('waterReminders', !this.water.enabled());
    await this.water.tick();
  }

  async toggleMovement(): Promise<void> {
    await this.settingsService.updateField('movementReminders', !this.movement.enabled());
    await this.movement.tick();
  }
}
