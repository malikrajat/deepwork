import { describe, expect, it } from 'vitest';
import { isAllowedExternalUrl } from '../../src/app/core/services/external-link.service';

describe('isAllowedExternalUrl', () => {
  it('allows the three schemes the Rust opener allows', () => {
    expect(isAllowedExternalUrl('https://rajatmalik.dev/')).toBe(true);
    expect(isAllowedExternalUrl('http://localhost:4999/path')).toBe(true);
    expect(isAllowedExternalUrl('mailto:contact@rajatmalik.dev')).toBe(true);
  });

  it('refuses script, local-file and control-character URLs', () => {
    for (const url of [
      '',
      '   ',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///C:/Windows/System32/calc.exe',
      'vbscript:msgbox(1)',
      'https://example.com/\nnext',
      'not a url',
    ]) {
      expect(isAllowedExternalUrl(url), url).toBe(false);
    }
  });
});
