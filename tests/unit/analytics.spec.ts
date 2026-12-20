import { afterEach, describe, expect, it } from 'vitest';
import { installWebAnalytics } from '../../src/analytics';

interface AnalyticsGlobals {
  __TAURI_INTERNALS__?: unknown;
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
}

const scope = globalThis as unknown as AnalyticsGlobals;

afterEach(() => {
  delete scope.__TAURI_INTERNALS__;
  delete scope.dataLayer;
  delete scope.gtag;
  document.querySelectorAll('script[data-deepwork-gtm]').forEach((node) => node.remove());
});

describe('installWebAnalytics', () => {
  it('injects GTM once in the website build', () => {
    installWebAnalytics();
    installWebAnalytics();

    const scripts = document.querySelectorAll<HTMLScriptElement>('script[data-deepwork-gtm]');
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-PNJRG4WR');
    expect(Array.isArray(scope.dataLayer)).toBe(true);
    expect(typeof scope.gtag).toBe('function');
    scope.gtag?.('event', 'test');
    // consent default + js bootstrap + the event pushed by the test.
    expect(scope.dataLayer?.length).toBe(3);
    expect(Array.from(scope.dataLayer?.[0] as ArrayLike<unknown>)).toEqual([
      'consent',
      'default',
      expect.objectContaining({ analytics_storage: 'denied', ad_storage: 'denied' }),
    ]);
  });

  it('never loads analytics inside the packaged desktop app', () => {
    scope.__TAURI_INTERNALS__ = {};
    installWebAnalytics();

    expect(document.querySelector('script[data-deepwork-gtm]')).toBeNull();
    expect(scope.dataLayer).toBeUndefined();
    expect(scope.gtag).toBeUndefined();
  });
});
