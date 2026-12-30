# Third-party notices

DeepWork's original source code, documentation, interface copy and assets are
licensed under the MIT License (see `LICENSE`). This file summarises the
third-party software and assets shipped with or used to build the app; the
authoritative terms are the LICENSE/NOTICE files inside each package.

## Bundled in the desktop app

| Component | License | Source |
| --- | --- | --- |
| **whisper.cpp** (compiled into DeepWork via `whisper-rs`) | MIT | https://github.com/ggml-org/whisper.cpp |
| **Whisper model weights** `ggml-small-q5_1.bin` | MIT (OpenAI Whisper) | https://github.com/openai/whisper |
| **Inter** and **JetBrains Mono** fonts (`public/fonts/`, `src/fonts/`) | SIL Open Font License 1.1 | licence files beside the fonts in `public/fonts/` |
| **Lucide** icon artwork (inline stroke paths in `src/app/shared/components/icon/icon.component.ts`; no `@lucide/angular` runtime package) | ISC | https://lucide.dev/license |

The voice stack's bundled notice, including the full whisper.cpp and Whisper
model licence texts, is also carried in the installer at
`src-tauri/resources/voice/THIRD_PARTY_NOTICES.txt`.

## Frontend and desktop runtime dependencies

The app's JavaScript runtime, build and test dependencies are listed in
`package.json` and pinned in `package-lock.json`. They include Angular,
Angular CDK, RxJS, Tailwind CSS, Tauri APIs/plugins, and the
`@codewithrajat/*` packages; each package ships its own licence in
`node_modules/<package>/LICENSE`. Major components include:

- **Angular**, **Angular CDK**, **RxJS**, **Tailwind CSS** — MIT
- **Tauri 2**, `@tauri-apps/api`, `tauri-plugin-sql`, `tauri-plugin-notification`, `tauri-plugin-log`, `tauri-plugin-single-instance` — MIT / Apache-2.0
- **`@codewithrajat/rm-ng-editor`**, **`rm-ng-device-detection`** — MIT
- **Vitest**, **Playwright**, **ESLint**, **Prettier** (development only) — MIT / Apache-2.0

## Desktop Rust dependencies

Crates are locked in `src-tauri/Cargo.lock` and include `tauri`, `tauri-build`,
`tauri-plugin-log`, `tauri-plugin-sql`, `tauri-plugin-notification`,
`tauri-plugin-single-instance`, `whisper-rs` (and vendored `whisper-rs-sys`
under `src-tauri/third_party/whisper-rs-sys`), `chacha20`, `sha2`, `base64`,
`getrandom`, `serde`, `serde_json`, `log`, `winreg`, `webview2-com`, and
`windows`/`windows-future` on Windows. Their licence texts are available from
their crates and repositories.

`src-tauri/third_party/whisper-rs-sys` is a local copy of `whisper-rs-sys`
0.15.0 (Unlicense) with bundled FFI bindings instead of build-time bindgen (no
libclang requirement) and CMake guards so the vendored whisper.cpp sources build
on Windows MSVC as well as macOS/Linux. It is selected through
`[patch.crates-io]` in `src-tauri/Cargo.toml`; update it by diffing the upstream
crate and whisper.cpp checkout and re-applying those two build changes.

## Static website assets

The static pages and guides under `public/` are served with their own
fonts/licence files. Guide pages load Google AdSense; the contact page loads
hCaptcha and posts to Web3Forms; the web application bootstrap loads Google
Analytics 4 with Consent Mode denied by default; no Google Tag Manager
container is used. The hosting provider may inject Cloudflare Web Analytics.
See `docs/seo-adsense.md` and `docs/security-headers.md`.
