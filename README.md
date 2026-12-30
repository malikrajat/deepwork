<div align="center">

# DeepWork

### Free, Open-Source, **100% Local** Focus Timer, Task Manager & Day Planner

**Open it. Pick a task. Start the clock. Your work stays on your machine.**
No account. No cloud. No subscription. Nothing about your work leaves the machine.

[![CI](https://github.com/malikrajat/deepwork/actions/workflows/ci.yml/badge.svg)](https://github.com/malikrajat/deepwork/actions/workflows/ci.yml)
[![Deploy](https://github.com/malikrajat/deepwork/actions/workflows/deploy.yml/badge.svg)](https://github.com/malikrajat/deepwork/actions/workflows/deploy.yml)
[![Release](https://img.shields.io/github/v/release/malikrajat/deepwork?label=release&logo=github)](https://github.com/malikrajat/deepwork/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/malikrajat/deepwork/total?logo=github)](https://github.com/malikrajat/deepwork/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Web-lightgrey.svg)](#-quick-start)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![Angular 22](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)](https://angular.dev/)
[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/malikrajat)

[**Quick Start**](#-quick-start) · [**Features**](#-features) · [**vs. Pomofocus / Forest / Todoist**](#-why-deepwork) · [**The App**](#-the-app-page-by-page) · [**Privacy**](#-privacy-pledge) · [**Contributing**](#-contributing)

</div>

![DeepWork — a focus timer, task manager and day planner that keeps every byte on your machine](docs/hero.svg)

<div align="center">

### [Download the latest release](https://github.com/malikrajat/deepwork/releases/latest)

[**macOS (Apple Silicon)**](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork%5F3.1.0_aarch64.dmg) &nbsp;·&nbsp; [**Linux (.deb)**](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork%5F3.1.0_amd64.deb) &nbsp;·&nbsp; [**Linux (.rpm)**](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork-3.1.0-1.x86_64.rpm) &nbsp;·&nbsp; [**Open the web app**](https://app.deepwork.rajatmalik.dev/)

<sub>Windows 10+ · macOS · Linux x64 · or any modern browser · free · MIT · no sign-up · latest published release: <a href="https://github.com/malikrajat/deepwork/releases/latest">see all installers</a></sub>

</div>

<p align="center">
  <img src="shots/tooltip-fixed3.png" width="32%" alt="The Dashboard in dark mode, with the timer, current focus, quick actions and water card">
  <img src="shots/time-page.png" width="32%" alt="Time by Task: sessions grouped by task, with totals, rhythm and a plain-language reading">
  <img src="shots/settings-after.png" width="32%" alt="Settings: timer lengths, notifications, app behaviour, data export and diagnostics">
</p>

DeepWork is a **free, open-source alternative to Pomofocus, Forest, Todoist and a notebook of good intentions** — for people who want a Pomodoro timer, an Eisenhower matrix, a day planner, a habit tracker and a journal **in one window, with no account and no cloud**. Built with [Tauri 2](https://tauri.app/) and [Angular 22](https://angular.dev/), it runs as a native desktop app on **Windows, macOS and Linux**, and as an installable web app (PWA) in the browser.

**Looking for:** *Pomodoro timer without an account*, *offline focus timer*, *local task manager*, *open-source Forest alternative*, *Pomofocus alternative with tasks*, *Eisenhower matrix desktop app*, *habit tracker that stays on your machine*, *Tauri productivity app*. You found it.

---

## 🌟 Why this exists

Most productivity apps ask for an account before they show you a clock. Your tasks, habits and journal end up on someone else's server, behind a subscription, inside a product that can change its mind about both.

DeepWork exists because **a focus timer does not need the internet.**

- 🔒 Your database is a file on your computer — there is no backend to send it to
- 🆓 Free forever — no account, no API key, no subscription
- 🔌 Works offline, on a plane, behind a proxy, after the internet is gone
- 🛠️ Fork it, change it, ship your own version — MIT licensed
- 🧮 Same records, same reading, every time — the analysis is arithmetic and rules, **not AI**

This is a **personal project released for anyone who wants it**, not a product with a support SLA. If it helps you do deeper work, that is the point. If something is broken, an issue or a pull request is welcome.

> **A note from the maintainer:** I built DeepWork for myself because I wanted a timer, a task list and a record of where the week actually went — without signing up for another service to get them. It grew from there. Use it, fork it, change the colours, ship it to your team. The only thing I ask is that you keep the [LICENSE](LICENSE) notice intact. If you build something with it, I would like to hear about it — but you do not owe me anything.
>
> — **Rajat Malik**

---

## ⚡ Why DeepWork?

| Feature | **DeepWork** | Pomofocus | Forest | Todoist | Notion | Microsoft To Do |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Works fully offline** | ✅ | ⚠️ browser cache | ✅ mobile | ❌ | ❌ | ⚠️ |
| **Local database — no account** | ✅ | ⚠️ browser storage | ✅ | ❌ | ❌ | ❌ |
| **Free, with no usage cap** | ✅ | ✅ | ❌ one-time paid | ❌ premium tiers | ❌ premium tiers | ✅ |
| **Open source** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Pomodoro timer built in** | ✅ | ✅ | ✅ | ⚠️ integration | ❌ | ❌ |
| **Tasks + Eisenhower matrix** | ✅ | ❌ | ❌ | ⚠️ priorities | ⚠️ manual | ⚠️ |
| **Day planned in focus blocks** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Habits and streaks** | ✅ | ❌ | ❌ | ❌ | ⚠️ manual | ❌ |
| **Journal and writing correlation** | ✅ | ❌ | ❌ | ❌ | ✅ pages | ❌ |
| **Time by task, with rhythm** | ✅ | ❌ | ⚠️ | ⚠️ | ❌ | ❌ |
| **Plain-language analytics** | ✅ | ⚠️ charts only | ⚠️ charts only | ⚠️ charts only | ❌ | ⚠️ |
| **Desktop app: tray, mini widget, always-on-top** | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Reminders that persist across restarts** | ✅ | ❌ | ⚠️ | ✅ | ⚠️ | ✅ |
| **Excel/CSV import and export** | ✅ | ❌ | ❌ | ✅ | ✅ | ⚠️ |
| **No account required** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Hackable / MIT licensed** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

---

## ✨ Features

### 🎯 Focus & time

- ⏱️ **A Pomodoro cycle that behaves like one** — focus, short break and long break with configurable lengths, an animated ring and a session count until the next long break
- 🛎️ **A completion alert that asks to be answered** — it rings until you respond, with a tagged system notification, a shake whose length you choose in Settings, and a walk through a twelve-colour palette. Every alert carries one of 24 step-away lines for focus and 24 come-back lines for a break
- 🔕 **Pause, mute and focus everywhere** — the same panel opens from the sidebar, the phone's top bar, Settings and `Ctrl+Shift+Q`. A pause holds the timer and every reminder; a mute is sound-only and ends by itself
- 🪟 **A mini widget for the corner of your screen** — frameless, draggable, always on top, with play/skip/stop and an expand arrow. Minimising the app opens it; `Esc` restores the full window
- 🖥️ **Desktop manners** — system tray, start with the system, always on top, and an X that hides rather than quits, so a session can finish and ring while the window is away
- ⌨️ **A command palette on `Ctrl+K`** — searches session actions, pages and the task form, with arrow keys, Enter to run and Escape to close
- 🗂️ **A keyboard shortcut panel on `?`** — the current bindings, including Space to start/pause, `S` to skip, `R` to reset, `F` for fullscreen and `M` for the widget

### ✅ Tasks & planning

- 🧭 **An Eisenhower matrix** — four quadrants, drag-and-drop between them, a resizable task list and collapsible panels
- 📋 **A Jira-style status board** — To Do / In Progress / Done, filed into Today, Tomorrow, next week, later months, and the past sections behind them
- 📌 **A Today view that means today** — a task dated today, an overdue task still open, or one written today with no deadline. Starring a task pulls it onto today whatever its date says
- 🗓️ **A calendar of focus blocks** — your quadrants planned as pomodoros, at the block length and long-break cadence the timer already uses
- 📥 **Excel/CSV import with a real preview** — `.xlsx`, `.xlsm` and `.csv`, common header aliases (`Task`, `Due Date`, `Prio`, `Labels`, …), row validation and nothing written until you confirm. Duplicate titles are labelled and can be skipped
- 📤 **CSV export that tells you where the file went** — 24 columns, quick date ranges, an optional totals block, UTF-8 with a BOM so accents and CJK text survive Excel, written to Downloads with the full path reported
- ✏️ **Edit a task from wherever you read it** — one slide-in form over the page you were on. Add and edit from a board card, a matrix card, a calendar block, the dashboard or a date-section header without losing the route, scroll position or filter
- ⏲️ **Time by Task** — every focus session grouped by the work it paid for, not by row: all-time time, sessions and days, first and last session, a daily/weekly/monthly/one-off rhythm, a Today filter, a custom range, and week/month/year bars. Virtualised, so a thousand tasks cost the same as ten
- 🧹 **An unfinished-work policy you choose** — carry yesterday's open tasks forward (the default) or let them close when their day passes
- 🔔 **Reminders that keep asking** — store a title, note, moment and rhythm once. A reminder survives a restart, escalates instead of repeating on a stopwatch, carries *Done / Snooze / Stop* on its desktop notification, and never brings the window forward

### 🌱 Wellbeing & reflection

- 🔥 **Habits with a memory** — daily check-ins, the current streak and your personal best
- 📔 **A journal with a point** — dated entries, word counts, a weekly words chart, and the writing-versus-focus correlation surfaced on Analytics
- 📊 **Analytics with a reading, not just a chart** — focus, task, habit and journal figures with trends and streaks, each paired with the plain-language "what should I change?" half
- 💧 **A water reminder that asks** — off by default, offered rather than imposed, counted only while the app is running, and a single comfortable mouthful per drink (**50 ml** unless you choose another size)
- 🚶 **A stand-and-walk reminder** — the same manners: off by default, offered in the same two places, one click on the Dashboard to turn on or off

### 🌍 Everywhere you work

- 🖥️ **Native desktop apps** for Windows 10+, macOS and Linux x64
- 🌐 **The whole app in a browser** — [app.deepwork.rajatmalik.dev](https://app.deepwork.rajatmalik.dev/) can be installed as a PWA, with an install prompt, start-with-system support and a floating always-on-top timer where the browser allows it
- 🎙️ **Fully offline voice dictation & multi-language translation** - a local speech pipeline (DSP, ring buffer, Whisper.cpp runtime bridge, custom DeepWork vocabulary, encrypted audio cache), a floating waveform overlay with Ctrl/Cmd+Shift+V from any page, hands-free task/goal phrases, spoken punctuation and nine-language embedded dictionaries. Nothing leaves your machine; the desktop installer bundles the Whisper model (`ggml-small-q5_1.bin`) so dictation works offline out of the box (place a custom GGML model in the local `voice/models` folder to override it), and the browser build keeps browser voice typing
- 🌗 **Light, dark or system theme** — follows the OS unless you choose otherwise
- 💾 **Backup and restore** — one JSON file for sessions, tasks, habits, journal, water entries and standing reminders
- 🩺 **Logs and diagnostics** — five log files, an open-log-folder button and a copy-diagnostics action that includes the last 300 lines and your environment

### 🔒 Data

- 🗄️ **SQLite on your disk** (`deepwork.db`) — no backend, no account, no sync
- 🧠 **No cloud AI and no remote model** - goal, breakdown and progress analysis are deterministic rules the app carries inside itself, and optional speech recognition runs only against the bundled local model (or a custom GGML model you place on your own machine), with zero cloud fallback
- 📡 **No telemetry in the desktop app** — the web build counts visits with GoatCounter, and you can switch that off
- 🔤 **Fonts that travel with the app** — Inter and JetBrains Mono ship inside the bundle, so it looks like itself offline

---

## 🚀 Quick Start

### Option 1 — install an app (Windows, macOS, Linux)

<!-- Installer URLs pin the published v3.1.0 assets. The `_` in `DeepWork_` is
     percent-encoded so `npm run version:check` reads these as links to a
     published release, not as a claim about the current source version. -->
| Platform | File | Direct download |
|---|---|---|
| **Windows 10+ (64-bit)** | DeepWork 3.1.0 x64 setup (`.exe`) | [⬇ Download](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork%5F3.1.0_x64-setup.exe) |
| **macOS (Apple Silicon)** | DeepWork 3.1.0 arm64 (`.dmg`) | [⬇ Download](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork%5F3.1.0_aarch64.dmg) |
| **macOS (Intel)** | DeepWork x64 (`.dmg`) | [Choose the x64 image on the releases page](https://github.com/malikrajat/deepwork/releases) |
| **Linux (Debian/Ubuntu)** | DeepWork 3.1.0 amd64 (`.deb`) | [⬇ Download](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork%5F3.1.0_amd64.deb) |
| **Linux (Fedora/RHEL)** | DeepWork 3.1.0 x86_64 (`.rpm`) | [⬇ Download](https://github.com/malikrajat/deepwork/releases/download/v3.1.0/DeepWork-3.1.0-1.x86_64.rpm) |
| **Linux (portable)** | `.AppImage` when the release carries one | [See all releases](https://github.com/malikrajat/deepwork/releases) |

The table above is pinned to the **v3.1.0** installers, the newest published release (the source manifests are 5.1.0; refresh these URLs when v5.1.0 is tagged). The [releases page](https://github.com/malikrajat/deepwork/releases/latest) is the source of truth, and the app's **About ? Get it on another device** resolves each row against the newest release it has fetched.

### Because the installers are unsigned

This is the honest version of what happens on a fresh download:

- **Windows** — SmartScreen may interrupt with "Windows protected your PC", and UAC says _Unknown publisher_. Choose **More info → Run anyway** only if you trust the source. The publisher, copyright and category are set correctly in [`tauri.conf.json`](src-tauri/tauri.conf.json), so Add/Remove Programs names the developer even though the Authenticode signature is absent.
- **macOS** — Gatekeeper refuses the first launch with _"DeepWork" Not Opened — Apple could not verify "DeepWork" is free of malware_. That is the unsigned, un-notarized app, not a broken download. The Control-click → _Open_ trick no longer works on macOS 15 (Sequoia) or later, so open **System Settings → Privacy & Security → Security → Open Anyway** after trying once, or clear the flag from Terminal: `xattr -dr com.apple.quarantine /Applications/DeepWork.app`.
- **Linux** — `chmod +x DeepWork_*.AppImage` before running a portable build.

Every tagged release states plainly that the installers are unsigned and attaches `SHA256SUMS.txt` alongside them.

The full picture — what a certificate or notarization ticket would change, how to configure a certificate store or cloud signer, and how to verify a build before publishing — is in [`docs/code-signing.md`](docs/code-signing.md).

### Option 2 — open the web app

[app.deepwork.rajatmalik.dev](https://app.deepwork.rajatmalik.dev/) runs the whole app in a modern browser. Add it to your desktop from the address bar to install the PWA. In a browser tab it offers installation in the window and, once a week, as a system notification.

> The browser build stores its data in `localStorage` for that origin. Clearing site data erases it, and the desktop build is the one with the real SQLite database. Export a JSON backup before clearing anything.

### Option 3 — from source

```bash
git clone https://github.com/malikrajat/deepwork.git
cd deepwork
npm install

npm run start       # Angular dev server on http://localhost:4999 (browser build)
npm run tauri:dev   # the real desktop window, hot reload, 15–25 min on a first Rust build
```

Prerequisites and per-platform setup are in [Install, build and develop](#-install-build-and-develop). The dev server runs on **4999**, not 4200 — that is the port [`tauri.conf.json`](src-tauri/tauri.conf.json) points its `devUrl` at, and `npm run e2e` starts its own server on 4202 so the two never collide.

### Verify a download

Each release attaches `SHA256SUMS.txt`; compare it against your download before installing:

```powershell
Get-ChildItem .\DeepWork*.exe | Get-FileHash -Algorithm SHA256
```

```bash
sha256sum DeepWork_*.deb
```

### First launch

A one-time dialog offers **start with system**, **always on top** and **keep running in the tray**. No installer writes a startup entry, and nothing is enabled unless you ask for it.

| | |
|---|---|
| **Desktop** | Open DeepWork from the Start menu / Applications / your launcher |
| **Web** | Open [app.deepwork.rajatmalik.dev](https://app.deepwork.rajatmalik.dev/) and install it from the browser |
| **First useful thing** | Press `Ctrl+K`, pick *Add task*, then start a 25-minute session on it |

---

## 🗂️ The app, page by page

| Page | What is there |
|---|---|
| **Dashboard** | The focus timer and its ring, sessions against your daily goal, the next long break, the day's schedule headline, today's tasks, the water card and the desktop-behaviour card |
| **Today** | The day's own work on the same status board as Tasks: a task dated today, an overdue task still open, or one written today with no deadline |
| **Matrix** | The Eisenhower view: four quadrants, a resizable task list, drag-and-drop and collapsible panels |
| **Calendar** | Your quadrants scheduled into focus blocks — the day planned as pomodoros at the block length and long-break cadence your timer settings define |
| **Tasks** | The status board filed into date sections, with add, edit, delete, search, sort, Excel/CSV import and CSV export |
| **Analytics** | Focus, task, habit and journal figures with trends, streaks and a plain-language reading of each one |
| **Time by Task** | Every focus session grouped by the work it paid for: all-time totals, first and last session, repeat rhythm, Today, a custom range, and week/month/year bars |
| **Reminders** | Things that must not be missed: a title, a note, a moment and a rhythm, stored rather than scheduled, asked about until answered |
| **Habits** | Daily habits with the current streak, the personal best and a check-in strip per habit |
| **Journal** | Dated entries with word counts, a weekly words chart and the writing-versus-focus correlation |
| **Settings** | Timer lengths, notification sound and repeat interval, alert shake, water reminder, desktop behaviour, logs and diagnostics, JSON backup and restore, and the web visitor counter |
| **About** | Who builds this, how to get in touch, the update check, and the download rows for other devices |

Two things worth calling out because they are unusual:

- **Excel/CSV import with a real preview.** `Tasks → Import` accepts `.xlsx`, `.xlsm` and `.csv`, recognises common header aliases, validates every row, and writes nothing until you confirm. _Download template_ produces a dated workbook with dropdowns, header hints and an instructions sheet.
- **CSV export that tells you where the file went.** 24 columns per task, quick date ranges, an optional totals block, UTF-8 with a BOM, and the full path reported in the panel and in a toast. An existing name is never overwritten: the second export of the day becomes `export-2026-09-13 (2).csv`.

---

## 🔒 Privacy pledge

**The desktop app** makes only these network calls and **no others**:

1. **The update check** — one unauthenticated `GET` to the GitHub releases API for this repository, on startup and when you press _Check for updates_, cached for six hours so it does not burn the 60-requests-per-hour allowance. It sends nothing about you and reports nothing back.
2. **An installer download**, only when you press **Update**. The request is made by Rust with `curl`, falling back to `wget` if `curl` is absent ([`updates.rs`](src-tauri/src/updates.rs)); only `https` links to `github.com` are accepted, and only a file the app itself wrote to its own temp folder can be started. The exact byte size and GitHub's SHA-256 digest are both required and verified before the installer is started.
3. **Links you click**, opened in your real browser ([`opener.rs`](src-tauri/src/opener.rs)) — `http`, `https` and `mailto` only, with control characters refused.

The packaged desktop app runs **no analytics, no advertising, no crash reporting, no remote fonts and no third-party contact/captcha scripts**. Its Contact page does not load Web3Forms or hCaptcha; it links to the website contact form in your browser instead. The desktop Content Security Policy allows no third-party script origins.

**The web build and static website** add the following, all in the browser rather than the desktop app:

- **The visitor counter** uses [GoatCounter](https://www.goatcounter.com/) on [app-deepwork.goatcounter.com](https://app-deepwork.goatcounter.com/) so "is anybody actually using this?" has an answer without a server of its own. Under `Settings → Visitor Counter → Details`, **Count my visits** is on by default; with it off the script is never fetched at all. It sends the page path, page title, referrer and the browser's own screen width, language and time zone — never a task, a journal entry, a habit or any identifier. No GoatCounter token ships in the repository or bundle; a read-only statistics token you paste stays in that browser's `localStorage`, not in the database or exports.
- **Google Analytics 4** is loaded directly by `src/analytics.ts` on the published web build only, with Consent Mode v2 storage defaults set to `denied` until the site's certified consent flow updates them; Google Signals and ad personalisation signals are disabled. There is no Google Tag Manager container. It is never loaded in the desktop app.
- **The contact form** posts only when you press **Send** to Web3Forms with hCaptcha in the web build; no contact data is stored in the local database.
- **Static guide pages** load Google AdSense, and the hosting provider may inject privacy-friendly Cloudflare Web Analytics. The app screens themselves do not load ad code.

**Memory and resource collection.** Rust owns native memory, V8's tracing GC owns JavaScript objects, and a software-level collector (`SoftwareGcService`) bounds retained caches and deterministically disposes timers, listeners, media streams and workers. Browser voice audio is capped at 128 clips / 64 MB with a TTL, desktop backups keep the newest 20 copies, and logs rotate. See [docs/software-gc.md](docs/software-gc.md) for the boundaries.

**Where things are kept:**

| Build | Storage |
|---|---|
| Desktop (Tauri) | SQLite file `deepwork.db` in the app's data directory (`com.deepwork.app`): `%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `~/.local/share` on Linux |
| Browser | `localStorage` for that origin — clearing site data erases it |
| Logs (desktop) | `%LOCALAPPDATA%\com.deepwork.app\logs` · `~/Library/Logs/com.deepwork.app` · `~/.local/share/com.deepwork.app/logs`; Settings opens the folder for you |

**Backup and restore:** `Settings → backup` writes a single `deepwork-export-YYYY-MM-DD.json` containing your sessions, tasks, habits, journal, water entries and standing reminders. Importing one **overwrites your current data** after a confirmation prompt — it is a restore, not a merge, so export first if you are unsure.

---

## 🧠 Behaviour worth knowing

**The window.** The X hides DeepWork to the tray rather than quitting, and everything keeps running while it is hidden — a session can finish and ring. Tray → **Exit** (or turning off _keep running in the tray_) is what quits. Minimising shrinks the app into the mini widget. Every other window keeps its own close, minimise and zoom controls, and leaving the widget re-asserts them rather than assuming they came back.

**The completion alert.** A finished session rings until answered, from the app, the widget or the desktop notification. Every repeat arrives three ways: a tagged system notification, a shake whose length you choose, and the next colour of a twelve-entry palette. **Next** moves on and starts the next session, so answering it carries on rather than leaving a full clock waiting for a second press. A notification you cross comes back three minutes later — crossing is not answering.

**Ticking a task off** raises a card with a third list of 24 lines. It deliberately makes no sound and does not repeat: a task gets ticked off dozens of times a day.

**Time by Task groups the work, not the row.** A daily routine is a new task every day, so counting rows would answer the wrong question. *Code review* on Monday and *Code review* on Tuesday become one line with one all-time total, one first session, one last and one rhythm. A renamed task moves its history under the new name; a deleted task keeps the title recorded on its sessions (`013_add_session_task_title.sql`), so its hours do not turn into untasked time.

**The list is a window, not a page.** Only the rows inside the scroll viewport exist in the DOM, so scrolling is cheap however long the history gets. A row is a fixed-height summary; opening it raises a detail sheet with the breakdown table, stats and recent sessions.

**Standing reminders do not give up.** A reminder is a stored record rather than a timer, so closing the laptop does not cancel it: the first pass after a launch compares its moment with the wall clock and says *"It was due at 09:00. We kept it for you."* It repeats on a ladder — three, five, ten, fifteen, twenty, then every thirty minutes for **Insistent**; longer for **Steady** and **Gentle** — measured from the last real ring. The only exits are **Done**, **Snooze 10 min** and **Stop reminding**.

**Voice is local - down to the last audio frame.** The **Voice & language** page (`/voice`) is the home of the offline voice stack: local DSP (noise suppression, echo cancellation, automatic gain control, hysteresis voice-activity detection), a 12-second in-memory ring buffer, an embedded Whisper.cpp engine compiled into the desktop app with the bundled Whisper Small Q5_1 GGML model inside the installer, custom DeepWork and project vocabulary, a nine-language offline dictionary translator with script detection, encrypted XChaCha20 temporary audio cache, transcript history and a command cheat sheet. Press <kbd>Ctrl/Cmd+Shift+V</kbd> from any page for the universal overlay, or use the microphone inside task, quick-add and journal fields. Hands-free phrases such as "new task review the quarterly report by tomorrow high priority #work" create real local tasks or goals, and "comma / period / new paragraph" apply punctuation and formatting. The packaged desktop app never falls back to a cloud recognizer and never downloads a model: it ships with `ggml-small-q5_1.bin` inside the installer and runs whisper.cpp in-process, so dictation works offline out of the box (an optional custom model placed in the local `voice/models` folder overrides the bundled one).

In a browser tab or the installed PWA, the existing field microphones use the browser’s Web Speech API and explain a refused permission instead of failing silently; the pipeline tester, translation workbench, vocabulary, commands and encrypted-cache controls work offline in the browser too. Browsers without the Web Speech API hide the field microphone rather than offering one that cannot work.

---

## ⌨️ Keyboard shortcuts

| Keys | What they do |
|---|---|
| `Ctrl+K` | Open the command palette (pages, session actions, task form) |
| `?` | Open the keyboard shortcut panel |
| `Ctrl+N` | Add a task for today from any page (the browser takes this key for a new window; the desktop app does not) |
| `Ctrl+1` … `Ctrl+0` | Jump to Dashboard, Today, Matrix, Calendar, Tasks, Analytics, Time by Task, Habits, Journal, Settings. About has no number — open it from the version badge |
| `Ctrl+Shift+F` | Toggle focus mode |
| `Ctrl+Shift+V` | Start or stop offline voice dictation from any page (overlay + hands-free commands) |
| `Ctrl+Shift+Q` | Open the pause / mute / focus panel |
| `Space` | Start or pause the timer (Dashboard, when you are not typing in a field) |
| `S` / `R` | Skip the session / reset the cycle |
| `F` | Fullscreen the timer |
| `N` / `E` / `M` | Focus the next task / edit the linked task / open the mini widget |
| `Esc` | Leave the mini widget, leave focus mode, or close a dialog |
| `1` `2` `3` | With a task card focused: move it to To Do, In Progress or Done |
| `←` `→` | With a task card focused: walk it along the board |
| `Enter` | With a task card focused on the Tasks page: open it for editing |
| `←` `→` `Home` `End` | With the matrix divider focused: resize the task list (`Shift` for larger steps) |

---

## 🏗️ How it works

```text
┌──────────────────────────────┐
│  Angular 22                  │  standalone components, signals,
│  pages · services · utils    │  Tailwind, Lucide icons
└──────────────┬───────────────┘
               │  invoke() / tauri-plugin-sql
               ▼
┌──────────────────────────────┐
│  Tauri 2 (Rust)              │  tray · windows · notifications
│  shell + commands            │  autostart · downloads · opener
└──────────────┬───────────────┘  logging · update fetch
               │
               ▼
┌──────────────────────────────┐
│  SQLite                      │  deepwork.db in the per-user
│  numbered, additive migrations│  application-data directory
└──────────────────────────────┘

Browser build: the same Angular app, with localStorage
instead of SQLite and no Rust shell around it.
```

The analysis layer is pure TypeScript in [`insights.util.ts`](src/app/core/utils/insights.util.ts) — functions that take the records and `now`, return a figure and a sentence, and can be tested without a browser.

---

## 📦 Tech stack

**Frontend:** Angular 22 · TypeScript · Tailwind CSS 4 · RxJS · Lucide · `@codewithrajat/rm-ng-editor`
**Desktop:** Tauri 2 · Rust · `tauri-plugin-sql` (SQLite) · `tauri-plugin-notification`
**Testing:** Vitest · Playwright · ESLint · Prettier
**Bundled typefaces:** Inter · JetBrains Mono (SIL Open Font License 1.1)

---

## 🛠️ Install, build and develop

### Prerequisites

| Tool | Needed | Check |
|---|---|---|
| **Node.js** | `^22.22.3`, `^24.15.0` or `>=26` (see `engines` in `package.json`; `.nvmrc` pins 24.15.0) | `node --version` |
| **npm** | 11.x (`packageManager` in `package.json`) | `npm --version` |
| **Rust** | 1.88.0 or newer (Tauri builds and embedded whisper.cpp) | `rustc --version` |
| **Git** | any recent version | `git --version` |

Windows also needs **VS Build Tools** with the C++ workload; Linux needs the webkit2gtk/AppIndicator development packages. [SETUP.md](SETUP.md) has the exact commands per platform.

### Run it

```bash
git clone https://github.com/malikrajat/deepwork.git
cd deepwork
npm install

npm run voice:model # fetch/verify the ~181 MB bundled speech model (needed for installer builds)
npm run start       # browser build on http://localhost:4999
npm run tauri:dev   # desktop window with hot reload
```

### Build an installer

Tauri does **not** cross-compile: build each platform on that platform, or let CI do it.

| Platform | Command | Where the artefacts land |
|---|---|---|
| Windows (64-bit) | `npm run build:windows` | `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/msi/` and `bundle/nsis/` |
| Windows (32-bit) | `npm run build:windows32` | `src-tauri/target/i686-pc-windows-msvc/release/bundle/` |
| macOS (Intel) | `npm run build:mac` | `src-tauri/target/x86_64-apple-darwin/release/bundle/` |
| macOS (ARM) | `npm run build:mac-arm` | `src-tauri/target/aarch64-apple-darwin/release/bundle/` |
| Linux (64-bit) | `npm run build:linux` | `src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/` — `.deb`, `.rpm` and `.AppImage` |

There is no 32-bit macOS build (Apple removed 32-bit support in macOS 10.15), and no 32-bit Linux build: DeepWork's tray requires `libappindicator`, which Ubuntu does not publish for i386. CI publishes five installers: Windows x64 and x86, Linux x64, macOS arm64 and x64. See [`docs/platform-support.md`](docs/platform-support.md) for the exact requirements, the Ubuntu 24.04/glibc 2.39 baseline of the prebuilt Linux packages (older distributions need a build from source), and what has actually been validated per platform.

The exact file names carry the current version — on a 5.1.0 checkout they read `DeepWork_5.1.0_x64-setup.exe`, `DeepWork_5.1.0_amd64.deb` and `DeepWork_5.1.0_aarch64.dmg` — and artefacts sit under `target/<triple>/release/bundle/`, not directly under `target/release/`.

On Linux, `npm run build:linux` wraps the Tauri command: it checks the Node version and the WebKitGTK/AppIndicator packages before compiling, builds all three formats in one pass, and prints each artefact's path and size. Extra arguments go to Tauri unchanged — `npm run build:linux -- --debug` is the unoptimised build.

Every build fetches and verifies the bundled speech model (`ggml-small-q5_1.bin`, ~181 MB, pinned SHA-256) if it is not already present: the model is not committed to git because GitHub rejects files over 100 MB. `npm run voice:model` runs the same download/check directly and `npm run voice:model:check` verifies without network access. See [SETUP.md](SETUP.md#the-bundled-speech-model).

Two things are true of every build: **the fonts ship inside it**, and **the packaged app has no web inspector** — the `devtools` cargo feature is deliberately absent from [`src-tauri/Cargo.toml`](src-tauri/Cargo.toml). Debug builds get one either way.

**Upgrading keeps the user's work.** An installer replaces the application files; the SQLite database lives outside the bundle, under the same identifier (`com.deepwork.app`) and the same path. Migrations are additive and numbered, so a newer build applies only what an older database is missing. [`tests/unit/migrations-upgrade.spec.ts`](tests/unit/migrations-upgrade.spec.ts) applies the real SQL to an older schema and checks that tasks, sessions, habits, journal entries and settings survive.

---

## 🧪 Tests, coverage and CI

```bash
npm run lint             # ESLint
npm run typecheck        # strict tsc for the app and every unit/E2E spec
npm run css:audit        # fails on dead or test-only CSS
npm run format:check     # Prettier, check only (npm run format writes)
npm test                 # Vitest unit suite
npm run test:coverage    # + coverage; fails if the gate is not met
npm run coverage:summary # today's percentages and the distance to the 90% goal
npm run voice:model      # fetch/verify the pinned bundled speech model
npm run voice:model:check # verify the model without network access
npm run check:actions    # fail if a workflow uses a mutable action tag instead of a commit SHA
npm run sbom             # write a CycloneDX SBOM for npm + Cargo lockfiles to sbom.cdx.json
npm run e2e              # Playwright, starts its own dev server on 4202 (includes per-route axe accessibility baseline)
npm run build            # Angular production build
npm run verify           # format + lint + typecheck + CSS audit + versions + action pins + coverage + build + headers/SEO/links
```

**The coverage gate** is two rules, both in [`vitest.config.ts`](vitest.config.ts), and either one fails the run:

1. **Nothing goes backwards.** A floor per metric that the suite has already reached.
2. **The logic layer stays at 90%.** `src/app/core/utils/**` — the analytics engine, the CSV/xlsx/zip helpers, the date and windowing maths — must hold 90% statements, 90% lines and 90% functions.

Coverage is measured over **every** file in `src/app`, whether or not a test imports it. What is left below 90% is the pages and the browser shell, which the Playwright suite is meant to cover instead.

**CI** (`.github/workflows/`) runs for pushes to `main`, pull requests targeting `main`, `v*` tags and manual dispatch:

| Job | Runs |
|---|---|
| **Lint** | `npm run lint`, `npm run typecheck`, `npm audit --audit-level=high`, `npm run css:audit`, `npm run version:check`, `npm run check:links`, `npm run check:actions` |
| **Format** | `npm run format:check` over the whole repository |
| **Unit tests** | `npm run test:coverage` and `npm run coverage:summary` |
| **Build** | `npm run build`, `npm run check:headers`, `npm run check:seo` |
| **E2E** | `npm run e2e` against a dev server it starts itself |
| **Desktop checks** | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --lib`, `cargo audit` |
| **Installers** | fetches/verifies the pinned speech model, then `npm run tauri:build` per OS, independently, on pushes to `main` and `v*` tags |
| **Release** | on a `v*` tag, waits for every check job and the installer matrix, then publishes the installers, `SHA256SUMS.txt` and a CycloneDX SBOM (`sbom.cdx.json`) |

The check jobs run independently of the installer matrix, so a red check is reported on its own job; a tagged **Release** is only published after all checks and installers pass.

`deploy.yml` builds the web app with `npm run build:github` and publishes `dist/deepwork/browser` to GitHub Pages on every push to `main`. It writes the shell out a second time as `404.html`, because Pages has no rewrite rules and a refresh on `/tasks` would otherwise get GitHub's own 404. [`docs/deployment.md`](docs/deployment.md) has the settings this depends on.

---

## 📁 Project structure, and where to change what

```text
src/                 Angular frontend
  app/core/          services, constants, pure utilities (the measured logic layer)
  app/pages/         Dashboard, Today, Matrix, Calendar, Tasks, Analytics,
                     Time by Task, Reminders, Habits, Journal, Settings, About
  app/shared/        components, directives, pipes used by more than one page
src-tauri/           Rust side: tray, autostart, window/db/logging, downloads,
                     update fetch, opener
public/              PWA manifest, service worker, favicons, font licences
tests/unit/          Vitest specs      tests/e2e/   Playwright specs
specs/               Feature specifications (Spec Kit), 001 ? 024
docs/                Developer documentation — start at docs/INDEX.md
scripts/             version bump + coverage summary
```

A short map for the changes people actually want to make:

| To change… | Edit |
|---|---|
| What the app says about itself (tagline, version) | [`app-info.constants.ts`](src/app/core/constants/app-info.constants.ts) |
| The About page's wording and contact links | [`about.constants.ts`](src/app/core/constants/about.constants.ts) |
| Which platforms the download rows offer | [`downloads.constants.ts`](src/app/core/constants/downloads.constants.ts) |
| What the analysis computes | [`insights.util.ts`](src/app/core/utils/insights.util.ts) |
| The five log files and what goes in them | `log.service.ts` and `src-tauri/src/logging.rs` |
| Installer metadata, window size, bundle targets | [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json) |
| The version number, everywhere it is written down | `npm run version:bump -- x.y.z` |
| Where the visitor counter sends its data | [`visitor.constants.ts`](src/app/core/constants/visitor.constants.ts) |
| How the deployed site answers a deep link | [`pages-404.mjs`](scripts/pages-404.mjs) |

Documentation index: [`docs/INDEX.md`](docs/INDEX.md).

---

## 🚢 Releasing a new version

The version is written down in more places than one build system can see, and nothing reads the others, so one command writes them all:

```bash
npm run version:bump -- x.y.z    # package.json, both lock files, tauri.conf.json,
                                 # Cargo.toml, Cargo.lock, APP_VERSION, the docs
npm run version:check            # or fail if they have drifted apart
```

| File | What carries the number |
|---|---|
| [`package.json`](package.json) / [`package-lock.json`](package-lock.json) | `"version"` |
| [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json) | `"version"` — the installer's |
| [`src-tauri/Cargo.toml`](src-tauri/Cargo.toml) / `Cargo.lock` | the crate's `version` |
| [`app-info.constants.ts`](src/app/core/constants/app-info.constants.ts) | `APP_VERSION` — what About shows and what the update check compares against GitHub |
| `README.md`, `SETUP.md`, [`docs/code-signing.md`](docs/code-signing.md) | the artefact names in the examples |

`CHANGELOG.md` is deliberately left alone: a changelog records the versions of the past. Tags and releases live on GitHub — the app's update check reads that release list, so a version published without a tag is a version nobody is offered.

---

## 🩺 Troubleshooting

| Symptom | What to do |
|---|---|
| "Windows protected your PC" / _Unknown publisher_ | Expected while the installers are unsigned. That line is the Authenticode signature and nothing else |
| The window disappeared and the app is "still running" | It is in the tray: closing the window hides it. Tray → **Exit**, or turn off _keep running in the tray_ |
| No notification appeared | Check the OS notification permission for DeepWork, and the tray mute switch. On Windows, a reminder toast waits on screen; a normal one can slide away |
| Nothing rings when a session ends | `Settings → Notification sound` is probably `none`; the alert respects that choice |
| The browser build "lost" my data | Clearing site data clears `localStorage`. Export a JSON backup before clearing anything, and use the desktop build for the real database |
| `npm run tauri:dev` fails on Windows | Almost always the MSVC build tools or the WebView2 runtime. [SETUP.md](SETUP.md) lists both |
| `cargo` is not found in Git Bash | `export PATH="$HOME/.cargo/bin:$PATH"` |
| An export or a log file cannot be opened | The app reports the full path it wrote to. Logs: `Settings → Logs & Diagnostics` |
| Something is wrong and you want to hand over evidence | `Settings → Logs & Diagnostics → Copy diagnostics`, then email **support@rajatmalik.dev** with the paste |

Identical log lines within two seconds are folded with a `(×N)` count, so one repeating line cannot flood the files.

---

## 📜 Licence, credits and security posture

**Licence: MIT** — see [LICENSE](LICENSE). Use it, fork it, ship it, at your own risk and with no warranty.

**Credits.** Built by **Rajat Malik** ([rajatmalik.dev](https://rajatmalik.dev/)). Bundled typefaces: **Inter** and **JetBrains Mono**, both under the SIL Open Font License 1.1, with their licence files in `public/fonts/`.

**Security posture, stated rather than implied.** DeepWork's defence is that it has almost no attack surface: local assets, a local database, no backend and no remote content. What that means concretely, including the parts that are not reassuring:

- **Desktop Content Security Policy is strict** (`src-tauri/tauri.conf.json`): local assets only, with the local IPC bridge and the GitHub release API as the only connection exceptions; no third-party script origins are allowed. The contact form, hCaptcha and Web3Forms load only in the browser build — on desktop the Contact page links out to the website form instead — and the web build's `public/_headers` adds its own security headers with a strict app CSP on `/*` and an AdSense-only CSP on `/guides/*`. DevTools are off in release builds.
- **Downloads are verified before they can run**: the updater requires both the release's reported byte size and a well-formed SHA-256 digest and refuses to auto-install when either is missing; only `https` URLs under this repository's release path are accepted. The installers are still **unsigned** (no Authenticode or Developer ID certificate), so Windows SmartScreen and macOS Gatekeeper warnings remain until signing secrets are supplied — see [docs/code-signing.md](docs/code-signing.md).
- **Only `http`, `https` and `mailto` links are opened**, with control characters refused, and they open in your real browser rather than inside the webview.
- **Release builds have no web inspector**, and a second instance is refused so two copies cannot fight over the database.
- **Every port and permission the desktop shell needs** is declared in `src-tauri/capabilities/`, rather than the frontend being given blanket access.
- **CI supply chain and release inventory**: every GitHub Actions reference is pinned to a full commit SHA (`npm run check:actions` enforces it), and tagged releases attach a CycloneDX SBOM (`sbom.cdx.json`) covering production npm packages, all Cargo crates in the build closure and the bundled speech model's pinned checksum.

Found a security problem? Open an issue at [github.com/malikrajat/deepwork/issues](https://github.com/malikrajat/deepwork/issues) with as much detail as you can share, or use the contact details on the About page if the report should not be public.

---

## 📚 Documentation

- **[docs/INDEX.md](docs/INDEX.md)** — every guidance file in the repository, in one index
- **[SETUP.md](SETUP.md)** — per-platform prerequisites, Rust toolchain and Linux build packages
- **[docs/code-signing.md](docs/code-signing.md)** — signing, notarization and getting past Gatekeeper
- **[docs/deployment.md](docs/deployment.md)** — GitHub Pages, the custom domain and the `404.html` shell
- **[docs/angular-best-practices.md](docs/angular-best-practices.md)** — the conventions this frontend follows
- **[docs/memory-footprint.md](docs/memory-footprint.md)** — where the desktop app's memory goes
- **[CHANGELOG.md](CHANGELOG.md)** — release notes, version by version

Hit a wall? `Settings → Logs & Diagnostics` copies the last 300 lines plus your environment, which answers most bug reports before they are asked.

---

## 🤝 Contributing

Contributions of all kinds are welcome — bug fixes, new features, docs improvements, or an issue with a clear reproduction. The project is maintained on a best-effort basis with no SLA; please be patient with response times.

```bash
git clone https://github.com/malikrajat/deepwork.git
cd deepwork
npm install
npm run verify        # lint + CSS audit + tests + build
npm run e2e           # the browser suite (advisory today)
```

Before opening a pull request:

- Keep the logic layer's 90% coverage gate green (`npm run test:coverage`).
- Run `npm run css:audit` if you touch a stylesheet — dead CSS fails CI.
- Run `npm run version:check` if you touch a versioned file.
- Describe the user-facing change, not only the code.

Good first issues are tagged [here](https://github.com/malikrajat/deepwork/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). By contributing you agree your code will be MIT licensed.

---

## ☕ Support

DeepWork is free and always will be. If it saves you a subscription, a distraction or a spreadsheet, consider starring the repo and sharing it with someone who would find it useful. That is what helps a project like this grow.

No pressure. A star is a click; a share is a sentence.

---

<div align="center">

### ⭐ If you find this useful, please [star the repo](https://github.com/malikrajat/deepwork) — it helps others discover it.

**Maintained by [Rajat Malik](https://rajatmalik.dev) ([@malikrajat](https://github.com/malikrajat))**

[Website](https://rajatmalik.dev) · [GitHub](https://github.com/malikrajat) · [Web app](https://app.deepwork.rajatmalik.dev/) · [Report a bug](https://github.com/malikrajat/deepwork/issues/new) · [Request a feature](https://github.com/malikrajat/deepwork/issues/new)

<sub>Tags: pomodoro · focus-timer · task-manager · eisenhower-matrix · habit-tracker · journal · productivity · offline-first · local-first · tauri · angular · rust · sqlite · pwa · open-source · privacy · no-account · windows · macos · linux</sub>

</div>

---

## Statistics

[![GitHub release](https://img.shields.io/github/v/release/malikrajat/deepwork?label=release&logo=github)](https://github.com/malikrajat/deepwork/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/malikrajat/deepwork/total?logo=github)](https://github.com/malikrajat/deepwork/releases)
[![GitHub issues](https://img.shields.io/github/issues/malikrajat/deepwork.svg)](https://github.com/malikrajat/deepwork/issues)
[![GitHub stars](https://img.shields.io/github/stars/malikrajat/deepwork.svg?style=social)](https://github.com/malikrajat/deepwork/stargazers)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/malikrajat/deepwork/blob/main/LICENSE)

---

## Support This Project

If **DeepWork** has helped you plan a better day, protect your focus or finally see where the week went, please consider supporting it.

If this app has saved you a subscription, a distraction or a spreadsheet, **please consider giving it a star!**

**Why star this repo?**

- Help other developers and makers discover a local-first alternative
- Support continued development and improvements
- Show appreciation for free, quality tools
- Boost visibility in the productivity and open-source communities
- Support ongoing development and maintenance
- Encourage more open-source contributions
- Help people find a focus tool that does not need their data

### **Want More Quality Libraries?**

This is one of several useful projects I have built. **[Explore my other JavaScript & web development libraries](https://github.com/malikrajat?tab=repositories)** that might solve your next challenge:

- **Utility libraries** for common development tasks
- **UI components** for better user experiences
- **Performance tools** for optimisation
- **Mobile-friendly solutions** for responsive apps

**Found them helpful?** A star on each repo you find useful helps tremendously! It takes just one click but means the world to open-source maintainers.

[![GitHub](https://img.shields.io/badge/View_All_Repositories-181717?logo=github)](https://github.com/malikrajat?tab=repositories)
[![GitHub followers](https://img.shields.io/github/followers/malikrajat?style=social)](https://github.com/malikrajat)
[![GitHub stars](https://img.shields.io/github/stars/malikrajat/deepwork?style=social)](https://github.com/malikrajat/deepwork/stargazers)

---

## Support and Community

### Getting Help

Need assistance? Here is where to find it.

| Support Channel | Link | Best For |
|----------------|------|----------|
| Bug Reports | [Report Bug](https://github.com/malikrajat/deepwork/issues/new) | Technical issues |
| Feature Requests | [Request Feature](https://github.com/malikrajat/deepwork/issues/new) | New features |
| Questions & ideas | [Open an issue](https://github.com/malikrajat/deepwork/issues) | General questions |
| Email | [support@rajatmalik.dev](mailto:support@rajatmalik.dev?subject=DeepWork%20Support) | Direct support |

### Documentation

- [GitHub Repository](https://github.com/malikrajat/deepwork)
- [Web App](https://app.deepwork.rajatmalik.dev/)
- [Changelog](https://github.com/malikrajat/deepwork/blob/main/CHANGELOG.md)
- [Documentation Index](https://github.com/malikrajat/deepwork/blob/main/docs/INDEX.md)
- [Code Signing & Gatekeeper](https://github.com/malikrajat/deepwork/blob/main/docs/code-signing.md)

### Community

- Star the repository to show support
- Watch for updates and new releases
- Share your use cases and feedback
- Contribute code, examples or documentation

### Stay Updated

- Follow the project on [GitHub](https://github.com/malikrajat/deepwork)
- Star the repository for updates
- Watch for new releases on the [releases page](https://github.com/malikrajat/deepwork/releases)

---

## Acknowledgements

DeepWork was built to make focused work and an honest record of it available without a vendor, an account or a network hop.

Special thanks to:

- **The Tauri, Angular and SQLite teams** — for the foundations this app stands on
- **The Inter and JetBrains Mono designers** — for typefaces that travel offline with the app
- **Contributors** — for making the app better with every issue and pull request
- **Everyone trying to do deeper work** — for reminding us that the best productivity tool is the one that gets out of the way

---


## Sponsor

DeepWork is free, open-source and MIT-licensed. If it helps you or your company, please consider sponsoring its development (and the Mac build machine fund): **[Sponsor @malikrajat on GitHub](https://github.com/sponsors/malikrajat)**.

<p align="center">
  <a href="https://github.com/sponsors/malikrajat">
    <img src="https://img.shields.io/badge/Sponsor%20DeepWork-%E2%9D%A4-db61a2?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor DeepWork on GitHub" />
  </a>
</p>

## License

MIT ? see [LICENSE](LICENSE). The MIT License covers DeepWork's own source code, documentation, interface copy and assets. Third-party product names and trademarks remain the property of their owners and are used only for identification and interoperability. Open-source dependencies and bundled assets remain under their own licenses ? see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Other Libraries

### UI Components

| Library                            | Description                                                                                     | npm Link                                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **@codewithrajat/rm-ng-drop**      | Angular 22 file drop, file preview and searchable dropdown with signals and zone-less rendering | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-drop.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-drop)     |
| **rm-range-slider**                | Lightweight two-thumb range slider with tooltips and color customization                        | [![npm](https://img.shields.io/npm/v/rm-range-slider.svg)](https://www.npmjs.com/package/rm-range-slider)                         |
| **rm-ng-range-slider**             | Angular-specific version of the dual range slider                                               | [![npm](https://img.shields.io/npm/v/rm-ng-range-slider.svg)](https://www.npmjs.com/package/rm-ng-range-slider)                   |
| **rm-carousel**                    | Simple, responsive carousel component                                                           | [![npm](https://img.shields.io/npm/v/rm-carousel.svg)](https://www.npmjs.com/package/rm-carousel)                                 |
| **rm-image-slider**                | Minimal image slider with smooth transitions                                                    | [![npm](https://img.shields.io/npm/v/rm-image-slider.svg)](https://www.npmjs.com/package/rm-image-slider)                         |
| **rm-ng-star-rating**              | Configurable Angular star rating component with readonly mode                                   | [![npm](https://img.shields.io/npm/v/rm-ng-star-rating.svg)](https://www.npmjs.com/package/rm-ng-star-rating)                     |
| **@codewithrajat/rm-ng-typeahead** | Angular autocomplete/typeahead component with search suggestions and keyboard navigation        | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-typeahead.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-typeahead) |
| **@codewithrajat/rm-ng-editor**    | Rich text editor component for Angular applications with customizable toolbar support           | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-editor.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-editor) |
| **@codewithrajat/universal-document-viewer**    | Rich text editor component for Angular applications with customizable toolbar support           | [![npm](https://img.shields.io/npm/v/@codewithrajat/universal-document-viewer.svg)](https://www.npmjs.com/package/@codewithrajat/universal-document-viewer) |
| **@codewithrajat/universal-player** | Framework-agnostic universal media player for video, audio, images and embeds. One headless TypeScript core, one `<universal-player>` web component and adapters for React, Vue, Angular, Svelte 4 and Svelte 5. Automatic engine selection across native, HLS, DASH, YouTube, Vimeo, generic embed and chunked playback. **Zero runtime dependencies, tree-shakeable, ESM-only** — built-in captions, quality, chapters, playlists, surveys, theming, i18n, keyboard shortcuts and WCAG 2.2 AA-oriented markup. |  [![npm](https://img.shields.io/badge/npm-1.0.0-blue?logo=npm)](https://www.npmjs.com/package/@codewithrajat/universal-player) |

---

### Monitoring & Diagnostics

| Library                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Link                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **@codewithrajat/rm-logvault** | Offline-first browser error tracking, logging and one-file diagnostics export. Redacts PII before writing, stores in IndexedDB, uploads only to your own endpoint. **Zero dependencies, tree-shakeable, framework-agnostic** — React, Vue, Angular, axios and TanStack Query adapters included.| [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-logvault.svg)](https://www.npmjs.com/package/@codewithrajat/rm-logvault) |
| **@codewithrajat/tracepulse**  | Zero-dependency API request monitoring, timing and performance observability. Instruments `fetch()` and XHR automatically, measures queue, time-to-response, response-body and UI-render phases, classifies warning/critical thresholds and prints colour-coded console reports or self-contained HTML/JSON exports — no backend, agent or account. **Zero dependencies, tree-shakeable, framework-agnostic** — React, Angular, Vue, Svelte, Node and edge-runtime recipes included. | [![npm](https://img.shields.io/badge/npm-1.0.0-blue?logo=npm)](https://www.npmjs.com/package/@codewithrajat/tracepulse)         |
| **@codewithrajat/runtime-debug-panel** | Framework-independent runtime diagnostics overlay for browser JavaScript. A Lit/Web Components floating panel in Shadow DOM with an Overview tab (this tab's JavaScript heap, event-loop-derived CPU estimate, origin storage, fourteen-day local trends) and a TracePulse tab listing live request timings from the optional `@codewithrajat/tracepulse` peer. Powered by a headless runtime core: lifecycle controller, strictly serial sampling engine, collector registry, bounded frozen snapshot store and capability detection. **Explicit ESM subpath exports, tree-shakeable, no backend, agent or account.** | [![npm](https://img.shields.io/npm/v/@codewithrajat/runtime-debug-panel.svg)](https://www.npmjs.com/package/@codewithrajat/runtime-debug-panel) |

---

### PDF & Export Libraries

| Library                                | Description                                                                        | npm Link                                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **rm-ng-export-to-csv**                | Export JSON data to CSV with zero dependencies                                     | [![npm](https://img.shields.io/npm/v/rm-ng-export-to-csv.svg)](https://www.npmjs.com/package/rm-ng-export-to-csv)                               |
| **@codewithrajat/rm-ng-pdf-export**    | Image-based PDF export tool for Angular applications                               | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-pdf-export.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-pdf-export)       |
| **@codewithrajat/rm-ng-structure-pdf** | Generate structured PDFs for reports, invoices, or documents                       | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-structure-pdf.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-structure-pdf) |
| **@codewithrajat/rm-ng-pdf-viewer**    | Angular PDF viewer component with zoom, navigation, and document rendering support | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-pdf-viewer.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-pdf-viewer)       |

---

### Chrome Extension

| Library                | Description                                                          | Link                                                                                                                                    |
| ---------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **quickocr**           | Chrome extension that extracts text from images using OCR technology | [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/quickocr/releases)           |
| **readLoude**          | Chrome extension that reads web pages aloud, e.g. articles           | [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/readLoude/releases)          |
| **ai-assistant-reply** | AI Chrome extension to auto-generate replies on LinkedIn posts       | [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/ai-assistant-reply/releases) |

---

### VS Code Extension

| Library                   | Description                                                                                         | Link                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **dead-css-cleaner**      | VS Code extension for identifying and cleaning unused CSS styles                                    | [![Install](https://img.shields.io/badge/Install-VS_Code-007ACC?logo=visualstudiocode&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=RajatMalik.dead-css-cleaner) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/dead-css-cleaner/releases)           |
| **file-coverage-insight** | VS Code extension for automatically generated component file coverage on open                       | [![Install](https://img.shields.io/badge/Install-VS_Code-007ACC?logo=visualstudiocode&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=RajatMalik.file-coverage-insight) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/file-coverage-insight/releases) |
| **npmDepScript**          | Run npm scripts and review outdated, deprecated and vulnerable dependencies without leaving VS Code | [![Install](https://img.shields.io/badge/Install-VS_Code-007ACC?logo=visualstudiocode&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=RajatMalik.npm-dep-script) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/npmDepScript)                          |
| **CommitWriter** | Generate AI commit messages from your staged Git diff in VS Code — OpenAI, Claude, Gemini, DeepSeek, OpenRouter, Ollama, LM Studio, llama.cpp, vLLM or OpenCode. Keys stay in the OS keychain. Never commits. | [![Install](https://img.shields.io/badge/Install-VS_Code-007ACC?logo=visualstudiocode&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=RajatMalik.commitwriter) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/CommitWriter) |

---

### JetBrains Plugin

| Library | Description | Link |
| --- | --- | --- |
| **Commit Generator** | AI commit messages from the files you check in the Commit panel. Works in all JetBrains IDEs with OpenAI, Claude, Gemini, DeepSeek, Ollama and more. Keys stay in the OS keychain. Never commits. | [![Install](https://img.shields.io/badge/Install-JetBrains-000000?logo=jetbrains&logoColor=white)](https://plugins.jetbrains.com/plugin/36380-commit-generator) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/commit-generator) |

---

### Desktop Applications - All Platforms

| Library       | Description                                                                       | Link                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **deepwork**  | Cross-platform productivity application for focus sessions and deep work tracking | [![Website](https://img.shields.io/badge/Website-deepwork.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://deepwork.rajatmalik.dev/) [![Web App](https://img.shields.io/badge/Web_App-app.deepwork.rajatmalik.dev-success?logo=googlechrome&logoColor=white)](https://app.deepwork.rajatmalik.dev/) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/deepwork/releases) |
| **JsSandbox** | Free, open-source desktop JavaScript playground that runs your code as you type. Node.js, sandboxed browser and hybrid runtimes, TypeScript/JSX, in-app npm and optional bring-your-own-key AI. No account, no telemetry. | [![Website](https://img.shields.io/badge/Website-jsandbox.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://jsandbox.rajatmalik.dev/) [![Download](https://img.shields.io/badge/Download-Windows-success?logo=windows&logoColor=white)](https://jsandbox.rajatmalik.dev/download.html) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/JsSandbox) |
| **Snapleaf** | Local-first screenshot studio for Windows 10/11. Press PrtSc, capture a rectangle, circle or freehand lasso, annotate inline or in a full studio editor, then copy, save or share via a local QR link. No account, no telemetry, MIT licensed. | [![Website](https://img.shields.io/badge/Website-snapleaf.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://snapleaf.rajatmalik.dev/) [![Download](https://img.shields.io/badge/Download-Windows_x64-success?logo=windows&logoColor=white)](https://github.com/malikrajat/snapleaf/releases/latest) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/snapleaf) |
| **AtlasGit** | Free, open-source, local-first visual Git workbench built with Rust, Tauri 2 and React 19. Multi-lane history map, three-pane Conflict Studio, interactive rebase, Gitflow and optional bring-your-own-key AI. No account needed. Windows and Linux, MIT licensed. | [![Website](https://img.shields.io/badge/Website-atlesgit.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://atlesgit.rajatmalik.dev/) [![Download](https://img.shields.io/badge/Download-Windows_%7C_Linux-success?logo=github&logoColor=white)](https://github.com/malikrajat/atlasgit/releases/latest) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/atlasgit) |
| **Kestrel** | Swift, lightweight file manager for Windows 11 and Linux, pairing File Explorer’s file-management power with Finder-style browsing. Seven views, tabs, Quick Look, tags, Smart Folders and fast indexed search. | [![Website](https://img.shields.io/badge/Website-kestrel.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://kestrel.rajatmalik.dev/) [![Download](https://img.shields.io/badge/Download-Windows_%7C_Linux-success?logo=github&logoColor=white)](https://github.com/malikrajat/kestrel/releases/latest) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/kestrel) |
| **HabitPilot** | Local-first health and habit tracking with consent-gated AI — Tauri v2 desktop app + React/PWA, on-device webcam chew counting, deterministic analytics, and a Fastify AI gateway | [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/HabitPilot-main/releases) |
---

### Device Detection

| Library                    | Description                                    | npm Link                                                                                                                |
| -------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **rm-ng-device-detection** | Detect device type, OS, and browser in Angular | [![npm](https://img.shields.io/npm/v/rm-ng-device-detection.svg)](https://www.npmjs.com/package/rm-ng-device-detection) |

---

### Notifications

| Library                                  | Description                                                                                      | npm Link                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **rm-pushnotify**                        | Lightweight push-style toast notification utility                                                | [![npm](https://img.shields.io/npm/v/rm-pushnotify.svg)](https://www.npmjs.com/package/rm-pushnotify)                                               |
| **@codewithrajat/rm-toast-notification** | Cross-platform toast and desktop notification library for web, Angular, and desktop applications | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-toast-notification.svg)](https://www.npmjs.com/package/@codewithrajat/rm-toast-notification) |

---

### Layout & Dynamic Rendering

| Library                  | Description                                                                                 | Link                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **@codewithrajat/rm-ng-dynamic-layout** | Dynamic layout rendering engine for Angular applications using JSON-driven UI configuration | [![npm](https://img.shields.io/npm/v/@codewithrajat/rm-ng-dynamic-layout.svg)](https://www.npmjs.com/package/@codewithrajat/rm-ng-dynamic-layout) |

---

### Developer Tools & Extensions

| Library                        | Description                                                     | npm Link                                                                                                                        |
| ------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **rm-colorful-console-logger** | Structured and colorized console logging utility for developers | [![npm](https://img.shields.io/npm/v/rm-colorful-console-logger.svg)](https://www.npmjs.com/package/rm-colorful-console-logger) |

---

### Meta & Personal Branding

| Library         | Description                                                      | npm Link                                                                                          |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **about-rajat** | Developer portfolio package for branding and quick personal info | [![npm](https://img.shields.io/npm/v/about-rajat.svg)](https://www.npmjs.com/package/about-rajat) |


---

### Websites & Live Products

| Website | Description | Link |
| --- | --- | --- |
| **rajatmalik.dev** | Personal portfolio and engineering site: role fit, skills, 15+ years of experience, 30+ open-source libraries and tools, talks, selected product work and 150+ technical articles. Hand-written HTML and CSS with **no framework and no build step**, published from GitHub Pages with structured data and plain-text profiles for search engines and AI assistants. | [![Website](https://img.shields.io/badge/Website-rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://rajatmalik.dev/) |
| **dailymilk.rajatmalik.dev** | **DailyMilk** — free, installable dairy operations PWA for milk delivery businesses. Tracks milkmen, daily milk entries, milk rates and price lists, purchases and customer payments, then turns them into CSV and PDF reports, with full JSON database export/import and offline support. Built with an **Angular signals** dashboard and Firebase auth/storage; installable on Android, iOS, Windows, macOS and Linux. | [![Website](https://img.shields.io/badge/Website-dailymilk.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://dailymilk.rajatmalik.dev/) |
| **rent.rajatmalik.dev** | **Rents Collections** — a calm, secure workspace for landlords and property managers to keep tenancies, rent schedules and payment reminders in one place instead of scattered across spreadsheets and notes. Responsive React interface with a dark, focused UI. | [![Website](https://img.shields.io/badge/Website-rent.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://rent.rajatmalik.dev/) |
| **metapurge.rajatmalik.dev** | **Remove image metadata** — a calm, private workspace where you drop a photo, see every field it carries (GPS coordinates, camera serial, timestamps, software tags, XMP/IPTC blocks, embedded thumbnails) and strip the ones you choose. Everything runs in the browser: no upload, no account, no server, and JPEG, PNG, WebP, GIF, TIFF, SVG and ICO are rewritten without recompressing a single pixel. Dark, responsive, keyboard-friendly UI with per-field control and a verified result. | [![Website](https://img.shields.io/badge/Website-metapurge.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://metapurge.rajatmalik.dev/) |
| **deepwork.rajatmalik.dev** | **Product site for DeepWork** — the page that explains a free, local-first focus timer, task board and habit tracker, and hands you the download. Angular 22, prerendered at build time into one static `index.html`, so every word reads with JavaScript off and for crawlers that never run it; no router, no lazy loading, no animation library, no component styles. Six written guides plus a hub page and six legal, policy and contact pages ship as plain static files, every screenshot is a production build of the real app, the visitor count is a first-party beacon, and a 500-assertion audit drives the built page at ten widths. | [![Website](https://img.shields.io/badge/Website-deepwork.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://deepwork.rajatmalik.dev/) |
| **DeepWork** | **Free, open-source, 100% local focus timer, task board and habit tracker** — a Tauri 2 desktop app for Windows, macOS and Linux plus an installable Angular 22 PWA, with SQLite on disk through `tauri-plugin-sql` (localStorage in the browser), eighteen screens covering the Pomodoro timer, Eisenhower matrix, Jira-style task board, day planner, habits, journal, standing reminders and Time by Task, and analysis that is deterministic arithmetic and rules rather than AI; no account, no backend, no telemetry in the desktop build, MIT licensed. Ships five CI-built installers, 2,321 Vitest cases across 159 spec files, 169 Playwright flows in 26 files (including an axe-core WCAG A/AA accessibility baseline across all 18 routes in light and dark themes), a 90% coverage gate on the logic layer and 24 written feature specs. | [![Web App](https://img.shields.io/badge/Web%20App-app.deepwork.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://app.deepwork.rajatmalik.dev/) |
| **canvas.rajatmalik.dev** | **Canvas Studio** — "Your words, art-directed." | [![Website](https://img.shields.io/badge/Website-canvas.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://canvas.rajatmalik.dev/) |
| **checkrolefit.rajatmalik.dev** | **Role Fit Analyzer** — privacy-first, frontend-only web app that scores a resume against one job posting (0–100, with matched, partial and missing requirements) and builds a truthful, job-specific LaTeX PDF in the browser. No account, no upload server. | [![Website](https://img.shields.io/badge/Website-checkrolefit.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://checkrolefit.rajatmalik.dev/) |
| **jsandbox.rajatmalik.dev** | **JsSandbox** — free, open-source desktop JavaScript playground that runs your code as you type, with a download page for the Windows installer. | [![Website](https://img.shields.io/badge/Website-jsandbox.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://jsandbox.rajatmalik.dev/) |
| **snapleaf.rajatmalik.dev** | **Snapleaf** — free, local-first screenshot studio for Windows 10/11 with inline and studio annotation, auto-numbered steps, pixelate redaction and QR sharing. No account, no telemetry, MIT licensed. | [![Website](https://img.shields.io/badge/Website-snapleaf.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://snapleaf.rajatmalik.dev/) |
| **atlesgit.rajatmalik.dev** | **AtlasGit** — official site with downloads and documentation for the local-first visual Git workbench, with an interactive Conflict Studio demo and real app screenshots. Static HTML, CSS and vanilla JavaScript. | [![Website](https://img.shields.io/badge/Website-atlesgit.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://atlesgit.rajatmalik.dev/) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/atlesgit-web) |
| **kestrel.rajatmalik.dev** | **Kestrel** — product site for the private, offline file manager for Windows 11 and Linux, showing its seven views, Finder-style flow, power tools and performance figures. | [![Website](https://img.shields.io/badge/Website-kestrel.rajatmalik.dev-blue?logo=googlechrome&logoColor=white)](https://kestrel.rajatmalik.dev/) [![GitHub](https://img.shields.io/badge/GitHub-Repository-blue?logo=github)](https://github.com/malikrajat/kestrel-web) |

---


### All Packages

Browse all my packages:

- [npm: @codewithrajat](https://www.npmjs.com/~codewithrajat)
- [npm: rajatmalik](https://www.npmjs.com/~rajatmalik)
- [GitHub: @malikrajat](https://github.com/malikrajat?tab=repositories)

---

## Author

**Rajat Malik**

Full-Stack Developer and Frontend Architect at Siemens with 14+ years building scalable enterprise platforms, specializing in micro-frontends, AI-native development, React, and Angular.
Author of 10+ open-source libraries and 100+ technical articles, driving innovation through developer-friendly tools, performance optimization, and AI-assisted workflows.

### GET IN TOUCH

- Portfolio:  [rajatmalik.dev](https://rajatmalik.dev)
- Email:      [support@rajatmalik.dev](mailto:support@rajatmalik.dev)
- LinkedIn:   [errajatmalik](https://linkedin.com/in/errajatmalik)
- GitHub:     [@malikrajat](https://github.com/malikrajat)
- npm:        [rajatmalik](https://www.npmjs.com/~rajatmalik)

### SOCIAL PRESENCE

- Threads:    [rajatmalik](https://www.threads.net/@er.rajatmalik)
- Twitter/X:  [rajatmalik](https://x.com/er_rajatmalik)
- BlueSky:    [rajatmalik](http://devrajat.bsky.social)

### CONTENT & WRITING

- Medium:    [rajatmalik](https://medium.com/@codewithrajat)
- Dev.to:    [rajatmalik](https://dev.to/codewithrajat)
- Substack:   [rajatmalik](https://codewithrajat.substack.com)
- Hashnode:   [rajatmalik](https://hashnode.com/@codeswithrajat)

---

<p align="center">
  Made with dedication by <a href="https://rajatmalik.dev">Rajat Malik</a>
</p>
