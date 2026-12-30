#!/usr/bin/env node
/**
 * Checks the security headers the web build publishes, before and after
 * deployment.
 *
 * The headers themselves live in [`public/_headers`](../public/_headers), which
 * Cloudflare Pages reads from the root of the deployed output. Nothing in the
 * app fails when that file is deleted, renamed, or loses a line - the site keeps
 * working and the browser quietly stops protecting its visitors - so this check
 * exists to make the loss loud. It is also the one place that answers "are the
 * headers live?", which a browser alone cannot do quickly.
 *
 * The file has two rules: `/*` is the strict policy for the Angular app, and
 * `/guides/*` detaches that CSP and replaces it with the AdSense-capable policy
 * for the static guide articles. This script evaluates the rules in file order
 * with Cloudflare Pages' combination/detach semantics, so a missing detach (which
 * would join two CSP headers) or an AdSense origin leaking into the app policy
 * fails the check.
 *
 * Usage:
 *
 *   node scripts/check-headers.mjs                     # the file, and the build copy
 *   node scripts/check-headers.mjs --url <address>     # the deployed site as well
 *
 * `npm run check:headers` and `npm run check:headers -- --url https://...` are
 * the same two commands. The first form runs in CI after the build; the second is
 * for the five minutes after a deployment, or after changing a Pages setting.
 */
import { existsSync, readFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Where the headers are written, and where the build puts them. */
const SOURCE = join(ROOT, 'public', '_headers');
const BUILT = join(ROOT, 'dist', 'deepwork', 'browser', '_headers');

/**
 * The shortest HSTS lifetime worth having. A year is the usual recommendation,
 * and anything shorter than the 18 weeks a browser keeps a cached entry is
 * mostly decoration.
 */
const MIN_HSTS_MAX_AGE = 31_536_000;

/** Cloudflare Pages' documented per-line limit for `_headers`. */
const MAX_HEADER_LINE = 2000;

/** A representative guide article for evaluating the `/guides/*` rule. */
const GUIDE_SAMPLE_PATH = '/guides/pomodoro-technique.html';

/**
 * Origins that belong only to the guide pages' AdSense policy. The app policy
 * must not allow any of them in script-src or frame-src.
 */
const ADS_ONLY_ORIGINS = [
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'doubleclick.net',
  'adtrafficquality.google',
  'fundingchoicesmessages.google.com',
];

/**
 * What every response must carry, and how each value is judged.
 *
 * The checks are narrow on purpose: they ask whether the header is there and
 * whether it says the safe thing, not whether it matches one exact string. A
 * deployment may legitimately gain another allowed origin - a new analytics
 * vendor, a moved captcha host - without the check arguing with it.
 */
const REQUIRED = [
  {
    name: 'strict-transport-security',
    label: 'Strict-Transport-Security',
    check(value) {
      const maxAge = /max-age=(\d+)/i.exec(value)?.[1];
      if (!maxAge) return 'has no max-age';
      if (Number(maxAge) < MIN_HSTS_MAX_AGE) {
        return `max-age is ${maxAge}; it should be at least ${MIN_HSTS_MAX_AGE}`;
      }
      return null;
    },
  },
  {
    name: 'content-security-policy',
    label: 'Content-Security-Policy',
    check(value) {
      const directives = parseCsp(value);

      for (const required of ['default-src', 'script-src', 'object-src', 'frame-ancestors']) {
        if (!directives.has(required)) return `has no ${required}`;
      }
      if (!directives.get('object-src').includes("'none'")) {
        return "object-src is not 'none'";
      }
      if (value.includes("'unsafe-eval'")) return "allows 'unsafe-eval'";

      // A bare `*` in any source list is the one entry that turns the allowlist
      // back into "anything", which is the failure this file exists to prevent.
      for (const [name, sources] of directives) {
        if (sources.includes('*')) return `${name} allows every origin (*)`;
      }
      return null;
    },
  },
  {
    name: 'x-frame-options',
    label: 'X-Frame-Options',
    check(value) {
      return /^(sameorigin|deny)$/i.test(value.trim()) ? null : `is "${value}"`;
    },
  },
  {
    name: 'permissions-policy',
    label: 'Permissions-Policy',
    check(value) {
      // These three have no use in this app, so each must be switched off for
      // every origin rather than inherited from the browser's default.
      for (const feature of ['camera', 'microphone', 'geolocation']) {
        if (!new RegExp(`(^|,)\\s*${feature}\\s*=\\s*\\(\\s*\\)`).test(value)) {
          return `does not disable ${feature}`;
        }
      }
      return null;
    },
  },
];

function parseCsp(value) {
  return new Map(
    value
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => !!name)
      .map(([name, ...sources]) => [name.toLowerCase(), sources]),
  );
}

/**
 * The rules in a `_headers` file: a path pattern, then the headers under it.
 *
 * The format is Cloudflare Pages' own: a line that is not indented starts a new
 * rule, and each indented line belongs to it. `#` lines are comments, blank lines
 * are ignored, and `! Header-Name` records a detach that removes a header added
 * by an earlier matching rule. Entries are kept in file order so effective
 * headers can be evaluated exactly as Pages applies them.
 */
export function parseHeadersFile(text) {
  const rules = [];
  let current = null;

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;

    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), entries: [] };
      rules.push(current);
      continue;
    }

    if (!current) throw new Error(`a header is indented above any rule: "${line.trim()}"`);
    const trimmed = line.trim();
    if (trimmed.startsWith('!')) {
      const name = trimmed.slice(1).trim().toLowerCase();
      if (!name) throw new Error(`a detach line has no header name: "${trimmed}"`);
      current.entries.push({ name, detach: true });
      continue;
    }
    const colon = line.indexOf(':');
    if (colon === -1) throw new Error(`a header line has no colon: "${line.trim()}"`);
    current.entries.push({
      name: line.slice(0, colon).trim().toLowerCase(),
      value: line.slice(colon + 1).trim(),
      detach: false,
    });
  }

  return rules;
}

function patternMatches(pattern, pathname) {
  if (pattern === pathname) return true;
  if (!pattern.includes('*')) return false;
  const escaped = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('.*')}$`).test(pathname);
}

/**
 * The headers Cloudflare Pages would send for `pathname`.
 *
 * Every matching rule applies in file order; a repeated header name is joined
 * with a comma, and a `! Name` detach removes what earlier rules added before a
 * later value can be set. That is the documented Pages behaviour and is why the
 * guide rule must detach Content-Security-Policy rather than merely repeat it.
 */
export function effectiveHeaders(rules, pathname) {
  const headers = new Map();
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, pathname)) continue;
    for (const entry of rule.entries) {
      if (entry.detach) {
        headers.delete(entry.name);
        continue;
      }
      const previous = headers.get(entry.name);
      headers.set(entry.name, previous === undefined ? entry.value : `${previous}, ${entry.value}`);
    }
  }
  return headers;
}

/**
 * Validates the site-wide app policy and the `/guides/*` override.
 */
export function inspect(text) {
  const problems = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.length > MAX_HEADER_LINE) {
      problems.push(
        `a rule line is ${line.length} characters; Pages allows at most ${MAX_HEADER_LINE}`,
      );
    }
  }

  let rules;
  try {
    rules = parseHeadersFile(text);
  } catch (error) {
    return { problems: [error instanceof Error ? error.message : String(error)] };
  }
  if (!rules.some((rule) => rule.pattern === '/*')) {
    return { problems: ['there is no /* rule, so no header is applied site-wide'] };
  }

  const appHeaders = effectiveHeaders(rules, '/');
  for (const { name, label, check } of REQUIRED) {
    if (!appHeaders.has(name)) {
      problems.push(`${label} is missing on /*`);
      continue;
    }
    const reason = check(appHeaders.get(name));
    if (reason) problems.push(`${label} ${reason} on /*`);
  }

  const appCsp = appHeaders.get('content-security-policy') ?? '';
  if (appCsp) {
    if (/,\s*default-src\b/.test(appCsp)) {
      problems.push('the app Content-Security-Policy is joined from multiple rules');
    }
    const appDirectives = parseCsp(appCsp);
    const appScript = appDirectives.get('script-src') ?? [];
    const appFrame = appDirectives.get('frame-src') ?? [];
    for (const origin of ADS_ONLY_ORIGINS) {
      if (appScript.some((source) => source.includes(origin))) {
        problems.push(`app script-src allows AdSense-only origin ${origin}`);
      }
      if (appFrame.some((source) => source.includes(origin))) {
        problems.push(`app frame-src allows AdSense-only origin ${origin}`);
      }
    }
  }

  if (!rules.some((rule) => rule.pattern === '/guides/*')) {
    problems.push(
      'there is no /guides/* rule, so guide pages would inherit the app CSP and lose AdSense',
    );
  }
  const guideHeaders = effectiveHeaders(rules, GUIDE_SAMPLE_PATH);
  for (const { name, label, check } of REQUIRED) {
    if (!guideHeaders.has(name)) {
      problems.push(`${label} is missing on ${GUIDE_SAMPLE_PATH}`);
      continue;
    }
    const reason = check(guideHeaders.get(name));
    if (reason) problems.push(`${label} ${reason} on ${GUIDE_SAMPLE_PATH}`);
  }
  const guideCsp = guideHeaders.get('content-security-policy') ?? '';
  if (guideCsp) {
    if (/,\s*default-src\b/.test(guideCsp)) {
      problems.push(
        'the guide Content-Security-Policy is joined from multiple rules; detach it before overriding',
      );
    }
    const guideDirectives = parseCsp(guideCsp);
    const guideScript = guideDirectives.get('script-src') ?? [];
    const guideFrame = guideDirectives.get('frame-src') ?? [];
    if (!guideScript.includes("'unsafe-inline'")) {
      problems.push('guide script-src does not allow the inline AdSense/JSON-LD scripts');
    }
    if (!guideScript.some((source) => source.includes('pagead2.googlesyndication.com'))) {
      problems.push('guide script-src is missing pagead2.googlesyndication.com');
    }
    if (!guideFrame.some((source) => source.includes('googleads.g.doubleclick.net'))) {
      problems.push('guide frame-src is missing googleads.g.doubleclick.net');
    }
  }

  return { problems };
}

/** Print one checked thing and what came of it. */
function report(what, problems) {
  if (problems.length === 0) {
    console.log(`✓ ${what}`);
    return true;
  }
  console.error(`✗ ${what}`);
  for (const problem of problems) console.error(`    ${problem}`);
  return false;
}

/**
 * Read one URL's response headers, following up to five redirects.
 *
 * `node:https` rather than `fetch`: the global fetch keeps a socket pool alive
 * for a few seconds after the response, and this script ends with an exit code.
 * On Windows, exiting while that pool is still closing trips an assertion inside
 * libuv - an exit status that says nothing about the headers. A one-shot request
 * with `agent: false` closes its socket with the response.
 */
function readHeaders(url, redirects = 0) {
  return new Promise((resolvePromise, reject) => {
    const get = url.startsWith('https:') ? httpsGet : httpGet;
    const request = get(
      url,
      { agent: false, headers: { 'user-agent': 'deepwork-check-headers' } },
      (response) => {
        const location = response.headers.location;
        if (response.statusCode >= 300 && response.statusCode < 400 && location && redirects < 5) {
          response.resume();
          resolvePromise(readHeaders(new URL(location, url).href, redirects + 1));
          return;
        }
        response.resume();
        resolvePromise({ status: response.statusCode, headers: response.headers });
      },
    );

    request.setTimeout(15_000, () => request.destroy(new Error('the request timed out')));
    request.on('error', reject);
  });
}

async function main() {
  let healthy = true;

  if (!existsSync(SOURCE)) {
    console.error(`✗ ${SOURCE} does not exist - the site would be published without its headers.`);
    process.exit(1);
  }

  const sourceText = readFileSync(SOURCE, 'utf8');
  healthy = report('public/_headers', inspect(sourceText).problems) && healthy;

  // The build copies `public/` verbatim, so a stale or missing copy means the
  // deployed artefact is not the one this file describes. No build present is
  // fine - `npm run check:headers` is allowed to run before one exists.
  if (existsSync(BUILT)) {
    const builtText = readFileSync(BUILT, 'utf8');
    const problems = builtText === sourceText ? [] : ['differs from public/_headers'];
    healthy = report('dist/deepwork/browser/_headers', problems) && healthy;
  } else if (existsSync(join(ROOT, 'dist', 'deepwork', 'browser', 'index.html'))) {
    healthy =
      report('dist/deepwork/browser/_headers', ['is missing from a build that exists']) && healthy;
  }

  const urlFlag = process.argv.indexOf('--url');
  const url =
    urlFlag !== -1
      ? process.argv[urlFlag + 1]
      : process.argv.find((arg) => arg.startsWith('--url='))?.slice(6);

  if (url) {
    let response;
    try {
      response = await readHeaders(url);
    } catch (cause) {
      console.error(`✗ ${url}`);
      console.error(`    could not be fetched: ${cause instanceof Error ? cause.message : cause}`);
      process.exit(1);
    }

    const problems = [];
    for (const { name, label, check } of REQUIRED) {
      const header = response.headers[name];
      const value = Array.isArray(header) ? header.join(', ') : header;
      if (!value) {
        problems.push(`${label} is missing`);
        continue;
      }
      const reason = check(value);
      if (reason) problems.push(`${label} ${reason}`);
    }

    // A cache in front of the site can answer with the previous deployment's
    // headers, which is worth naming rather than mistaking for a configuration
    // mistake.
    const cache = response.headers['cf-cache-status'];
    const status = response.status;
    healthy =
      report(`${url} (HTTP ${status}${cache ? `, cf-cache-status: ${cache}` : ''})`, problems) &&
      healthy;
  }

  if (!healthy) {
    console.error('\nThe web build would ship without the headers its visitors are promised.');
    process.exitCode = 1;
  } else {
    console.log('\nEvery security header is in place.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
