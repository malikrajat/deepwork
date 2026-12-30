#!/usr/bin/env node
/**
 * Checks relative links and same-document anchors in the project's Markdown.
 *
 * External URLs are left alone (no network calls in CI). For local targets the
 * script verifies the file exists and, when the target is Markdown, that the
 * `#fragment` matches a heading slug. Fenced code blocks, inline code and HTML
 * comments are ignored so examples do not become false links.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function markdownFiles() {
  const files = ['README.md', 'SETUP.md', 'THIRD_PARTY_NOTICES.md'];
  const walk = (dir, filter) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) walk(full, filter);
      else if (filter(entry, full)) files.push(relative(ROOT, full).replaceAll('\\', '/'));
    }
  };
  walk(join(ROOT, 'docs'), (name) => name.endsWith('.md'));
  walk(join(ROOT, 'specs'), (name) => name.endsWith('.md'));
  return [...new Set(files)];
}

function stripIgnored(markdown) {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^```[\s\S]*?^```/gm, '')
    .replace(/^~~~[\s\S]*?^~~~/gm, '')
    .replace(/`[^`\n]*`/g, '');
}

function slugify(heading) {
  return heading
    .replace(/<[^>]+>/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const headingCache = new Map();
function anchorsFor(file) {
  if (headingCache.has(file)) return headingCache.get(file);
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const anchors = new Set();
  const seen = new Map();
  for (const line of source.split('\n')) {
    const match = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slugify(stripIgnored(match[1]));
    if (!base) continue;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  headingCache.set(file, anchors);
  return anchors;
}

const errors = [];
let checked = 0;
for (const file of markdownFiles()) {
  const full = join(ROOT, file);
  if (!existsSync(full)) continue;
  const source = stripIgnored(readFileSync(full, 'utf8').replace(/\r\n/g, '\n'));
  const linkPattern = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+["'][^"']*["'])?\s*\)/g;
  for (const match of source.matchAll(linkPattern)) {
    const rawTarget = (match[1] ?? match[2] ?? '').trim();
    if (!rawTarget) continue;
    if (/^(?:https?:|mailto:|tel:|data:|javascript:|#)/i.test(rawTarget)) {
      if (rawTarget.startsWith('#') && rawTarget.length > 1) {
        const anchor = decodeURIComponent(rawTarget.slice(1).toLowerCase());
        checked++;
        if (!anchorsFor(full).has(anchor)) {
          errors.push(`${file}: missing anchor #${rawTarget.slice(1)}`);
        }
      }
      continue;
    }
    const [targetPart, fragment] = rawTarget.split('#');
    let target = targetPart;
    try {
      target = decodeURIComponent(targetPart);
    } catch {
      // leave malformed escapes to fail the existence check below
    }
    const resolved = resolve(dirname(full), target);
    checked++;
    if (!existsSync(resolved)) {
      errors.push(`${file}: missing link target ${rawTarget}`);
      continue;
    }
    if (fragment && extname(resolved).toLowerCase() === '.md') {
      const anchor = decodeURIComponent(fragment).toLowerCase();
      if (!anchorsFor(resolved).has(anchor)) {
        errors.push(`${file}: missing anchor #${fragment} in ${relative(ROOT, resolved)}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`Broken Markdown links/anchors (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`Every relative Markdown link and anchor resolves (${checked} checked).`);
