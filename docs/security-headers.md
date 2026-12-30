# Security headers on the web build

The browser build publishes four headers that a plain static host normally
leaves out. They are declared in one file — [`public/_headers`](../public/_headers)
— which `ng build` copies to `dist/deepwork/browser/_headers`, and which
**Cloudflare Pages reads from the root of the deployed output**. There is no
dashboard step and no API call: changing a header is a commit.

GitHub Pages cannot send custom response headers at all, which is why this only
works on the Pages project. The values below are what a scanner such as
<https://securityheaders.com> looks for.

| Header                      | Value                                                  | What it stops                                  |
| --------------------------- | ------------------------------------------------------ | ---------------------------------------------- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`                  | A downgrade to plain HTTP, and the cookie/redirect tricks that follow it |
| `Content-Security-Policy`   | an allowlist split into app (`/*`) and guide (`/guides/*`) policies | A script, frame or request from any other origin |
| `X-Frame-Options`           | `DENY`                                                 | Somebody framing the app and click-jacking it   |
| `Cross-Origin-Opener-Policy` | `same-origin-allow-popups`                            | Cross-window opener attacks while keeping consent/captcha popups working |
| `Permissions-Policy`        | `camera=()`, `microphone=()`, `geolocation=()`, …      | A dependency (or an injected script) using device APIs the app never needs |

`X-Content-Type-Options: nosniff` and `Referrer-Policy:
strict-origin-when-cross-origin` are repeated there too. Pages sends both on its
own, but declaring them keeps the file the single answer to "what does this site
send?" and means a move to another host loses nothing.

## Per-path web CSPs and the desktop CSP

The web build uses [`public/_headers`](../public/_headers) with two rules:
`/*` is the strict policy for the Angular app, and `/guides/*` is the
AdSense-capable policy for the six static guide articles. The packaged desktop
app does **not** read that file — Tauri injects its own policy from
`src-tauri/tauri.conf.json`, which allows only local assets, the local IPC
bridge and GitHub's release API. It has no third-party script origins: the
contact form, hCaptcha and Web3Forms load only in the browser build, while the
desktop Contact page links to the website form instead. Google Tag Analytics 4
(`gtag.js`) is loaded directly by `src/analytics.ts` only in the website build
(the bootstrap returns immediately when `__TAURI_INTERNALS__` exists), so the
desktop policy has no Google origins and the desktop app makes no analytics
requests. No Google Tag Manager container is loaded.
The web bootstrap also sets Google Consent Mode v2 defaults to `denied` until
the site's certified consent flow updates them.

Cloudflare Pages combines every matching rule's headers in file order and joins
duplicate header names with a comma. Because both `/*` and `/guides/*` match a
guide URL, the guide rule uses Cloudflare's `! Content-Security-Policy` detach
before setting the guide CSP; without it, the two policies would be joined and
the stricter app policy would also apply to the guide pages. Other security
headers (HSTS, `X-Frame-Options`, `Permissions-Policy`, COOP, nosniff and
Referrer-Policy) are set once on `/*` and inherited by both.

## Why the web CSP has `'unsafe-inline'`

The two policies have separate reasons:

- **App (`/*`) `script-src` needs `'unsafe-inline'` for the three static inline
  boot scripts in `src/index.html`** (PWA install-prompt capture, pre-paint
  theme application and service-worker registration). A static host cannot mint
  a per-response nonce, and hashes for them would need build-time `_headers`
  generation; the origin allowlist still restricts external scripts. App routes
  deliberately have **no** AdSense origins.
- **App `style-src` needs `'unsafe-inline'`** because Angular writes component
  styles into `<style>` elements at runtime.
- **Guide (`/guides/*`) `script-src` needs `'unsafe-inline'`** for the AdSense
  setup and the inline JSON-LD blocks in the static pages; its allowlist adds
  the AdSense script, frame, image and consent origins only on those pages.

`'unsafe-eval'` is deliberately absent from both policies and
`scripts/check-headers.mjs` fails if it is ever added. The checker evaluates the
rules in file order with Pages' combination/detach semantics and fails if
AdSense-only origins leak into the app `script-src`/`frame-src` or if the guide
rule loses its AdSense allowlist.

## Adding a vendor

Every origin in the policies is there because something loads from it:

| Origin                                   | Policy        | Used for                                              |
| ---------------------------------------- | ------------- | ----------------------------------------------------- |
| `www.googletagmanager.com`, `*.google-analytics.com`, `*.analytics.google.com` | App | Google Analytics 4 (`gtag.js`) and its collection endpoints |
| `gc.zgo.at`, `*.goatcounter.com`         | App           | The visitor counter: the pinned script and where pageviews go |
| `js.hcaptcha.com`, `*.hcaptcha.com`      | App           | The contact form's captcha: script, iframe, assets, styles |
| `api.web3forms.com`                      | App           | Where the contact form posts                          |
| `api.github.com`                         | App           | The release feed behind the download list             |
| `static.cloudflareinsights.com`, `cloudflareinsights.com` | App + Guides | Cloudflare Web Analytics, injected by the host |
| `pagead2.googlesyndication.com`, `*.googlesyndication.com`, `*.googleadservices.com`, `adservice.google.com`, `*.doubleclick.net`, `*.google.com`, `*.adtrafficquality.google`, `fundingchoicesmessages.google.com` | Guides | Google AdSense and its consent message |
| `data:`, `blob:`                         | App + Guides  | The select control's inline SVG, and CSV/Excel/JSON exports |

A new origin belongs in the directive that matches how it is used —
`script-src` for a script, `connect-src` for `fetch`/XHR/beacons, `img-src`
for pixels — in the policy that actually needs it (app, guides, or both), and
in the comment at the top of `_headers` that says why. Then run
`npm run check:headers` and check the browser console: a blocked request names
the directive it violated and the origin it wanted, which is the whole
diagnosis.

## Checking it

Locally, after a build (the script also runs in CI, and inside `npm run verify`):

```bash
npm run check:headers
```

Against the deployed site — the only way to know whether the host is really
sending them — check both the app root and a guide page:

```bash
npm run check:headers -- --url https://app.deepwork.rajatmalik.dev/
npm run check:headers -- --url https://app.deepwork.rajatmalik.dev/guides/pomodoro-technique.html
curl -sI https://app.deepwork.rajatmalik.dev/ | grep -iE 'strict-transport|content-security|x-frame|permissions-policy'
curl -sI https://app.deepwork.rajatmalik.dev/guides/pomodoro-technique.html | grep -iE 'strict-transport|content-security|x-frame|permissions-policy'
```

The check reads the headers off the live response and judges each value the same
way it judges the file, so a host that ignores `_headers` fails here rather than
passing silently. Confirm from the `curl` output that the app response's
`Content-Security-Policy` has no AdSense origins and the guide response has
exactly one CSP containing the AdSense allowlist.

## Two things a header change cannot undo

**HSTS is remembered by the browser.** Once a visitor has seen
`max-age=31536000`, that browser will refuse plain HTTP to this host for a year,
even if the header is removed later. That is the point of it — and why a
shorter `max-age` while trying it out, or the Cloudflare zone-level toggle
(**SSL/TLS → Edge Certificates → HSTS**) instead of this file, is the cautious
route. `preload` is not set: submitting to the preload list is effectively
permanent and is a decision for the domain, not for one app on it.

**One host has one set of headers.** `_headers` matches on the request path, not
on the hostname, so the policy also applies to the project's `*.pages.dev`
address and to preview deployments. That is harmless — the same app is served
there — but it does mean a header added for the custom domain applies to every
preview too.

## The deployment this depends on

The headers only reach a visitor if the address they use is served by the Pages
project. At the time of writing, `app.deepwork.rajatmalik.dev` still answers from
**GitHub Pages** (the response carries `Server: GitHub.com` and the bundle from
the last `deploy.yml` run), while the Pages project serves the app at its
`app-deepwork.pages.dev` address. Until the custom domain is attached to the
Pages project — **Workers & Pages → the project → Custom domains**, which also
rewrites the DNS record that currently points at `malikrajat.github.io` — the
scanner at the custom domain will keep reporting the headers as missing, no
matter what this repository contains.

Once the domain has moved, the GitHub Pages deployment in
[`deploy.yml`](../.github/workflows/deploy.yml) is publishing a site nobody
visits, and can be removed.

## Owner runbook: moving the domain and splitting the CSP per path

The per-path split is implemented in `public/_headers` and statically validated
by `scripts/check-headers.mjs`; the DNS/hosting move and live verification are
owner-only and have **not** been executed from the repository. The site is
still served by GitHub Pages until the steps below are done in the Cloudflare
dashboard and DNS.

1. **Attach the custom domain to the Pages project.** In Cloudflare
   **Workers & Pages → the project → Custom domains**, add
   `app.deepwork.rajatmalik.dev` and accept the DNS change (this replaces the
   CNAME that currently points at `malikrajat.github.io`). Wait for the
   certificate to become active.
2. **Verify the real response headers and deep links.** From a machine outside
   the dashboard, with a fresh production build:

   ```bash
   npm run build
   npm run check:headers -- --url https://app.deepwork.rajatmalik.dev/
   npm run check:headers -- --url https://app.deepwork.rajatmalik.dev/guides/pomodoro-technique.html
   curl -sI https://app.deepwork.rajatmalik.dev/ | grep -iE 'strict-transport|content-security|x-frame|permissions-policy'
   curl -sI https://app.deepwork.rajatmalik.dev/guides/pomodoro-technique.html | grep -iE 'strict-transport|content-security|x-frame|permissions-policy'
   ```

   Also open `/tasks`, `/guides/` and `/guides/pomodoro-technique.html`
   directly (not via in-app navigation) to confirm SPA routes still resolve and
   the static guides are still served.
3. **Verify the split on the live host.** The two rules are already in
   `public/_headers`; no file edit is needed unless the live response exposes a
   problem:
   - `/*` — strict app policy with no AdSense origins, keeping `'unsafe-inline'`
     in `script-src` for the three static inline boot scripts in
     `src/index.html` and in `style-src` for Angular's runtime `<style>`
     elements. Hashes/nonces for the boot scripts would require build-time
     `_headers` generation and are a future hardening step.
   - `/guides/*` — detaches the app CSP with `! Content-Security-Policy` and
     sets the AdSense-capable guide policy (Cloudflare Pages combines matching
     rules and joins duplicate header names, so the detach is required).
   - Confirm from the live `curl` output that the app response carries one CSP
     without AdSense origins, and the guide response carries one CSP with the
     AdSense allowlist plus the inherited security headers. If Cloudflare
     returns two joined policies on the guide page, stop and check that the
     `! Content-Security-Policy` line is present before the guide policy in the
     deployed `_headers`.
4. **Retire the old deployment.** After a full release cycle on Pages, remove
   the GitHub Pages deployment job from `.github/workflows/deploy.yml`, update
   [`docs/deployment.md`](deployment.md), and replace the `404.html` shell copy
   with the host's SPA fallback if Cloudflare Pages is configured for it.
