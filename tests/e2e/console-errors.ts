import type { Page } from '@playwright/test';

/** The dev server Playwright starts (see `playwright.config.ts`). */
const APP_ORIGIN = 'http://localhost:4202';

/**
 * Collects real page errors for a test while ignoring browser-level "Failed to
 * load resource" console noise from optional third-party requests (analytics,
 * visitor counter, update check). Those depend on the machine's network and are
 * not app failures; a failed same-origin asset still counts and fails the test.
 */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.startsWith('Failed to load resource')) {
      const origin = message.location().url;
      if (!origin.startsWith(APP_ORIGIN)) return;
    }
    errors.push(text);
  });
  return errors;
}
