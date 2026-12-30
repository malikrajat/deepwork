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
  document.querySelectorAll('script[data-deepwork-analytics]').forEach((node) => node.remove());
});

describe('installWebAnalytics', () => {
  it('injects GA4 directly once in the website build without a GTM container', () => {
    installWebAnalytics();
    installWebAnalytics();

    const scripts = document.querySelectorAll<HTMLScriptElement>('script[data-deepwork-analytics]');
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=G-L6WB5FHKPQ');
    expect(document.querySelector('script[src*="gtm.js"]')).toBeNull();
    expect(Array.isArray(scope.dataLayer)).toBe(true);
    expect(typeof scope.gtag).toBe('function');
    scope.gtag?.('event', 'test');
    // consent default + js bootstrap + config + the event pushed by the test.
    expect(scope.dataLayer?.length).toBe(4);
    expect(Array.from(scope.dataLayer?.[0] as ArrayLike<unknown>)).toEqual([
      'consent',
      'default',
      expect.objectContaining({ analytics_storage: 'denied', ad_storage: 'denied' }),
    ]);
    expect(Array.from(scope.dataLayer?.[2] as ArrayLike<unknown>)).toEqual([
      'config',
      'G-L6WB5FHKPQ',
      expect.objectContaining({
        send_page_view: true,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      }),
    ]);
  });

  it('never loads analytics inside the packaged desktop app', () => {
    scope.__TAURI_INTERNALS__ = {};
    installWebAnalytics();

    expect(document.querySelector('script[data-deepwork-analytics]')).toBeNull();
    expect(scope.dataLayer).toBeUndefined();
    expect(scope.gtag).toBeUndefined();
  });
});
