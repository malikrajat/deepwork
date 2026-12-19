//! Offline native localisation for the Tauri shell.
//!
//! The Rust layer embeds the same pre-bundled JSON catalogues the Angular
//! frontend imports (`src/app/core/i18n/locales/*.json`) and uses them for
//! native window titles, the system-tray menu and tooltips. There is no
//! network call, no remote catalogue fetch and no cloud translation API: all
//! lookups are in-memory over strings compiled into the binary.
//!
//! `locale_set` updates the native surfaces, stores the active locale and
//! broadcasts `deepwork:locale` to every webview so the Angular frontend and
//! native shell stay synchronised.

use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use tauri::menu::{CheckMenuItem, MenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub const SUPPORTED_LOCALES: [&str; 3] = ["en-US", "de-DE", "fr-FR"];
pub const FALLBACK_LOCALE: &str = "en-US";

const EN_US_JSON: &str = include_str!("../../src/app/core/i18n/locales/en-US.json");
const DE_DE_JSON: &str = include_str!("../../src/app/core/i18n/locales/de-DE.json");
const FR_FR_JSON: &str = include_str!("../../src/app/core/i18n/locales/fr-FR.json");

fn parse_catalog(raw: &str) -> serde_json::Value {
    serde_json::from_str(raw).unwrap_or(serde_json::Value::Null)
}

fn catalog(locale: &str) -> &'static serde_json::Value {
    static EN: OnceLock<serde_json::Value> = OnceLock::new();
    static DE: OnceLock<serde_json::Value> = OnceLock::new();
    static FR: OnceLock<serde_json::Value> = OnceLock::new();
    match normalize_locale(locale).as_str() {
        "de-DE" => DE.get_or_init(|| parse_catalog(DE_DE_JSON)),
        "fr-FR" => FR.get_or_init(|| parse_catalog(FR_FR_JSON)),
        _ => EN.get_or_init(|| parse_catalog(EN_US_JSON)),
    }
}

fn lookup_in(catalog: &serde_json::Value, key: &str) -> Option<String> {
    let mut node = catalog;
    for part in key.split('.') {
        node = node.get(part)?;
    }
    node.as_str().map(|value| value.to_string())
}

/// Look up a dotted catalogue key for a locale, falling back to en-US and the
/// key itself when missing.
pub fn tr(locale: &str, key: &str) -> String {
    if let Some(value) = lookup_in(catalog(locale), key) {
        return value;
    }
    if let Some(value) = lookup_in(catalog(FALLBACK_LOCALE), key) {
        return value;
    }
    key.to_string()
}

/// Translate a key and substitute simple `{name}` placeholders.
pub fn tr_params(locale: &str, key: &str, params: &[(&str, &str)]) -> String {
    let mut value = tr(locale, key);
    for (name, replacement) in params {
        value = value.replace(&format!("{{{name}}}"), replacement);
    }
    value
}

/// Map any OS locale tag to the closest bundled pack (`en-US` fallback).
pub fn normalize_locale(tag: &str) -> String {
    let cleaned = tag
        .trim()
        .split(['.', '@'])
        .next()
        .unwrap_or("")
        .replace('_', "-")
        .to_lowercase();
    if cleaned.is_empty() {
        return FALLBACK_LOCALE.to_string();
    }
    for supported in SUPPORTED_LOCALES {
        if supported.to_lowercase() == cleaned {
            return supported.to_string();
        }
    }
    let language = cleaned.split('-').next().unwrap_or("");
    match language {
        "en" => "en-US".to_string(),
        "de" => "de-DE".to_string(),
        "fr" => "fr-FR".to_string(),
        _ => FALLBACK_LOCALE.to_string(),
    }
}

/// Raw OS locale tag (Windows user default locale, POSIX `LC_ALL`/`LANG`).
pub fn system_locale() -> String {
    #[cfg(windows)]
    {
        if let Some(tag) = windows_locale() {
            return tag;
        }
    }
    for key in ["LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"] {
        if let Ok(value) = std::env::var(key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    FALLBACK_LOCALE.to_string()
}

#[cfg(windows)]
fn windows_locale() -> Option<String> {
    use windows_sys::Win32::Globalization::GetUserDefaultLocaleName;
    let mut buffer = [0u16; 85];
    let len = unsafe { GetUserDefaultLocaleName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if len <= 1 {
        return None;
    }
    let slice = &buffer[..(len as usize - 1).min(buffer.len())];
    let tag = String::from_utf16_lossy(slice);
    if tag.trim().is_empty() {
        None
    } else {
        Some(tag)
    }
}

/// The bundled locale matched from the OS locale.
pub fn system_supported_locale() -> String {
    normalize_locale(&system_locale())
}

/// Managed active locale for the native shell.
pub struct LocaleState {
    current: Mutex<String>,
}

impl LocaleState {
    pub fn new(locale: &str) -> Self {
        Self {
            current: Mutex::new(normalize_locale(locale)),
        }
    }

    pub fn current(&self) -> String {
        self.current
            .lock()
            .map(|value| value.clone())
            .unwrap_or_else(|_| FALLBACK_LOCALE.to_string())
    }

    fn set(&self, locale: &str) -> String {
        let effective = normalize_locale(locale);
        if let Ok(mut guard) = self.current.lock() {
            *guard = effective.clone();
        }
        effective
    }
}

/// Clonable handles to every localisable native tray/menu item.
pub struct TrayLabels {
    pub show: MenuItem<Wry>,
    pub new_task: MenuItem<Wry>,
    pub start_with_system: CheckMenuItem<Wry>,
    pub always_on_top: CheckMenuItem<Wry>,
    pub pause_menu: Submenu<Wry>,
    pub pause: MenuItem<Wry>,
    pub pause5: MenuItem<Wry>,
    pub pause10: MenuItem<Wry>,
    pub pause15: MenuItem<Wry>,
    pub pause30: MenuItem<Wry>,
    pub resume: MenuItem<Wry>,
    pub mute_menu: Submenu<Wry>,
    pub mute30: MenuItem<Wry>,
    pub mute60: MenuItem<Wry>,
    pub mute240: MenuItem<Wry>,
    pub mute_today: MenuItem<Wry>,
    pub mute_off: MenuItem<Wry>,
    pub settings: MenuItem<Wry>,
    pub exit: MenuItem<Wry>,
}

/// Re-label the native window title and tray menu in the requested locale.
pub fn apply_native_locale(app: &AppHandle, locale: &str) {
    let effective = normalize_locale(locale);

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&tr(&effective, "native.windowTitle"));
    }

    if let Some(labels) = app.try_state::<TrayLabels>() {
        let _ = labels.show.set_text(tr(&effective, "native.tray.show"));
        let _ = labels
            .new_task
            .set_text(tr(&effective, "native.tray.newTask"));
        let _ = labels
            .start_with_system
            .set_text(tr(&effective, "native.tray.startWithSystem"));
        let _ = labels
            .always_on_top
            .set_text(tr(&effective, "native.tray.alwaysOnTop"));
        let _ = labels
            .pause_menu
            .set_text(tr(&effective, "native.tray.pauseMenu"));
        let _ = labels.pause.set_text(tr(&effective, "native.tray.pause"));
        let _ = labels.resume.set_text(tr(&effective, "native.tray.resume"));
        let _ = labels.pause5.set_text(tr_params(
            &effective,
            "native.tray.pauseFor",
            &[("minutes", "5")],
        ));
        let _ = labels.pause10.set_text(tr_params(
            &effective,
            "native.tray.pauseFor",
            &[("minutes", "10")],
        ));
        let _ = labels.pause15.set_text(tr_params(
            &effective,
            "native.tray.pauseFor",
            &[("minutes", "15")],
        ));
        let _ = labels.pause30.set_text(tr_params(
            &effective,
            "native.tray.pauseFor",
            &[("minutes", "30")],
        ));
        let _ = labels
            .mute_menu
            .set_text(tr(&effective, "native.tray.muteMenu"));
        let _ = labels.mute30.set_text(tr(&effective, "native.tray.mute30"));
        let _ = labels.mute60.set_text(tr(&effective, "native.tray.mute60"));
        let _ = labels
            .mute240
            .set_text(tr(&effective, "native.tray.mute240"));
        let _ = labels
            .mute_today
            .set_text(tr(&effective, "native.tray.muteToday"));
        let _ = labels
            .mute_off
            .set_text(tr(&effective, "native.tray.soundOn"));
        let _ = labels
            .settings
            .set_text(tr(&effective, "native.tray.settings"));
        let _ = labels.exit.set_text(tr(&effective, "native.tray.exit"));
    }

    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(tr(&effective, "native.trayTooltip")));
    }
}

#[derive(Clone, Serialize)]
pub struct LocaleEventPayload {
    pub locale: String,
    pub preference: String,
    pub system_locale: String,
    pub system_supported_locale: String,
}

/// Command: raw OS locale tag detected locally.
#[tauri::command]
pub fn locale_system() -> String {
    system_locale()
}

/// Command: active native locale.
#[tauri::command]
pub fn locale_current(state: tauri::State<'_, LocaleState>) -> String {
    state.current()
}

/// Command: translate one bundled catalogue key inside Rust.
#[tauri::command]
pub fn locale_translate(locale: String, key: String) -> String {
    tr(&locale, &key)
}

/// Command: switch the active locale, update native surfaces and broadcast the
/// `deepwork:locale` event to the Angular layer.
#[tauri::command]
pub fn locale_set(
    app: AppHandle,
    state: tauri::State<'_, LocaleState>,
    locale: String,
    preference: Option<String>,
) -> LocaleEventPayload {
    let requested_pref = preference.unwrap_or_else(|| {
        if locale.eq_ignore_ascii_case("system") {
            "system".to_string()
        } else {
            normalize_locale(&locale)
        }
    });
    let requested = if requested_pref == "system" {
        system_supported_locale()
    } else {
        normalize_locale(&locale)
    };
    let effective = state.set(&requested);
    apply_native_locale(&app, &effective);
    let system_raw = system_locale();
    let payload = LocaleEventPayload {
        locale: effective,
        preference: requested_pref,
        system_locale: system_raw.clone(),
        system_supported_locale: normalize_locale(&system_raw),
    };
    let _ = app.emit("deepwork:locale", payload.clone());
    payload
}
