import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { registerLocalePack } from '../../src/app/core/i18n/catalogs';
import type { SupportedLocale, TranslationCatalog } from '../../src/app/core/models/i18n.model';

const LOCALES: readonly SupportedLocale[] = ['en-US', 'de-DE', 'fr-FR'];
const PACKS_ROOT = resolve(__dirname, '../../src/app/core/i18n/packs');

/**
 * Register every lazy page pack in the test process so catalogue-wide checks
 * (key parity, placeholders, representative translations) can inspect the
 * complete catalogue. The production app registers only the active page pack.
 */
export function registerAllLocalePacksForTests(): void {
  const entries = readdirSync(PACKS_ROOT, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pack = {} as Record<SupportedLocale, TranslationCatalog>;
    for (const locale of LOCALES) {
      pack[locale] = JSON.parse(
        readFileSync(resolve(PACKS_ROOT, entry.name, `${locale}.json`), 'utf8'),
      ) as TranslationCatalog;
    }
    registerLocalePack(pack);
  }
}
