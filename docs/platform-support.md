# Platform support and validation

DeepWork ships desktop installers from the GitHub Actions CI matrix plus a web/PWA build. This page states what each target requires and how far each one has actually been validated.

## Support matrix

| Target | Artefacts | Requirements | Built by | Runtime validation |
| --- | --- | --- | --- | --- |
| **Windows 10/11 x64** | NSIS `.exe` | WebView2 runtime (installer embeds the bootstrapper) | Locally on Windows 11; CI `windows-latest` (`x86_64-pc-windows-msvc`) | Local: unit tests, Rust tests, production build and Playwright Chromium E2E. Desktop installer/update flow is not automated. |
| **Windows 10/11 x86** | NSIS `.exe` | Same as x64 | CI `windows-latest` (`i686-pc-windows-msvc`), marked `continue-on-error` | Not locally tested; a CI compile failure does not block the other architectures. |
| **macOS 10.15+ (Intel x64)** | `.dmg` | Xcode Command Line Tools, Rust 1.88+, CMake 3.22+ for source builds | CI `macos-15-intel` (`x86_64-apple-darwin`) | Not runtime-tested in the audit environment; CI compile/bundle only. Unsigned and un-notarized unless Apple secrets are configured. |
| **macOS 10.15+ (Apple Silicon arm64)** | `.dmg` | Same as Intel | CI `macos-latest` (`aarch64-apple-darwin`) | Not runtime-tested in the audit environment; CI compile/bundle only. Unsigned unless secrets are configured. |
| **Linux x64** | `.deb`, `.rpm`, `.AppImage` | WebKitGTK 4.1, GTK 3, AppIndicator3 (Ayatana or legacy), librsvg, `patchelf`; `xdg-open`, `sh`; `curl` or `wget` for in-app updates; FUSE to run an AppImage (or `--appimage-extract-and-run`) | CI `ubuntu-latest` (`x86_64-unknown-linux-gnu`) | Not runtime-tested in the audit environment; CI compile/bundle only. **Prebuilt packages are produced on Ubuntu 24.04 (glibc 2.39); Ubuntu 22.04 (glibc 2.35), Debian 12 (glibc 2.36) and older distributions are not validated against these binaries — build from source on the target distribution if it is older.** |
| **Web / PWA** | `dist/deepwork/browser` | Modern evergreen browser; HTTPS or `localhost` for service-worker/PWA installation | `npm run build` / `deploy.yml` | Playwright Chromium at desktop and responsive viewports. Firefox and Safari/WebKit are not CI-tested; Web Speech API and Document Picture-in-Picture depend on browser support. Voice dictation is offline in the desktop app; the browser build uses the browser's speech API. |

## Not built

- **32-bit macOS** — Apple removed 32-bit application support in macOS 10.15.
- **32-bit Linux** — the tray requires AppIndicator, which Ubuntu does not publish for i386.
- **Linux ARM64** — no installer is built or validated.

## Validation notes

- Local audit environment (2026-12-27): Windows 11 x64 — TypeScript typecheck, unit/coverage tests, Angular production build, Playwright Chromium E2E (including the per-route axe-core WCAG A/AA accessibility baseline in both light and dark themes), `cargo fmt`, `cargo clippy`, `cargo test --lib`, `cargo audit`.
- CI installers are built independently per target; passing compilation/bundling is not a substitute for running the packaged app on that OS. macOS and Linux runtime smoke testing, code signing/notarization, and an older-distro Linux build baseline remain follow-ups.
- In-app updates download through `curl`, falling back to `wget` when `curl` is not installed. The updater requires the release's reported byte size and SHA-256 digest and refuses to install when either is missing; unsigned installers still trigger OS warnings. See [`docs/security-audit.md`](security-audit.md) and [`docs/code-signing.md`](code-signing.md).
- The AppImage and macOS notification behaviours are additionally bounded by the product decisions in [`docs/product-boundaries.md`](product-boundaries.md).
