import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const SCRIPT = resolve(ROOT, 'scripts/check-headers.mjs');
const MODULE_URL = pathToFileURL(SCRIPT).href;
const HEADERS = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8');

function evaluateModule<T>(expression: string, fixture: unknown): T {
  const code = `import * as mod from ${JSON.stringify(MODULE_URL)};
const input = ${JSON.stringify(fixture)};
const output = (${expression})(mod, input);
process.stdout.write(JSON.stringify(output));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(output) as T;
}

describe('web security headers', () => {
  it('accepts the checked-in public/_headers file', () => {
    const result = evaluateModule<{ problems: string[] }>(
      '(mod, input) => ({ problems: mod.inspect(input.text).problems })',
      { text: HEADERS },
    );
    expect(result.problems).toEqual([]);
  });

  it('keeps AdSense origins only on guide pages through the per-path CSP split', () => {
    const result = evaluateModule<{
      app: Record<string, string>;
      guide: Record<string, string>;
      guideIndex: Record<string, string>;
    }>(
      `(mod, input) => {
        const rules = mod.parseHeadersFile(input.text);
        const pick = (pathname) => Object.fromEntries(mod.effectiveHeaders(rules, pathname));
        return {
          app: pick('/'),
          guide: pick('/guides/pomodoro-technique.html'),
          guideIndex: pick('/guides/'),
        };
      }`,
      { text: HEADERS },
    );

    expect(result.app['content-security-policy']).not.toContain('googlesyndication.com');
    expect(result.app['content-security-policy']).not.toContain('doubleclick.net');
    expect(result.app['content-security-policy']).not.toContain('fundingchoicesmessages');
    expect(result.app['content-security-policy']).toContain("'unsafe-inline'");
    expect(result.app['x-frame-options']).toBe('DENY');
    expect(result.app['x-content-type-options']).toBe('nosniff');

    expect(result.guide['content-security-policy']).toContain('pagead2.googlesyndication.com');
    expect(result.guide['content-security-policy']).toContain('googleads.g.doubleclick.net');
    expect(result.guide['content-security-policy']).toContain("'unsafe-inline'");
    expect(result.guide['content-security-policy']).not.toContain(', default-src');
    expect(result.guide['content-security-policy']).not.toContain('hcaptcha.com');
    expect(result.guide['x-frame-options']).toBe('DENY');
    expect(result.guide['strict-transport-security']).toContain('max-age=31536000');
    expect(result.guideIndex['content-security-policy']).toBe(
      result.guide['content-security-policy'],
    );
  });

  it('reports a missing guide rule, a joined CSP and AdSense leaking into the app policy', () => {
    const missingGuide = evaluateModule<{ problems: string[] }>(
      '(mod, input) => ({ problems: mod.inspect(input.text).problems })',
      { text: HEADERS.replace(/\n\/guides\/\*[\s\S]*$/, '\n') },
    );
    expect(missingGuide.problems).toContain(
      'there is no /guides/* rule, so guide pages would inherit the app CSP and lose AdSense',
    );

    const joinedCsp = evaluateModule<{ problems: string[] }>(
      '(mod, input) => ({ problems: mod.inspect(input.text).problems })',
      { text: HEADERS.replace('  ! Content-Security-Policy\n', '') },
    );
    expect(
      joinedCsp.problems.some((problem) => problem.includes('joined from multiple rules')),
    ).toBe(true);

    const leakedAdsense = evaluateModule<{ problems: string[] }>(
      '(mod, input) => ({ problems: mod.inspect(input.text).problems })',
      {
        text: HEADERS.replace(
          "script-src 'self' 'unsafe-inline'",
          "script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com",
        ),
      },
    );
    expect(
      leakedAdsense.problems.some((problem) =>
        problem.includes('app script-src allows AdSense-only origin googlesyndication.com'),
      ),
    ).toBe(true);

    const longLine = evaluateModule<{ problems: string[] }>(
      '(mod, input) => ({ problems: mod.inspect(input.text).problems })',
      { text: `${HEADERS}\n# ${'x'.repeat(2100)}\n` },
    );
    expect(longLine.problems.some((problem) => problem.includes('rule line is'))).toBe(true);
  });

  it('applies Cloudflare header joining and detach rules in file order', () => {
    const result = evaluateModule<{
      joined: Record<string, string>;
      detached: Record<string, string>;
    }>(
      `(mod, input) => {
        const rules = mod.parseHeadersFile(input.text);
        return {
          joined: Object.fromEntries(mod.effectiveHeaders(rules, '/x')),
          detached: Object.fromEntries(mod.effectiveHeaders(rules, '/y')),
        };
      }`,
      {
        text: [
          '/*',
          '  X-Test: one',
          '/x',
          '  X-Test: two',
          '/y',
          '  ! X-Test',
          '  X-Test: three',
          '',
        ].join('\n'),
      },
    );
    expect(result.joined['x-test']).toBe('one, two');
    expect(result.detached['x-test']).toBe('three');
  });
});
