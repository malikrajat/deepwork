# Feature Specification: Mini widget from the system minimise button

**Feature branch**: `version3.0`
**Status**: Implemented
**Created**: 2026-09-18

## Summary

Make the mini widget the answer to *every* way of shrinking the window — the
window's own minimise button, the taskbar, `Win`+`↓`, and the clock card — and make
the widget itself worth looking at: no title bar, a colourful countdown ring around
the running time, a play/pause button, and a login launch that opens it so DeepWork
is not forgotten at the start of the day.

## User Scenarios & Testing

### Primary stories

1. **Minimise the window.** The user presses the window's minimise button; instead
   of disappearing into the tray, DeepWork shrinks into the widget where it was.
2. **Minimise from any page.** The same happens on Tasks, Calendar, Analytics — the
   widget is app chrome, not a dashboard feature.
3. **See the session filling.** The widget shows the time inside a ring that
   starts empty, fills as the session runs, and closes when the session ends —
   the same way, in the same direction, as the clock on the Dashboard.
4. **Start or pause without expanding.** A play/pause button in the widget runs the
   timer.
5. **A chrome-free widget.** No title bar, and therefore no minimise, maximise or
   close buttons on the widget.
6. **Do not miss the day's start.** A copy launched by the OS at login opens the
   normal DeepWork window instead of waiting invisibly in the tray.
7. **Get back out.** The expand arrow, or `Esc`, restores the full window at its
   previous size, position and title bar.

### Acceptance criteria

- **AC-1** Pressing the window minimise button, in any route, produces the mini
  widget and not the tray.
- **AC-2** The widget has no native title bar and no minimise/maximise/close
  controls of its own. Its own controls are start/pause, skip, stop and expand,
  plus the silence button the completion alert puts inside the ring.
- **AC-3** The countdown ring is empty the moment a session (focus, short break or
  long break) starts, fills as time passes, and closes into a whole circle when
  the time is up — reading exactly the same value (`TimerService.progress`) as the
  Dashboard clock, so the two can never look like they are running opposite ways.
- **AC-4** The ring's colour identifies the session type and stays legible at the
  widget's 136×76 size — except while a completion alert is unanswered, when the
  whole widget takes the alert colour instead (see
  `specs/011-completion-alert`).
- **AC-10** A finished session is answerable **from the widget**: while the alert
  rings, the ring pulses and the silence button sits inside it, and start/pause,
  skip and stop each answer the alert as well. Expanding does not answer it — the
  card is waiting in the full window, with its own close button.
- **AC-11** The widget window has the **card's own shape**, not the card's shape
  drawn inside a rectangle. Three things would otherwise draw a larger rectangle
  around a round-cornered card, and each is dealt with at its source: Windows'
  hairline border goes with `DWMWA_BORDER_COLOR` = `DWMWA_COLOR_NONE`; the frame
  is never extended into the client area
  (`DwmExtendFrameIntoClientArea`), because a frame is filled with the system
  colour and that fill showed through the card's four corners as white wedges;
  and the four corner lunes themselves are **removed** with `SetWindowRgn` and an
  `CreateRoundRectRgn` of the card's size and 18px radius, so no pixel exists
  outside the card for a frame, a background or a shadow to occupy. Non-client
  rendering is deliberately left enabled: disabling it takes DWM's composition
  with it, the window falls back to its white background, and the corners come
  back white. `Window.setShadow()` is never called at runtime either — on Windows
  it recomputes the window styles from flags that include a caption, which puts
  the widget's title bar back. The region is cleared before the window grows back,
  so the full window is never left clipped to a widget. None of the calls is fatal
  if it fails, and all of them write their result to the system log.
- **AC-12** A finished session is announced — tone, card and system notification —
  **whenever and wherever it finishes**: every session type (focus, short break,
  long break) goes through `TimerService`, so the alert does not depend on the
  Dashboard being the page on screen. Skipping or stopping a session early says
  nothing, because the tone means "your time is up".
- **AC-5** The widget can start and pause the timer without expanding.
- **AC-6** Leaving the widget restores the title bar, the window's own size and
  position, its minimum size, and the user's always-on-top preference. The
  restored geometry is fitted inside the work area of the monitor it lands on, so
  no part of the window — title bar included — is left off the edge of the screen
  however far the widget was dragged while it was open, and a window that was
  maximised when it shrank comes back maximised.
- **AC-7** The widget's card is the whole of its window, edge to edge; no app
  chrome, banners, toasts or dialogs are clipped into it, and no strip of window
  is left around the card for the desktop shell to fill, outline or shadow.
- **AC-8** A login launch (`--autostart`) opens the full window at its normal size
  without stealing focus; the tray icon still appears.
- **AC-9** The browser/PWA build keeps working: mini mode stays a floating panel
  over the running app, and nothing Tauri-specific is imported eagerly.

### Out of scope

- Hiding the widget's taskbar entry (`skipTaskbar`).
- Remembering the widget's position between runs (the window has no state plugin
  configured).

## Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | Rust leaves the operating system's minimise alone: a minimised window stays minimised and is never converted into the mini widget automatically. |
| FR-2 | Rust keeps the `--autostart` flag so a login launch is identifiable, and opens it with `restore_in_background`. |
| FR-3 | `UiService.init()` does not subscribe to minimise events; the mini widget is entered only from the app's explicit control. |
| FR-4 | `UiService.enterMiniMode()` un-minimises, relaxes the minimum size, disables resizing, removes decorations, shrinks the window, pins it if asked, and forces always-on-top. |
| FR-5 | `UiService.exitMiniMode()` restores decorations, resizability, size, position, minimum size, the user's always-on-top preference and focus. |
| FR-9 | `fitInsideWorkArea()` (`src/app/core/utils/window.util.ts`) caps a restored geometry to its monitor's work area and slides it in from whichever edge it overhangs, and `UiService.exitMiniMode()` fits the wanted geometry through it before moving the window. |
| FR-10 | `UiService.captureGeometry()` records whether the window was maximised when it shrank, so leaving the widget can maximise it again. |
| FR-6 | `TimerService.progress` exposes "how far through the session the clock is" (0 → 1), and it is the one value the ring and the Dashboard clock both read. |
| FR-7 | A new `MiniWidgetComponent` renders the ring, the time, play/pause, skip, stop and expand, and drags the window; it lives in the app shell so every route has it. |
| FR-11 | `MiniWidgetComponent` reads `NotificationService.ringing` to show the alert state, and start/pause, skip, stop and silence all call `NotificationService.dismiss()` — so an alert raised while the window is the widget is answered there instead of ringing until the window is expanded. |
| FR-8 | The app shell is hidden while the native widget is open, and Esc leaves mini mode from any page. |

## Key entities

- **Mini widget** — the shrunken always-on-top window; a first-class state of the
  window rather than a route.
- **Countdown ring** — `progress` rendered as an SVG dash offset with a
  per-session-type gradient.

## Success criteria

- All unit tests pass (400 tests / 33 files).
- `ng build` and `cargo check` are clean.
- Minimise from the clock card, the window button and the taskbar all land in the
  same widget; `Esc` and the expand arrow both come back.

## Assumptions

- The widget's taskbar entry is useful (it is how a user finds the app again) and is
  left in place.
- A login launch opens the full window without stealing focus: the user asked for the
  app to be visible at startup, and not taking focus keeps that from being rude.
- System minimise prefers the widget and falls back to the tray if the frontend does
  not answer within 2.5 s, so the tray behaviour that existed before is never lost.
