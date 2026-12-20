/**
 * Journal entries are rich text, stored as HTML.
 *
 * The editor writes markup, but every row written before the editor existed is
 * plain text and those rows are not migrated — so the two have to be told apart
 * on read, and every reader of an entry (the page, the reader pane, the search
 * box, Analytics) has to agree on what the string means. That agreement lives
 * here: `journalHtml` for anything that renders an entry, `journalText` for
 * anything that counts, searches or summarises one.
 *
 * Storing HTML also moves the XSS question: the editor produces markup that a
 * validator like `noXss` would reject outright (a link is `javascript:`-free
 * but an `<a>` tag is still a tag). Rendering is safe regardless — the template
 * binds through Angular's own sanitizer — but content is also assigned to a
 * `contenteditable` element, where an `onerror` attribute would run. So markup
 * is cleaned at the two doors it enters by: load and save.
 */

/** A tag that only ever appears in markup, never in a plain-text entry. */
const HTML_TAG =
  /<\/?(?:p|div|br|span|strong|b|em|i|u|s|strike|del|ins|h[1-6]|ul|ol|li|blockquote|pre|code|a|img|hr|font|mark|sub|sup|figure|figcaption|table|thead|tbody|tr|td|th)\b[^>]*>/i;

/** True when the stored string is markup rather than the pre-editor plain text. */
export function looksLikeHtml(content: string): boolean {
  return HTML_TAG.test(content);
}

function escapeChar(char: string): string {
  switch (char) {
    case '&':
      return '&amp;';
    case '<':
      return '&lt;';
    case '>':
      return '&gt;';
    case '"':
      return '&quot;';
    case "'":
      return '&#39;';
    default:
      return char;
  }
}

/** Escapes text so it renders as itself inside an HTML document. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, escapeChar);
}

const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['ndash', '–'],
  ['mdash', '—'],
  ['hellip', '…'],
  ['lsquo', '‘'],
  ['rsquo', '’'],
  ['ldquo', '“'],
  ['rdquo', '”'],
  ['times', '×'],
  ['copy', '©'],
  ['reg', '®'],
]);

/** Turns `&amp;`, `&#8212;` and the rest back into the characters they stand for. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (match: string, body: string) => {
    if (body.startsWith('#')) {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES.get(body.toLowerCase()) ?? match;
  });
}

/**
 * Journal-sanitiser policy.
 *
 * The previous implementation was a set of regular expressions. Regexes cannot
 * safely parse HTML: an entity without a trailing semicolon, a slash between
 * attributes, or a mutation-XSS round trip can slip past a pattern that looks
 * correct. The boundary is now a real HTML parse (DOMParser) followed by an
 * allowlist walk and re-serialization. Only the tags, attributes and CSS
 * properties listed here can survive, and every URL goes through a scheme
 * allowlist after the parser has already decoded entities.
 */
const ALLOWED_TAGS = new Set([
  'p',
  'div',
  'br',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'a',
  'img',
  'hr',
  'font',
  'mark',
  'sub',
  'sup',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
]);

/** Elements removed together with everything inside them. */
const DROPPED_WITH_CONTENT = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'object',
  'iframe',
  'svg',
  'math',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'optgroup',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'frame',
  'frameset',
  'applet',
]);

/** Attributes allowed per tag (style is handled separately, globally). */
const ALLOWED_ATTRS: Record<string, ReadonlySet<string>> = {
  a: new Set(['href', 'title']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  font: new Set(['color', 'face', 'size']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign', 'scope']),
  ol: new Set(['start', 'type', 'reversed']),
  li: new Set(['value']),
  p: new Set(['align']),
  div: new Set(['align']),
  h1: new Set(['align']),
  h2: new Set(['align']),
  h3: new Set(['align']),
  h4: new Set(['align']),
  h5: new Set(['align']),
  h6: new Set(['align']),
};

const ALLOWED_GLOBAL_ATTRS = new Set(['title', 'dir', 'lang', 'style']);

/** CSS properties the editor writes for formatting. Nothing that can fetch or position. */
const ALLOWED_CSS_PROPERTIES = new Set([
  'color',
  'background-color',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'font-variant',
  'text-decoration',
  'text-decoration-color',
  'text-decoration-line',
  'text-align',
  'text-indent',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'white-space',
  'vertical-align',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-color',
  'border-style',
  'border-width',
  'border-radius',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'width',
  'height',
  'max-width',
  'min-width',
  'max-height',
  'min-height',
  'float',
  'clear',
]);

/** Any CSS function that can load a URL, evaluate an expression or reference attributes. */
const UNSAFE_CSS_VALUE =
  /(?:url|image-set|cross-fade|element|paint|expression|var|attr|env|-webkit-image-set)\s*\(|javascript\s*:|@import|behavior\s*:|-moz-binding/i;

const LINK_SCHEMES = new Set(['http', 'https', 'mailto']);
const IMAGE_SCHEMES = new Set(['http', 'https']);

/** True when the browser/JS environment can parse HTML into an inert document. */
function canParseHtml(): boolean {
  return typeof DOMParser !== 'undefined';
}

/**
 * Validates an attribute URL after the HTML parser has decoded entities and
 * null bytes. Returns null for anything outside the allowlist, including
 * `javascript:`, `vbscript:`, `data:` and unknown schemes. Relative URLs are
 * permitted because they cannot introduce a new scheme.
 */
function safeUrl(raw: string, schemes: ReadonlySet<string>): string | null {
  // Browsers ignore ASCII control characters and whitespace inside a scheme.
  // eslint-disable-next-line no-control-regex -- control characters are what the URL parser strips
  const withoutControls = raw.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  if (!withoutControls) return null;
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(withoutControls);
  if (!match) return withoutControls;
  return schemes.has(match[1].toLowerCase()) ? withoutControls : null;
}

/** Keeps only allowlisted CSS declarations whose parsed values cannot fetch or execute. */
function sanitizeStyleAttribute(element: HTMLElement): string | null {
  const style = element.style;
  const safe: string[] = [];
  for (let index = 0; index < style.length; index++) {
    const property = style[index];
    if (!ALLOWED_CSS_PROPERTIES.has(property)) continue;
    const value = style.getPropertyValue(property).trim();
    if (!value || UNSAFE_CSS_VALUE.test(value)) continue;
    safe.push(`${property}: ${value}${style.getPropertyPriority(property) ? ' !important' : ''}`);
  }
  return safe.length ? safe.join('; ') : null;
}

/** True when the attribute's value is harmless formatting metadata. */
function sanitizeFontColor(raw: string): string | null {
  const value = raw.trim();
  return /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%/]+\)|hsla?\([\d\s.,%/deg]+\))$/i.test(value)
    ? value
    : null;
}

/** Rebuilds an element's attribute list from the allowlist, dropping everything else. */
function sanitizeAttributes(source: Element, target: Element, tag: string): void {
  const tagAttrs = ALLOWED_ATTRS[tag];
  const styleValue = sanitizeStyleAttribute(source as HTMLElement);
  for (const attr of [...source.attributes]) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on') || name === 'style') continue;
    if (!ALLOWED_GLOBAL_ATTRS.has(name) && !tagAttrs?.has(name)) continue;

    let value: string | null = attr.value;
    if (name === 'href') value = safeUrl(attr.value, LINK_SCHEMES);
    else if (name === 'src') value = safeUrl(attr.value, IMAGE_SCHEMES);
    else if (name === 'color' && tag === 'font') value = sanitizeFontColor(attr.value);
    else if (name === 'width' || name === 'height' || name === 'colspan' || name === 'rowspan') {
      value = /^\d{1,5}%?$/.test(attr.value.trim()) ? attr.value.trim() : null;
    } else if (name === 'value' || name === 'start') {
      value = /^-?\d{1,6}$/.test(attr.value.trim()) ? attr.value.trim() : null;
    } else if (name === 'scope') {
      value = /^(row|col|rowgroup|colgroup)$/i.test(attr.value.trim()) ? attr.value.trim() : null;
    } else if (name === 'dir') {
      value = /^(ltr|rtl|auto)$/i.test(attr.value.trim()) ? attr.value.trim() : null;
    }

    if (value !== null) target.setAttribute(name, value);
    // An unsafe link loses its href rather than keeping javascript: under a
    // placeholder; the anchor remains readable text. `href="#"` is used only
    // for links so existing middle-click/underline styling stays predictable.
    else if (name === 'href') target.setAttribute('href', '#');
  }
  if (styleValue) target.setAttribute('style', styleValue);
  if (tag === 'a' && target.hasAttribute('href')) {
    target.setAttribute('rel', 'noopener noreferrer nofollow');
  }
}

function cleanChildren(source: ParentNode, target: ParentNode): void {
  for (const node of [...source.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      target.appendChild(target.ownerDocument!.createTextNode(node.nodeValue ?? ''));
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue; // comments, processing instructions

    const element = node as Element;
    const tag = element.localName.toLowerCase();
    if (DROPPED_WITH_CONTENT.has(tag)) continue;

    if (!ALLOWED_TAGS.has(tag)) {
      // Unknown benign wrapper: keep its text/children, drop the wrapper itself.
      cleanChildren(element, target);
      continue;
    }

    const clean = target.ownerDocument!.createElement(tag);
    sanitizeAttributes(element, clean, tag);
    cleanChildren(element, clean);
    target.appendChild(clean);
  }
}

/**
 * Removes the markup that must never reach the DOM: script-bearing elements,
 * inline event handlers, unsafe URLs, and CSS that fetches or executes.
 * Formatting — including colour and highlighting — is left untouched.
 *
 * Parsing happens in an inert document created by DOMParser, so nothing in the
 * input executes or starts loading while the allowlist walk runs.
 */
export function sanitizeJournalHtml(html: string): string {
  if (!html) return '';
  if (!canParseHtml()) return escapeHtml(html.replace(/<[^>]*>/g, ''));

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const output = parsed.createElement('div');
  cleanChildren(parsed.body ?? parsed.documentElement, output);
  return output.innerHTML;
}

/** Paragraph breaks, and the tags that end a line of their own. */
const LINE_BREAK = /<\s*br\s*\/?\s*>/gi;
const BLOCK_END =
  /<\s*\/\s*(?:p|div|h[1-6]|li|blockquote|pre|tr|table|ul|ol|figure|figcaption)\s*>/gi;

/** Blocks whose text must not be counted when an entry is read as plain words. */
const TEXT_DROPPED_BLOCKS =
  /<\s*(script|style|noscript|template|object|iframe|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

/**
 * The stored entry as markup that can be edited or rendered.
 *
 * Plain-text rows become paragraphs, so the line breaks the writer typed
 * survive the trip into a `contenteditable` element, which would otherwise
 * collapse them into one run-on line.
 */
export function journalHtml(content: string): string {
  if (!content.trim()) return '';
  if (looksLikeHtml(content)) return sanitizeJournalHtml(content);

  return content
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** The stored entry as readable text: no tags, entities decoded, lines kept. */
export function journalText(content: string): string {
  if (!content) return '';
  if (!looksLikeHtml(content)) return content;

  return decodeEntities(
    content
      .replace(TEXT_DROPPED_BLOCKS, '')
      .replace(LINE_BREAK, '\n')
      .replace(BLOCK_END, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Words in a run of plain text, by the same rule the analytics use. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** One line of plain text, cut to `max` characters, for a list row. */
export function snippet(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}...` : flat;
}
