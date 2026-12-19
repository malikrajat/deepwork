import { test, expect } from '@playwright/test';

test.describe('Offline voice & multi-language dictation page', () => {
  test('runs the whole offline pipeline, translation, vocabulary and privacy surfaces', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // Ignore browser-level network noise (for example the optional update
      // check or a blocked third-party asset); real app exceptions are captured
      // both here and by the pageerror listener above.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
        errors.push(message.text());
      }
    });

    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/voice');
    await expect(page.locator('.page-title').first()).toHaveText(
      'Offline voice & multi-language dictation',
      { timeout: 10000 },
    );

    // Header promises zero network calls and a local engine budget.
    await expect(page.locator('.header-stats')).toContainText('network calls');
    await expect(page.locator('.header-stats')).toContainText('latency budget');
    await expect(page.locator('#voice-status')).toContainText('Whisper.cpp');
    for (const state of ['Listening', 'Processing', 'Completed', 'Error']) {
      await expect(page.locator('.state-legend')).toContainText(state);
    }

    // The offline pipeline tester parses a hands-free task command.
    await page.locator('#voice-pipeline button', { hasText: 'Process offline' }).click();
    const pipeline = page.locator('.pipeline-result');
    await expect(pipeline).toContainText('Create task: Review the quarterly report');
    await expect(pipeline).toContainText('P1');
    await expect(pipeline).toContainText('#work');

    // Punctuation, formatting and capitalization commands run without a model.
    await page
      .locator('.sample-row .chip-btn', {
        hasText: 'hello comma how are you question mark new paragraph capitalize next done period',
      })
      .click();
    await expect(page.locator('.pipeline-result .stage.is-wide').first()).toContainText(
      'hello, how are you?\nDone.',
    );

    // Creating the parsed task writes it into the real local store.
    await page.locator('#voice-pipeline .sample-row .chip-btn').first().click();
    await page.locator('.pipeline-result button', { hasText: 'Create task' }).click();
    await expect(page.locator('.notice')).toContainText(
      'Task created: Review the quarterly report',
    );
    const storedTasks = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('deepwork_tasks') ?? '[]'),
    );
    expect(
      storedTasks.some((task: { title: string }) => task.title === 'Review the quarterly report'),
    ).toBe(true);
    expect(
      storedTasks.find((task: { title: string }) => task.title === 'Review the quarterly report')
        .priority,
    ).toBe(1);

    // Offline translation works with the embedded dictionary and switches targets.
    await page.locator('#voiceTranslateInput').fill('Review the report tomorrow and buy groceries');
    await page.locator('#voice-translation button', { hasText: 'Translate offline' }).click();
    await expect(page.locator('.translate-result')).toHaveText(
      'Revisar el informe mañana y comprar víveres',
    );
    await expect(page.locator('.translate-output')).toContainText('network requests: 0');
    await page
      .locator('#voice-translation select[aria-label="Translate to language"]')
      .selectOption('hi');
    await page.locator('#voice-translation button', { hasText: 'Translate offline' }).click();
    await expect(page.locator('.translate-result')).toContainText('रिपोर्ट');
    await page.locator('#voice-translation button', { hasText: 'Swap' }).click();
    await expect(page.locator('#voiceTranslateInput')).toHaveValue(/रिपोर्ट/);

    // Custom vocabulary biases and corrects the pipeline.
    await page.locator('#vocabTerm').fill('Kubernetes');
    await page.locator('#vocabWeight').fill('8');
    await page.locator('#vocabKind').selectOption('technical');
    await page.locator('#vocabVariants').fill('kuber netties');
    await page.locator('#voice-vocabulary button', { hasText: 'Add term' }).click();
    await expect(page.locator('#voice-vocabulary .vocab-list').last()).toContainText('Kubernetes');
    await page.locator('#voiceStudioInput').fill('review kuber netties tomorrow');
    await page.locator('#voice-pipeline button', { hasText: 'Process offline' }).click();
    await expect(page.locator('.pipeline-result')).toContainText('review Kubernetes tomorrow');
    await expect(page.locator('.pipeline-result')).toContainText('kuber netties → Kubernetes');

    // Engine/quantization controls and the latency bar are present.
    await expect(page.locator('#voice-engine')).toContainText('INT8');
    await expect(page.locator('#voice-engine')).toContainText('Whisper.cpp');
    await expect(page.locator('#voice-engine .latency-bar')).toBeVisible();
    await page
      .locator('#voice-engine select[aria-label="Model quantization"]')
      .selectOption('fp16');
    await expect(page.locator('#voice-engine .latency-box')).toContainText('FP16');

    // Privacy guarantees and the local dictionary / history controls.
    const privacy = page.locator('#voice-privacy');
    await expect(privacy).toContainText('network requests');
    await expect(privacy).toContainText('Complete air-gapped operation');
    await expect(privacy).toContainText('encrypted');
    await page
      .locator('#voice-translation button', { hasText: 'Cache all primary dictionary packs' })
      .click();
    await expect(
      page
        .locator('#voice-translation .summary-tile')
        .filter({ hasText: 'rows in local dictionary cache' })
        .locator('.summary-value'),
    ).not.toHaveText('0');
    await privacy.locator('button', { hasText: 'Clear encrypted audio cache' }).click();
    await expect(page.locator('.notice')).toContainText('Temporary audio cache cleared.');

    // Accessibility toggles and command cheat sheet.
    await expect(page.locator('#voice-accessibility')).toContainText('Ctrl/Cmd + Shift + V');
    await expect(page.locator('#voice-accessibility')).toContainText('Hands-free task');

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
