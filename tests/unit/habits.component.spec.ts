import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { HabitsComponent } from '../../src/app/pages/habits/habits.component';
import { DbService } from '../../src/app/core/services/db.service';

describe('HabitsComponent (file presence)', () => {
  it('source file should exist and export class', () => {
    const p = resolve(__dirname, '../../src/app/pages/habits/habits.component.ts');
    const src = readFileSync(p, 'utf8');
    expect(src.includes('export class HabitsComponent')).toBe(true);
  });
});

type HabitRecord = {
  id: string;
  name: string;
  icon: string;
  targetFrequency: string;
  createdAt: string;
};

type HabitEntryRecord = { id: string; habitId: string; completedAt: string };

describe('HabitsComponent behavior', () => {
  let habits: HabitRecord[];
  let entries: HabitEntryRecord[];
  let db: {
    init: ReturnType<typeof vi.fn>;
    getHabits: ReturnType<typeof vi.fn>;
    getAllHabitEntries: ReturnType<typeof vi.fn>;
    createHabit: ReturnType<typeof vi.fn>;
    deleteHabit: ReturnType<typeof vi.fn>;
    addHabitEntry: ReturnType<typeof vi.fn>;
    removeHabitEntry: ReturnType<typeof vi.fn>;
  };

  function mount(): HabitsComponent {
    TestBed.configureTestingModule({
      providers: [{ provide: DbService, useValue: db }],
    });
    return TestBed.runInInjectionContext(() => new HabitsComponent());
  }

  beforeEach(() => {
    habits = [
      {
        id: 'habit-1',
        name: 'Meditate',
        icon: '🧘',
        targetFrequency: 'daily',
        createdAt: '2026-01-01T08:00:00.000Z',
      },
      {
        id: 'habit-2',
        name: 'Read',
        icon: '📚',
        targetFrequency: 'daily',
        createdAt: '2026-01-02T08:00:00.000Z',
      },
    ];
    entries = [];
    db = {
      init: vi.fn().mockResolvedValue(undefined),
      getHabits: vi.fn(async () => habits.map((habit) => ({ ...habit }))),
      getAllHabitEntries: vi.fn(async () => entries.map((entry) => ({ ...entry }))),
      createHabit: vi.fn(async (habit: HabitRecord) => {
        habits.push({ ...habit });
      }),
      deleteHabit: vi.fn(async (id: string) => {
        habits = habits.filter((habit) => habit.id !== id);
        entries = entries.filter((entry) => entry.habitId !== id);
      }),
      addHabitEntry: vi.fn(async (entry: HabitEntryRecord) => {
        entries.push({ ...entry });
      }),
      removeHabitEntry: vi.fn(async (id: string) => {
        entries = entries.filter((entry) => entry.id !== id);
      }),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('loads habits and check-ins into cards, counts and the summary reading', async () => {
    entries = [
      {
        id: 'entry-1',
        habitId: 'habit-1',
        completedAt: new Date().toISOString(),
      },
    ];
    const component = mount();

    await component.ngOnInit();

    expect(db.getHabits).toHaveBeenCalledTimes(1);
    expect(component.cards()).toHaveLength(2);
    expect(component.cards()[0].doneToday).toBe(true);
    expect(component.cards()[1].doneToday).toBe(false);
    expect(component.doneTodayCount()).toBe(1);
    expect(component.summary().tracked).toBe(2);
    expect(component.summary().average).toBeGreaterThan(0);
    expect(component.summary().reading).toContain('Meditate');
  });

  it('filters cards by open, at-risk and all views', async () => {
    entries = Array.from({ length: 20 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - index);
      return {
        id: `entry-${index}`,
        habitId: 'habit-1',
        completedAt: date.toISOString(),
      };
    });
    const component = mount();
    await component.ngOnInit();

    component.filter.set('open');
    expect(component.visibleCards().map((card) => card.id)).toEqual(['habit-2']);

    component.filter.set('risk');
    expect(component.visibleCards().map((card) => card.id)).toEqual(['habit-2']);
    expect(component.atRiskCount()).toBe(1);

    component.filter.set('all');
    expect(component.visibleCards()).toHaveLength(2);
  });

  it('validates a new habit before saving and resets the form afterwards', async () => {
    const component = mount();
    await component.ngOnInit();

    component.habitFormModel.set({ name: '   ', icon: '🧘' });
    component.addHabit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(db.createHabit).not.toHaveBeenCalled();

    component.habitFormModel.set({ name: '  Walk  ', icon: '' });
    component.addHabit();
    await vi.waitFor(() => expect(db.createHabit).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(component.habits()).toHaveLength(3));

    const saved = db.createHabit.mock.calls[0][0] as HabitRecord;
    expect(saved.name).toBe('Walk');
    expect(saved.icon).toBe('✓');
    expect(saved.targetFrequency).toBe('daily');
    expect(component.habitFormModel()).toEqual({ name: '', icon: '✓' });
  });

  it('toggles a check-in for today and removes the existing one instead of duplicating it', async () => {
    const component = mount();
    await component.ngOnInit();

    await component.toggleToday({ id: 'habit-1', doneToday: false });
    expect(db.addHabitEntry).toHaveBeenCalledTimes(1);
    expect(component.cards()[0].doneToday).toBe(true);

    const added = db.addHabitEntry.mock.calls[0][0] as HabitEntryRecord;
    await component.toggleToday({ id: 'habit-1', doneToday: true });
    expect(db.removeHabitEntry).toHaveBeenCalledWith(added.id);
    expect(component.cards()[0].doneToday).toBe(false);
  });

  it('checks in every open habit and skips habits already done today', async () => {
    entries = [
      {
        id: 'entry-1',
        habitId: 'habit-1',
        completedAt: new Date().toISOString(),
      },
    ];
    const component = mount();
    await component.ngOnInit();

    await component.checkInAll();

    expect(db.addHabitEntry).toHaveBeenCalledTimes(1);
    expect((db.addHabitEntry.mock.calls[0][0] as HabitEntryRecord).habitId).toBe('habit-2');
    expect(component.doneTodayCount()).toBe(2);

    db.addHabitEntry.mockClear();
    await component.checkInAll();
    expect(db.addHabitEntry).not.toHaveBeenCalled();
  });

  it('deletes a habit and drops its check-ins from the loaded view', async () => {
    entries = [
      {
        id: 'entry-1',
        habitId: 'habit-1',
        completedAt: new Date().toISOString(),
      },
    ];
    const component = mount();
    await component.ngOnInit();

    await component.deleteHabit('habit-1');

    expect(db.deleteHabit).toHaveBeenCalledWith('habit-1');
    expect(component.habits().map((habit) => habit.id)).toEqual(['habit-2']);
    expect(component.entries()).toHaveLength(0);
  });
});
