# DeepWork — Developer Setup Guide

## Windows

### 1. Node.js (22.22.3+, 24.15.0+ or 26+)

The repository pins its expected version in `.nvmrc` (24.15.0) and states the
supported range in `package.json` → `engines`. If you use nvm, `nvm use` in the
repository root picks the right one.

```powershell
winget install OpenJS.NodeJS.LTS
```

### 2. Git

```powershell
winget install Git.Git
```

### 3. Rust

Download and run [rustup-init.exe](https://win.rustup.rs/x86_64):

```powershell
Invoke-WebRequest -Uri "https://win.rustup.rs/x86_64" -OutFile "$env:TEMP\rustup-init.exe"
& "$env:TEMP\rustup-init.exe" -y
```

Restart your terminal after install.

### 4. Visual Studio Build Tools (C++ workload)

Download [vs_BuildTools.exe](https://aka.ms/vs/17/release/vs_BuildTools.exe) and run:

```powershell
vs_BuildTools.exe --wait --passive --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended
```

This installs the MSVC linker and Windows SDK (~3-5 GB). DeepWork's embedded speech engine (whisper.cpp) is compiled during the Rust build and needs CMake 3.22+; Visual Studio Build Tools ships one under `Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin`, or install it with `winget install Kitware.CMake` and make sure `cmake` is on your `PATH`.

### 5. VS Code

```powershell
winget install Microsoft.VisualStudioCode
```

---

## macOS

### 1. Xcode Command Line Tools

```bash
xcode-select --install
```

### 2. Node.js (22.22.3+, 24.15.0+ or 26+)

```bash
brew install node@24
```

Or with nvm: `nvm install && nvm use` in the repository root reads `.nvmrc`.

### 3. Git

Included with Xcode CLT. Or: `brew install git`

### 4. Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### 5. CMake (for the embedded whisper.cpp engine)

```bash
brew install cmake
```

### 6. VS Code

```bash
brew install --cask visual-studio-code
```

---

## Linux (Ubuntu/Debian)

### 1. System dependencies (for Tauri)

```bash
sudo apt update
sudo apt install -y build-essential pkg-config cmake curl wget file \
  libwebkit2gtk-4.1-dev libgtk-3-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf
```

### 2. Node.js (22.22.3+, 24.15.0+ or 26+)

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
```

### 3. Git

```bash
sudo apt install -y git
```

### 4. Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

### 5. VS Code

```bash
sudo snap install code --classic
```

### 6. Build the Linux installers

```bash
npm run build:linux
```

That one command produces the `.deb`, the `.rpm` and the `.AppImage`. It checks
the Node version and the system libraries above before it starts compiling, so a
missing package is named instead of surfacing as a linker error three minutes
later. Results land in
`src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/`, and the script
prints each file's size and its `\\wsl.localhost\…` path when run under WSL.

`npm run build:linux -- --debug` makes the same three bundles unoptimised, with
DevTools enabled.

### Building from WSL

Tauri does not cross-compile, so a Linux build has to run inside the distro, not
in PowerShell. Clone the repository into the Linux filesystem (`~/deepwork`, not
`/mnt/d/…`): a Cargo build writes tens of thousands of small files, and DrvFs is
much slower at that than ext4. Then `npm ci` and `npm run build:linux` from
inside WSL. Do not copy a Windows `node_modules/` or `src-tauri/target/` across;
both contain Windows binaries that the Linux build cannot use.

---

## After installing prerequisites (all platforms)

```bash
# Clone the repo
git clone https://github.com/malikrajat/deepwork.git
cd deepwork

# Install npm dependencies
npm install

# Fetch the pinned speech model (~181 MB; required for Tauri builds)
npm run voice:model

# Verify the Angular build
npx ng build

# Run the full Tauri desktop app (first Rust build takes 15–25 minutes)
npx tauri dev
```

### The bundled speech model

Offline dictation ships `ggml-small-q5_1.bin` inside the desktop installer, but
the ~181 MB file is not committed to git (GitHub rejects files over 100 MB).
`npm run voice:model` downloads it from Hugging Face
(`ggerganov/whisper.cpp`) and checks its exact size and SHA-256
(`ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb`) before
writing `src-tauri/resources/voice/models/ggml-small-q5_1.bin`.
`npm run tauri:build` and the installer CI job run this step automatically;
`npm run voice:model:check` verifies the file without network access. Without
the model the browser build and the rest of the desktop app still work, but
`voice_status` reports the model as missing.

---

## Optional: Spec Kit workflow tools

```bash
# Python 3.10+
# Windows: winget install Python.Python.3.12
# macOS: brew install python@3.12
# Linux: sudo apt install python3 python3-pip

# uv (fast Python package manager)
pip install uv

# Specify CLI
uv tool install specify-cli
```

---

## Verify everything works

| Check   | Command               | Expected                     |
| ------- | --------------------- | ---------------------------- |
| Node    | `node --version`      | v22.22.3+, v24.15.0+ or v26+ |
| npm     | `npm --version`       | 11.x                         |
| Rust    | `rustc --version`     | 1.88.0+ (whisper-rs)         |
| Cargo   | `cargo --version`     | 1.88.0+                      |
| CMake   | `cmake --version`     | 3.22+ (embedded whisper.cpp) |
| Git     | `git --version`       | 2.x                          |
| Angular | `npx ng version`      | 22.x (framework and CLI)     |
| Tauri   | `npx tauri --version` | 2.x                          |

Then, with the repo installed, `npm run start` serves the browser build on
**http://localhost:4999** — the port `tauri.conf.json` points its `devUrl` at. The
Playwright suite starts its own server on 4202 so the two never collide.

Supported OS/architecture requirements, the Linux glibc baseline of prebuilt
packages and what has actually been validated per platform are listed in
[`docs/platform-support.md`](docs/platform-support.md). In-app updates need
`curl` or `wget` on `PATH`; the updater verifies both the release's byte size and
SHA-256 digest before running an installer.

---

## Debugging the Tauri Desktop App

### Enable DevTools (F12 / Ctrl+Shift+I)

DevTools are controlled by two things:

**1. Cargo feature** in `src-tauri/Cargo.toml` — **deliberately absent from this
repository**, so a packaged release build carries no web inspector:

```toml
# how it looks when you want the inspector back in release builds
tauri = { version = "2.11.2", features = ["tray-icon", "devtools"] }
```

**2. Window config** in `src-tauri/tauri.conf.json`:

```json
"windows": [{
  "devtools": true
}]
```

Both must be set for DevTools to work in **release** builds. In **debug** builds
(`--debug` flag, and `npm run tauri:dev`), DevTools are always available
regardless of either setting — which is why the feature can stay out.

### Build Commands

| Command                            | Description                                                   |
| ---------------------------------- | ------------------------------------------------------------- |
| `npm run tauri:dev`                | Dev mode with hot-reload + DevTools                           |
| `npm run tauri:build:debug`        | Debug build (unoptimized, DevTools available)                 |
| `npm run build:windows`            | Production release (no DevTools: the cargo feature is absent) |
| `npm run build:windows32`          | The same, for 32-bit Windows (`rustup target add i686-pc-windows-msvc` once) |
| `npm run build:windows -- --debug` | Windows debug build (faster compile, DevTools available)      |
| `npm run build:linux`              | Linux: `.deb`, `.rpm` and `.AppImage` in one run (Linux/WSL only) |

### Quick Debug Workflow

```bash
# Fastest way to test with DevTools (no Rust optimization, fast compile):
npm run build:windows -- --debug

# The installer will be at:
# src-tauri/target/x86_64-pc-windows-msvc/debug/bundle/nsis/DeepWork_5.1.0_x64-setup.exe
```

### Toggle DevTools for Release Builds

To **enable** DevTools in production:

1. Set `"devtools": true` in `src-tauri/tauri.conf.json` window config (it is `false` in the shipped config)
2. Add `"devtools"` to the `tauri` features in `src-tauri/Cargo.toml` (it is deliberately absent — see the comment beside it)
3. Rebuild: `npm run build:windows`

To **disable** for final distribution:

1. Remove `"devtools"` from the `tauri` features in `src-tauri/Cargo.toml`
2. Optionally set `"devtools": false` in `src-tauri/tauri.conf.json`
3. Rebuild

### What You Can Do in DevTools

- **F12** or **Ctrl+Shift+I** — Open DevTools
- **Elements** tab — Inspect DOM, check CSS (borders, layout, colors)
- **Console** tab — View errors, logs, Angular messages
- **Network** tab — Check if fonts/resources are loading
- **Application** tab — Inspect local storage, SQLite data

### Common Debug Scenarios

**CSP blocking resources:**
Look for "Content Security Policy" errors in Console. Fix in `src-tauri/tauri.conf.json` → `app.security.csp` (currently set to `null` = no restrictions).

**SQL permission errors:**
Check `src-tauri/capabilities/default.json` has the needed permissions:

```json
"permissions": ["core:default", "sql:default", "sql:allow-execute", "sql:allow-select", ...]
```

**CSS not loading:**
Ensure `.postcssrc.json` exists in project root (not `postcss.config.js`) and `angular.json` has `"inlineCritical": false` in production optimization.

**Git Bash PATH issue (cargo not found):**

```bash
export PATH="$HOME/.cargo/bin:$PATH"
```
