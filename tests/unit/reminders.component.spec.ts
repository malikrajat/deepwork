import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { RemindersComponent } from '../../src/app/pages/reminders/reminders.component';
import { ReminderService } from '../../src/app/core/services/reminder.service';
import type { StandingReminder } from '../../src/app/core/models/reminder.model';

type RemindersAccess = RemindersComponent & {
  title: ReturnType<typeof signal<string>>;
  note: ReturnType<typeof signal<string>>;
  date: ReturnType<typeof signal<string>>;
  time: ReturnType<typeof signal<string>>;
  selectedRhythm: ReturnType<typeof signal<'gentle' | 'steady' | 'insistent'>>;
  error: ReturnType<typeof signal<string>>;
  isUp: () => boolean;
  doneCount: () => number;
  nextLabel: () => string;
  rhythmHintText: () => string;
  previewPast: () => boolean;
  preview: () => string;
  onTitle(event: Event): void;
  onNote(event: Event): void;
  onDate(event: Event): void;
  onTime(event: Event): void;
  quickSchedule(when: number | 'tonight' | 'tomorrow'): void;
  create(): void;
  fillExample(): void;
  applyExample(example: {
    title: string;
    note: string;
    rhythm: 'gentle' | 'steady' | 'insistent';
  }): void;
  answer(action: 'done' | 'snooze' | 'stop'): void;
  complete(reminder: StandingReminder): void;
  remove(reminder: StandingReminder): void;
  clearFinished(): void;
  dueLabelOf(reminder: StandingReminder): string;
  countdownOf(reminder: StandingReminder): string;
  rhythmOf(reminder: StandingReminder): string;
  askLine(reminder: StandingReminder): string;
  askCount(reminder: StandingReminder): string;
  finishedLabel(reminder: StandingReminder): string;
};

function reminder(overrides: Partial<StandingReminder> = {}): StandingReminder {
  return {
    id: 'reminder-1',
    title: 'Presentation',
    note: 'Room 4',
    dueAt: new Date(2026, 9, 19, 10, 0, 0).toISOString(),
    rhythm: 'steady',
    status: 'scheduled',
    createdAt: new Date(2026, 9, 19, 8, 0, 0).toISOString(),
    fireCount: 0,
    lastRangAt: null,
    snoozes: 0,
    finishedAt: null,
    ...overrides,
  };
}

describe('RemindersComponent behavior', () => {
  const now = signal(new Date(2026, 9, 19, 9, 0, 0));
  const reminders = signal<StandingReminder[]>([]);
  const active = signal<StandingReminder | null>(null);
  const nextAt = signal<Date | null>(new Date(2026, 9, 19, 10, 0, 0));
  const service = {
    reminders,
    active,
    nextAt,
    now,
    create: vi.fn(),
    answer: vi.fn().mockResolvedValue(undefined),
    complete: vi.fn(),
    remove: vi.fn(),
    clearFinished: vi.fn(),
  };

  function mount(): RemindersAccess {
    TestBed.configureTestingModule({
      providers: [{ provide: ReminderService, useValue: service }],
    });
    return TestBed.runInInjectionContext(
      () => new RemindersComponent(),
    ) as unknown as RemindersAccess;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 19, 9, 0, 0));
    now.set(new Date(2026, 9, 19, 9, 0, 0));
    reminders.set([]);
    active.set(null);
    nextAt.set(new Date(2026, 9, 19, 10, 0, 0));
    service.create.mockReset();
    service.answer.mockReset().mockResolvedValue(undefined);
    service.complete.mockReset();
    service.remove.mockReset();
    service.clearFinished.mockReset();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('derives the header counts, countdown and reading from the reminder store', () => {
    reminders.set([
      reminder({ status: 'standing', fireCount: 2 }),
      reminder({ id: 'reminder-2', status: 'done', finishedAt: now().toISOString() }),
    ]);
    active.set(reminders()[0]);
    const component = mount();

    expect(component.isUp()).toBe(true);
    expect(component.doneCount()).toBe(1);
    expect(component.nextLabel()).not.toBe('—');
    expect(component.rhythmHintText().length).toBeGreaterThan(0);
    expect(active()).toBe(reminders()[0]);
  });

  it('previews a future due time, flags a past one, and explains an invalid time', () => {
    const component = mount();

    component.date.set('2026-10-19');
    component.time.set('10:00');
    expect(component.previewPast()).toBe(false);
    expect(component.preview()).toContain('Starts asking');

    component.time.set('08:00');
    expect(component.previewPast()).toBe(true);
    expect(component.preview()).toContain('already passed');

    component.date.set('not-a-date');
    expect(component.preview()).toContain('Pick a date and a time');
  });

  it('requires a title and a real date before creating a reminder', () => {
    const component = mount();

    component.create();
    expect(component.error()).toContain('Give the reminder a name');
    expect(service.create).not.toHaveBeenCalled();

    component.title.set('Presentation');
    component.date.set('bad');
    component.create();
    expect(component.error()).toContain('real date and time');
    expect(service.create).not.toHaveBeenCalled();
  });

  it('creates a reminder with the chosen fields and resets the form to a fresh slot', () => {
    const component = mount();
    component.title.set('Presentation');
    component.note.set('Room 4');
    component.date.set('2026-10-19');
    component.time.set('10:00');
    component.selectedRhythm.set('insistent');

    component.create();

    expect(service.create).toHaveBeenCalledTimes(1);
    const draft = service.create.mock.calls[0][0] as {
      title: string;
      note: string;
      dueAt: Date;
      rhythm: string;
    };
    expect(draft.title).toBe('Presentation');
    expect(draft.note).toBe('Room 4');
    expect(draft.rhythm).toBe('insistent');
    expect(draft.dueAt.getHours()).toBe(10);
    expect(component.title()).toBe('');
    expect(component.note()).toBe('');
    expect(component.selectedRhythm()).toBe('steady');
    expect(component.date()).toBe('2026-10-19');
    expect(component.time()).toBe('09:10');
    expect(component.error()).toBe('');
  });

  it('updates inputs and fills quick schedules from the current time', () => {
    const component = mount();
    const event = (value: string) => ({ target: { value } }) as unknown as Event;

    component.onTitle(event('Stand-up'));
    component.onNote(event('Link in calendar'));
    component.onDate(event('2026-10-20'));
    component.onTime(event('11:30'));
    expect(component.title()).toBe('Stand-up');
    expect(component.note()).toBe('Link in calendar');
    expect(component.date()).toBe('2026-10-20');
    expect(component.time()).toBe('11:30');

    component.error.set('old error');
    component.quickSchedule(15);
    expect(component.error()).toBe('');
    expect(component.time()).toBe('09:15');

    component.quickSchedule('tonight');
    expect(component.time()).toBe('20:00');

    component.quickSchedule('tomorrow');
    expect(component.date()).toBe('2026-10-20');
    expect(component.time()).toBe('09:00');
  });

  it('fills an example, deterministically for a given random draw', () => {
    const component = mount();
    vi.spyOn(Math, 'random').mockReturnValue(0);

    component.fillExample();

    expect(component.title()).toBe('Presentation');
    expect(component.note()).toContain('Room 4');
    expect(component.selectedRhythm()).toBe('insistent');

    component.applyExample({ title: 'Call home', note: '', rhythm: 'steady' });
    expect(component.title()).toBe('Call home');
    expect(component.selectedRhythm()).toBe('steady');
  });

  it('answers, completes, removes and clears reminders through the service', () => {
    const component = mount();
    const item = reminder();

    component.answer('done');
    expect(service.answer).toHaveBeenCalledWith('done');

    component.complete(item);
    expect(service.complete).toHaveBeenCalledWith(item.id);

    component.remove(item);
    expect(service.remove).toHaveBeenCalledWith(item.id);

    component.clearFinished();
    expect(service.clearFinished).toHaveBeenCalledTimes(1);
  });

  it('formats due, countdown, rhythm and asking metadata for each row', () => {
    const component = mount();
    const item = reminder({
      status: 'standing',
      fireCount: 2,
      lastRangAt: new Date(2026, 9, 19, 9, 3, 0).toISOString(),
    });

    expect(component.dueLabelOf(item).length).toBeGreaterThan(0);
    expect(component.countdownOf(item).length).toBeGreaterThan(0);
    expect(component.rhythmOf(item).length).toBeGreaterThan(0);
    expect(component.askLine(item)).toContain('asked 2 times');
    expect(component.askLine(item)).toContain('since');
    expect(component.askCount(item)).toBe('2 asks');
    expect(component.askLine(reminder({ fireCount: 0 }))).toContain('asked 1 time');
    expect(component.askCount(reminder({ fireCount: 0 }))).toBe('1 ask');
    expect(component.finishedLabel(reminder({ finishedAt: null }))).toBe('just now');
    expect(component.finishedLabel(reminder({ finishedAt: 'not-a-date' }))).toBe('just now');
    expect(
      component.finishedLabel(reminder({ finishedAt: new Date(2026, 9, 19, 10, 5).toISOString() })),
    ).toContain('due');
  });
});
