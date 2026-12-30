# Security, privacy and vulnerability review

Date: 2026-12-20
Scope: current worktree (`src/`, `src-tauri/`, `public/`, `scripts/`, dependency
locks and build configuration), reviewed at DeepWork 7.2.0 (the manifests were later consolidated to version 4.0.0 and then 5.0.0).

This review identifies and fixes code-level findings. **No review can promise
that a third party will never find or reject anything**; the residual items at
the end are operational or external-account steps that code cannot complete.
Every automated check below was re-run after the changes.

## Automated results

| Check | Result |
| --- | --- |
| `npm audit` | 0 vulnerabilities (was 26: 2 critical, 8 high, 16 moderate) |
| `cargo audit` | 0 vulnerabilities (was 12); 3 allowed unmaintained warnings in transitive Linux DBus crates, no fixed upgrade exists |
| `semgrep` (`p/security-audit`, `p/secrets`, `p/owasp-top-ten`) | 137 rules on 227 files: 0 findings |
| `eslint` | 0 errors |
| `vitest` | 141 files / 2,081 tests passed |
| `cargo test` | 75 passed, 2 ignored (manual Whisper smoke tests) |
| `ng build` (production) | succeeds on Node 24.15.0 |
| `cargo check --all-targets` | succeeds (Windows, with CMake on PATH) |

The review machine's default Node 27 alpha was initially rejected by Angular
22.2.1's engine check; after updating the CLI/build packages to 22.3.2 the
production build succeeds there, and was also verified on Node 24.15.0.

## Findings fixed

### Dependencies
- Updated the npm lockfile to patched transitive versions (Vite 8.3.8,
  cross-spawn 7.1.2, undici 8.14.1, zod 4.6.7, minimatch, semver, immutability,
  etc.) via `npm audit fix`; `npm audit` is clean.
- Updated `Cargo.lock` (Tauri 2.13.1, plugin-sql 2.7.0, sqlx 0.9.1,
  quick-xml 0.42, cookie 0.18.4, serde_json 1.0.157, url 2.5.9, rustix, tokio,
  etc.) and aligned direct Windows bindings (`webview2-com 0.39`,
  `windows 0.62`, `windows-future 0.3`). `cargo audit` reports no
  vulnerabilities.

### Desktop webview hardening
- `src-tauri/tauri.conf.json`: replaced `csp: null` with a restrictive desktop
  CSP (default-src self, object-src none, frame-ancestors none, explicit
  allowlist), set `devtools: false`, and enabled `freezePrototype` against
  prototype-pollution gadgets. Development CSP is disabled only for `tauri dev`
  (`devCsp: null`); production uses the strict policy.
- **Follow-up (2026-12-27):** removed the contact form's third-party origins
  (`js.hcaptcha.com`, `*.hcaptcha.com`, `api.web3forms.com`) from the desktop
  CSP entirely. The Contact page in the desktop build no longer mounts hCaptcha
  or posts to Web3Forms; it shows a card linking to the website contact form
  (`https://app.deepwork.rajatmalik.dev/contact`, opened in the real browser)
  plus the direct channels. This closes the trust-boundary issue where a
  third-party script ran in the same privileged webview as
  `sql:allow-execute`/`sql:allow-select`: desktop policy is now
  `script-src 'self'`, `connect-src 'self' ipc: http://ipc.localhost
  https://api.github.com`, `form-action 'self'`. The browser build keeps the
  contact form and its captcha.
- `src-tauri/capabilities/default.json`: removed `core:default` (which
  transitively exposed `core:webview` devtools toggles) and unused window
  `close`/`destroy`; kept explicit event listen/unlisten and the window
  operations the UI actually calls.
- `src/analytics.ts` + `src/index.html`: website analytics moved out of the
  always-parsed shell into a website-only bootstrap that returns immediately
  when `__TAURI_INTERNALS__` is present, so the desktop app never loads GA
  despite documentation promising no telemetry. The bootstrap now loads GA4
  (`gtag.js`) directly and no Google Tag Manager container, eliminating GTM's
  automatic user-provided-data detection risk for the contact form. Consent
  Mode v2 storage defaults to denied until a CMP/consent flow updates them;
  Google Signals and ad personalization signals are disabled.

### Secrets and credentials
- Removed the hard-coded GoatCounter API token from
  `src/app/core/constants/visitor.constants.ts`. It was compiled into every
  bundle; the popup now asks for a read-only token and keeps it in that
  browser's storage. The comment and tests already expected the repository
  value to be empty.
- Renamed the public Web3Forms form identifier in `environment.ts` to `formId`
  and documented its non-secret nature (still sent as `access_key`, as required
  by Web3Forms). Public client keys still require account-side restrictions.

### Input validation / injection
- `journal-content.util.ts`: replaced regex-only sanitising with an inert
  `DOMParser` walk over a tag/attribute/CSS/URL allowlist. Closes
  semicolon-less entity bypasses (`&#106avascript:`), slash attribute parsing,
  `data:`/`vbscript:` URLs, unknown wrappers and mutation-XSS carriers.
  Journal preview still needs inline colours, so the sanitised result is the
  single boundary before Angular's trusted-HTML binding.
- Removed `SafeHtmlPipe` (a `bypassSecurityTrustHtml` call used only for
  sidebar icons) and replaced sidebar icons with the typed `IconComponent`
  template. Only the sanitised journal preview retains a trusted-HTML binding.
- `task-export.util.ts`: CSV export neutralises formula triggers (`=`, `+`,
  `-`, `@`, leading control/whitespace) while leaving plain numeric values such
  as `-2` unchanged; all cells stay RFC 4180 quoted.
- `zip.util.ts` / `xlsx.util.ts`: archive-wide uncompressed-byte budget, entry
  count limit, duplicate-entry rejection, stricter directory bounds, and DTD /
  entity declaration refusal before XML parsing (zip-bomb and XXE/entity
  expansion hardening).
- `external-link.service.ts`: mirrors the Rust opener scheme allowlist
  (`http`, `https`, `mailto`, no control characters) before invoking or falling
  back to `window.open`, removing the `javascript:`/`file:` fallback bypass.
  Rendered journal links are intercepted on click and opened outside the
  webview after the same allowlist check, so an entry cannot navigate the app
  window to an arbitrary site.
- `updates.rs`: URL allowlist now pins the repository path prefix
  (`/malikrajat/deepwork/releases`), not just `github.com`; rejects dot
  segments and encoded separators. Downloader verifies expected byte size and
  SHA-256 digest before the installer can be started; a follow-up pass made both
  mandatory (see Follow-up hardening below). Frontend forwards `ReleaseAsset.digest`.
- `db_guard.rs`: sanitises the caller-supplied backup note to `[A-Za-z0-9_-]`
  (max 24 chars), closing a backup-folder path traversal via the `db_backup`
  command, and prunes backups to the newest 20 groups.
- `voice.rs`: IPC payload caps (PCM 16 MB, cached clip 12 MB, audio chunk
  192k samples, sample rate 8–192 kHz, cached read cap), and replaced the
  home-grown `SHA-256(key || nonce || ciphertext)` tag with HMAC-SHA256
  (encrypt-then-MAC, constant-time compare). Cache format magic moved to
  `DWVA2`; old temporary cache files are ignored/pruned.
- `lib.rs`: `save_download` refuses payloads over 64 MB.
- `public/_headers`: tightened `frame-ancestors` to `none`, `X-Frame-Options`
  to `DENY`, added `Cross-Origin-Opener-Policy: same-origin-allow-popups`.

### Privacy
- Desktop build never executes GA or GoatCounter (visitor counter already
  returned early in Tauri; analytics now also does).
- Logs remain bounded and strip messages to one line; diagnostics only leave
  the device when the user copies them.
- Contact form posts only on explicit submit to Web3Forms with hCaptcha in the
  browser build; the desktop build never loads either third-party service and
  links to the website form instead. No contact data is stored in the local
  database.

## Follow-up hardening (2026-12-27, PASS 2 Phase 2)

- **Updater fails closed on incomplete integrity data.** `src-tauri/src/updates.rs`
  now requires both `expected_bytes > 0` and a valid `sha256:<64 hex>` digest on
  `update_download`; `verify_downloaded` rejects a missing size, missing digest or
  malformed digest. `pickInstallAssetFor` in `release.util.ts` only selects an
  installer with a positive size and well-formed digest, so the Update button
  disappears and the installer becomes a manual Download link when integrity
  metadata is absent. Tests cover Rust rejection cases, asset selection and the
  update prompt flow.
- **Service worker limited to same-origin assets.** `public/sw.js` cache name
  bumped to `deepwork-v4`; cross-origin requests (GitHub release API, GoatCounter
  stats, GA4, hCaptcha and other third parties) are no longer intercepted or
  cached, navigation responses are only cached when `ok`, and static responses
  are only cached with `res.type === 'basic'`. A Node `vm` test (`tests/unit/service-worker.spec.ts`)
  exercises cross-origin passthrough, same-origin caching and offline shell
  fallback.
- **Voice transcription input validation.** `voice_transcribe` now validates the
  sample rate (`8,000–192,000 Hz`), matching live audio chunks, and limits a
  single utterance to 10 minutes before resampling/inference. This closes the
  small-payload memory-amplification path through `resample_linear`; Rust tests
  cover unsupported rates, the duration boundary and `transcribe_blocking`
  rejection before Whisper is touched.
- **macOS config aligned with release hardening.** `src-tauri/tauri.macos.conf.json`
  now sets `"devtools": false`, matching the base config and the absent Cargo
  `devtools` feature.
- **Update downloader fallback and platform baseline.** `updates.rs` tries `curl`
  and falls back to `wget` when `curl` cannot be spawned, with a clear error when
  neither exists; the `curl`/`wget` failure codes are reported separately. The
  Linux package baseline (Ubuntu 24.04 / glibc 2.39) and per-platform validation
  status are documented in [`docs/platform-support.md`](platform-support.md).

## Follow-up hardening (2026-12-27, PASS 2 Phase 3)

- **CI supply chain:** every `uses:` reference in `.github/workflows/ci.yml` and
  `deploy.yml` is pinned to a 40-character commit SHA (with a version comment);
  `scripts/check-actions.mjs` (`npm run check:actions`, part of `verify` and the
  CI lint job) fails if a mutable tag is reintroduced.
- **Release SBOM:** `scripts/generate-sbom.mjs` (tested in
  `tests/unit/generate-sbom.spec.ts`) generates a deterministic CycloneDX 1.4
  inventory of production npm packages (from `package-lock.json`, integrity
  hashes when available), all Rust crates in the build closure (from
  `src-tauri/Cargo.lock`, SHA-256 checksums) and the bundled voice model's pinned
  checksum. The release job writes `installers/sbom.cdx.json`; it is attached to
  the GitHub release and included in `SHA256SUMS.txt`.
- **Dependency refresh:** updated all supported in-range npm packages
  (Angular 22.3.x, Vitest 5.1, Playwright 1.66, Tailwind CSS 4.3.5, Prettier
  3.10.3, jsdom 30.1.3 and related tooling); `npm audit` remains at 0
  vulnerabilities. Deliberately held major upgrades: TypeScript 7 (Angular 22
  targets TS 6.0), jsdom 31 and `@types/node` 26 (CI and engines still include
  Node 22/24).
- **Remaining P3 notes:** unreferenced root `deepwork-article*.md` files are left
  untouched pending owner confirmation; further page/service decomposition and
  the owner-dependent hosting migration remain follow-ups.

## Follow-up hardening (2026-12-27, PASS 2 Phase 4)

- **Component templates and styles on disk.** All 58 components now use
  `templateUrl` + `styleUrl` (the remaining 56 pages/shared components after the
  matrix/calendar first slice). Inline templates and styles were moved
  mechanically with no behaviour change; `audit-css.mjs` still scans every
  `*.component.html` and `*.css`, and `tests/unit/component-source.helper.ts`
  plus `vitest.setup.ts` resolve extracted component resources for JIT
  TestBed tests.
- **Automated accessibility baseline.** Added `@axe-core/playwright` 4.14.1
  (axe-core 4.14.1, 0 npm audit findings). `tests/e2e/accessibility-baseline.spec.ts`
  keeps its structural checks and now also runs axe-core WCAG 2.0/2.1/2.2 A/AA
  rules on all 18 routes in light/reduced-motion mode. The scan found and the
  worktree fixes:
  - label-in-name mismatches on the sidebar Jump/Pause controls, the dashboard
    palette trigger and calendar queue headers (visible text now supplies the
    name unless an icon-only collapsed control needs an `aria-label`);
  - two keyboard-inaccessible scroll regions (dashboard timeline and calendar
    timeline) now have `tabindex="0"`;
  - a dangling `aria-controls="editor"` in the third-party `rm-ng-editor`
    toolbar (the Journal wrapper attaches the matching `id` to its editable
    region once rendered);
  - inline policy links on Contact are underlined, journal highlight swatches
    have 24×24 px targets while keeping their 14 px dots, and light-theme text
    tokens/chips were darkened so all 46 contrast findings pass AA
    (`--color-accent-secondary` #0e7490, success #047857, warning #92400e,
    danger #b91c1c, info #1d4ed8, plus component light-theme overrides for
    calendar chips/labels, progress status chips and journal mode controls).
  The third-party hCaptcha iframe on Contact is excluded from the axe scan
  (its own logo link lacks an accessible name); axe "incomplete" items
  (manual-review colour contrast on gradients, ARIA prohibited-attribute
  candidates) remain a manual-audit follow-up.
- **Dashboard command palette logic** extracted to
  `src/app/pages/dashboard/dashboard-commands.ts` with unit tests for ranking
  and grouping; the component keeps its signals and behaviour.
- **Hosting / per-path CSP runbook.** The owner-only migration to Cloudflare
  Pages and the follow-up CSP split for `/guides/*` vs app routes are written
  down in [`docs/security-headers.md`](security-headers.md#owner-runbook-moving-the-domain-and-splitting-the-csp-per-path).
  No DNS, hosting or deployment-workflow changes were made.

## Follow-up hardening (2026-12-27, PASS 2 Phase 5)

- **Accessibility dark-theme parity.** The per-route axe WCAG A/AA baseline now
  scans both light and dark themes. Three dark-theme contrast findings were fixed
  (calendar today number, analytics AI pill, journal active mode button) with
  theme-aware tokens, and four `aria-label`-on-generic-element findings from the
  axe manual-review bucket were given valid roles (Dashboard live count
  `role="status"`, Progress KPI grid, Reminders examples and Language preview
  `role="group"`). Remaining axe "incomplete" items are manual-review contrast
  cases on gradients/pseudo-element backgrounds and icon-glyph label checks; no
  automatic violations remain in either theme.
- **Matrix storage module.** Layout persistence (clamped pane width, collapse
  flags, split weights and quota-safe storage access) moved to
  `src/app/pages/matrix/matrix-storage.ts` with direct tests for corrupt and
  throwing storage. No key or behaviour changes.
- **Behavior coverage raised.** Added runtime tests for Calendar, Progress,
  Voice and Matrix event/panel/drag/reschedule flows; page-component unit
  coverage is 76.53% statements (was 55.74%) and the global coverage floors were
  raised to 81/72/80/83 (actual 82.76/73.42/81.01/84.83). Files, count and
  thresholds are recorded in `docs/pending-work-checklist.md`.

## Follow-up hardening (2026-12-27, PASS 2 Phase 6)

- **Manual contrast review of axe “incomplete” items.** The 104 manual-review
  targets from the Phase 5 axe reports (gradient, pseudo-element and short-text
  surfaces) were reviewed. Hidden white-on-gradient risk was fixed with shared
  action tokens: `--color-action-gradient` (#7c3aed → #6d28d9, ≥5.7:1 against
  white) and `--color-action-gradient-hover` (#6d28d9 → #5b21b6, ≥7.1:1),
  applied to primary buttons/dialogs/avatars/voice controls, plus darker danger
  gradients, Calendar drop/ghost labels, Journal active toolbar buttons and
  microphone listening/blocked states. `visual-crispness.spec.ts` now asserts
  both gradient stops stay at ≥4.5:1 against white. Automatic axe violations
  remain zero in light and dark themes; remaining “incomplete” entries are
  manual-review-only (gradient/pseudo-element surfaces using the checked tokens,
  icon-glyph label checks, and the excluded third-party hCaptcha iframe).
- **Per-path web CSP split.** `public/_headers` now gives the app (`/*`) a
  policy without AdSense origins and gives `/guides/*` its own AdSense-capable
  policy, using Cloudflare Pages' documented `! Content-Security-Policy` detach
  before the override (matching rules combine and duplicate headers join with
  commas, so detaching is required). `scripts/check-headers.mjs` now evaluates
  rule order/joins/detaches, validates required headers on `/` and a guide
  path, rejects AdSense origins in the app `script-src`/`frame-src`, checks the
  guide allowlist and line-length limit, and is unit-tested in
  `tests/unit/security-headers.spec.ts`. App `script-src` keeps `'unsafe-inline'`
  for the three static inline boot scripts in `src/index.html` (documented
  residual limitation until build-time hashes/nonces exist); `style-src` keeps
  it for Angular runtime styles. Live header verification on the custom domain
  and the DNS/hosting move remain owner-only.
- **Remaining page-unit coverage raised.** Behavior specs extended for Goals,
  Breakdown, Analytics and Settings; page-component aggregate statements are
  87.80% (from 76.53%), overall coverage is 84.75/74.76/84.01/86.76 and the
  `vitest.config.ts` floors were raised to 83/73/82/85. Remaining lower pages:
  Reminders 75.31%, Journal 76.39%, Dashboard 77.37%, Tasks 77.27%.

## Residual risks / required owner actions

These are not code vulnerabilities that can be patched in this repository:

1. **Rotate/delete the old GoatCounter token** that appeared in earlier git
   history (read-only token, but history is public if the repository is). The
   working tree no longer contains it.
2. **Web3Forms dashboard**: restrict the form's `formId`/access key to the
   production domain and keep hCaptcha required server-side; otherwise the
   public identifier can be abused for spam.
3. **Consent management**: deploy the website with a Google-certified CMP
   (Google Privacy & messaging) or equivalent consent flow that calls
   `gtag('consent','update',...)`. The code now defaults storage to denied;
   without a CMP, analytics/ads will remain in consent-denied mode. Static guide
   pages load AdSense directly and rely on that account-level CMP configuration.
4. **Code signing**: sign Windows installers and notarize macOS builds; the
   updater now requires and verifies both the reported byte size and GitHub's
   SHA-256 digest (failing closed when either is absent), but that is transport
   integrity, not a substitute for OS code signing.
5. **Local database at rest**: `deepwork.db` and backups are protected by OS
   user permissions, not application-level encryption. Full-disk encryption and
   OS account security are the controls; this matches the local-only privacy
   policy.
6. **Transitive Linux DBus crates** (`zbus_names`, `zvariant`,
   `zvariant_derive`) are flagged unmaintained by RustSec with no upgrade
   available; they do not affect the Windows build and have no known
   vulnerability.
7. **Absolute guarantee**: no static/dynamic scan proves absence of all
   vulnerabilities, and third-party CMP/account settings remain external.

## Verification commands

```bash
npm audit
npm run lint
npm test
npm run build
npm run check:headers
npm run check:seo

# from src-tauri
cargo audit
cargo test
cargo check --all-targets
```

For this review, `cargo` needed the Visual Studio CMake directory on `PATH` to
build the bundled whisper.cpp C++ sources. The production build was run on both
the machine's default Node and Node 24.15.0.
