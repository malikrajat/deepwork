/**
 * Web-only analytics bootstrap.
 *
 * The SPA's Google Analytics 4 measurement tag belongs to the published website
 * build only. The packaged desktop app is a local-first application whose
 * documentation promises no telemetry, so nothing here runs when the Tauri
 * runtime marker is present. Keeping the decision in one small module (instead
 * of an inline script in `index.html`) also lets the desktop CSP stay free of
 * Google's script and connection origins.
 *
 * GA4 is loaded directly with `gtag.js` instead of through a Google Tag Manager
 * container. The container's optional "automatically detect user-provided data"
 * feature can scan forms and send contact-form values to GA; loading only the
 * measurement tag means this app never ships that scanner and no form values
 * are sent by the analytics bootstrap.
 */
const GA4_MEASUREMENT_ID = 'G-L6WB5FHKPQ';

interface AnalyticsWindow extends Window {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
}

export function installWebAnalytics(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if ('__TAURI_INTERNALS__' in window) return;

  // A second call (for example a hot reload) must not inject the tag or queue
  // a duplicate bootstrap event.
  if (document.querySelector('script[data-deepwork-analytics]')) return;

  const target = window as AnalyticsWindow;
  target.dataLayer = target.dataLayer || [];
  target.gtag = function gtag() {
    // GA's standard bootstrap pushes the Arguments object, not an array.
    // eslint-disable-next-line prefer-rest-params
    target.dataLayer!.push(arguments);
  };
  // Consent Mode v2: storage starts denied until a certified CMP (or the
  // deployment's own consent flow) sends an explicit `consent update`. This
  // keeps GA/Ads from setting identifiers on a first visit before consent.
  target.gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
    wait_for_update: 500,
  });
  target.gtag('js', new Date());
  target.gtag('config', GA4_MEASUREMENT_ID, {
    send_page_view: true,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;
  script.dataset['deepworkAnalytics'] = GA4_MEASUREMENT_ID;
  document.head.appendChild(script);
}
