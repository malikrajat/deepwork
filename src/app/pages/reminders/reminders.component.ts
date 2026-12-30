import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ReminderService } from '../../core/services/reminder.service';
import { ReminderRhythm, StandingReminder } from '../../core/models/reminder.model';
import { clockTime, parseDueAt } from '../../core/utils/reminder.util';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { I18nService } from '../../core/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import '../../core/i18n/packs/reminders';

/** The three rhythms, as the form draws them. */
const RHYTHMS: readonly ReminderRhythm[] = ['gentle', 'steady', 'insistent'];

/**
 * Reminders that stand until they are answered.
 *
 * The page is deliberately two things in one place: a form for writing the
 * promise down, and a list that shows it being kept. The explanatory card is
 * not marketing copy inside the app — it is the part that makes the feature
 * trustworthy, because "it will keep reminding you" is a promise the user has
 * to understand before they leave the screen for a presentation.
 */
@Component({
  selector: 'app-reminders',
  imports: [PageHeaderComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.reminder-up]': 'isUp()' },
  templateUrl: './reminders.component.html',
  styleUrl: './reminders.component.css',
})
export class RemindersComponent {
  protected readonly reminders = inject(ReminderService);
  protected readonly i18n = inject(I18nService);

  protected readonly rhythms = computed(() =>
    RHYTHMS.map((id) => ({
      id,
      label: this.i18n.t(`pages.reminders.rhythms.${id}.label`),
      hint: this.i18n.t(`pages.reminders.rhythms.${id}.hint`),
    })),
  );
  protected readonly examples = computed(() => [
    {
      title: this.i18n.t('pages.reminders.examples.presentation.title'),
      note: this.i18n.t('pages.reminders.examples.presentation.note'),
      rhythm: 'insistent' as const,
    },
    {
      title: this.i18n.t('pages.reminders.examples.walk.title'),
      note: this.i18n.t('pages.reminders.examples.walk.note'),
      rhythm: 'gentle' as const,
    },
    {
      title: this.i18n.t('pages.reminders.examples.call.title'),
      note: '',
      rhythm: 'steady' as const,
    },
    {
      title: this.i18n.t('pages.reminders.examples.medicine.title'),
      note: this.i18n.t('pages.reminders.examples.medicine.note'),
      rhythm: 'insistent' as const,
    },
  ]);

  protected readonly title = signal('');
  protected readonly note = signal('');
  private readonly initialSlot = defaultSlot();
  protected readonly date = signal(this.initialSlot.date);
  protected readonly time = signal(this.initialSlot.time);
  protected readonly selectedRhythm = signal<ReminderRhythm>('steady');
  protected readonly error = signal('');

  protected readonly today = localDateKey();

  /** True while the fixed card is on screen, so the page can leave it room. */
  protected readonly isUp = computed(() => this.reminders.active() !== null);

  protected readonly reading = computed(() => {
    const list = this.reminders.reminders();
    const now = this.reminders.now();
    const open = list.filter(
      (reminder) => reminder.status === 'scheduled' || reminder.status === 'standing',
    );
    const standing = open.filter((reminder) => reminder.status === 'standing');
    const scheduled = open
      .filter((reminder) => reminder.status === 'scheduled')
      .sort((a, b) => (Date.parse(a.dueAt) || 0) - (Date.parse(b.dueAt) || 0));

    if (standing.length > 0) {
      const first = standing[0];
      if (!first) return this.i18n.t('pages.reminders.reading.empty');
      const since = first.lastRangAt ? clockTime(new Date(first.lastRangAt)) : clockTime(now);
      const base = this.i18n.t('pages.reminders.reading.standing', {
        title: first.title,
        since,
      });
      return standing.length > 1
        ? `${base} ${this.i18n.t('pages.reminders.reading.moreWaiting', { count: standing.length - 1 })}`
        : base;
    }
    const next = scheduled[0];
    if (next) {
      return this.i18n.t('pages.reminders.reading.next', {
        title: next.title,
        when: this.dueLabelText(next.dueAt).toLowerCase(),
      });
    }
    const done = list.filter((reminder) => reminder.status === 'done').length;
    if (done > 0) return this.i18n.t('pages.reminders.reading.kept', { count: done });
    return this.i18n.t('pages.reminders.reading.empty');
  });

  protected readonly doneCount = computed(
    () => this.reminders.reminders().filter((reminder) => reminder.status === 'done').length,
  );

  protected readonly nextLabel = computed(() => {
    const next = this.reminders.nextAt();
    if (!next) return '?';
    return this.countdownText(next.getTime() - this.reminders.now().getTime());
  });

  protected readonly rhythmHintText = computed(() =>
    this.i18n.t(`pages.reminders.rhythms.${this.selectedRhythm()}.hint`),
  );

  protected readonly previewPast = computed(() => {
    const due = parseDueAt(this.date(), this.time());
    return due !== null && due.getTime() <= this.reminders.now().getTime();
  });

  protected readonly preview = computed(() => {
    const due = parseDueAt(this.date(), this.time());
    if (!due) return this.i18n.t('pages.reminders.preview.invalid');
    const label = this.dueLabelText(due.toISOString()).toLowerCase();
    const gap = this.countdownText(due.getTime() - this.reminders.now().getTime());
    return this.previewPast()
      ? this.i18n.t('pages.reminders.preview.past', { when: label })
      : this.i18n.t('pages.reminders.preview.future', { when: label, gap });
  });

  protected onTitle(event: Event): void {
    this.title.set(inputValue(event));
  }

  protected onNote(event: Event): void {
    this.note.set(inputValue(event));
  }

  protected onDate(event: Event): void {
    this.date.set(inputValue(event));
  }

  protected onTime(event: Event): void {
    this.time.set(inputValue(event));
  }

  /**
   * Fill date and time from one of the form's common answers.
   *
   * A number is minutes from now; `tonight` is 20:00 (moved to tomorrow if that
   * has already passed), and `tomorrow` is 09:00. The preview under the fields
   * still says exactly when it will start asking, so a quick chip never becomes
   * a guess.
   */
  protected quickSchedule(when: number | 'tonight' | 'tomorrow'): void {
    const at = new Date();
    if (typeof when === 'number') {
      at.setMinutes(at.getMinutes() + when);
    } else if (when === 'tonight') {
      at.setHours(20, 0, 0, 0);
      if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    } else {
      at.setDate(at.getDate() + 1);
      at.setHours(9, 0, 0, 0);
    }
    this.date.set(localDateKey(at));
    this.time.set(clockTime(at));
    this.error.set('');
  }

  protected create(): void {
    const due = parseDueAt(this.date(), this.time());
    if (this.title().trim() === '') {
      this.error.set(this.i18n.t('pages.reminders.errors.nameRequired'));
      return;
    }
    if (!due) {
      this.error.set(this.i18n.t('pages.reminders.errors.dateRequired'));
      return;
    }

    this.error.set('');
    this.reminders.create({
      title: this.title(),
      note: this.note(),
      dueAt: due,
      rhythm: this.selectedRhythm(),
    });

    // The next one starts from a fresh slot rather than from the moment just
    // written, so adding two reminders in a row does not produce two at 15:05.
    this.title.set('');
    this.note.set('');
    const slot = defaultSlot();
    this.date.set(slot.date);
    this.time.set(slot.time);
    this.selectedRhythm.set('steady');
  }

  protected fillExample(): void {
    const list = this.examples();
    const example = list[Math.floor(Math.random() * list.length)];
    if (example) this.applyExample(example);
  }

  protected applyExample(example: { title: string; note: string; rhythm: ReminderRhythm }): void {
    this.title.set(example.title);
    this.note.set(example.note);
    this.selectedRhythm.set(example.rhythm);
    this.error.set('');
  }

  protected answer(action: 'done' | 'snooze' | 'stop'): void {
    void this.reminders.answer(action);
  }

  protected complete(reminder: StandingReminder): void {
    this.reminders.complete(reminder.id);
  }

  protected remove(reminder: StandingReminder): void {
    this.reminders.remove(reminder.id);
  }

  protected clearFinished(): void {
    this.reminders.clearFinished();
  }

  protected dueLabelOf(reminder: StandingReminder): string {
    return this.dueLabelText(reminder.dueAt);
  }

  protected countdownOf(reminder: StandingReminder): string {
    return this.countdownText(Date.parse(reminder.dueAt) - this.reminders.now().getTime());
  }

  protected rhythmOf(reminder: StandingReminder): string {
    return this.i18n.t(`pages.reminders.rhythms.${reminder.rhythm}.label`);
  }

  protected askLine(reminder: StandingReminder): string {
    const count = Math.max(1, reminder.fireCount);
    const base = this.i18n.t('pages.reminders.row.asked', { count });
    if (!reminder.lastRangAt) return base;
    return `${base} ${this.i18n.t('pages.reminders.row.since', { time: clockTime(new Date(reminder.lastRangAt)) })}`;
  }

  protected askCount(reminder: StandingReminder): string {
    return this.i18n.t('pages.reminders.row.askCount', { count: Math.max(1, reminder.fireCount) });
  }

  protected finishedLabel(reminder: StandingReminder): string {
    const at = reminder.finishedAt ? new Date(reminder.finishedAt) : null;
    if (!at || !Number.isFinite(at.getTime())) return this.i18n.t('pages.reminders.row.justNow');
    return this.i18n.t('pages.reminders.row.finishedDue', {
      time: clockTime(at),
      when: this.dueLabelText(reminder.dueAt).toLowerCase(),
    });
  }

  private dueLabelText(iso: string): string {
    const at = new Date(iso);
    if (!Number.isFinite(at.getTime())) return '';
    const now = this.reminders.now();
    const dayNumber = (date: Date) =>
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const day = Math.round((dayNumber(at) - dayNumber(now)) / 86_400_000);
    const time = clockTime(at);
    if (day === 0) return this.i18n.t('pages.reminders.due.today', { time });
    if (day === 1) return this.i18n.t('pages.reminders.due.tomorrow', { time });
    if (day === -1) return this.i18n.t('pages.reminders.due.yesterday', { time });
    const date = new Intl.DateTimeFormat(this.i18n.locale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(at);
    return `${date} ? ${time}`;
  }

  private countdownText(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 60_000) return this.i18n.t('pages.reminders.countdown.now');
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 60) return this.i18n.t('pages.reminders.countdown.minutes', { count: minutes });
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours < 24) {
      return rest === 0
        ? this.i18n.t('pages.reminders.countdown.hours', { hours })
        : this.i18n.t('pages.reminders.countdown.hoursMinutes', { hours, minutes: rest });
    }
    const days = Math.floor(hours / 24);
    const hoursLeft = hours % 24;
    return hoursLeft === 0
      ? this.i18n.t('pages.reminders.countdown.days', { days })
      : this.i18n.t('pages.reminders.countdown.daysHours', { days, hours: hoursLeft });
  }
}

/** The value of a text-like input, without leaking the DOM type into the template. */
function inputValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value;
}

/** Today as a `date` input wants it: `YYYY-MM-DD`, in local time. */
function localDateKey(at: Date = new Date()): string {
  const year = at.getFullYear();
  const month = `${at.getMonth() + 1}`.padStart(2, '0');
  const day = `${at.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * A sensible first moment: the next five-minute slot, at least ten minutes out.
 *
 * "In ten minutes" is long enough to finish writing the note and short enough
 * that the reminder is still about what the user is doing. When that would fall
 * after midnight the date moves with it rather than offering a time that has
 * already passed today.
 */
function defaultSlot(now: Date = new Date()): { date: string; time: string } {
  const slot = new Date(now.getTime() + 10 * 60_000);
  slot.setSeconds(0, 0);
  slot.setMinutes(Math.ceil(slot.getMinutes() / 5) * 5);
  return { date: localDateKey(slot), time: clockTime(slot) };
}
