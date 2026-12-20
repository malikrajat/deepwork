# Security, privacy and vulnerability review

Date: 2026-12-20
Scope: current worktree (`src/`, `src-tauri/`, `public/`, `scripts/`, dependency
locks and build configuration), DeepWork 7.2.0.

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
  hCaptcha/Web3Forms/GitHub API origins only), set `devtools: false`, and
  enabled `freezePrototype` against prototype-pollution gadgets. Development CSP
  is disabled only for `tauri dev` (`devCsp: null`); production uses the strict
  policy.
- `src-tauri/capabilities/default.json`: removed `core:default` (which
  transitively exposed `core:webview` devtools toggles) and unused window
  `close`/`destroy`; kept explicit event listen/unlisten and the window
  operations the UI actually calls.
- `src/analytics.ts` + `src/index.html`: Google Tag Manager moved out of the
  always-parsed shell into a website-only bootstrap. It returns immediately
  when `__TAURI_INTERNALS__` is present, so the desktop app no longer loads
  GTM/GA despite documentation promising no telemetry. The web bootstrap sets
  Consent Mode v2 storage defaults to denied until a CMP/consent flow updates
  them.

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
  segments and encoded separators. Downloader verifies expected byte size and,
  when GitHub supplies a `sha256:` asset digest, verifies SHA-256 before the
  installer can be started. Frontend forwards `ReleaseAsset.digest`.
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
- Desktop build never executes GTM/GA or GoatCounter (visitor counter already
  returned early in Tauri; analytics now also does).
- Logs remain bounded and strip messages to one line; diagnostics only leave
  the device when the user copies them.
- Contact form posts only on explicit submit to Web3Forms with hCaptcha; no
  contact data is stored in the local database.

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
   updater verifies asset size and GitHub's SHA-256 digest when present, but
   digest presence depends on the GitHub release API and is not a substitute
   for OS code signing.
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
