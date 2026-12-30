import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ElementRef, signal } from '@angular/core';
import { SettingsComponent } from '../../src/app/pages/settings/settings.component';
import { SettingsService } from '../../src/app/core/services/settings.service';
import { DbService } from '../../src/app/core/services/db.service';
import { ThemeService } from '../../src/app/core/services/theme.service';
import { InstallService } from '../../src/app/core/services/install.service';
import { NotificationService } from '../../src/app/core/services/notification.service';
import { WaterService } from '../../src/app/core/services/water.service';
import { WaterReminderService } from '../../src/app/core/services/water-reminder.service';
import { MovementReminderService } from '../../src/app/core/services/movement-reminder.service';
import { ReminderService } from '../../src/app/core/services/reminder.service';
import { ConfirmDialogService } from '../../src/app/core/services/confirm-dialog.service';
import { I18nService } from '../../src/app/core/services/i18n.service';
import { BodyReminderPromptService } from '../../src/app/core/services/body-reminder-prompt.service';
import { TaskService } from '../../src/app/core/services/task.service';
import { ScheduleService } from '../../src/app/core/services/schedule.service';
import { GoalService } from '../../src/app/core/services/goal.service';
import { GoalPlanService } from '../../src/app/core/services/goal-plan.service';
import { DailyBreakdownService } from '../../src/app/core/services/daily-breakdown.service';
import { ProgressService } from '../../src/app/core/services/progress.service';
import { VoiceService } from '../../src/app/core/services/voice.service';
import { TimerService } from '../../src/app/core/services/timer.service';
import { AttentionService } from '../../src/app/core/services/attention.service';
import { LaunchPromptService } from '../../src/app/core/services/launch-prompt.service';
import { DesktopPrefsService } from '../../src/app/core/services/desktop-prefs.service';
import { DEFAULT_SETTINGS } from '../../src/app/core/models/settings.model';
import {
  WATER_AMOUNT_OPTIONS,
  WATER_GOAL_OPTIONS,
  WATER_INTERVAL_OPTIONS,
} from '../../src/app/core/constants/water.constants';
import { MOVEMENT_INTERVAL_OPTIONS } from '../../src/app/core/constants/movement.constants';
import { ALERT_SHAKE_OPTIONS } from '../../src/app/core/constants/alert.constants';
import { translate } from '../../src/app/core/i18n/catalogs';
import { readComponent } from './component-source.helper';

const SOURCE = () => readComponent('src/app/pages/settings/settings.component.ts');

function valueEvent(value: string): Event {
  return { target: { value } } as unknown as Event;
}

/**
 * The page is a view over SettingsService, DbService and TaskService, and the
 * template is not rendered here: this project mandates signal inputs (see
 * `docs/angular-best-practices.md`), and Angular's JIT compiler — the only option
 * under Vitest — cannot resolve them, so `TestBed.createComponent` on such a
 * template fails. The same constraint is documented in
 * `desktop-prefs-panel.component.spec.ts`. The component is therefore built
 * inside an injection context and its behaviour exercised directly, with the
 * template's affordances asserted against the source.
 */
describe('SettingsComponent', () => {
  const setup = (
    stored: Partial<typeof DEFAULT_SETTINGS> = {},
    options: { host?: HTMLElement } = {},
  ) => {
    const settings = {
      settings: signal({ ...DEFAULT_SETTINGS, ...stored }),
      loadSettings: vi.fn().mockResolvedValue(undefined),
      saveSettings: vi.fn().mockResolvedValue(undefined),
      updateField: vi.fn().mockResolvedValue(undefined),
      applyTheme: vi.fn(),
    };
    const db = {
      init: vi.fn().mockResolvedValue(undefined),
      exportAll: vi.fn().mockResolvedValue({ version: 1, tasks: [] }),
      importBackup: vi.fn().mockResolvedValue('localStorage:deepwork_pre_import_backup'),
    };
    const notifications = {
      showToastMessage: vi.fn(),
      nextQuote: vi.fn(() => 'a line'),
      previewSound: vi.fn(),
    };
    const confirmDialog = { confirm: vi.fn().mockResolvedValue(true) };
    const water = { load: vi.fn().mockResolvedValue(undefined) };
    const waterReminder = {
      tick: vi.fn().mockResolvedValue(undefined),
      remindNow: vi.fn().mockResolvedValue(undefined),
    };
    const movementReminder = {
      tick: vi.fn().mockResolvedValue(undefined),
      remindNow: vi.fn().mockResolvedValue(undefined),
    };
    const attention = { unmute: vi.fn() };
    const launch = {
      refreshPin: vi.fn().mockResolvedValue(undefined),
      setStartupNudge: vi.fn().mockResolvedValue(undefined),
      setPinNudge: vi.fn().mockResolvedValue(undefined),
      reopenSetup: vi.fn().mockResolvedValue(undefined),
    };
    const theme = { apply: vi.fn() };
    const reminders = { reloadFromStorage: vi.fn() };
    const i18n = {
      refreshPreference: vi.fn().mockResolvedValue(undefined),
      formatDateTime: vi.fn((date: Date) => `formatted ${date.toISOString()}`),
      locale: () => 'en-US' as const,
      t: vi.fn((key: string, paramsOrFallback?: unknown, fallback?: string) => {
        if (typeof paramsOrFallback === 'string') {
          return translate('en-US', key, {}, { fallback: paramsOrFallback });
        }
        return translate(
          'en-US',
          key,
          (paramsOrFallback as Record<string, string | number> | undefined) ?? {},
          { fallback },
        );
      }),
    };
    const bodyPrompts = {
      offerState: vi.fn(() => ({ nextAt: null as number | null, optedOut: false, count: 0 })),
      resumeOffers: vi.fn(),
    };
    const tasks = { loadTasks: vi.fn().mockResolvedValue(undefined) };
    const schedule = { load: vi.fn().mockResolvedValue(undefined) };
    const goals = { loadGoals: vi.fn().mockResolvedValue(undefined) };
    const goalPlan = { load: vi.fn().mockResolvedValue(undefined) };
    const dailyBreakdown = { load: vi.fn().mockResolvedValue(undefined) };
    const progress = { load: vi.fn().mockResolvedValue(undefined) };
    const voice = { ensureLoaded: vi.fn().mockResolvedValue(undefined) };
    const timer = { reloadFromDb: vi.fn().mockResolvedValue(undefined) };

    TestBed.configureTestingModule({
      providers: [
        { provide: SettingsService, useValue: settings },
        { provide: DbService, useValue: db },
        { provide: ThemeService, useValue: theme },
        { provide: InstallService, useValue: {} },
        { provide: NotificationService, useValue: notifications },
        { provide: ConfirmDialogService, useValue: confirmDialog },
        { provide: I18nService, useValue: i18n },
        { provide: WaterService, useValue: water },
        { provide: ReminderService, useValue: reminders },
        { provide: WaterReminderService, useValue: waterReminder },
        { provide: MovementReminderService, useValue: movementReminder },
        { provide: BodyReminderPromptService, useValue: bodyPrompts },
        { provide: AttentionService, useValue: attention },
        { provide: LaunchPromptService, useValue: launch },
        { provide: DesktopPrefsService, useValue: {} },
        {
          provide: ElementRef,
          useValue: new ElementRef(options.host ?? document.createElement('div')),
        },
        { provide: TaskService, useValue: tasks },
        { provide: ScheduleService, useValue: schedule },
        { provide: GoalService, useValue: goals },
        { provide: GoalPlanService, useValue: goalPlan },
        { provide: DailyBreakdownService, useValue: dailyBreakdown },
        { provide: ProgressService, useValue: progress },
        { provide: VoiceService, useValue: voice },
        { provide: TimerService, useValue: timer },
      ],
    });

    const component = TestBed.runInInjectionContext(() => new SettingsComponent());
    return {
      component,
      settings,
      db,
      notifications,
      confirmDialog,
      water,
      waterReminder,
      movementReminder,
      attention,
      launch,
      theme,
      reminders,
      i18n,
      bodyPrompts,
      tasks,
      schedule,
      goals,
      goalPlan,
      dailyBreakdown,
      progress,
      voice,
      timer,
    };
  };

  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => TestBed.resetTestingModule());

  it('source file should exist and export class', () => {
    expect(SOURCE().includes('export class SettingsComponent')).toBe(true);
  });

  it('offers the carry-forward choice as a switch bound to the stored value', () => {
    const src = SOURCE();

    expect(src).toContain('pages.settings.tasks.carryForward');
    expect(src).toContain('[attr.aria-checked]="settingsModel().carryForwardTasks"');
    expect(src).toContain('(click)="toggleCarryForwardTasks()"');
  });

  it('starts the switch where the stored settings put it', async () => {
    const { component } = setup({ carryForwardTasks: false });

    await (component as unknown as { initAsync(): Promise<void> }).initAsync();

    expect(component.settingsModel().carryForwardTasks).toBe(false);
  });

  it('offers the stand-and-walk reminder as a switch bound to the stored value', () => {
    const src = SOURCE();

    expect(src).toContain('pages.settings.groups.movement');
    expect(src).toContain('[attr.aria-checked]="settingsModel().movementReminders"');
    expect(src).toContain('(click)="toggleMovementReminders()"');
    expect(src).toContain('(click)="testMovementReminder()"');
  });

  it('starts the movement switch where the stored settings put it', async () => {
    const { component } = setup({ movementReminders: false });

    await (component as unknown as { initAsync(): Promise<void> }).initAsync();

    expect(component.settingsModel().movementReminders).toBe(false);
  });

  it('turning it off only saves the choice — past tasks are never rewritten', async () => {
    const { component, settings } = setup({ carryForwardTasks: true });

    await (component as unknown as { initAsync(): Promise<void> }).initAsync();
    await component.toggleCarryForwardTasks();

    expect(component.settingsModel().carryForwardTasks).toBe(false);
    expect(settings.updateField).toHaveBeenCalledWith('carryForwardTasks', false);
    expect(settings.updateField).toHaveBeenCalledTimes(1);
  });

  it('turning it back on only saves the choice, so history is untouched in both directions', async () => {
    const { component, settings } = setup({ carryForwardTasks: false });

    await (component as unknown as { initAsync(): Promise<void> }).initAsync();
    await component.toggleCarryForwardTasks();

    expect(component.settingsModel().carryForwardTasks).toBe(true);
    expect(settings.updateField).toHaveBeenCalledWith('carryForwardTasks', true);
    expect(settings.updateField).toHaveBeenCalledTimes(1);
  });

  it('refuses an invalid or newer backup before asking to replace anything', async () => {
    const { component, db, confirmDialog, notifications } = setup();

    await component.onFileSelected(fileEvent('not json'));
    expect(confirmDialog.confirm).not.toHaveBeenCalled();
    expect(db.importBackup).not.toHaveBeenCalled();
    expect(notifications.showToastMessage).toHaveBeenLastCalledWith(
      'Import failed',
      'That file is not valid JSON.',
      'work',
      'a line',
    );

    await component.onFileSelected(fileEvent(JSON.stringify({ version: 99, tasks: [] })));
    expect(confirmDialog.confirm).not.toHaveBeenCalled();
    expect(db.importBackup).not.toHaveBeenCalled();
    expect(notifications.showToastMessage.mock.calls.at(-1)?.[1]).toContain(
      'newer than this build',
    );
  });

  it('validates, previews and imports a backup, then refreshes live state', async () => {
    const {
      component,
      db,
      confirmDialog,
      water,
      reminders,
      notifications,
      tasks,
      schedule,
      goals,
      goalPlan,
      dailyBreakdown,
      progress,
      voice,
      timer,
    } = setup();
    const backup = {
      version: 1,
      tasks: [{ id: 't1' }],
      waterIntake: [{ id: 'w1' }],
      standingReminders: [{ id: 'r1' }],
    };

    await component.onFileSelected(fileEvent(JSON.stringify(backup)));

    expect(confirmDialog.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('1 task'),
      }),
    );
    expect(confirmDialog.confirm.mock.calls[0][0].message).toContain('1 standing reminder');
    expect(db.importBackup).toHaveBeenCalledWith(backup);
    expect(water.load).toHaveBeenCalledTimes(1);
    expect(reminders.reloadFromStorage).toHaveBeenCalledTimes(1);
    expect(tasks.loadTasks).toHaveBeenCalledTimes(1);
    expect(schedule.load).toHaveBeenCalledWith(true);
    expect(goals.loadGoals).toHaveBeenCalledWith(true);
    expect(goalPlan.load).toHaveBeenCalledWith(true);
    expect(dailyBreakdown.load).toHaveBeenCalledWith(true);
    expect(progress.load).toHaveBeenCalledWith(true);
    expect(voice.ensureLoaded).toHaveBeenCalledWith(true);
    expect(timer.reloadFromDb).toHaveBeenCalledTimes(1);
    expect(component.lastSafetyBackup()).toBe('localStorage:deepwork_pre_import_backup');
    expect(SOURCE()).toContain('pages.settings.data.safetyBackup');
    expect(notifications.showToastMessage).toHaveBeenCalledWith(
      'Import complete',
      'All data has been restored from the backup.',
      'work',
      'a line',
    );
  });

  it('shows the rollback failure message when an import and its recovery both fail', async () => {
    const { component, db, notifications } = setup();
    db.importBackup.mockRejectedValueOnce(
      new Error('Backup import failed (disk full) and restoring the previous data also failed'),
    );

    await component.onFileSelected(fileEvent(JSON.stringify({ version: 1, tasks: [] })));

    expect(notifications.showToastMessage).toHaveBeenLastCalledWith(
      'Import failed',
      expect.stringContaining('restoring the previous data also failed'),
      'work',
      'a line',
    );
    expect(component.lastSafetyBackup()).toBeNull();
  });

  it('keeps existing data when the user cancels the import confirmation', async () => {
    const { component, db, confirmDialog, water, reminders } = setup();
    confirmDialog.confirm.mockResolvedValueOnce(false);

    await component.onFileSelected(fileEvent(JSON.stringify({ version: 1, tasks: [] })));

    expect(db.importBackup).not.toHaveBeenCalled();
    expect(water.load).not.toHaveBeenCalled();
    expect(reminders.reloadFromStorage).not.toHaveBeenCalled();
  });

  it('shows body-reminder setup offer state and lets the user undo Stop asking', () => {
    const { component, bodyPrompts } = setup({ waterReminders: false, movementReminders: false });
    const access = component as unknown as {
      setupOfferNote(feature: 'water' | 'movement'): string;
      resumeSetupOffer(feature: 'water' | 'movement'): void;
    };

    expect(SOURCE()).toContain('pages.settings.water.setupOffers');
    expect(access.setupOfferNote('water')).toContain('Waiting');

    bodyPrompts.offerState.mockReturnValue({
      nextAt: new Date(2026, 9, 19, 11, 0).getTime(),
      optedOut: false,
      count: 0,
    });
    expect(access.setupOfferNote('water')).toContain('Next offer: formatted');

    bodyPrompts.offerState.mockReturnValue({ nextAt: null, optedOut: true, count: 1 });
    expect(access.setupOfferNote('water')).toContain('Stop asking');
    access.resumeSetupOffer('water');
    expect(bodyPrompts.resumeOffers).toHaveBeenCalledWith('water');

    component.settingsModel.update((model) => ({ ...model, waterReminders: true }));
    expect(access.setupOfferNote('water')).toContain('Not sent');
  });

  it('reports an import failure in-app instead of using a browser alert', async () => {
    const { component, db, notifications } = setup();
    db.importBackup.mockRejectedValueOnce(new Error('disk full'));

    await component.onFileSelected(fileEvent(JSON.stringify({ version: 1, tasks: [] })));

    expect(notifications.showToastMessage).toHaveBeenCalledWith(
      'Import failed',
      'disk full',
      'work',
      'a line',
    );
    expect(SOURCE()).not.toMatch(/\balert\s*\(/);
  });

  it('persists edited fields and updates water reminder settings', async () => {
    const { component, settings, waterReminder, i18n } = setup({ waterReminders: false });
    await (component as unknown as { initAsync(): Promise<void> }).initAsync();

    component.settingsModel.update((model) => ({ ...model, workDuration: 1800 }));
    await component.persist('workDuration');
    expect(settings.updateField).toHaveBeenLastCalledWith('workDuration', 1800);

    await component.toggleWaterReminders();
    expect(component.settingsModel().waterReminders).toBe(true);
    expect(settings.updateField).toHaveBeenLastCalledWith('waterReminders', true);
    expect(waterReminder.tick).toHaveBeenCalledTimes(1);
    await component.toggleWaterReminders();
    expect(component.settingsModel().waterReminders).toBe(false);

    await component.setWaterTime('waterStart', valueEvent('bad'));
    expect(settings.updateField).not.toHaveBeenCalledWith('waterStart', 'bad');
    await component.setWaterTime('waterStart', valueEvent('08:30'));
    expect(component.settingsModel().waterStart).toBe('08:30');
    expect(settings.updateField).toHaveBeenLastCalledWith('waterStart', '08:30');
    expect(waterReminder.tick).toHaveBeenCalledTimes(3);

    await component.setWaterOption('waterIntervalMinutes', valueEvent('99999'));
    expect(component.settingsModel().waterIntervalMinutes).not.toBe(99999);
    await component.setWaterOption(
      'waterIntervalMinutes',
      valueEvent(String(WATER_INTERVAL_OPTIONS[0])),
    );
    expect(settings.updateField).toHaveBeenLastCalledWith(
      'waterIntervalMinutes',
      WATER_INTERVAL_OPTIONS[0],
    );
    await component.setWaterOption('waterAmountMl', valueEvent(String(WATER_AMOUNT_OPTIONS[0])));
    expect(settings.updateField).toHaveBeenLastCalledWith('waterAmountMl', WATER_AMOUNT_OPTIONS[0]);
    await component.setWaterOption('waterGoalMl', valueEvent(String(WATER_GOAL_OPTIONS[0])));
    expect(settings.updateField).toHaveBeenLastCalledWith('waterGoalMl', WATER_GOAL_OPTIONS[0]);

    await component.toggleWaterAutoLogWhenMinimized();
    expect(component.settingsModel().waterAutoLogWhenMinimized).toBe(
      !DEFAULT_SETTINGS.waterAutoLogWhenMinimized,
    );
    await component.testWaterReminder();
    expect(waterReminder.remindNow).toHaveBeenCalledTimes(1);
    expect((component as unknown as { movementWhy(): string }).movementWhy()).toBeTruthy();
    expect(i18n.t).toHaveBeenCalled();
  });

  it('updates movement reminder settings and validates select values', async () => {
    const { component, settings, movementReminder } = setup({ movementReminders: false });
    await (component as unknown as { initAsync(): Promise<void> }).initAsync();

    await component.toggleMovementReminders();
    expect(component.settingsModel().movementReminders).toBe(true);
    expect(settings.updateField).toHaveBeenLastCalledWith('movementReminders', true);
    expect(movementReminder.tick).toHaveBeenCalledTimes(1);

    await component.setMovementTime('movementStart', valueEvent('bad'));
    expect(settings.updateField).not.toHaveBeenCalledWith('movementStart', 'bad');
    await component.setMovementTime('movementStart', valueEvent('09:15'));
    expect(component.settingsModel().movementStart).toBe('09:15');
    await component.setMovementTime('movementEnd', valueEvent('17:45'));
    expect(component.settingsModel().movementEnd).toBe('17:45');

    await component.setMovementInterval(valueEvent('1'));
    if (!MOVEMENT_INTERVAL_OPTIONS.includes(1)) {
      expect(settings.updateField).not.toHaveBeenCalledWith('movementIntervalMinutes', 1);
    }
    await component.setMovementInterval(valueEvent(String(MOVEMENT_INTERVAL_OPTIONS[0])));
    expect(settings.updateField).toHaveBeenLastCalledWith(
      'movementIntervalMinutes',
      MOVEMENT_INTERVAL_OPTIONS[0],
    );
    await component.testMovementReminder();
    expect(movementReminder.remindNow).toHaveBeenCalledTimes(1);
  });

  it('handles startup and pin nudges, setup reopening, sound and shake controls', async () => {
    const { component, settings, attention, launch, notifications } = setup({
      startupNudge: true,
      taskbarPinNudge: false,
      notificationSound: 'chime',
      alertShakeMs: ALERT_SHAKE_OPTIONS[0],
    });
    await (component as unknown as { initAsync(): Promise<void> }).initAsync();
    expect(launch.refreshPin).toHaveBeenCalledTimes(1);

    await component.toggleStartupNudge();
    expect(launch.setStartupNudge).toHaveBeenCalledWith(false);
    await component.togglePinNudge();
    expect(launch.setPinNudge).toHaveBeenCalledWith(true);
    await component.reopenFirstRunSetup();
    expect(launch.reopenSetup).toHaveBeenCalledTimes(1);

    component.turnSoundOn();
    expect(attention.unmute).toHaveBeenCalledTimes(1);
    expect(notifications.showToastMessage).toHaveBeenCalled();

    component.settingsModel.update((model) => ({ ...model, notificationSound: 'none' }));
    await component.updateNotificationSound();
    expect(notifications.previewSound).toHaveBeenCalledWith('none');
    expect(settings.updateField).toHaveBeenLastCalledWith('notificationSound', 'none');
    component.previewNotificationSound();
    expect(notifications.previewSound).toHaveBeenCalledTimes(2);

    await component.setAlertShake(valueEvent('999999'));
    expect(component.settingsModel().alertShakeMs).not.toBe(999999);
    await component.setAlertShake(
      valueEvent(String(ALERT_SHAKE_OPTIONS[1] ?? ALERT_SHAKE_OPTIONS[0])),
    );
    expect(component.settingsModel().alertShakeMs).toBe(
      ALERT_SHAKE_OPTIONS[1] ?? ALERT_SHAKE_OPTIONS[0],
    );
  });

  it('filters settings rows, toggles no-results and jumps to groups and language', () => {
    const host = document.createElement('div');
    const { component, i18n } = setup({}, { host });
    host.innerHTML = `
      <section class="setting-group">
        <header class="group-header"></header>
        <div class="setting-item">Work duration and focus timer</div>
        <div class="setting-item">Short break</div>
      </section>
      <section class="setting-group">
        <header class="group-header"></header>
        <div class="setting-item">Water reminder</div>
      </section>
      <div id="language-settings-group"></div>
    `;
    const groups = Array.from(host.querySelectorAll<HTMLElement>('.setting-group'));
    groups[0].querySelector('.group-header')!.textContent = i18n.t('pages.settings.groups.timer');
    groups[1].querySelector('.group-header')!.textContent = i18n.t('pages.settings.groups.water');
    groups[0].dataset['settingsGroup'] = 'timer';
    groups[1].dataset['settingsGroup'] = 'water';
    const scrollTimer = vi.fn();
    const scrollLanguage = vi.fn();
    groups[0].scrollIntoView = scrollTimer;
    const languageTarget = host.querySelector<HTMLElement>('#language-settings-group')!;
    languageTarget.scrollIntoView = scrollLanguage;
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    );

    component.searchSettings(valueEvent('timer'));
    expect(component.searchQuery()).toBe('timer');
    expect(groups[0].classList.contains('filtered-out')).toBe(false);
    expect(groups[1].classList.contains('filtered-out')).toBe(true);
    expect(component.noResults()).toBe(false);

    component.searchSettings(valueEvent('does-not-exist'));
    expect(component.noResults()).toBe(true);
    expect(groups.every((group) => group.classList.contains('filtered-out'))).toBe(true);

    component.clearSettingsSearch();
    expect(component.searchQuery()).toBe('');
    expect(component.noResults()).toBe(false);
    expect(groups.every((group) => !group.classList.contains('filtered-out'))).toBe(true);

    // The chips filter the wall instead of scrolling to a card. Selecting one
    // hides every other card; pressing it again or choosing All restores all.
    component.filterGroup('timer');
    expect(component.activeGroup()).toBe('timer');
    expect(groups[0].classList.contains('filtered-out')).toBe(false);
    expect(groups[1].classList.contains('filtered-out')).toBe(true);
    component.filterGroup('timer');
    expect(component.activeGroup()).toBe('all');
    expect(groups.every((group) => !group.classList.contains('filtered-out'))).toBe(true);
    component.filterGroup('water');
    expect(component.activeGroup()).toBe('water');
    expect(groups[0].classList.contains('filtered-out')).toBe(true);
    expect(groups[1].classList.contains('filtered-out')).toBe(false);
    component.filterGroup('all');
    expect(component.activeGroup()).toBe('all');
    expect(groups.every((group) => !group.classList.contains('filtered-out'))).toBe(true);

    const timerLabel = 'pages.settings.groups.timer';
    component.jumpToGroup(timerLabel);
    expect(scrollTimer).toHaveBeenCalled();
    component.jumpToGroup('pages.settings.groups.missing');
    component.jumpToLanguage();
    expect(scrollLanguage).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'auto', block: 'start' }),
    );
  });

  it('exports a JSON backup and opens the hidden import input', async () => {
    const { component, db } = setup();
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    await component.exportData();
    expect(db.exportAll).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock');

    const input = document.createElement('input');
    input.type = 'file';
    const inputClick = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    document.body.appendChild(input);
    component.importData();
    expect(inputClick).toHaveBeenCalledTimes(1);
    input.remove();
    await component.onFileSelected({ target: { files: [] } } as unknown as Event);
    click.mockRestore();
    inputClick.mockRestore();
    vi.unstubAllGlobals();
  });
});

function fileEvent(text: string): Event {
  let value = 'backup.json';
  const input = {
    files: [{ text: async () => text }],
    get value() {
      return value;
    },
    set value(next: string) {
      value = next;
    },
  };
  return { target: input } as unknown as Event;
}
