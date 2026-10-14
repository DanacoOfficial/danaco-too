//! Danaco Too — klient Windows (Tauri 2). Typy kontraktu są generowane (`contract.rs`) — nie edytuj ich ręcznie.

pub mod contract;
pub mod klucz;
pub mod podpis;
pub mod rdzen;
pub mod systemowe;
pub mod ustawienia;

use klucz::{SkladKlucza, Zgoda, ZgodaAtrapa};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use ustawienia::Ustawienia;

pub struct Stan {
    sklad: SkladKlucza,
    sciezka_ustawien: PathBuf,
    ustawienia: Mutex<Ustawienia>,
    zaznaczenie: Mutex<String>,
    zgoda: Box<dyn Zgoda>,
    skrot_wstrzymany: AtomicBool,
}

type Wspolny<'a> = State<'a, Arc<Stan>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StanUrzadzenia {
    sparowane: bool,
    device_id: Option<String>,
    core_url: String,
    ochrona_klucza: &'static str,
    zgoda: &'static str,
}

fn skrot_pomocnika() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL), Code::Space)
}
fn skrot_okna() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

fn pokaz_okno_glowne(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("main") {
        let _ = o.show();
        let _ = o.unminimize();
        let _ = o.set_focus();
    }
}

fn przechwyc_zaznaczenie(app: &AppHandle) -> String {
    let przed = app.clipboard().read_text().unwrap_or_default();
    let _ = app.clipboard().write_text(String::new()); // pusty schowek odróżnia brak zaznaczenia
    systemowe::wyslij_kopiuj();
    std::thread::sleep(std::time::Duration::from_millis(180));
    let tekst = app.clipboard().read_text().unwrap_or_default();
    if !przed.is_empty() {
        let _ = app.clipboard().write_text(przed); // przywróć schowek użytkownika
    }
    tekst.chars().take(8000).collect()
}

fn pokaz_pomocnika(app: &AppHandle) {
    dziennik(app, "pomocnik: start");
    let stan = app.state::<Arc<Stan>>();
    let tekst = przechwyc_zaznaczenie(app);
    *stan.zaznaczenie.lock().unwrap() = tekst.clone();
    let (x, y) = systemowe::polozenie_kursora();
    let okno = match app.get_webview_window("pomocnik") {
        Some(o) => o,
        None => match WebviewWindowBuilder::new(app, "pomocnik", WebviewUrl::App("pomocnik.html".into()))
            .title("Danaco Too — pomocnik")
            .inner_size(340.0, 260.0)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
        {
            Ok(o) => o,
            Err(e) => return dziennik(app, &format!("pomocnik: nie utworzono okna: {e}")),
        },
    };
    let (mut px, mut py) = (x + 12, y + 16);
    if let (Ok(Some(m)), Ok(rozmiar)) = (app.monitor_from_point(x as f64, y as f64), okno.outer_size()) {
        let (mp, mr) = (m.position(), m.size());
        (px, py) = systemowe::dopasuj_do_monitora(
            (px, py),
            (rozmiar.width as i32, rozmiar.height as i32),
            (mp.x, mp.y, mr.width as i32, mr.height as i32),
        );
    }
    let _ = okno.set_position(PhysicalPosition::new(px, py));
    let _ = okno.show();
    let _ = okno.set_focus();
    let _ = okno.emit("pomocnik:zaznaczenie", tekst);
    dziennik(app, "pomocnik: okno pokazane");
}

/// Dziennik techniczny aplikacji (bez treści zaznaczeń i wiadomości): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.
fn dziennik(app: &AppHandle, wiersz: &str) {
    use std::io::Write;
    if let Ok(katalog) = app.path().app_log_dir() {
        let _ = std::fs::create_dir_all(&katalog);
        if let Ok(mut p) = std::fs::OpenOptions::new().create(true).append(true).open(katalog.join("too.log")) {
            let _ = writeln!(p, "{} {wiersz}", podpis::czas_unix());
        }
    }
}

fn przelacz_przybornik(app: &AppHandle) {
    dziennik(app, "przybornik: start");
    if let Some(o) = app.get_webview_window("przybornik") {
        let _ = o.close();
        return;
    }
    let okno = match WebviewWindowBuilder::new(app, "przybornik", WebviewUrl::App("przybornik.html".into()))
        .title("Danaco Too — przybornik")
        .inner_size(64.0, 300.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()
    {
        Ok(o) => o,
        Err(e) => return dziennik(app, &format!("przybornik: nie utworzono okna: {e}")),
    };
    // Prawa krawędź głównego monitora, środek wysokości.
    if let Ok(Some(m)) = app.primary_monitor() {
        let rozmiar = m.size();
        let poz = m.position();
        if let Ok(ow) = okno.outer_size() {
            let x = poz.x + rozmiar.width as i32 - ow.width as i32;
            let y = poz.y + (rozmiar.height as i32 - ow.height as i32) / 2;
            let _ = okno.set_position(PhysicalPosition::new(x, y));
        }
    }
    let _ = okno.show();
}

fn przelacz_skrot(app: &AppHandle, wstrzymaj: bool) {
    let stan = app.state::<Arc<Stan>>();
    stan.skrot_wstrzymany.store(wstrzymaj, Ordering::SeqCst);
}

// ---------- polecenia dla frontu ----------

#[tauri::command]
fn stan_urzadzenia(stan: Wspolny<'_>) -> StanUrzadzenia {
    let u = stan.ustawienia.lock().unwrap().clone();
    StanUrzadzenia {
        sparowane: u.device_id.is_some() && stan.sklad.istnieje(),
        device_id: u.device_id,
        core_url: u.core_url,
        ochrona_klucza: stan.sklad.ochrona(),
        zgoda: stan.zgoda.nazwa(),
    }
}

#[tauri::command]
fn ustaw_adres_rdzenia(stan: Wspolny<'_>, adres: String) -> Result<String, String> {
    let adres = ustawienia::normalizuj_adres(&adres)?;
    let mut u = stan.ustawienia.lock().unwrap();
    if u.core_url != adres {
        u.core_url = adres.clone();
        ustawienia::zapisz(&stan.sciezka_ustawien, &u)?;
    }
    Ok(adres)
}

#[derive(Serialize)]
struct WynikHttp {
    status: u16,
    body: String,
}

#[tauri::command]
async fn rdzen_zadanie(stan: Wspolny<'_>, metoda: String, cel: String, cialo: Option<String>) -> Result<WynikHttp, String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let u = stan.ustawienia.lock().unwrap().clone();
        let id = u.device_id.ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        if u.core_url.is_empty() {
            return Err("Nie ustawiono adresu rdzenia".to_string());
        }
        let o = rdzen::zadanie(&u.core_url, &metoda, &cel, cialo.as_deref(), &stan.sklad, &id)?;
        Ok(WynikHttp { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn rdzen_parowanie(stan: Wspolny<'_>, kod: String, nazwa: String) -> Result<WynikHttp, String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        if !stan.zgoda.potwierdz("Parowanie urządzenia z rdzeniem") {
            return Err("Brak zgody użytkownika na operację na kluczu urządzenia".to_string());
        }
        let adres = stan.ustawienia.lock().unwrap().core_url.clone();
        if adres.is_empty() {
            return Err("Najpierw ustaw adres rdzenia".to_string());
        }
        let o = rdzen::rejestracja(&adres, &kod, &nazwa, &stan.sklad)?;
        if o.status == 201 || o.status == 200 {
            let id = serde_json::from_str::<serde_json::Value>(&o.body)
                .ok()
                .and_then(|v| v.get("deviceId").and_then(|d| d.as_str().map(String::from)))
                .ok_or("Odpowiedź rdzenia bez deviceId")?;
            let mut u = stan.ustawienia.lock().unwrap();
            u.device_id = Some(id);
            ustawienia::zapisz(&stan.sciezka_ustawien, &u)?;
        }
        Ok(WynikHttp { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Podpis odpowiedzi na wyzwanie WebSocket (`auth.challenge`); zwraca deviceId i podpis.
#[tauri::command]
fn rdzen_podpisz_wyzwanie(stan: Wspolny<'_>, nonce: String) -> Result<(String, String), String> {
    let id = stan.ustawienia.lock().unwrap().device_id.clone().ok_or("Urządzenie nie jest sparowane")?;
    let podpis = stan.sklad.podpisz(&podpis::tekst_wyzwania(&nonce, &id))?;
    Ok((id, podpis))
}

#[tauri::command]
fn odlacz_urzadzenie(stan: Wspolny<'_>) -> Result<(), String> {
    if !stan.zgoda.potwierdz("Usunięcie klucza urządzenia") {
        return Err("Brak zgody użytkownika".into());
    }
    stan.sklad.usun()?;
    let mut u = stan.ustawienia.lock().unwrap();
    u.device_id = None;
    ustawienia::zapisz(&stan.sciezka_ustawien, &u)
}

#[tauri::command]
fn zaznaczenie_biezace(stan: Wspolny<'_>) -> String {
    stan.zaznaczenie.lock().unwrap().clone()
}

#[tauri::command]
fn zamknij_okno_pomocnicze(app: AppHandle, etykieta: String) {
    if etykieta == "pomocnik" || etykieta == "przybornik" {
        if let Some(o) = app.get_webview_window(&etykieta) {
            let _ = o.close();
        }
    }
}

#[tauri::command]
fn otworz_pomocnika(app: AppHandle) {
    std::thread::spawn(move || pokaz_pomocnika(&app));
}

#[tauri::command]
fn otworz_okno_glowne(app: AppHandle) {
    pokaz_okno_glowne(&app);
}

#[tauri::command]
fn autostart_stan(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn autostart_ustaw(app: AppHandle, wlaczony: bool) -> Result<bool, String> {
    let a = app.autolaunch();
    let wynik = if wlaczony { a.enable() } else { a.disable() };
    wynik.map_err(|e| e.to_string())?;
    Ok(a.is_enabled().unwrap_or(wlaczony))
}

#[tauri::command]
fn powiadom(app: AppHandle, tytul: String, tresc: String) {
    let _ = app.notification().builder().title(tytul).body(tresc).show();
}

pub fn run() {
    let skladnik = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| pokaz_okno_glowne(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--ukryty"])))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, skrot, zdarzenie| {
                    if zdarzenie.state() != ShortcutState::Pressed {
                        return;
                    }
                    let wstrzymany = app.state::<Arc<Stan>>().skrot_wstrzymany.load(Ordering::SeqCst);
                    if wstrzymany {
                        return;
                    }
                    let app = app.clone();
                    if *skrot == skrot_pomocnika() {
                        std::thread::spawn(move || pokaz_pomocnika(&app));
                    } else if *skrot == skrot_okna() {
                        pokaz_okno_glowne(&app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let katalog = app.path().app_data_dir()?;
            let sciezka_ustawien = katalog.join("ustawienia.json");
            let stan = Arc::new(Stan {
                sklad: SkladKlucza::nowy(katalog.join("klucz-urzadzenia.bin"), klucz::domyslny_protector()),
                ustawienia: Mutex::new(ustawienia::wczytaj(&sciezka_ustawien)),
                sciezka_ustawien,
                zaznaczenie: Mutex::new(String::new()),
                zgoda: Box::new(ZgodaAtrapa),
                skrot_wstrzymany: AtomicBool::new(false),
            });
            app.manage(stan);

            let _ = app.global_shortcut().register(skrot_pomocnika());
            let _ = app.global_shortcut().register(skrot_okna());

            let menu = MenuBuilder::new(app)
                .item(&MenuItem::with_id(app, "otworz", "Otwórz okno", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "pomocnik", "Pomocnik przy kursorze", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "przybornik", "Przybornik krawędzi", true, None::<&str>)?)
                .separator()
                .item(&MenuItem::with_id(app, "wstrzymaj", "Wstrzymaj skrót globalny", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "ustawienia", "Ustawienia", true, None::<&str>)?)
                .separator()
                .item(&MenuItem::with_id(app, "wylacz", "Wyłącz awaryjnie", true, None::<&str>)?)
                .build()?;
            let mut tray = TrayIconBuilder::with_id("zasobnik")
                .tooltip("Danaco Too")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, zdarzenie| match zdarzenie.id().as_ref() {
                    "otworz" => pokaz_okno_glowne(app),
                    "pomocnik" => {
                        let app = app.clone();
                        std::thread::spawn(move || pokaz_pomocnika(&app));
                    }
                    "przybornik" => {
                        let app = app.clone();
                        std::thread::spawn(move || przelacz_przybornik(&app));
                    }
                    "wstrzymaj" => {
                        let aktualnie = app.state::<Arc<Stan>>().skrot_wstrzymany.load(Ordering::SeqCst);
                        przelacz_skrot(app, !aktualnie);
                    }
                    "ustawienia" => {
                        pokaz_okno_glowne(app);
                        let _ = app.emit("nawigacja", "ustawienia");
                    }
                    "wylacz" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|ikona, zdarzenie| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = zdarzenie {
                        pokaz_okno_glowne(ikona.app_handle());
                    }
                });
            if let Some(ikona) = app.default_window_icon() {
                tray = tray.icon(ikona.clone());
            }
            tray.build(app)?;

            // Start z autostartu (`--ukryty`): okno zostaje w zasobniku.
            if std::env::args().any(|a| a == "--ukryty") {
                if let Some(o) = app.get_webview_window("main") {
                    let _ = o.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|okno, zdarzenie| {
            if okno.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = zdarzenie {
                    api.prevent_close();
                    let _ = okno.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            stan_urzadzenia,
            ustaw_adres_rdzenia,
            rdzen_zadanie,
            rdzen_parowanie,
            rdzen_podpisz_wyzwanie,
            odlacz_urzadzenie,
            zaznaczenie_biezace,
            zamknij_okno_pomocnicze,
            otworz_pomocnika,
            otworz_okno_glowne,
            autostart_stan,
            autostart_ustaw,
            powiadom,
        ]);
    skladnik
        .run(tauri::generate_context!())
        .expect("błąd uruchomienia aplikacji Danaco Too");
}
