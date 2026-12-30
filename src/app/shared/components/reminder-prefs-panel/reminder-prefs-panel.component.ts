import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { SettingsService } from '../../../core/services/settings.service';

/**
 * The two body reminders, offered once during the first-run setup.
 *
 * The same two booleans the Dashboard's desk-health card and Settings already
 * own, seen from the one moment a new install can explain them before they
 * interrupt anything. Both write through `SettingsService`, and the schedulers
 * read those settings on every pass, so "off" here means off on the Dashboard, in
 * Settings, on the desktop and in the notification centre — not a second
 * preference that could drift from the real one.
 *
 * The schedulers are deliberately not injected here: the stand-and-walk service
 * is lazy-loaded, and a dialog in the first paint must not pull it back into the
 * initial bundle just to flip a switch.
 */
@Component({
  selector: 'app-reminder-prefs-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reminder-prefs-panel.component.html',
  styleUrl: './reminder-prefs-panel.component.css',
})
export class ReminderPrefsPanelComponent {
  private readonly settings = inject(SettingsService);

  /** True while a switch is being written. */
  protected readonly busy = signal(false);

  readonly waterOn = computed(() => this.settings.settings().waterReminders);
  readonly movementOn = computed(() => this.settings.settings().movementReminders);

  async toggleWater(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.settings.updateField('waterReminders', !this.waterOn());
    } finally {
      this.busy.set(false);
    }
  }

  async toggleMovement(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.settings.updateField('movementReminders', !this.movementOn());
    } finally {
      this.busy.set(false);
    }
  }
}
