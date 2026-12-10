// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/lib.rs
// Responsibility:   Implements lib.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Danaco Too — klient Windows (Tauri 2). Interfejs okna głównego to klient webowy `apps/web` (te same ekrany),
//! a ta warstwa daje funkcje natywne: zasobnik, skróty globalne, powiadomienia, autostart, program przy kursorze
//! (także rozmowa głosowa), przybornik krawędzi (wysuwany, AppBar) i tożsamość urządzenia (klucz Ed25519 + deviceId)
//! w Menedżerze poświadczeń Windows, chronioną zgodą Windows Hello.
//! Typy kontraktu są generowane (`contract.rs`) — nie edytuj ich ręcznie.

pub mod autostart;
pub mod contract;
pub mod key;
pub mod signature;
pub mod toolbox;
pub mod core_client;
pub mod system;
pub mod texts;
pub mod settings;
pub mod executor;
pub mod config;

use key::{KeyStore, PublicIdentity, Consent};
use toolbox::{Edge, Rect, Mode};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use settings::Settings;
use config::{LOG_LIMIT, LOG_LINE_LIMIT};

pub struct AppState {
    store: KeyStore,
    settings_path: PathBuf,
    settings: Mutex<Settings>,
    selection: Mutex<String>,
    /// Program ma zacząć słuchać (odbiera go raz polecenie `helper_take_voice`).
    voice_pending: AtomicBool,
    consent: Box<dyn Consent>,
    shortcut_suspended: AtomicBool,
    /// Pole przechowuje poprawkę zegara wobec rdzenia (s) dla podpisów żądań wykonywanych w Rust (program).
    clock_offset: AtomicI64,
    autostart_entry: Mutex<Option<CheckMenuItem<Wry>>>,
    toolbox_entry: Mutex<Option<CheckMenuItem<Wry>>>,
    /// Bieżący tryb przybornika krawędzi i numer animacji (nowsza przerywa starszą).
    toolbox_mode: Mutex<Mode>,
    toolbox_animation: AtomicU64,
    /// Pole wskazuje, że przybornik jest zarejestrowany jako AppBar (rezerwacja miejsca przy krawędzi).
    #[cfg_attr(not(windows), allow(dead_code))]
    appbar: AtomicBool,
}

type Common<'a> = State<'a, Arc<AppState>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceState {
    paired: bool,
    device_id: Option<String>,
    core_url: String,
    key_protection: &'static str,
    consent: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Configuration {
    core_url: String,
    version: &'static str,
    key_protection: &'static str,
    window_shortcut: &'static str,
    helper_shortcut: &'static str,
    voice_shortcut: &'static str,
    toolbox_shortcut: &'static str,
}

const WINDOW_SHORTCUT_DESCRIPTION: &str = "Ctrl+Alt+Spacja";
const HELPER_SHORTCUT_DESCRIPTION: &str = "Ctrl+Spacja";
const VOICE_SHORTCUT_DESCRIPTION: &str = "Ctrl+Alt+M";
const TOOLBOX_SHORTCUT_DESCRIPTION: &str = "Ctrl+Alt+P";

fn helper_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL), Code::Space)
}
fn window_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}
/// Rozmowa głosowa: program przy kursorze od razu słucha.
fn voice_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyM)
}
fn toolbox_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP)
}

/// Okno główne mieści się w obszarze roboczym monitora (bez paska zadań) i jest w nim wyśrodkowane — na małych ekranach
/// domyślne 1200 × 800 wchodziłoby pod pasek zadań i zasłaniało pole wiadomości.
fn fit_window_to_screen(window: &tauri::WebviewWindow) {
    if let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) {
        let area = monitor.work_area();
        let (w, h) = (size.width.min(area.size.width), size.height.min(area.size.height));
        if (w, h) != (size.width, size.height) {
            let _ = window.set_size(tauri::PhysicalSize::new(w, h));
        }
        let x = area.position.x + (area.size.width as i32 - w as i32) / 2;
        let y = area.position.y + (area.size.height as i32 - h as i32) / 2;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

static WINDOW_FITTED: AtomicBool = AtomicBool::new(false);

fn show_main_window(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("main") {
        let _ = o.show();
        let _ = o.unminimize();
        // Rozmiar i położenie poprawiane po pierwszym pokazaniu (zmiana rozmiaru ukrytego okna przed show blokowała jego pokazanie).
        if !WINDOW_FITTED.swap(true, Ordering::SeqCst) {
            fit_window_to_screen(&o);
        }
        let _ = o.set_focus();
    }
}

/// Skrót okna: pokazuje okno, a gdy jest na wierzchu — chowa je do zasobnika.
fn toggle_main_window(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("main") {
        let visible = o.is_visible().unwrap_or(false) && !o.is_minimized().unwrap_or(false);
        if visible && o.is_focused().unwrap_or(false) {
            let _ = o.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn capture_selection(app: &AppHandle) -> String {
    // Odróżnienie „brak zaznaczenia” od „zaznaczenie równe schowkowi” wymaga chwilowego wyczyszczenia schowka tekstowego.
    // Robimy to WYŁĄCZNIE, gdy w schowku jest tekst — pusty `write_text` skasowałby obraz, pliki czy HTML (schowek nietekstowy),
    // których i tak nie odczytujemy ani nie przywracamy. Gdy w schowku nie ma tekstu, zostawiamy go nietknięty.
    let before = app.clipboard().read_text().ok().filter(|s| !s.is_empty());
    if before.is_some() {
        let _ = app.clipboard().write_text(String::new());
    }
    system::send_copy();
    std::thread::sleep(std::time::Duration::from_millis(180));
    let text = app.clipboard().read_text().unwrap_or_default();
    if let Some(p) = before {
        let _ = app.clipboard().write_text(p); // Kod przywraca tekst użytkownika.
    }
    text.chars().take(8000).collect()
}

/// Mikrofon w oknach aplikacji: WebView2 pyta o zgodę osobnym oknem; dla stron aplikacji (dokładnie https/http://tauri.localhost,
/// `settings::app_origin`) zgoda jest udzielana od razu — nagrywanie startuje wyłącznie na wyraźne działanie (przycisk albo skrót), a ustawienia prywatności
/// Windows („Zezwalaj aplikacjom klasycznym na dostęp do mikrofonu”) nadal obowiązują.
#[cfg(windows)]
fn allow_microphone(app: &AppHandle, window: &tauri::WebviewWindow) {
    let result = window.with_webview(|w| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2PermissionRequestedEventArgs, COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        };
        use webview2_com::PermissionRequestedEventHandler;
        // SAFETY: wywołania COM dotyczą kontrolera WebView2 tego okna i są wykonywane w wątku interfejsu (with_webview).
        unsafe {
            let Ok(core) = w.controller().CoreWebView2() else { return };
            let mut marker = Default::default();
            let handling = PermissionRequestedEventHandler::create(Box::new(
                |_, args: Option<ICoreWebView2PermissionRequestedEventArgs>| {
                    if let Some(a) = args {
                        let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                        a.PermissionKind(&mut kind)?;
                        let mut address = windows::core::PWSTR::null();
                        a.Uri(&mut address)?;
                        let address = webview2_com::take_pwstr(address);
                        if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE && settings::app_origin(&address) {
                            a.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                        }
                    }
                    Ok(())
                },
            ));
            let _ = core.add_PermissionRequested(&handling, &mut marker);
        }
    });
    if let Err(e) = result {
        log(app, &format!("mikrofon: brak obsługi zgody WebView2 ({e})"));
    }
}
#[cfg(not(windows))]
fn allow_microphone(_app: &AppHandle, _window: &tauri::WebviewWindow) {}

fn show_helper(app: &AppHandle) {
    show_helper_from(app, false);
}

/// Okna pomocnicze w tym samym środowisku WebView2 co okno główne: te same argumenty przeglądarki (WebView2 odrzuca drugie
/// środowisko o innych opcjach w tym samym katalogu danych) i ten sam schemat https (wspólny localStorage — motyw).
fn helper_window<'a>(app: &'a AppHandle, label: &str, page: &str) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let main = app.config().app.windows.iter().find(|w| w.label == "main");
    let mut b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into())).use_https_scheme(true);
    if let Some(args) = main.and_then(|w| w.additional_browser_args.clone()) {
        b = b.additional_browser_args(&args);
    }
    b
}

fn show_helper_from(app: &AppHandle, voice: bool) {
    log(app, if voice { "pomocnik: start (głos)" } else { "pomocnik: start" });
    let state = app.state::<Arc<AppState>>();
    let text = capture_selection(app);
    *state.selection.lock().unwrap() = text.clone();
    state.voice_pending.store(voice, Ordering::SeqCst);
    let (x, y) = system::cursor_position();
    let window = match app.get_webview_window("helper") {
        Some(o) => o,
        None => match helper_window(app, "helper", "assistant.html")
            .title("Danaco Too — pomocnik")
            .inner_size(360.0, 340.0)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
        {
            Ok(o) => {
                allow_microphone(app, &o);
                o
            }
            Err(e) => return log(app, &format!("pomocnik: nie utworzono okna: {e}")),
        },
    };
    let (mut px, mut py) = (x + 12, y + 16);
    if let (Ok(Some(m)), Ok(size)) = (app.monitor_from_point(x as f64, y as f64), window.outer_size()) {
        let (mp, mr) = (m.position(), m.size());
        (px, py) = system::fit_to_monitor(
            (px, py),
            (size.width as i32, size.height as i32),
            (mp.x, mp.y, mr.width as i32, mr.height as i32),
        );
    }
    let _ = window.set_position(PhysicalPosition::new(px, py));
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit("helper:selection", text);
    if voice {
        let _ = window.emit("helper:voice", ());
    }
    log(app, "pomocnik: okno pokazane");
}


/// Dziennik techniczny aplikacji (bez treści zaznaczeń, wiadomości i kluczy): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.
/// Plik rotuje po przekroczeniu `LOG_LIMIT` (jeden plik zapasowy too.log.1), więc nie rośnie bez ograniczenia.
fn log(app: &AppHandle, line: &str) {
    use std::io::Write;
    let Ok(directory) = app.path().app_log_dir() else { return };
    let _ = std::fs::create_dir_all(&directory);
    let file = directory.join("too.log");
    // Rotacja: gdy bieżący dziennik przekroczył limit, zastępuje poprzedni plik zapasowy (trzymamy jeden).
    if std::fs::metadata(&file).map(|m| m.len()).unwrap_or(0) >= LOG_LIMIT {
        let _ = std::fs::rename(&file, directory.join("too.log.1"));
    }
    let line: String = line.chars().filter(|c| *c != '\n' && *c != '\r').take(LOG_LINE_LIMIT).collect();
    if let Ok(mut p) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = writeln!(p, "{} {line}", signature::unix_time());
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct MonitorDescription {
    name: String,
    label: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ToolboxState {
    enabled: bool,
    edge: Edge,
    monitor: Option<String>,
    reserve: bool,
    mode: Mode,
    monitors: Vec<MonitorDescription>,
    reservation_available: bool,
}

fn monitors(app: &AppHandle) -> Vec<tauri::Monitor> {
    app.available_monitors().unwrap_or_default()
}

fn monitor_descriptions(app: &AppHandle) -> Vec<MonitorDescription> {
    let main = app.primary_monitor().ok().flatten().and_then(|m| m.name().cloned());
    monitors(app)
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let name = m.name().cloned().unwrap_or_else(|| format!("monitor-{}", i + 1));
            let n = (i + 1).to_string();
            let key = if main.as_deref() == Some(name.as_str()) { "monitorMain" } else { "monitorNumber" };
            MonitorDescription { label: texts::template(&["deviceFeatures", "toolbox", key], &[("n", &n)]), name }
        })
        .collect()
}

fn toolbox_snapshot(app: &AppHandle) -> ToolboxState {
    let state = app.state::<Arc<AppState>>();
    let u = state.settings.lock().unwrap().toolbox.clone();
    let mode = *state.toolbox_mode.lock().unwrap();
    ToolboxState {
        enabled: u.enabled,
        edge: u.edge,
        monitor: u.monitor,
        reserve: u.reserve,
        mode,
        monitors: monitor_descriptions(app),
        reservation_available: cfg!(windows),
    }
}

/// Monitor przybornika: zapisany po nazwie, a gdy go nie ma (odłączony) — główny.
fn toolbox_monitor(app: &AppHandle, name: Option<&str>) -> Option<tauri::Monitor> {
    name
        .and_then(|n| monitors(app).into_iter().find(|m| m.name().map(String::as_str) == Some(n)))
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| monitors(app).into_iter().next())
}

fn toolbox_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(o) = app.get_webview_window("toolbox") {
        return Some(o);
    }
    match helper_window(app, "toolbox", "toolbox.html")
        .title(texts::text(&["deviceFeatures", "toolbox", "name"]))
        .inner_size(6.0, 120.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()
    {
        Ok(o) => {
            allow_microphone(app, &o);
            Some(o)
        }
        Err(e) => {
            log(app, &format!("przybornik: nie utworzono okna: {e}"));
            None
        }
    }
}

fn window_rect(o: &tauri::WebviewWindow) -> Option<Rect> {
    let (p, r) = (o.outer_position().ok()?, o.outer_size().ok()?);
    Some(Rect { x: p.x, y: p.y, w: r.width as i32, h: r.height as i32 })
}

fn set_rect(o: &tauri::WebviewWindow, p: Rect) {
    let _ = o.set_size(tauri::PhysicalSize::new(p.w.max(1) as u32, p.h.max(1) as u32));
    let _ = o.set_position(PhysicalPosition::new(p.x, p.y));
}

#[cfg(windows)]
fn hwnd(o: &tauri::WebviewWindow) -> isize {
    o.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

/// Układa przybornik w trybie `mode` przy krawędzi wybranego monitora; z animacją, gdy okno jest już widoczne.
/// Funkcję należy wołać poza wątkiem interfejsu (tworzenie okna i klatki animacji).
fn arrange_toolbox(app: &AppHandle, mode: Mode) {
    let state = app.state::<Arc<AppState>>();
    let u = state.settings.lock().unwrap().toolbox.clone();
    let Some(window) = toolbox_window(app) else { return };
    let Some(m) = toolbox_monitor(app, u.monitor.as_deref()) else { return log(app, "przybornik: brak monitora") };
    let scale = m.scale_factor();
    let working = m.work_area();
    let area = Rect { x: working.position.x, y: working.position.y, w: working.size.width as i32, h: working.size.height as i32 };
    // Przy rezerwacji miejsca pasek jest zawsze wysunięty i zarejestrowany jako AppBar na całej długości krawędzi.
    let mode = if u.reserve && mode == Mode::Hidden { Mode::Extended } else { mode };
    #[allow(unused_mut)] // Zmienna jest zmieniana tylko przy AppBar (Windows).
    let mut target = toolbox::rect(u.edge, area, mode, scale);
    #[cfg(windows)]
    {
        let h = hwnd(&window);
        if u.reserve && mode == Mode::Extended && h != 0 {
            let whole = Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 };
            let thickness = if u.edge.vertical() { target.w } else { target.h };
            match toolbox::appbar::register(h, u.edge, whole, thickness) {
                Ok(p) => {
                    state.appbar.store(true, Ordering::SeqCst);
                    // Pasek na rezerwacji ma grubość z AppBar, a długość wyśrodkowaną jak zwykle.
                    target = if u.edge.vertical() { Rect { x: p.x, w: p.w, ..target } } else { Rect { y: p.y, h: p.h, ..target } };
                    log(app, &format!("przybornik: AppBar {:?} {}x{}", u.edge, p.w, p.h));
                }
                Err(e) => log(app, &format!("przybornik: AppBar niedostępny ({e}) — okno na wierzchu")),
            }
        } else if !u.reserve && state.appbar.swap(false, Ordering::SeqCst) {
            toolbox::appbar::remove(h);
            log(app, "przybornik: AppBar zwolniony");
        }
    }
    *state.toolbox_mode.lock().unwrap() = mode;
    let number = state.toolbox_animation.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = window.emit("toolbox:mode", toolbox_snapshot(app));
    let visible = window.is_visible().unwrap_or(false);
    match window_rect(&window).filter(|_| visible) {
        Some(start) if start != target => {
            for k in toolbox::frames(start, target, 8) {
                if state.toolbox_animation.load(Ordering::SeqCst) != number {
                    return; // Nowsze polecenie przejęło przybornik.
                }
                set_rect(&window, k);
                std::thread::sleep(std::time::Duration::from_millis(14));
            }
        }
        _ => set_rect(&window, target),
    }
    if !visible {
        let _ = window.show();
        let _ = window.set_always_on_top(true);
    }
    if mode == Mode::Settings {
        let _ = window.set_focus();
    }
}

fn close_toolbox(app: &AppHandle) {
    let state = app.state::<Arc<AppState>>();
    state.toolbox_animation.fetch_add(1, Ordering::SeqCst);
    if let Some(o) = app.get_webview_window("toolbox") {
        #[cfg(windows)]
        if state.appbar.swap(false, Ordering::SeqCst) {
            toolbox::appbar::remove(hwnd(&o));
        }
        let _ = o.close();
    }
    *state.toolbox_mode.lock().unwrap() = Mode::Hidden;
}

/// Zmienia ustawienia przybornika, zapisuje je i układa (albo zamyka) okno.
fn change_toolbox(app: &AppHandle, change: impl FnOnce(&mut toolbox::ToolboxSettings)) -> Result<(), String> {
    let state = app.state::<Arc<AppState>>();
    let enabled = {
        let mut u = state.settings.lock().unwrap();
        change(&mut u.toolbox);
        settings::save(&state.settings_path, &u)?;
        u.toolbox.enabled
    };
    if let Some(p) = state.toolbox_entry.lock().unwrap().as_ref() {
        let _ = p.set_checked(enabled);
    }
    if enabled {
        let mode = *state.toolbox_mode.lock().unwrap();
        arrange_toolbox(app, mode);
    } else {
        close_toolbox(app);
    }
    log(app, &format!("przybornik: włączony {enabled}"));
    Ok(())
}

fn toggle_toolbox(app: &AppHandle) {
    let enabled = app.state::<Arc<AppState>>().settings.lock().unwrap().toolbox.enabled;
    if let Err(e) = change_toolbox(app, |u| u.enabled = !enabled) {
        log(app, &format!("przybornik: błąd {e}"));
    }
}

/// Skrót przybornika: włącza go (gdy wyłączony) i przełącza wysunięcie.
fn toolbox_shortcut_pressed(app: &AppHandle) {
    let state = app.state::<Arc<AppState>>();
    if !state.settings.lock().unwrap().toolbox.enabled {
        *state.toolbox_mode.lock().unwrap() = Mode::Extended;
        if let Err(e) = change_toolbox(app, |u| u.enabled = true) {
            log(app, &format!("przybornik: błąd {e}"));
        }
    } else {
        let now = *state.toolbox_mode.lock().unwrap();
        arrange_toolbox(app, if now == Mode::Hidden { Mode::Extended } else { Mode::Hidden });
    }
    if let Some(o) = app.get_webview_window("toolbox") {
        let _ = o.set_focus();
    }
}

fn set_autostart(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let now = autostart::set(enabled)?;
    if let Some(p) = app.state::<Arc<AppState>>().autostart_entry.lock().unwrap().as_ref() {
        let _ = p.set_checked(now);
    }
    log(app, &format!("autostart: {now}"));
    Ok(now)
}

// Ta sekcja dotyczy tematu: polecenia dla frontu.

/// Funkcja zwraca adres rdzenia i opis warstwy natywnej (bez sekretów).
#[tauri::command]
fn configuration(state: Common<'_>) -> Configuration {
    Configuration {
        core_url: state.settings.lock().unwrap().core_url.clone(),
        version: env!("CARGO_PKG_VERSION"),
        key_protection: state.store.protection(),
        window_shortcut: WINDOW_SHORTCUT_DESCRIPTION,
        helper_shortcut: HELPER_SHORTCUT_DESCRIPTION,
        voice_shortcut: VOICE_SHORTCUT_DESCRIPTION,
        toolbox_shortcut: TOOLBOX_SHORTCUT_DESCRIPTION,
    }
}

#[tauri::command]
fn device_status(state: Common<'_>) -> DeviceState {
    let device_id = state.store.device_id();
    DeviceState {
        paired: device_id.is_some(),
        device_id,
        core_url: state.settings.lock().unwrap().core_url.clone(),
        key_protection: state.store.protection(),
        consent: state.consent.name(),
    }
}

// Uwaga: celowo nie ma polecenia zmiany adresu rdzenia. Adres jest przypięty do produkcyjnego rdzenia (`DEFAULT_CORE`),
// a CSP (`connect-src`) i uprawnienie `core-http` dopuszczają tylko ten host — polecenie zmiany adresu byłoby martwe
// (webview i tak nie połączyłby się z innym hostem) i tylko mnożyłoby ścieżki kodu wokół podpisanych żądań (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedna instalacja na system”).

/// Funkcja zwraca tożsamość urządzenia z Menedżera poświadczeń (klucz publiczny, deviceId, nazwa, poziom) — bez klucza prywatnego.
#[tauri::command]
fn identity_load(state: Common<'_>) -> Result<Option<PublicIdentity>, String> {
    state.store.identity()
}

/// Tworzy klucz urządzenia (gdy go nie ma, po zgodzie Windows Hello) i zwraca klucz publiczny w Base64.
#[tauri::command]
async fn key_create(app: AppHandle, state: Common<'_>) -> Result<String, String> {
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        if !state.store.exists() {
            let consent = state.consent.confirm(&texts::text(&["deviceFeatures", "hello", "creation"]));
            log(&app, &format!("zgoda ({}): utworzenie klucza {}", state.consent.name(), if consent { "potwierdzone" } else { "odrzucone" }));
            if !consent {
                return Err(texts::text(&["deviceFeatures", "hello", "denial"]));
            }
        }
        state.store.public_b64()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Zapamiętuje wynik parowania obok klucza. Pierwsze ustawienie deviceId (po sparowaniu) nie wymaga zgody. Podmiana już
/// ustawionego deviceId na inny albo jego wyczyszczenie to zmiana wrażliwa (przejęcie tożsamości / wylogowanie) i wymaga
/// zgody użytkownika (Windows Hello). Poziom musi należeć do kontraktowego `DeviceLevel` (`full`, `browser`).
#[tauri::command]
async fn identity_save(
    app: AppHandle,
    state: Common<'_>,
    device_id: Option<String>,
    name: Option<String>,
    level: Option<String>,
) -> Result<(), String> {
    if let Some(id) = &device_id {
        if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("Nieprawidłowy identyfikator urządzenia".into());
        }
    }
    if let Some(p) = &level {
        if p != "full" && p != "browser" {
            return Err("Nieprawidłowy poziom urządzenia (dozwolone: full, browser)".into());
        }
    }
    let name = name.map(|n| n.chars().take(80).collect::<String>());
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let current = state.store.device_id();
        // Zmiana wrażliwa: jest już deviceId i nowa wartość jest inna (podmiana) albo None (wyczyszczenie).
        let sensitive_change = matches!(&current, Some(o) if Some(o) != device_id.as_ref());
        if sensitive_change {
            let consent = state.consent.confirm(&texts::text(&["deviceFeatures", "hello", "confirmation"]));
            log(&app, &format!("zgoda ({}): zmiana tożsamości urządzenia {}", state.consent.name(), if consent { "potwierdzona" } else { "odrzucona" }));
            if !consent {
                return Err(texts::text(&["deviceFeatures", "hello", "denial"]));
            }
        }
        state.store.set_device(device_id, name, level)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Usuwa klucz i tożsamość z Menedżera poświadczeń (wylogowanie lokalne) — po zgodzie Windows Hello.
#[tauri::command]
async fn identity_remove(app: AppHandle, state: Common<'_>) -> Result<(), String> {
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let consent = state.consent.confirm(&texts::text(&["deviceFeatures", "hello", "removal"]));
        log(&app, &format!("zgoda ({}): usunięcie klucza {}", state.consent.name(), if consent { "potwierdzone" } else { "odrzucone" }));
        if !consent {
            return Err(texts::text(&["deviceFeatures", "hello", "denial"]));
        }
        state.store.remove()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Usuwa klucz i tożsamość urządzenia odwołanego przez rdzeń — bez zgody Windows Hello (klucz jest już bezwartościowy,
/// a odmowa Hello nie może zostawić na komputerze tożsamości, której rdzeń nie przyjmuje). Warunek sprawdza Rust sam:
/// podpisane żądanie do rdzenia musi zwrócić 403 E_DEVICE_REVOKED, inaczej polecenie niczego nie usuwa — interfejs
/// nie ma więc drogi na kasowanie klucza z pominięciem Hello.
#[tauri::command]
async fn identity_invalidate(app: AppHandle, state: Common<'_>) -> Result<(), String> {
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let address = state.settings.lock().unwrap().core_url.clone();
        let id = state.store.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let time = signature::unix_time().saturating_add_signed(state.clock_offset.load(Ordering::Relaxed));
        let o = core_client::json_request(&address, "GET", "/api/status", None, &state.store, &id, time)?;
        if !signature::response_means_revocation(o.status, &o.body) {
            return Err("Rdzeń nie potwierdza odwołania tego urządzenia".into());
        }
        log(&app, "tożsamość: usunięta po odwołaniu urządzenia przez rdzeń");
        state.store.remove()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Funkcja podpisuje tekst kluczem urządzenia (Ed25519). Dozwolone są wyłącznie teksty protokołu rdzenia (decyzja „Uwierzytelnienie urządzeń”): żądanie HTTP
/// i wyzwanie WebSocket. Potwierdzenia działań krytycznych podpisuje wyłącznie `sign_confirmation` (po zgodzie Hello).
#[tauri::command]
fn sign_text(state: Common<'_>, text: String) -> Result<String, String> {
    if !signature::allowed_text(&text) {
        return Err("Ten tekst nie jest komunikatem protokołu Danaco Too".into());
    }
    state.store.sign(text.as_bytes())
}

/// Potwierdzenie działania krytycznego (docs/architecture/credential-store.md, rozdział „Potwierdzenie krytyczne (dodanie)”): Rust sam liczy skrót kanonicznego ciała bez pola
/// `confirmation`, żąda zgody użytkownika (Windows Hello), wyznacza metodę (`biometric` przy Hello), buduje tekst
/// `DANACO-TOO-CONFIRM-V1` i dopiero wtedy podpisuje kluczem urządzenia. Interfejs dostaje gotowe pole `confirmation`,
/// ale nie może podpisać potwierdzenia bez weryfikacji ani wskazać innej metody czy innego deviceId.
#[tauri::command]
async fn sign_confirmation(app: AppHandle, state: Common<'_>, action: String, body: serde_json::Value) -> Result<signature::Confirmation, String> {
    if !signature::action_valid(&action) {
        return Err("Nieprawidłowa nazwa działania do potwierdzenia".into());
    }
    let hash = signature::confirmation_body_hash(&body)?;
    let id = state.store.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
    // Podsumowanie ciała (bez pól wrażliwych) liczymy, nim przejdziemy do wątku blokującego — żeby okno zgody pokazało,
    // JAKIE działanie i na jakich danych Danaco Official potwierdza (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Potwierdzenia”), a nie tylko ogólny komunikat.
    let summary = signature::body_summary(&body);
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let base_reason = texts::text(&["deviceFeatures", "hello", if action == "access.add" { "accessConfirmation" } else { "confirmation" }]);
        let reason = if summary.is_empty() {
            format!("{base_reason}\n\n[{action}]")
        } else {
            format!("{base_reason}\n\n[{action}]\n{summary}")
        };
        let consent = state.consent.confirm(&reason);
        log(&app, &format!("zgoda ({}): potwierdzenie działania {action} {}", state.consent.name(), if consent { "potwierdzone" } else { "odrzucone" }));
        if !consent {
            return Err(texts::text(&["deviceFeatures", "hello", "denial"]));
        }
        let method = signature::confirmation_method(state.consent.name());
        let time = signature::unix_time().saturating_add_signed(state.clock_offset.load(Ordering::Relaxed));
        let signature = state.store.sign(&signature::confirmation_text(&id, &action, &hash, time))?;
        Ok(signature::Confirmation { method: method, signed_at: time, signature })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct HttpResult {
    status: u16,
    body: String,
}

/// Funkcja wysyła żądanie do rdzenia podpisane w Rust, dla programu przy kursorze.
#[tauri::command]
async fn core_request(state: Common<'_>, method: String, target: String, body: Option<String>) -> Result<HttpResult, String> {
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let address = state.settings.lock().unwrap().core_url.clone();
        let id = state.store.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let time = signature::unix_time().saturating_add_signed(state.clock_offset.load(Ordering::Relaxed));
        let o = core_client::json_request(&address, &method, &target, body.as_deref(), &state.store, &id, time)?;
        Ok(HttpResult { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Funkcja rozpoznaje mowę przez rdzeń (voice.stt, `POST /api/voice/recognize`): nagranie Opus w Base64 z programu, podpis
/// urządzenia nad bajtami nagrania (decyzja „Uwierzytelnienie urządzeń”). Kodek wynika z formatu nagrania (WebM/Opus z WebView2), 48 kHz.
#[tauri::command]
async fn core_voice_recognize(state: Common<'_>, mime: String, audio: String) -> Result<HttpResult, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let kind = core_client::recording_type(&mime)?;
    let bytes = STANDARD.decode(audio.as_bytes()).map_err(|_| "Nagranie nie jest poprawnym Base64".to_string())?;
    if bytes.is_empty() || bytes.len() > 10 * 1024 * 1024 {
        return Err("Nagranie jest puste albo większe niż 10 MB".into());
    }
    let codec = if kind == "audio/ogg" { "OGG_OPUS" } else { "WEBM_OPUS" };
    let state = Arc::clone(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let address = state.settings.lock().unwrap().core_url.clone();
        let id = state.store.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let time = signature::unix_time().saturating_add_signed(state.clock_offset.load(Ordering::Relaxed));
        let target = format!("/api/voice/recognize?codec={codec}&frequency=48000");
        let o = core_client::byte_request(&address, "POST", &target, Some(&bytes), kind, &state.store, &id, time)?;
        Ok(HttpResult { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Podpis odpowiedzi na wyzwanie WebSocket (`auth.challenge`) dla programu; zwraca deviceId i podpis.
#[tauri::command]
fn core_sign_challenge(state: Common<'_>, nonce: String) -> Result<(String, String), String> {
    let id = state.store.device_id().ok_or("Urządzenie nie jest sparowane")?;
    let signature = state.store.sign(&signature::challenge_text(&nonce, &id))?;
    Ok((id, signature))
}

/// Funkcja ustawia poprawkę zegara wobec rdzenia, ustaloną przez interfejs z nagłówka Date (ograniczoną do ±1 doby).
#[tauri::command]
fn set_clock_offset(state: Common<'_>, seconds: i64) {
    state.clock_offset.store(seconds.clamp(-86_400, 86_400), Ordering::Relaxed);
}

#[tauri::command]
fn current_selection(state: Common<'_>) -> String {
    state.selection.lock().unwrap().clone()
}

#[tauri::command]
fn helper_take_voice(state: Common<'_>) -> bool {
    state.voice_pending.swap(false, Ordering::SeqCst)
}

#[tauri::command]
fn close_helper_window(app: AppHandle, label: String) {
    if label == "helper" || label == "toolbox" {
        if let Some(o) = app.get_webview_window(&label) {
            let _ = o.close();
        }
    }
}

#[tauri::command]
fn open_helper(app: AppHandle) {
    std::thread::spawn(move || show_helper(&app));
}

/// Funkcja otwiera program od razu w trybie rozmowy głosowej (przycisk „Mów” przybornika).
#[tauri::command]
fn open_helper_voice(app: AppHandle) {
    std::thread::spawn(move || show_helper_from(&app, true));
}

#[tauri::command]
fn get_toolbox_state(app: AppHandle) -> ToolboxState {
    toolbox_snapshot(&app)
}

/// Funkcja ustawia tryb przybornika z interfejsu: najechanie kursorem (wysunięty), opuszczenie (schowany), ustawienia.
#[tauri::command]
fn set_toolbox_mode(app: AppHandle, mode: String) -> Result<(), String> {
    let mode = Mode::from_string(&mode).ok_or("Nieznany tryb przybornika")?;
    std::thread::spawn(move || arrange_toolbox(&app, mode));
    Ok(())
}

#[tauri::command]
fn configure_toolbox(
    app: AppHandle,
    enabled: Option<bool>,
    edge: Option<String>,
    monitor: Option<String>,
    reserve: Option<bool>,
) -> Result<(), String> {
    let edge = match edge {
        Some(k) => Some(Edge::from_string(&k).ok_or("Nieznana krawędź")?),
        None => None,
    };
    if let Some(m) = &monitor {
        if m.len() > 128 {
            return Err("Nieprawidłowa nazwa monitora".into());
        }
    }
    std::thread::spawn(move || {
        let result = change_toolbox(&app, |u| {
            if let Some(w) = enabled {
                u.enabled = w;
            }
            if let Some(k) = edge {
                u.edge = k;
            }
            if let Some(m) = monitor {
                u.monitor = Some(m);
            }
            if let Some(r) = reserve {
                u.reserve = r;
            }
        });
        if let Err(e) = result {
            log(&app, &format!("przybornik: błąd zapisu {e}"));
        }
    });
    Ok(())
}

#[tauri::command]
fn open_main_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn autostart_state() -> bool {
    autostart::enabled()
}

#[tauri::command]
fn autostart_set(app: AppHandle, enabled: bool) -> Result<bool, String> {
    set_autostart(&app, enabled)
}

/// Funkcja pokazuje powiadomienie systemowe Windows (centrum akcji). Tytuł i treść są ucinane, bez pełnych wiadomości.
#[tauri::command]
fn notify(app: AppHandle, title: String, content: String) -> Result<(), String> {
    let title: String = title.chars().take(80).collect();
    let content: String = content.chars().take(240).collect();
    app.notification().builder().title(title).body(content).show().map_err(|e| e.to_string())?;
    log(&app, "powiadomienie: pokazane");
    Ok(())
}

/// Funkcja jest wykonawcą narzędzia urządzenia target=windows (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Funkcja jest wołana przez ws.ts dla koperty `device.action`
/// na uwierzytelnionym (sparowanym) gnieździe — czyli w turze Danaco Official. Dodatkowa zapora (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Jedyne zabezpieczenie, które zostaje”): bez
/// sparowania (brak deviceId) nie wykonujemy niczego. Zwraca `result` z rejestru; błąd trafia do `error` wyniku.
#[tauri::command]
async fn device_execute(app: AppHandle, state: Common<'_>, tool: String, args: serde_json::Value) -> Result<serde_json::Value, String> {
    if state.store.device_id().is_none() {
        return Err("Urządzenie nie jest sparowane — narzędzia działają tylko w sesji właściciela".into());
    }
    if tool.len() > 64 {
        return Err("Nieprawidłowa nazwa narzędzia".into());
    }
    let app_to_log = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        executor::dispatcher(
            &tool,
            &args,
            || app.clipboard().read_text().map(Some).map_err(|e| e.to_string()),
            |t| app.clipboard().write_text(t.to_string()).map_err(|e| e.to_string()),
        )
    })
    .await
    .map_err(|e| e.to_string())?;
    log(&app_to_log, &format!("narzędzie urządzenia: {}", if result.is_ok() { "wykonane" } else { "błąd" }));
    result
}

#[tauri::command]
fn write_to_log(app: AppHandle, line: String) {
    let line: String = line.chars().filter(|c| !c.is_control()).take(300).collect();
    log(&app, &format!("front: {line}"));
}

pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_http::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if app.state::<Arc<AppState>>().shortcut_suspended.load(Ordering::SeqCst) {
                        return;
                    }
                    let app = app.clone();
                    if *shortcut == helper_shortcut() {
                        std::thread::spawn(move || show_helper(&app));
                    } else if *shortcut == voice_shortcut() {
                        log(&app, "skrót: rozmowa głosowa");
                        std::thread::spawn(move || show_helper_from(&app, true));
                    } else if *shortcut == toolbox_shortcut() {
                        std::thread::spawn(move || toolbox_shortcut_pressed(&app));
                    } else if *shortcut == window_shortcut() {
                        log(&app, "skrót: okno główne");
                        toggle_main_window(&app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            let settings_path = directory.join("settings.json");
            // Aktualizacja z wersji 0.1.4 zachowuje ustawienia i sparowanie (stare nazwy pliku i poświadczenia).
            settings::migrate_legacy_file(&directory, &settings_path);
            let state = Arc::new(AppState {
                store: KeyStore::new(key::default_store()),
                settings: Mutex::new(settings::load(&settings_path)),
                settings_path,
                selection: Mutex::new(String::new()),
                voice_pending: AtomicBool::new(false),
                consent: key::default_consent(),
                shortcut_suspended: AtomicBool::new(false),
                clock_offset: AtomicI64::new(0),
                autostart_entry: Mutex::new(None),
                toolbox_entry: Mutex::new(None),
                toolbox_mode: Mutex::new(Mode::Hidden),
                toolbox_animation: AtomicU64::new(0),
                appbar: AtomicBool::new(false),
            });
            app.manage(Arc::clone(&state));
            let handle = app.handle().clone();
            log(&handle, &format!("start {} (ochrona klucza: {})", env!("CARGO_PKG_VERSION"), state.store.protection()));

            // Windows Hello: dialog jest przypięty do okna głównego, a dostępność sprawdzamy w tle (wynik w dzienniku).
            #[cfg(windows)]
            if let Some(o) = app.get_webview_window("main") {
                state.consent.set_window(hwnd(&o));
            }
            {
                let (state, handle) = (Arc::clone(&state), handle.clone());
                std::thread::spawn(move || {
                    state.consent.check();
                    log(&handle, &format!("zgoda na operacje kluczem: {}", state.consent.name()));
                });
            }
            if let Some(o) = app.get_webview_window("main") {
                allow_microphone(&handle, &o);
            }

            for (shortcut, description) in [
                (window_shortcut(), WINDOW_SHORTCUT_DESCRIPTION),
                (helper_shortcut(), HELPER_SHORTCUT_DESCRIPTION),
                (voice_shortcut(), VOICE_SHORTCUT_DESCRIPTION),
                (toolbox_shortcut(), TOOLBOX_SHORTCUT_DESCRIPTION),
            ] {
                match app.global_shortcut().register(shortcut) {
                    Ok(()) => log(&handle, &format!("skrót {description}: zarejestrowany")),
                    Err(e) => log(&handle, &format!("skrót {description}: nie zarejestrowano ({e})")),
                }
            }

            let autostart_enabled = autostart::enabled();
            let autostart_entry = CheckMenuItem::with_id(app, "autostart", "Uruchamiaj przy logowaniu", true, autostart_enabled, None::<&str>)?;
            let shortcut_entry = CheckMenuItem::with_id(app, "pause", "Wstrzymaj skróty globalne", true, false, None::<&str>)?;
            let toolbox_enabled = state.settings.lock().unwrap().toolbox.enabled;
            let toolbox_entry = CheckMenuItem::with_id(
                app,
                "toolbox",
                format!("{}\t{TOOLBOX_SHORTCUT_DESCRIPTION}", texts::text(&["deviceFeatures", "toolbox", "name"])),
                true,
                toolbox_enabled,
                None::<&str>,
            )?;
            let menu = MenuBuilder::new(app)
                .item(&MenuItem::with_id(app, "open", format!("Otwórz okno\t{WINDOW_SHORTCUT_DESCRIPTION}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "new", "Nowa rozmowa", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "helper", format!("Pomocnik przy kursorze\t{HELPER_SHORTCUT_DESCRIPTION}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(
                    app,
                    "voice",
                    format!("{}\t{VOICE_SHORTCUT_DESCRIPTION}", texts::text(&["deviceFeatures", "voice", "button"])),
                    true,
                    None::<&str>,
                )?)
                .item(&toolbox_entry)
                .separator()
                .item(&autostart_entry)
                .item(&shortcut_entry)
                .item(&MenuItem::with_id(app, "settings", "Ustawienia", true, None::<&str>)?)
                .separator()
                .item(&MenuItem::with_id(app, "disable", "Wyłącz awaryjnie", true, None::<&str>)?)
                .build()?;
            *state.autostart_entry.lock().unwrap() = Some(autostart_entry);
            *state.toolbox_entry.lock().unwrap() = Some(toolbox_entry);
            let mut tray = TrayIconBuilder::with_id("tray")
                .tooltip("Danaco Too")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" => show_main_window(app),
                    "new" => {
                        show_main_window(app);
                        let _ = app.emit("navigation", "new-conversation");
                    }
                    "helper" => {
                        let app = app.clone();
                        std::thread::spawn(move || show_helper(&app));
                    }
                    "toolbox" => {
                        let app = app.clone();
                        std::thread::spawn(move || toggle_toolbox(&app));
                    }
                    "voice" => {
                        let app = app.clone();
                        std::thread::spawn(move || show_helper_from(&app, true));
                    }
                    "autostart" => {
                        let now = autostart::enabled();
                        if let Err(e) = set_autostart(app, !now) {
                            log(app, &format!("autostart: błąd {e}"));
                        }
                    }
                    "pause" => {
                        let state = app.state::<Arc<AppState>>();
                        let next = !state.shortcut_suspended.load(Ordering::SeqCst);
                        state.shortcut_suspended.store(next, Ordering::SeqCst);
                        let _ = shortcut_entry.set_checked(next);
                    }
                    "settings" => {
                        show_main_window(app);
                        let _ = app.emit("navigation", "settings");
                    }
                    "disable" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|icon, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main_window(icon.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Okno startuje ukryte (bez błysku); start z autostartu (`--hidden`) zostawia je w zasobniku.
            if !std::env::args().any(|a| a == autostart::HIDDEN_ARGUMENT) {
                show_main_window(&handle);
            }
            if toolbox_enabled {
                let app = handle.clone();
                std::thread::spawn(move || arrange_toolbox(&app, Mode::Hidden));
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            configuration,
            device_status,
            identity_load,
            key_create,
            identity_save,
            identity_remove,
            identity_invalidate,
            sign_text,
            sign_confirmation,
            core_request,
            core_sign_challenge,
            set_clock_offset,
            current_selection,
            close_helper_window,
            open_helper,
            open_helper_voice,
            helper_take_voice,
            open_main_window,
            get_toolbox_state,
            set_toolbox_mode,
            configure_toolbox,
            core_voice_recognize,
            autostart_state,
            autostart_set,
            notify,
            device_execute,
            write_to_log,
        ]);
    builder
        .run(tauri::generate_context!())
        .expect("błąd uruchomienia aplikacji Danaco Too");
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
