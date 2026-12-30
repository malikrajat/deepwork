import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WaterReminderService } from '../../../core/services/water-reminder.service';
import { WaterService } from '../../../core/services/water.service';
import { formatClockTime, formatMillilitres } from '../../../core/utils/water.util';

/**
 * Today's water, on the dashboard.
 *
 * The card is a view and nothing else: the tally comes from {@link WaterService}
 * and the reminder's state from {@link WaterReminderService}, both of which are
 * shared with the notification itself, so the number on screen and the number in
 * the reminder can never drift apart. It owns no timer and no subscription —
 * the only thing it does on its own is read today's drinks once when it appears.
 */
@Component({
  selector: 'app-water-card',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './water-card.component.html',
  styleUrl: './water-card.component.css',
})
export class WaterCardComponent implements OnInit {
  protected readonly water = inject(WaterService);
  protected readonly reminder = inject(WaterReminderService);

  /** Today's total, ready to read. */
  readonly totalLabel = computed(() => formatMillilitres(this.water.totalMl()));

  /** The target, ready to read. */
  readonly goalLabel = computed(() => formatMillilitres(this.water.goalMl()));

  /** One glass, as the button shows it. */
  readonly glassLabel = computed(() => formatMillilitres(this.water.glassMl()));

  /** "1 drink" reads as poorly as "1 drinks". */
  readonly drinkWord = computed(() => (this.water.drinkCount() === 1 ? 'drink' : 'drinks'));

  /** When the last drink was, or a nudge to start. */
  readonly lastDrinkLabel = computed(() => {
    const at = this.water.lastAt();
    return at ? formatClockTime(new Date(at)) : '—';
  });

  ngOnInit(): void {
    // Reading today's drinks is the one thing this card does for itself; the
    // reminder loop keeps the tally fresh from here.
    void this.water.load();
  }

  /** One more glass, at the size the user chose. */
  addGlass(): void {
    void this.water.log();
  }
}
