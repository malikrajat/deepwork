import { test, expect } from '@playwright/test';
import { collectPageErrors } from './console-errors';

test.describe('Offline voice & multi-language dictation page', () => {
  test('keeps dictation, translation, vocabulary and privacy easy to reach', async ({ page }) => {
    const errors = collectPageErrors(page);

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/voice');
    await expect(page.locator('.page-title').first()).toHaveText(
      'Offline voice & multi-language dictation',
      { timeout: 10000 },
    );

    // The first paint is the user-facing workspace, not a developer dashboard.
    await expect(page.locator('#voice-dictation')).toBeVisible();
    await expect(page.locator('#voice-translation')).toBeVisible();
    await expect(page.locator('#voice-vocabulary')).toBeVisible();
    await expect(page.locator('.header-stats')).toHaveCount(0);
    for (const removed of ['#voice-status', '#voice-pipeline', '#voice-engine']) {
      await expect(page.locator(removed)).toHaveCount(0);
    }

    // Typing in the pad can hand the text straight to the translation workbench.
    await page.locator('#voicePad').fill('Review the report tomorrow');
    await page.locator('#voice-dictation button', { hasText: 'Translate pad' }).click();
    await expect(page.locator('#voiceTranslateInput')).toHaveValue('Review the report tomorrow');

    // Offline translation works with the embedded dictionary and switches targets.
    await page.locator('#voiceTranslateInput').fill('Review the report tomorrow and buy groceries');
    await page.locator('#voice-translation button', { hasText: 'Translate offline' }).click();
    await expect(page.locator('.translate-result')).toHaveText(
      'Revisar el informe mañana y comprar víveres',
    );
    await expect(page.locator('.translate-output')).toContainText('On this device');
    await page
      .locator('#voice-translation select[aria-label="Translate to language"]')
      .selectOption('hi');
    await page.locator('#voice-translation button', { hasText: 'Translate offline' }).click();
    await expect(page.locator('.translate-result')).toContainText('रिपोर्ट');
    await page.locator('#voice-translation button', { hasText: 'Swap' }).click();
    await expect(page.locator('#voiceTranslateInput')).toHaveValue(/रिपोर्ट/);

    // Custom vocabulary keeps the options tucked away but still usable.
    await page.locator('#vocabTerm').fill('Kubernetes');
    await page.locator('.word-options summary').click();
    await page.locator('#vocabWeight').fill('8');
    await page.locator('#vocabKind').selectOption('technical');
    await page.locator('#vocabVariants').fill('kuber netties');
    await page.locator('#voice-vocabulary button', { hasText: 'Add term' }).click();
    await expect(page.locator('#voice-vocabulary .vocab-list')).toContainText('Kubernetes');

    // Privacy controls are one disclosure away, without a wall of diagnostics.
    const privacy = page.locator('#voice-privacy');
    await privacy.locator('summary').click();
    await expect(privacy).toContainText('Keep a local transcript history');
    await privacy.locator('button', { hasText: 'Clear encrypted audio cache' }).click();
    await expect(page.locator('.notice')).toContainText('Temporary audio cache cleared.');

    // Voice behaviour stays available without the cheat-sheet wall.
    const preferences = page.locator('#voice-accessibility');
    await preferences.locator('summary').click();
    await expect(preferences).toContainText('Automatic language detection & switching');
    await expect(preferences).toContainText('Voice-activated punctuation');

    // The global overlay opens from any page and Escape dismisses it.
    await page.keyboard.press('Control+Shift+V');
    await expect(page.locator('app-voice-overlay .voice-overlay')).toBeVisible();
    await expect(page.locator('app-voice-overlay .voice-overlay')).toContainText('On-device only');
    await page.keyboard.press('Escape');
    await expect(page.locator('app-voice-overlay .voice-overlay')).toBeHidden();

    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('fits phone, tablet and desktop widths without sideways scrolling', async ({ page }) => {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 768, height: 1024 },
      { width: 1400, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/voice');
      await expect(page.locator('.page-title').first()).toHaveText(
        'Offline voice & multi-language dictation',
        { timeout: 10000 },
      );
      await page.locator('#voice-privacy').scrollIntoViewIfNeeded();
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('.main-content') as HTMLElement | null;
        const mainRight = main ? main.getBoundingClientRect().right : window.innerWidth;
        const offenders = main
          ? [...main.querySelectorAll<HTMLElement>('*')]
              .filter((element) => element.getBoundingClientRect().right > mainRight + 1)
              .slice(0, 6)
              .map(
                (element) =>
                  `${element.tagName.toLowerCase()}.${element.className
                    .toString()
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .join(
                      '.',
                    )} +${Math.round(element.getBoundingClientRect().right - mainRight)}px`,
              )
          : [];
        return {
          document: document.documentElement.scrollWidth - window.innerWidth,
          main: main ? main.scrollWidth - main.clientWidth : 0,
          offenders,
        };
      });
      expect(overflow.document, `${viewport.width}px document overflow`).toBeLessThanOrEqual(1);
      expect(
        overflow.main,
        `${viewport.width}px main overflow: ${overflow.offenders.join(', ')}`,
      ).toBeLessThanOrEqual(1);
    }
  });
});
