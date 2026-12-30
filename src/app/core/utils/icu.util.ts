import { DEFAULT_LOCALE, type SupportedLocale } from '../models/i18n.model';
import { formatLocaleNumber, formatLocalePercent } from './locale-format.util';

/**
 * Small, dependency-free ICU MessageFormat subset used by the bundled locale
 * catalogues.
 *
 * Supported forms:
 *   {name}
 *   {count, plural, =0 {…} one {…} other {…}}
 *   {rank, selectordinal, one {…} two {…} few {…} other {…}}
 *   {kind, select, a {…} other {…}}
 *   {value, number} / {value, number, percent} / {value, number, integer}
 *   {when, date, short|medium|long|full}
 *   {when, time, short|medium|long|full}
 *
 * Branches may themselves contain nested arguments and plural/select blocks.
 * Malformed templates never throw: the input template is returned untouched so
 * a missing translation can never break the UI or a structured AI payload.
 */

export type IcuParamValue = string | number | Date | null | undefined;
export type IcuParams = Readonly<Record<string, IcuParamValue>>;

function normalizeForNumber(text: string): string {
  return text.replace(/[\u00a0\u202f\u2009]/g, ' ');
}

/** Extract the balanced `{...}` block starting at `start` (which must be `{`). */
function readBraceBlock(template: string, start: number): { content: string; end: number } | null {
  if (template[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < template.length; index++) {
    const char = template[index];
    if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth--;
      if (depth === 0) {
        return { content: template.slice(start + 1, index), end: index + 1 };
      }
    }
  }
  return null;
}

/** Split a comma-separated expression, ignoring commas inside nested braces. */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cursor = 0;
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      parts.push(input.slice(cursor, index).trim());
      cursor = index + 1;
    }
  }
  parts.push(input.slice(cursor).trim());
  return parts;
}

interface Branch {
  selector: string;
  message: string;
}

/** Parse `=0 {none} one {one item} other {# items}` into selector/message pairs. */
function parseBranches(input: string): Branch[] | null {
  const branches: Branch[] = [];
  let cursor = 0;
  const length = input.length;

  const skipWhitespace = () => {
    while (cursor < length && /\s/.test(input[cursor])) cursor++;
  };

  while (cursor < length) {
    skipWhitespace();
    if (cursor >= length) break;
    let selectorEnd = cursor;
    while (selectorEnd < length && !/\s/.test(input[selectorEnd]) && input[selectorEnd] !== '{') {
      selectorEnd++;
    }
    const selector = input.slice(cursor, selectorEnd).trim();
    if (!selector) return null;
    cursor = selectorEnd;
    skipWhitespace();
    if (input[cursor] !== '{') return null;
    const block = readBraceBlock(input, cursor);
    if (!block) return null;
    branches.push({ selector, message: block.content });
    cursor = block.end;
  }
  return branches.length > 0 ? branches : null;
}

function selectBranch(branches: Branch[], selector: string): Branch | undefined {
  return (
    branches.find((branch) => branch.selector === selector) ??
    branches.find((branch) => branch.selector === 'other') ??
    branches[0]
  );
}

function pluralBranch(
  branches: Branch[],
  count: number,
  locale: SupportedLocale,
  ordinal: boolean,
): Branch | undefined {
  const exact = branches.find((branch) => {
    const match = /^=(-?\d+(?:\.\d+)?)$/.exec(branch.selector);
    return Boolean(match) && Number(match![1]) === count;
  });
  if (exact) return exact;
  let category: string;
  try {
    const rules = new Intl.PluralRules(locale, { type: ordinal ? 'ordinal' : 'cardinal' });
    category = rules.select(count);
  } catch {
    category = count === 1 ? 'one' : 'other';
  }
  return selectBranch(branches, category);
}

function toParamDate(value: IcuParamValue): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

const DATE_STYLES: Readonly<Record<string, Intl.DateTimeFormatOptions>> = {
  short: { dateStyle: 'short' },
  medium: { dateStyle: 'medium' },
  long: { dateStyle: 'long' },
  full: { dateStyle: 'full' },
};

const TIME_STYLES: Readonly<Record<string, Intl.DateTimeFormatOptions>> = {
  short: { timeStyle: 'short' },
  medium: { timeStyle: 'medium' },
  long: { timeStyle: 'long' },
  full: { timeStyle: 'full' },
};

function formatDateTime(
  value: IcuParamValue,
  locale: SupportedLocale,
  style: string,
  time: boolean,
) {
  const date = toParamDate(value);
  if (!date) return value === null || value === undefined ? '' : String(value);
  const table = time ? TIME_STYLES : DATE_STYLES;
  const options = table[style] ?? (time ? TIME_STYLES['short'] : DATE_STYLES['short']);
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return date.toISOString();
  }
}

function formatExpression(expression: string, params: IcuParams, locale: SupportedLocale): string {
  const parts = splitTopLevel(expression);
  const name = parts[0] ?? '';
  if (!name) return '';
  const rawValue = params[name];

  if (parts.length === 1) {
    if (rawValue === undefined || rawValue === null) return `{${name}}`;
    return rawValue instanceof Date ? rawValue.toISOString() : String(rawValue);
  }

  const type = (parts[1] ?? '').toLowerCase();
  const style = (parts[2] ?? '').toLowerCase();

  if (type === 'plural' || type === 'selectordinal') {
    const branches = parseBranches(parts.slice(2).join(','));
    if (!branches) return `{${expression}}`;
    const numeric = typeof rawValue === 'number' ? rawValue : Number(rawValue ?? 0);
    const count = Number.isFinite(numeric) ? numeric : 0;
    const branch = pluralBranch(branches, count, locale, type === 'selectordinal');
    if (!branch) return `{${expression}}`;
    const message = branch.message.replace(/#/g, formatLocaleNumber(count, locale));
    return renderMessage(message, params, locale, count);
  }

  if (type === 'select') {
    const branches = parseBranches(parts.slice(2).join(','));
    if (!branches) return `{${expression}}`;
    const selector = rawValue === undefined || rawValue === null ? 'other' : String(rawValue);
    const branch = selectBranch(branches, selector);
    return branch ? renderMessage(branch.message, params, locale) : `{${expression}}`;
  }

  if (type === 'number') {
    const numeric = typeof rawValue === 'number' ? rawValue : Number(rawValue);
    if (!Number.isFinite(numeric))
      return rawValue === undefined || rawValue === null ? '' : String(rawValue);
    if (style === 'percent') return formatLocalePercent(numeric, locale);
    if (style === 'integer') {
      return formatLocaleNumber(numeric, locale, { maximumFractionDigits: 0 });
    }
    return normalizeForNumber(formatLocaleNumber(numeric, locale));
  }

  if (type === 'date') {
    return formatDateTime(rawValue, locale, style || 'short', false);
  }

  if (type === 'time') {
    return formatDateTime(rawValue, locale, style || 'short', true);
  }

  // Unknown format type: degrade to the raw argument rather than throwing.
  if (rawValue === undefined || rawValue === null) return `{${name}}`;
  return String(rawValue);
}

function renderMessage(
  template: string,
  params: IcuParams,
  locale: SupportedLocale,
  pluralCount?: number,
): string {
  let result = '';
  let cursor = 0;
  while (cursor < template.length) {
    const char = template[cursor];
    // `#` is only special inside a plural branch; escaped as ''#'' is out of scope.
    if (char === '#' && pluralCount !== undefined) {
      result += formatLocaleNumber(pluralCount, locale);
      cursor++;
      continue;
    }
    if (char === '{') {
      const block = readBraceBlock(template, cursor);
      if (!block) {
        result += template.slice(cursor);
        break;
      }
      result += formatExpression(block.content, params, locale);
      cursor = block.end;
      continue;
    }
    if (char === '}') {
      // Stray closing brace: keep it verbatim.
      result += char;
      cursor++;
      continue;
    }
    result += char;
    cursor++;
  }
  return result;
}

/**
 * Format an ICU message string for a locale. Returns the template unchanged on
 * any structural error, so a broken translation falls back visibly instead of
 * crashing a render or corrupting a payload.
 */
export function formatIcuMessage(
  template: string,
  params: IcuParams = {},
  locale: SupportedLocale = DEFAULT_LOCALE,
): string {
  if (typeof template !== 'string') return '';
  if (!template.includes('{') && !template.includes('#')) return template;
  try {
    return renderMessage(template, params, locale);
  } catch {
    return template;
  }
}

/** Parse a plural/select message to verify branch structure (used by tests). */
export function parseIcuBranches(message: string): Branch[] | null {
  return parseBranches(message);
}
