import enUS from './legal/en-US.json';
import deDE from './legal/de-DE.json';
import frFR from './legal/fr-FR.json';
import type { SupportedLocale } from '../models/i18n.model';

/** One translated section of a policy document. */
export interface LocalizedLegalSection {
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly bullets?: readonly string[];
}

/** One translated policy document, in reading order. */
export interface LocalizedLegalDocument {
  readonly title: string;
  readonly subtitle: string;
  readonly updated: string;
  readonly sections: readonly LocalizedLegalSection[];
}

/** The two translated policy documents for one locale. */
export type LocalizedLegalPack = Readonly<Record<'privacy' | 'terms', LocalizedLegalDocument>>;

/**
 * Pre-bundled translations of the legal documents.
 *
 * These live in their own JSON files (imported statically by this module) rather
 * than in the main locale catalogues because the prose is long and only the
 * lazy-loaded Legal page reads it. Nothing is fetched at runtime: the files are
 * bundled with the build and this module is only imported by `LegalComponent`,
 * so the text stays offline while remaining out of the initial bundle. The
 * English source of truth and its shape live in `legal.constants.ts`; the
 * Component indexes into these packs by the active locale and route id.
 */
export const LOCALIZED_LEGAL_PACKS: Readonly<Record<SupportedLocale, LocalizedLegalPack>> = {
  'en-US': enUS as LocalizedLegalPack,
  'de-DE': deDE as LocalizedLegalPack,
  'fr-FR': frFR as LocalizedLegalPack,
};
