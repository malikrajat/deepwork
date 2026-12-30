import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ colorScheme: 'light' });

async function axeViolations(page: Page): Promise<string[]> {
  // Measure the settled page, not an entrance animation's interpolated opacity.
  await page.waitForTimeout(400);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('iframe[data-hcaptcha-widget-id]')
    .analyze();
  return axe.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.nodes
        .map((node) => node.target.join(' '))
        .join(', ')}`,
  );
}

const ROUTES = [
  '/',
  '/today',
  '/matrix',
  '/calendar',
  '/tasks',
  '/goals',
  '/breakdown',
  '/progress',
  '/analytics',
  '/time',
  '/reminders',
  '/habits',
  '/journal',
  '/settings',
  '/about',
  '/contact',
  '/privacy',
  '/terms',
];

/**
 * An accessibility baseline across every route. The lightweight structural
 * checks catch a missing or duplicate page heading, duplicate ids, a missing
 * main landmark, unlabelled images or icon-only controls with no accessible
 * name; the axe-core pass adds WCAG 2.x A/AA automated checks. It is not a
 * substitute for manual testing, and third-party frames (hCaptcha on Contact)
 * are outside the app's control and excluded from the axe scan.
 */
for (const route of ROUTES) {
  test(`accessibility baseline: ${route}`, async ({ page }) => {
    // Measure the settled page, not an entrance animation's interpolated opacity.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(route);
    await expect(page.locator('h1').first()).toBeVisible({ timeout: 10_000 });

    const audit = await page.evaluate(() => {
      const visible = (element: Element) => element.getClientRects().length > 0;
      const h1s = Array.from(document.querySelectorAll('h1'))
        .map((heading) => (heading.textContent ?? '').trim())
        .filter(Boolean);
      const ids = Array.from(document.querySelectorAll('[id]')).map((element) => element.id);
      const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
      const imagesWithoutAlt = Array.from(document.querySelectorAll('img')).filter(
        (image) => !image.hasAttribute('alt'),
      ).length;
      const accessibleName = (element: Element): string => {
        const ariaLabel = element.getAttribute('aria-label')?.trim() ?? '';
        if (ariaLabel) return ariaLabel;
        const labelledBy = element.getAttribute('aria-labelledby');
        if (labelledBy) {
          const text = labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
            .join(' ')
            .trim();
          if (text) return text;
        }
        const text = (element.textContent ?? '').trim();
        if (text) return text;
        if (element.getAttribute('title')?.trim()) return element.getAttribute('title')!.trim();
        return Array.from(element.querySelectorAll('img[alt]'))
          .map((image) => image.getAttribute('alt')?.trim() ?? '')
          .join(' ')
          .trim();
      };
      const unlabelledControls = Array.from(
        document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea'),
      )
        .filter((element) => visible(element))
        .filter((element) => {
          if (
            element instanceof HTMLInputElement ||
            element instanceof HTMLSelectElement ||
            element instanceof HTMLTextAreaElement
          ) {
            const labels = (element as HTMLInputElement).labels;
            return (
              !accessibleName(element) &&
              !(labels && Array.from(labels).some((label) => (label.textContent ?? '').trim())) &&
              !element.getAttribute('placeholder')?.trim()
            );
          }
          return !accessibleName(element);
        })
        .map((element) => element.outerHTML.replace(/\s+/g, ' ').slice(0, 140));

      return {
        h1s,
        duplicateIds,
        mains: document.querySelectorAll('main').length,
        imagesWithoutAlt,
        unlabelledControls,
      };
    });

    expect(audit.h1s, 'exactly one non-empty h1').toHaveLength(1);
    expect(audit.duplicateIds, 'duplicate element ids').toEqual([]);
    expect(audit.mains, 'one main landmark').toBe(1);
    expect(audit.imagesWithoutAlt, 'images missing alt').toBe(0);
    expect(audit.unlabelledControls, 'controls without accessible names').toEqual([]);

    expect(await axeViolations(page), `axe WCAG A/AA violations on ${route} (light)`).toEqual([]);

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(route);
    await expect(page.locator('h1').first()).toBeVisible({ timeout: 10_000 });
    expect(await axeViolations(page), `axe WCAG A/AA violations on ${route} (dark)`).toEqual([]);
  });
}
