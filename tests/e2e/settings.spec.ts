import { test, expect } from '@playwright/test';

test.describe('Settings', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/settings');
    await expect(page.locator('.page-title')).toHaveText('Settings', { timeout: 8000 });
    // Wait for async init to populate form values
    await page.waitForTimeout(500);
  });

  test('all setting groups render', async ({ page }) => {
    for (const group of [
      'Timer',
      'Tasks',
      'Notifications',
      'Water Reminder',
      'Appearance',
      'Data',
      'Keyboard Shortcuts',
    ]) {
      await expect(page.locator('.group-header', { hasText: group })).toBeVisible();
    }
  });

  test('filter chips show one matching box, toggle back to all, and never scroll the page', async ({
    page,
  }) => {
    const visibleGroups = page.locator('.setting-group:not(.filtered-out)');
    const waterChip = page.locator('.chip-row .chip-link', { hasText: 'Water Reminder' });

    await waterChip.click();
    await expect(visibleGroups).toHaveCount(1);
    await expect(visibleGroups.locator('.group-header')).toContainText('Water Reminder');
    await expect(waterChip).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // The selected chip is a toggle: pressing it again brings the wall back.
    await waterChip.click();
    await expect(visibleGroups).toHaveCount(14);
    await expect(page.locator('.chip-row .chip-link', { hasText: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('the water reminder group follows its own switch', async ({ page }) => {
    const waterGroup = page.locator('.setting-group').filter({
      has: page.locator('.group-header', { hasText: 'Water Reminder' }),
    });
    await expect(waterGroup).toBeVisible({ timeout: 5000 });

    const reminder = waterGroup.locator('.setting-item', { hasText: 'Remind me to drink' });
    const reminderSwitch = reminder.getByRole('switch');
    const workingHours = waterGroup.locator('input[type="time"]');

    // Reminders are opt-in, so the working hours they would run in are present
    // but closed until the switch is turned on.
    await expect(reminderSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(workingHours).toHaveCount(2);
    await expect(workingHours.first()).toBeDisabled();

    // The nudge can be fired on demand without waiting for the clock.
    await expect(reminder.getByRole('button', { name: 'Test' })).toBeVisible();

    // Turning it on is what opens the working hours …
    await reminderSwitch.click();
    await expect(reminderSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(workingHours.first()).toBeEnabled();

    // … and turning it off closes them again: the group follows the switch
    // rather than the page it was rendered on.
    await reminderSwitch.click();
    await expect(reminderSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(workingHours.first()).toBeDisabled();
  });

  test('focus duration slider shows value in minutes', async ({ page }) => {
    const focusItem = page.locator('.setting-item').filter({ hasText: 'Focus Duration' });
    await expect(focusItem).toBeVisible({ timeout: 5000 });

    const slider = focusItem.locator('input[type="range"]');
    await expect(slider).toBeVisible();

    // Current slider value should be a valid positive number
    const val = await slider.inputValue();
    expect(Number(val)).toBeGreaterThan(0);

    // Range value label should show "min"
    await expect(focusItem.locator('.range-value')).toContainText('min');
  });

  test('short break slider shows value in minutes', async ({ page }) => {
    const shortBreakItem = page.locator('.setting-item').filter({ hasText: 'Short Break' });
    await expect(shortBreakItem).toBeVisible({ timeout: 5000 });

    const slider = shortBreakItem.locator('input[type="range"]');
    await expect(slider).toBeVisible();
    await expect(shortBreakItem.locator('.range-value')).toContainText('min');
  });

  test('notification sound dropdown switches options', async ({ page }) => {
    const soundItem = page.locator('.setting-item').filter({ hasText: 'Sound' }).first();
    await expect(soundItem).toBeVisible({ timeout: 5000 });

    const select = soundItem.locator('select');
    await expect(select).toBeVisible();

    // Cycle through all sound options
    for (const sound of ['bell', 'chime', 'ding', 'none']) {
      await select.selectOption(sound);
      await expect(select).toHaveValue(sound);
    }

    // Restore default
    await select.selectOption('bell');
  });

  test('export and import buttons are clickable', async ({ page }) => {
    const exportBtn = page.getByRole('button', { name: 'Export JSON' });
    const importBtn = page.getByRole('button', { name: 'Import' });

    await expect(exportBtn).toBeVisible({ timeout: 5000 });
    await expect(importBtn).toBeVisible({ timeout: 5000 });

    await expect(exportBtn).toBeEnabled();
    await expect(importBtn).toBeEnabled();
  });

  test('keyboard shortcuts section lists all shortcut rows', async ({ page }) => {
    const shortcutsGroup = page.locator('.setting-group').filter({
      has: page.locator('.group-header', { hasText: 'Keyboard Shortcuts' }),
    });
    await expect(shortcutsGroup).toBeVisible({ timeout: 5000 });

    // Space, focus mode, the quiet panel, quick add, page navigation, and the
    // way out — six rows, each with a <kbd>.
    await expect(shortcutsGroup.locator('kbd')).toHaveCount(6);
  });

  test('repeat reminder interval shows seconds label', async ({ page }) => {
    const repeatItem = page.locator('.setting-item').filter({ hasText: 'Repeat Reminder' });
    await expect(repeatItem).toBeVisible({ timeout: 5000 });
    await expect(repeatItem.locator('.range-value')).toContainText('sec');
  });
});
