import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { form, FormField, submit, required, validate } from '@angular/forms/signals';
import { DbService } from '../../core/services/db.service';
import { FormFieldWrapperComponent } from '../../shared/components/form-field/form-field-wrapper.component';
import { TooltipDirective } from '../../shared/directives/tooltip.directive';
import { HabitFormModel, createHabitFormDefaults } from '../../shared/models/form.models';
import { noXss, trimmedRequired } from '../../shared/validators/form-validators';
import { buildHabitStats, dayOfIso, localDay } from '../../core/utils/insights.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/habits';

interface Habit {
  id: string;
  name: string;
  icon: string;
  targetFrequency: string;
  createdAt: string;
}

interface HabitEntry {
  id: string;
  habitId: string;
  completedAt: string;
}

const WINDOW_DAYS = 30;

/**
 * Habits with the numbers that actually move behaviour: a 30-day consistency
 * rate, the current streak, the personal best, and the check-in strip that
 * shows exactly which days were missed.
 */
@Component({
  selector: 'app-habits',
  imports: [
    FormField,
    FormFieldWrapperComponent,
    TooltipDirective,
    PageHeaderComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './habits.component.html',
  styleUrl: './habits.component.css',
})
export class HabitsComponent implements OnInit {
  private readonly db = inject(DbService);
  protected readonly i18n = inject(I18nService);

  readonly habits = signal<Habit[]>([]);
  readonly entries = signal<HabitEntry[]>([]);
  protected readonly windowDays = WINDOW_DAYS;

  readonly habitFormModel = signal<HabitFormModel>(createHabitFormDefaults());
  /**
   * The name is what the habit is: an empty one would land in the list as a
   * blank card with nothing to check in on. The Add button is bound to the
   * form's validity, so this is also what keeps it disabled until the name is
   * worth saving.
   */
  readonly habitForm = form(this.habitFormModel, (s) => {
    required(s.name, { message: this.i18n.t('pages.habits.form.nameRequired') });
    validate(s.name, trimmedRequired);
    validate(s.name, noXss);
  });

  /** Shared engine, so these numbers match the Analytics page exactly. */
  private readonly stats = computed(() =>
    buildHabitStats(this.habits(), this.entries(), new Date(), WINDOW_DAYS),
  );

  readonly cards = computed(() => {
    const byId = new Map(this.stats().map((stat) => [stat.id, stat]));
    const todayKey = localDay(new Date());
    const doneToday = new Set(
      this.entries()
        .filter((entry) => dayOfIso(entry.completedAt) === todayKey)
        .map((entry) => entry.habitId),
    );
    return this.habits().map((habit) => ({
      ...habit,
      doneToday: doneToday.has(habit.id),
      stat: byId.get(habit.id) ?? {
        id: habit.id,
        name: habit.name,
        icon: habit.icon,
        completionPercent: 0,
        currentStreak: 0,
        bestStreak: 0,
        totalCompletions: 0,
        days: new Array(WINDOW_DAYS).fill(false) as boolean[],
      },
    }));
  });

  /** All, still to do, or the habits that need attention first. */
  readonly filter = signal<'all' | 'open' | 'risk'>('all');

  readonly visibleCards = computed(() => {
    const cards = this.cards();
    if (this.filter() === 'open') return cards.filter((card) => !card.doneToday);
    if (this.filter() === 'risk') return cards.filter((card) => card.stat.completionPercent < 40);
    return cards;
  });

  readonly doneTodayCount = computed(() => this.cards().filter((card) => card.doneToday).length);
  readonly atRiskCount = computed(
    () => this.cards().filter((card) => card.stat.completionPercent < 40).length,
  );

  readonly summary = computed(() => {
    const stats = this.stats();
    if (!stats.length) {
      return { tracked: 0, average: 0, bestStreak: 0, checkIns: 0, reading: '' };
    }
    const average = Math.round(
      stats.reduce((sum, stat) => sum + stat.completionPercent, 0) / stats.length,
    );
    const checkIns = stats.reduce((sum, stat) => sum + stat.days.filter(Boolean).length, 0);
    const bestStreak = Math.max(...stats.map((stat) => stat.currentStreak));
    const strongest = stats[0];
    const weakest = stats[stats.length - 1];

    const parts = [
      this.i18n.t('pages.habits.reading.base', {
        count: stats.length,
        average,
        days: WINDOW_DAYS,
        checkIns,
      }),
    ];
    if (strongest.completionPercent > 0) {
      parts.push(
        this.i18n.t('pages.habits.reading.anchor', {
          name: strongest.name,
          percent: strongest.completionPercent,
        }),
      );
    }
    if (weakest !== strongest && weakest.completionPercent < 50) {
      parts.push(
        this.i18n.t('pages.habits.reading.weakest', {
          name: weakest.name,
          percent: weakest.completionPercent,
        }),
      );
    }
    if (bestStreak >= 3) {
      parts.push(this.i18n.t('pages.habits.reading.streak', { count: bestStreak }));
    }
    return { tracked: stats.length, average, bestStreak, checkIns, reading: parts.join(' ') };
  });

  /** Used by the template to count completed days in the strip tooltip. */
  protected readonly truthy = (value: boolean): boolean => value;

  async ngOnInit(): Promise<void> {
    await this.db.init();
    await this.loadData();
  }

  private async loadData(): Promise<void> {
    const [habits, entries] = await Promise.all([
      this.db.getHabits(),
      this.db.getAllHabitEntries(),
    ]);
    this.habits.set(habits);
    this.entries.set(entries);
  }

  addHabit(): void {
    submit(this.habitForm, async () => {
      const { name, icon } = this.habitFormModel();
      const habit: Habit = {
        id: crypto.randomUUID(),
        name: name.trim(),
        icon: icon || '✓',
        targetFrequency: 'daily',
        createdAt: new Date().toISOString(),
      };
      await this.db.createHabit(habit);
      this.habitFormModel.set(createHabitFormDefaults());
      await this.loadData();
    });
  }

  async deleteHabit(id: string): Promise<void> {
    await this.db.deleteHabit(id);
    await this.loadData();
  }

  /** Check-in is keyed on the local day, matching the 30-day strip. */
  async toggleToday(habit: { id: string; doneToday: boolean }): Promise<void> {
    const todayKey = localDay(new Date());
    const existing = this.entries().find(
      (entry) => entry.habitId === habit.id && dayOfIso(entry.completedAt) === todayKey,
    );

    if (existing) {
      await this.db.removeHabitEntry(existing.id);
    } else {
      await this.db.addHabitEntry({
        id: crypto.randomUUID(),
        habitId: habit.id,
        completedAt: new Date().toISOString(),
      });
    }
    await this.loadData();
  }

  /**
   * Mark every habit that is still open as done for today.
   *
   * Deliberately additive: a habit already checked in is left alone, and a
   * second tap on a card can still undo its own check-in. This is the "I did my
   * routine, record it" path, not a toggle of all.
   */
  async checkInAll(): Promise<void> {
    const missing = this.cards().filter((habit) => !habit.doneToday);
    if (!missing.length) return;
    const completedAt = new Date().toISOString();
    for (const habit of missing) {
      await this.db.addHabitEntry({
        id: crypto.randomUUID(),
        habitId: habit.id,
        completedAt,
      });
    }
    await this.loadData();
  }
}
