//! Danaco Too — klient Windows (Tauri 2). Interfejs okna głównego to klient webowy `apps/web` (te same ekrany),
//! a ta warstwa daje funkcje natywne: zasobnik, skróty globalne, powiadomienia, autostart, pomocnik przy kursorze
//! i tożsamość urządzenia (klucz Ed25519 + deviceId) w Menedżerze poświadczeń Windows.
//! Typy kontraktu są generowane (`contract.rs`) — nie edytuj ich ręcznie.

pub mod autostart;
pub mod contract;
pub mod klucz;
pub mod podpis;
pub mod rdzen;
pub mod systemowe;
pub mod ustawienia;

use klucz::{SkladKlucza, TozsamoscPubliczna, Zgoda, ZgodaAtrapa};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder, Wry};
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
    /// Poprawka zegara wobec rdzenia (s) dla podpisów żądań wykonywanych w Rust (pomocnik).
    przesuniecie_zegara: AtomicI64,
    pozycja_autostartu: Mutex<Option<CheckMenuItem<Wry>>>,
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Konfiguracja {
    core_url: String,
    wersja: &'static str,
    ochrona_klucza: &'static str,
    skrot_okna: &'static str,
    skrot_pomocnika: &'static str,
}

const OPIS_SKROTU_OKNA: &str = "Ctrl+Alt+Spacja";
const OPIS_SKROTU_POMOCNIKA: &str = "Ctrl+Spacja";

fn skrot_pomocnika() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL), Code::Space)
}
fn skrot_okna() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

/// Okno główne mieści się w obszarze roboczym monitora (bez paska zadań) i jest w nim wyśrodkowane — na małych ekranach
/// domyślne 1200 × 800 wchodziłoby pod pasek zadań i zasłaniało pole wiadomości.
fn dopasuj_okno_do_ekranu(okno: &tauri::WebviewWindow) {
    if let (Ok(Some(monitor)), Ok(rozmiar)) = (okno.current_monitor(), okno.outer_size()) {
        let obszar = monitor.work_area();
        let (w, h) = (rozmiar.width.min(obszar.size.width), rozmiar.height.min(obszar.size.height));
        if (w, h) != (rozmiar.width, rozmiar.height) {
            let _ = okno.set_size(tauri::PhysicalSize::new(w, h));
        }
        let x = obszar.position.x + (obszar.size.width as i32 - w as i32) / 2;
        let y = obszar.position.y + (obszar.size.height as i32 - h as i32) / 2;
        let _ = okno.set_position(PhysicalPosition::new(x, y));
    }
}

static OKNO_DOPASOWANE: AtomicBool = AtomicBool::new(false);

fn pokaz_okno_glowne(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("main") {
        let _ = o.show();
        let _ = o.unminimize();
        // Rozmiar i położenie poprawiane po pierwszym pokazaniu (zmiana rozmiaru ukrytego okna przed show blokowała jego pokazanie).
        if !OKNO_DOPASOWANE.swap(true, Ordering::SeqCst) {
            dopasuj_okno_do_ekranu(&o);
        }
        let _ = o.set_focus();
    }
}

/// Skrót okna: pokazuje okno, a gdy jest na wierzchu — chowa je do zasobnika.
fn przelacz_okno_glowne(app: &AppHandle) {
    if let Some(o) = app.get_webview_window("main") {
        let widoczne = o.is_visible().unwrap_or(false) && !o.is_minimized().unwrap_or(false);
        if widoczne && o.is_focused().unwrap_or(false) {
            let _ = o.hide();
        } else {
            pokaz_okno_glowne(app);
        }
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

/// Dziennik techniczny aplikacji (bez treści zaznaczeń, wiadomości i kluczy): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.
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

fn ustaw_autostart(app: &AppHandle, wlaczony: bool) -> Result<bool, String> {
    let teraz = autostart::ustaw(wlaczony)?;
    if let Some(p) = app.state::<Arc<Stan>>().pozycja_autostartu.lock().unwrap().as_ref() {
        let _ = p.set_checked(teraz);
    }
    dziennik(app, &format!("autostart: {teraz}"));
    Ok(teraz)
}

// ---------- polecenia dla frontu ----------

/// Adres rdzenia i opis warstwy natywnej (bez sekretów).
#[tauri::command]
fn konfiguracja(stan: Wspolny<'_>) -> Konfiguracja {
    Konfiguracja {
        core_url: stan.ustawienia.lock().unwrap().core_url.clone(),
        wersja: env!("CARGO_PKG_VERSION"),
        ochrona_klucza: stan.sklad.ochrona(),
        skrot_okna: OPIS_SKROTU_OKNA,
        skrot_pomocnika: OPIS_SKROTU_POMOCNIKA,
    }
}

#[tauri::command]
fn stan_urzadzenia(stan: Wspolny<'_>) -> StanUrzadzenia {
    let device_id = stan.sklad.device_id();
    StanUrzadzenia {
        sparowane: device_id.is_some(),
        device_id,
        core_url: stan.ustawienia.lock().unwrap().core_url.clone(),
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

/// Tożsamość urządzenia z Menedżera poświadczeń (klucz publiczny, deviceId, nazwa, poziom) — bez klucza prywatnego.
#[tauri::command]
fn tozsamosc_wczytaj(stan: Wspolny<'_>) -> Result<Option<TozsamoscPubliczna>, String> {
    stan.sklad.tozsamosc()
}

/// Tworzy klucz urządzenia (gdy go nie ma) i zwraca klucz publiczny w Base64.
#[tauri::command]
fn klucz_utworz(stan: Wspolny<'_>) -> Result<String, String> {
    if !stan.sklad.istnieje() && !stan.zgoda.potwierdz("Utworzenie klucza urządzenia") {
        return Err("Brak zgody użytkownika na utworzenie klucza urządzenia".into());
    }
    stan.sklad.publiczny_b64()
}

/// Zapamiętuje wynik parowania obok klucza.
#[tauri::command]
fn tozsamosc_zapisz(stan: Wspolny<'_>, device_id: Option<String>, nazwa: Option<String>, poziom: Option<String>) -> Result<(), String> {
    if let Some(id) = &device_id {
        if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("Nieprawidłowy identyfikator urządzenia".into());
        }
    }
    let nazwa = nazwa.map(|n| n.chars().take(80).collect::<String>());
    stan.sklad.ustaw_urzadzenie(device_id, nazwa, poziom)
}

/// Usuwa klucz i tożsamość z Menedżera poświadczeń (wylogowanie lokalne).
#[tauri::command]
fn tozsamosc_usun(stan: Wspolny<'_>) -> Result<(), String> {
    if !stan.zgoda.potwierdz("Usunięcie klucza urządzenia") {
        return Err("Brak zgody użytkownika".into());
    }
    stan.sklad.usun()
}

/// Podpis Ed25519 kluczem urządzenia. Dozwolone wyłącznie teksty protokołu rdzenia (ADR-12): żądanie HTTP,
/// wyzwanie WebSocket i potwierdzenie działania krytycznego — nic innego nie da się podpisać tym kluczem.
#[tauri::command]
fn podpisz_tekst(stan: Wspolny<'_>, tekst: String) -> Result<String, String> {
    if !podpis::dozwolony_tekst(&tekst) {
        return Err("Ten tekst nie jest komunikatem protokołu Danaco Too".into());
    }
    stan.sklad.podpisz(tekst.as_bytes())
}

#[derive(Serialize)]
struct WynikHttp {
    status: u16,
    body: String,
}

/// Żądanie do rdzenia podpisane w Rust — dla pomocnika przy kursorze.
#[tauri::command]
async fn rdzen_zadanie(stan: Wspolny<'_>, metoda: String, cel: String, cialo: Option<String>) -> Result<WynikHttp, String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let adres = stan.ustawienia.lock().unwrap().core_url.clone();
        let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let czas = podpis::czas_unix().saturating_add_signed(stan.przesuniecie_zegara.load(Ordering::Relaxed));
        let o = rdzen::zadanie(&adres, &metoda, &cel, cialo.as_deref(), &stan.sklad, &id, czas)?;
        Ok(WynikHttp { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Podpis odpowiedzi na wyzwanie WebSocket (`auth.challenge`) dla pomocnika; zwraca deviceId i podpis.
#[tauri::command]
fn rdzen_podpisz_wyzwanie(stan: Wspolny<'_>, nonce: String) -> Result<(String, String), String> {
    let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane")?;
    let podpis = stan.sklad.podpisz(&podpis::tekst_wyzwania(&nonce, &id))?;
    Ok((id, podpis))
}

/// Poprawka zegara wobec rdzenia ustalona przez interfejs z nagłówka Date (ograniczona do ±1 doby).
#[tauri::command]
fn ustaw_przesuniecie_zegara(stan: Wspolny<'_>, sekundy: i64) {
    stan.przesuniecie_zegara.store(sekundy.clamp(-86_400, 86_400), Ordering::Relaxed);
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
fn autostart_stan() -> bool {
    autostart::wlaczony()
}

#[tauri::command]
fn autostart_ustaw(app: AppHandle, wlaczony: bool) -> Result<bool, String> {
    ustaw_autostart(&app, wlaczony)
}

/// Powiadomienie systemowe Windows (centrum akcji). Tytuł i treść ucinane — bez pełnych wiadomości.
#[tauri::command]
fn powiadom(app: AppHandle, tytul: String, tresc: String) -> Result<(), String> {
    let tytul: String = tytul.chars().take(80).collect();
    let tresc: String = tresc.chars().take(240).collect();
    app.notification().builder().title(tytul).body(tresc).show().map_err(|e| e.to_string())?;
    dziennik(&app, "powiadomienie: pokazane");
    Ok(())
}

#[tauri::command]
fn zapisz_w_dzienniku(app: AppHandle, wiersz: String) {
    let wiersz: String = wiersz.chars().filter(|c| !c.is_control()).take(300).collect();
    dziennik(&app, &format!("front: {wiersz}"));
}

pub fn run() {
    let skladnik = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| pokaz_okno_glowne(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_http::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, skrot, zdarzenie| {
                    if zdarzenie.state() != ShortcutState::Pressed {
                        return;
                    }
                    if app.state::<Arc<Stan>>().skrot_wstrzymany.load(Ordering::SeqCst) {
                        return;
                    }
                    let app = app.clone();
                    if *skrot == skrot_pomocnika() {
                        std::thread::spawn(move || pokaz_pomocnika(&app));
                    } else if *skrot == skrot_okna() {
                        dziennik(&app, "skrót: okno główne");
                        przelacz_okno_glowne(&app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let katalog = app.path().app_data_dir()?;
            let sciezka_ustawien = katalog.join("ustawienia.json");
            let stan = Arc::new(Stan {
                sklad: SkladKlucza::nowy(klucz::domyslny_magazyn()),
                ustawienia: Mutex::new(ustawienia::wczytaj(&sciezka_ustawien)),
                sciezka_ustawien,
                zaznaczenie: Mutex::new(String::new()),
                zgoda: Box::new(ZgodaAtrapa),
                skrot_wstrzymany: AtomicBool::new(false),
                przesuniecie_zegara: AtomicI64::new(0),
                pozycja_autostartu: Mutex::new(None),
            });
            app.manage(Arc::clone(&stan));
            let uchwyt = app.handle().clone();
            dziennik(&uchwyt, &format!("start {} (ochrona klucza: {})", env!("CARGO_PKG_VERSION"), stan.sklad.ochrona()));

            for (skrot, opis) in [(skrot_okna(), OPIS_SKROTU_OKNA), (skrot_pomocnika(), OPIS_SKROTU_POMOCNIKA)] {
                match app.global_shortcut().register(skrot) {
                    Ok(()) => dziennik(&uchwyt, &format!("skrót {opis}: zarejestrowany")),
                    Err(e) => dziennik(&uchwyt, &format!("skrót {opis}: nie zarejestrowano ({e})")),
                }
            }

            let autostart_wlaczony = autostart::wlaczony();
            let pozycja_autostartu = CheckMenuItem::with_id(app, "autostart", "Uruchamiaj przy logowaniu", true, autostart_wlaczony, None::<&str>)?;
            let pozycja_skrotu = CheckMenuItem::with_id(app, "wstrzymaj", "Wstrzymaj skróty globalne", true, false, None::<&str>)?;
            let menu = MenuBuilder::new(app)
                .item(&MenuItem::with_id(app, "otworz", format!("Otwórz okno\t{OPIS_SKROTU_OKNA}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "nowa", "Nowa rozmowa", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "pomocnik", format!("Pomocnik przy kursorze\t{OPIS_SKROTU_POMOCNIKA}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "przybornik", "Przybornik krawędzi", true, None::<&str>)?)
                .separator()
                .item(&pozycja_autostartu)
                .item(&pozycja_skrotu)
                .item(&MenuItem::with_id(app, "ustawienia", "Ustawienia", true, None::<&str>)?)
                .separator()
                .item(&MenuItem::with_id(app, "wylacz", "Wyłącz awaryjnie", true, None::<&str>)?)
                .build()?;
            *stan.pozycja_autostartu.lock().unwrap() = Some(pozycja_autostartu);
            let mut tray = TrayIconBuilder::with_id("zasobnik")
                .tooltip("Danaco Too")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, zdarzenie| match zdarzenie.id().as_ref() {
                    "otworz" => pokaz_okno_glowne(app),
                    "nowa" => {
                        pokaz_okno_glowne(app);
                        let _ = app.emit("nawigacja", "nowa-rozmowa");
                    }
                    "pomocnik" => {
                        let app = app.clone();
                        std::thread::spawn(move || pokaz_pomocnika(&app));
                    }
                    "przybornik" => {
                        let app = app.clone();
                        std::thread::spawn(move || przelacz_przybornik(&app));
                    }
                    "autostart" => {
                        let teraz = autostart::wlaczony();
                        if let Err(e) = ustaw_autostart(app, !teraz) {
                            dziennik(app, &format!("autostart: błąd {e}"));
                        }
                    }
                    "wstrzymaj" => {
                        let stan = app.state::<Arc<Stan>>();
                        let nowy = !stan.skrot_wstrzymany.load(Ordering::SeqCst);
                        stan.skrot_wstrzymany.store(nowy, Ordering::SeqCst);
                        let _ = pozycja_skrotu.set_checked(nowy);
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

            // Okno startuje ukryte (bez błysku); start z autostartu (`--ukryty`) zostawia je w zasobniku.
            if !std::env::args().any(|a| a == autostart::ARGUMENT_UKRYTY) {
                pokaz_okno_glowne(&uchwyt);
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
            konfiguracja,
            stan_urzadzenia,
            ustaw_adres_rdzenia,
            tozsamosc_wczytaj,
            klucz_utworz,
            tozsamosc_zapisz,
            tozsamosc_usun,
            podpisz_tekst,
            rdzen_zadanie,
            rdzen_podpisz_wyzwanie,
            ustaw_przesuniecie_zegara,
            zaznaczenie_biezace,
            zamknij_okno_pomocnicze,
            otworz_pomocnika,
            otworz_okno_glowne,
            autostart_stan,
            autostart_ustaw,
            powiadom,
            zapisz_w_dzienniku,
        ]);
    skladnik
        .run(tauri::generate_context!())
        .expect("błąd uruchomienia aplikacji Danaco Too");
}
