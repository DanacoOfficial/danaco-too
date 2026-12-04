// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Danaco Too — klient Windows (Tauri 2). Interfejs okna głównego to klient webowy `apps/web` (te same ekrany),
//! a ta warstwa daje funkcje natywne: zasobnik, skróty globalne, powiadomienia, autostart, pomocnik przy kursorze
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

use key::{SkladKlucza, TozsamoscPubliczna, Zgoda};
use toolbox::{Krawedz, Prostokat, Tryb};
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
use settings::Ustawienia;

pub struct Stan {
    sklad: SkladKlucza,
    sciezka_ustawien: PathBuf,
    ustawienia: Mutex<Ustawienia>,
    zaznaczenie: Mutex<String>,
    /// Pomocnik ma zacząć słuchać (odbiera go raz polecenie `pomocnik_odbierz_glos`).
    glos_oczekuje: AtomicBool,
    zgoda: Box<dyn Zgoda>,
    skrot_wstrzymany: AtomicBool,
    /// Poprawka zegara wobec rdzenia (s) dla podpisów żądań wykonywanych w Rust (pomocnik).
    przesuniecie_zegara: AtomicI64,
    pozycja_autostartu: Mutex<Option<CheckMenuItem<Wry>>>,
    pozycja_przybornika: Mutex<Option<CheckMenuItem<Wry>>>,
    /// Bieżący tryb przybornika krawędzi i numer animacji (nowsza przerywa starszą).
    tryb_przybornika: Mutex<Tryb>,
    animacja_przybornika: AtomicU64,
    /// Przybornik zarejestrowany jako AppBar (rezerwacja miejsca przy krawędzi).
    #[cfg_attr(not(windows), allow(dead_code))]
    appbar: AtomicBool,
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
    skrot_glosu: &'static str,
    skrot_przybornika: &'static str,
}

const OPIS_SKROTU_OKNA: &str = "Ctrl+Alt+Spacja";
const OPIS_SKROTU_POMOCNIKA: &str = "Ctrl+Spacja";
const OPIS_SKROTU_GLOSU: &str = "Ctrl+Alt+M";
const OPIS_SKROTU_PRZYBORNIKA: &str = "Ctrl+Alt+P";

fn skrot_pomocnika() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL), Code::Space)
}
fn skrot_okna() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}
/// Rozmowa głosowa: pomocnik przy kursorze od razu słucha.
fn skrot_glosu() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyM)
}
fn skrot_przybornika() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP)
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
    // Odróżnienie „brak zaznaczenia” od „zaznaczenie równe schowkowi” wymaga chwilowego wyczyszczenia schowka tekstowego.
    // Robimy to WYŁĄCZNIE, gdy w schowku jest tekst — pusty `write_text` skasowałby obraz, pliki czy HTML (schowek nietekstowy),
    // których i tak nie odczytujemy ani nie przywracamy. Gdy w schowku nie ma tekstu, zostawiamy go nietknięty.
    let przed = app.clipboard().read_text().ok().filter(|s| !s.is_empty());
    if przed.is_some() {
        let _ = app.clipboard().write_text(String::new());
    }
    system::wyslij_kopiuj();
    std::thread::sleep(std::time::Duration::from_millis(180));
    let tekst = app.clipboard().read_text().unwrap_or_default();
    if let Some(p) = przed {
        let _ = app.clipboard().write_text(p); // przywróć tekst użytkownika
    }
    tekst.chars().take(8000).collect()
}

/// Mikrofon w oknach aplikacji: WebView2 pyta o zgodę osobnym oknem; dla stron aplikacji (dokładnie https/http://tauri.localhost,
/// `settings::origin_aplikacji`) zgoda jest udzielana od razu — nagrywanie startuje wyłącznie na wyraźne działanie (przycisk albo skrót), a ustawienia prywatności
/// Windows („Zezwalaj aplikacjom klasycznym na dostęp do mikrofonu”) nadal obowiązują.
#[cfg(windows)]
fn zezwol_na_mikrofon(app: &AppHandle, okno: &tauri::WebviewWindow) {
    let wynik = okno.with_webview(|w| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2PermissionRequestedEventArgs, COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        };
        use webview2_com::PermissionRequestedEventHandler;
        // SAFETY: wywołania COM na kontrolerze WebView2 tego okna, w wątku interfejsu (with_webview).
        unsafe {
            let Ok(rdzen) = w.controller().CoreWebView2() else { return };
            let mut znacznik = Default::default();
            let obsluga = PermissionRequestedEventHandler::create(Box::new(
                |_, argumenty: Option<ICoreWebView2PermissionRequestedEventArgs>| {
                    if let Some(a) = argumenty {
                        let mut rodzaj = COREWEBVIEW2_PERMISSION_KIND::default();
                        a.PermissionKind(&mut rodzaj)?;
                        let mut adres = windows::core::PWSTR::null();
                        a.Uri(&mut adres)?;
                        let adres = webview2_com::take_pwstr(adres);
                        if rodzaj == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE && settings::origin_aplikacji(&adres) {
                            a.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                        }
                    }
                    Ok(())
                },
            ));
            let _ = rdzen.add_PermissionRequested(&obsluga, &mut znacznik);
        }
    });
    if let Err(e) = wynik {
        dziennik(app, &format!("mikrofon: brak obsługi zgody WebView2 ({e})"));
    }
}
#[cfg(not(windows))]
fn zezwol_na_mikrofon(_app: &AppHandle, _okno: &tauri::WebviewWindow) {}

fn pokaz_pomocnika(app: &AppHandle) {
    pokaz_pomocnika_z(app, false);
}

/// Okna pomocnicze w tym samym środowisku WebView2 co okno główne: te same argumenty przeglądarki (WebView2 odrzuca drugie
/// środowisko o innych opcjach w tym samym katalogu danych) i ten sam schemat https (wspólny localStorage — motyw).
fn okno_pomocnicze<'a>(app: &'a AppHandle, etykieta: &str, strona: &str) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let glowne = app.config().app.windows.iter().find(|w| w.label == "main");
    let mut b = WebviewWindowBuilder::new(app, etykieta, WebviewUrl::App(strona.into())).use_https_scheme(true);
    if let Some(argumenty) = glowne.and_then(|w| w.additional_browser_args.clone()) {
        b = b.additional_browser_args(&argumenty);
    }
    b
}

fn pokaz_pomocnika_z(app: &AppHandle, glos: bool) {
    dziennik(app, if glos { "pomocnik: start (głos)" } else { "pomocnik: start" });
    let stan = app.state::<Arc<Stan>>();
    let tekst = przechwyc_zaznaczenie(app);
    *stan.zaznaczenie.lock().unwrap() = tekst.clone();
    stan.glos_oczekuje.store(glos, Ordering::SeqCst);
    let (x, y) = system::polozenie_kursora();
    let okno = match app.get_webview_window("pomocnik") {
        Some(o) => o,
        None => match okno_pomocnicze(app, "pomocnik", "assistant.html")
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
                zezwol_na_mikrofon(app, &o);
                o
            }
            Err(e) => return dziennik(app, &format!("pomocnik: nie utworzono okna: {e}")),
        },
    };
    let (mut px, mut py) = (x + 12, y + 16);
    if let (Ok(Some(m)), Ok(rozmiar)) = (app.monitor_from_point(x as f64, y as f64), okno.outer_size()) {
        let (mp, mr) = (m.position(), m.size());
        (px, py) = system::dopasuj_do_monitora(
            (px, py),
            (rozmiar.width as i32, rozmiar.height as i32),
            (mp.x, mp.y, mr.width as i32, mr.height as i32),
        );
    }
    let _ = okno.set_position(PhysicalPosition::new(px, py));
    let _ = okno.show();
    let _ = okno.set_focus();
    let _ = okno.emit("pomocnik:zaznaczenie", tekst);
    if glos {
        let _ = okno.emit("pomocnik:glos", ());
    }
    dziennik(app, "pomocnik: okno pokazane");
}

/// Górny rozmiar pliku dziennika, po którym następuje rotacja (too.log → too.log.1). Zapis bez limitu rósłby bez końca.
const LIMIT_DZIENNIKA: u64 = 512 * 1024;
/// Górna długość pojedynczego wiersza dziennika (ucięcie treści doklejanej z zewnątrz).
const LIMIT_WIERSZA_DZIENNIKA: usize = 1000;

/// Dziennik techniczny aplikacji (bez treści zaznaczeń, wiadomości i kluczy): `%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log`.
/// Plik rotuje po przekroczeniu `LIMIT_DZIENNIKA` (jeden plik zapasowy too.log.1), więc nie rośnie bez ograniczenia.
fn dziennik(app: &AppHandle, wiersz: &str) {
    use std::io::Write;
    let Ok(katalog) = app.path().app_log_dir() else { return };
    let _ = std::fs::create_dir_all(&katalog);
    let plik = katalog.join("too.log");
    // Rotacja: gdy bieżący dziennik przekroczył limit, zastępuje poprzedni plik zapasowy (trzymamy jeden).
    if std::fs::metadata(&plik).map(|m| m.len()).unwrap_or(0) >= LIMIT_DZIENNIKA {
        let _ = std::fs::rename(&plik, katalog.join("too.log.1"));
    }
    let wiersz: String = wiersz.chars().filter(|c| *c != '\n' && *c != '\r').take(LIMIT_WIERSZA_DZIENNIKA).collect();
    if let Ok(mut p) = std::fs::OpenOptions::new().create(true).append(true).open(&plik) {
        let _ = writeln!(p, "{} {wiersz}", signature::czas_unix());
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OpisMonitora {
    nazwa: String,
    etykieta: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StanPrzybornika {
    wlaczony: bool,
    krawedz: Krawedz,
    monitor: Option<String>,
    rezerwuj: bool,
    tryb: Tryb,
    monitory: Vec<OpisMonitora>,
    rezerwacja_dostepna: bool,
}

fn monitory(app: &AppHandle) -> Vec<tauri::Monitor> {
    app.available_monitors().unwrap_or_default()
}

fn opis_monitorow(app: &AppHandle) -> Vec<OpisMonitora> {
    let glowny = app.primary_monitor().ok().flatten().and_then(|m| m.name().cloned());
    monitory(app)
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let nazwa = m.name().cloned().unwrap_or_else(|| format!("monitor-{}", i + 1));
            let n = (i + 1).to_string();
            let klucz = if glowny.as_deref() == Some(nazwa.as_str()) { "monitorGlowny" } else { "monitorNumer" };
            OpisMonitora { etykieta: texts::szablon(&["funkcjeUrzadzen", "przybornik", klucz], &[("n", &n)]), nazwa }
        })
        .collect()
}

fn stan_przybornika(app: &AppHandle) -> StanPrzybornika {
    let stan = app.state::<Arc<Stan>>();
    let u = stan.ustawienia.lock().unwrap().przybornik.clone();
    let tryb = *stan.tryb_przybornika.lock().unwrap();
    StanPrzybornika {
        wlaczony: u.wlaczony,
        krawedz: u.krawedz,
        monitor: u.monitor,
        rezerwuj: u.rezerwuj,
        tryb,
        monitory: opis_monitorow(app),
        rezerwacja_dostepna: cfg!(windows),
    }
}

/// Monitor przybornika: zapisany po nazwie, a gdy go nie ma (odłączony) — główny.
fn monitor_przybornika(app: &AppHandle, nazwa: Option<&str>) -> Option<tauri::Monitor> {
    nazwa
        .and_then(|n| monitory(app).into_iter().find(|m| m.name().map(String::as_str) == Some(n)))
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| monitory(app).into_iter().next())
}

fn okno_przybornika(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(o) = app.get_webview_window("przybornik") {
        return Some(o);
    }
    match okno_pomocnicze(app, "przybornik", "toolbox.html")
        .title(texts::tekst(&["funkcjeUrzadzen", "przybornik", "nazwa"]))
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
            zezwol_na_mikrofon(app, &o);
            Some(o)
        }
        Err(e) => {
            dziennik(app, &format!("przybornik: nie utworzono okna: {e}"));
            None
        }
    }
}

fn prostokat_okna(o: &tauri::WebviewWindow) -> Option<Prostokat> {
    let (p, r) = (o.outer_position().ok()?, o.outer_size().ok()?);
    Some(Prostokat { x: p.x, y: p.y, w: r.width as i32, h: r.height as i32 })
}

fn ustaw_prostokat(o: &tauri::WebviewWindow, p: Prostokat) {
    let _ = o.set_size(tauri::PhysicalSize::new(p.w.max(1) as u32, p.h.max(1) as u32));
    let _ = o.set_position(PhysicalPosition::new(p.x, p.y));
}

#[cfg(windows)]
fn hwnd(o: &tauri::WebviewWindow) -> isize {
    o.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

/// Układa przybornik w trybie `tryb` przy krawędzi wybranego monitora; z animacją, gdy okno jest już widoczne.
/// Wołać poza wątkiem interfejsu (tworzenie okna i klatki animacji).
fn uloz_przybornik(app: &AppHandle, tryb: Tryb) {
    let stan = app.state::<Arc<Stan>>();
    let u = stan.ustawienia.lock().unwrap().przybornik.clone();
    let Some(okno) = okno_przybornika(app) else { return };
    let Some(m) = monitor_przybornika(app, u.monitor.as_deref()) else { return dziennik(app, "przybornik: brak monitora") };
    let skala = m.scale_factor();
    let robocze = m.work_area();
    let obszar = Prostokat { x: robocze.position.x, y: robocze.position.y, w: robocze.size.width as i32, h: robocze.size.height as i32 };
    // Rezerwacja miejsca: pasek zawsze wysunięty, zarejestrowany jako AppBar na całej długości krawędzi.
    let tryb = if u.rezerwuj && tryb == Tryb::Schowany { Tryb::Wysuniety } else { tryb };
    #[allow(unused_mut)] // zmieniane tylko przy AppBar (Windows)
    let mut cel = toolbox::prostokat(u.krawedz, obszar, tryb, skala);
    #[cfg(windows)]
    {
        let h = hwnd(&okno);
        if u.rezerwuj && tryb == Tryb::Wysuniety && h != 0 {
            let caly = Prostokat { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 };
            let grubosc = if u.krawedz.pionowa() { cel.w } else { cel.h };
            match toolbox::appbar::zarejestruj(h, u.krawedz, caly, grubosc) {
                Ok(p) => {
                    stan.appbar.store(true, Ordering::SeqCst);
                    // pasek na rezerwacji: grubość z AppBar, długość wyśrodkowana jak zwykle
                    cel = if u.krawedz.pionowa() { Prostokat { x: p.x, w: p.w, ..cel } } else { Prostokat { y: p.y, h: p.h, ..cel } };
                    dziennik(app, &format!("przybornik: AppBar {:?} {}x{}", u.krawedz, p.w, p.h));
                }
                Err(e) => dziennik(app, &format!("przybornik: AppBar niedostępny ({e}) — okno na wierzchu")),
            }
        } else if !u.rezerwuj && stan.appbar.swap(false, Ordering::SeqCst) {
            toolbox::appbar::usun(h);
            dziennik(app, "przybornik: AppBar zwolniony");
        }
    }
    *stan.tryb_przybornika.lock().unwrap() = tryb;
    let numer = stan.animacja_przybornika.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = okno.emit("przybornik:tryb", stan_przybornika(app));
    let widoczne = okno.is_visible().unwrap_or(false);
    match prostokat_okna(&okno).filter(|_| widoczne) {
        Some(od) if od != cel => {
            for k in toolbox::klatki(od, cel, 8) {
                if stan.animacja_przybornika.load(Ordering::SeqCst) != numer {
                    return; // nowsze polecenie przejęło przybornik
                }
                ustaw_prostokat(&okno, k);
                std::thread::sleep(std::time::Duration::from_millis(14));
            }
        }
        _ => ustaw_prostokat(&okno, cel),
    }
    if !widoczne {
        let _ = okno.show();
        let _ = okno.set_always_on_top(true);
    }
    if tryb == Tryb::Ustawienia {
        let _ = okno.set_focus();
    }
}

fn zamknij_przybornik(app: &AppHandle) {
    let stan = app.state::<Arc<Stan>>();
    stan.animacja_przybornika.fetch_add(1, Ordering::SeqCst);
    if let Some(o) = app.get_webview_window("przybornik") {
        #[cfg(windows)]
        if stan.appbar.swap(false, Ordering::SeqCst) {
            toolbox::appbar::usun(hwnd(&o));
        }
        let _ = o.close();
    }
    *stan.tryb_przybornika.lock().unwrap() = Tryb::Schowany;
}

/// Zmienia ustawienia przybornika, zapisuje je i układa (albo zamyka) okno.
fn zmien_przybornik(app: &AppHandle, zmiana: impl FnOnce(&mut toolbox::UstawieniaPrzybornika)) -> Result<(), String> {
    let stan = app.state::<Arc<Stan>>();
    let wlaczony = {
        let mut u = stan.ustawienia.lock().unwrap();
        zmiana(&mut u.przybornik);
        settings::zapisz(&stan.sciezka_ustawien, &u)?;
        u.przybornik.wlaczony
    };
    if let Some(p) = stan.pozycja_przybornika.lock().unwrap().as_ref() {
        let _ = p.set_checked(wlaczony);
    }
    if wlaczony {
        let tryb = *stan.tryb_przybornika.lock().unwrap();
        uloz_przybornik(app, tryb);
    } else {
        zamknij_przybornik(app);
    }
    dziennik(app, &format!("przybornik: włączony {wlaczony}"));
    Ok(())
}

fn przelacz_przybornik(app: &AppHandle) {
    let wlaczony = app.state::<Arc<Stan>>().ustawienia.lock().unwrap().przybornik.wlaczony;
    if let Err(e) = zmien_przybornik(app, |u| u.wlaczony = !wlaczony) {
        dziennik(app, &format!("przybornik: błąd {e}"));
    }
}

/// Skrót przybornika: włącza go (gdy wyłączony) i przełącza wysunięcie.
fn skrot_przybornika_wcisniety(app: &AppHandle) {
    let stan = app.state::<Arc<Stan>>();
    if !stan.ustawienia.lock().unwrap().przybornik.wlaczony {
        *stan.tryb_przybornika.lock().unwrap() = Tryb::Wysuniety;
        if let Err(e) = zmien_przybornik(app, |u| u.wlaczony = true) {
            dziennik(app, &format!("przybornik: błąd {e}"));
        }
    } else {
        let teraz = *stan.tryb_przybornika.lock().unwrap();
        uloz_przybornik(app, if teraz == Tryb::Schowany { Tryb::Wysuniety } else { Tryb::Schowany });
    }
    if let Some(o) = app.get_webview_window("przybornik") {
        let _ = o.set_focus();
    }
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
        skrot_glosu: OPIS_SKROTU_GLOSU,
        skrot_przybornika: OPIS_SKROTU_PRZYBORNIKA,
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

// Uwaga: celowo nie ma polecenia zmiany adresu rdzenia. Adres jest przypięty do produkcyjnego rdzenia (`DOMYSLNY_RDZEN`),
// a CSP (`connect-src`) i uprawnienie `rdzen-http` dopuszczają tylko ten host — polecenie zmiany adresu byłoby martwe
// (webview i tak nie połączyłby się z innym hostem) i tylko mnożyłoby ścieżki kodu wokół podpisanych żądań (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedna instalacja na system”).

/// Tożsamość urządzenia z Menedżera poświadczeń (klucz publiczny, deviceId, nazwa, poziom) — bez klucza prywatnego.
#[tauri::command]
fn tozsamosc_wczytaj(stan: Wspolny<'_>) -> Result<Option<TozsamoscPubliczna>, String> {
    stan.sklad.tozsamosc()
}

/// Tworzy klucz urządzenia (gdy go nie ma, po zgodzie Windows Hello) i zwraca klucz publiczny w Base64.
#[tauri::command]
async fn klucz_utworz(app: AppHandle, stan: Wspolny<'_>) -> Result<String, String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        if !stan.sklad.istnieje() {
            let zgoda = stan.zgoda.potwierdz(&texts::tekst(&["funkcjeUrzadzen", "hello", "utworzenie"]));
            dziennik(&app, &format!("zgoda ({}): utworzenie klucza {}", stan.zgoda.nazwa(), if zgoda { "potwierdzone" } else { "odrzucone" }));
            if !zgoda {
                return Err(texts::tekst(&["funkcjeUrzadzen", "hello", "odmowa"]));
            }
        }
        stan.sklad.publiczny_b64()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Zapamiętuje wynik parowania obok klucza. Pierwsze ustawienie deviceId (po sparowaniu) nie wymaga zgody. Podmiana już
/// ustawionego deviceId na inny albo jego wyczyszczenie to zmiana wrażliwa (przejęcie tożsamości / wylogowanie) i wymaga
/// zgody użytkownika (Windows Hello). Poziom musi należeć do kontraktowego `DeviceLevel` (`full`, `browser`).
#[tauri::command]
async fn tozsamosc_zapisz(
    app: AppHandle,
    stan: Wspolny<'_>,
    device_id: Option<String>,
    nazwa: Option<String>,
    poziom: Option<String>,
) -> Result<(), String> {
    if let Some(id) = &device_id {
        if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("Nieprawidłowy identyfikator urządzenia".into());
        }
    }
    if let Some(p) = &poziom {
        if p != "full" && p != "browser" {
            return Err("Nieprawidłowy poziom urządzenia (dozwolone: full, browser)".into());
        }
    }
    let nazwa = nazwa.map(|n| n.chars().take(80).collect::<String>());
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let obecny = stan.sklad.device_id();
        // Zmiana wrażliwa: jest już deviceId i nowa wartość jest inna (podmiana) albo None (wyczyszczenie).
        let zmiana_wrazliwa = matches!(&obecny, Some(o) if Some(o) != device_id.as_ref());
        if zmiana_wrazliwa {
            let zgoda = stan.zgoda.potwierdz(&texts::tekst(&["funkcjeUrzadzen", "hello", "potwierdzenie"]));
            dziennik(&app, &format!("zgoda ({}): zmiana tożsamości urządzenia {}", stan.zgoda.nazwa(), if zgoda { "potwierdzona" } else { "odrzucona" }));
            if !zgoda {
                return Err(texts::tekst(&["funkcjeUrzadzen", "hello", "odmowa"]));
            }
        }
        stan.sklad.ustaw_urzadzenie(device_id, nazwa, poziom)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Usuwa klucz i tożsamość z Menedżera poświadczeń (wylogowanie lokalne) — po zgodzie Windows Hello.
#[tauri::command]
async fn tozsamosc_usun(app: AppHandle, stan: Wspolny<'_>) -> Result<(), String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let zgoda = stan.zgoda.potwierdz(&texts::tekst(&["funkcjeUrzadzen", "hello", "usuniecie"]));
        dziennik(&app, &format!("zgoda ({}): usunięcie klucza {}", stan.zgoda.nazwa(), if zgoda { "potwierdzone" } else { "odrzucone" }));
        if !zgoda {
            return Err(texts::tekst(&["funkcjeUrzadzen", "hello", "odmowa"]));
        }
        stan.sklad.usun()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Usuwa klucz i tożsamość urządzenia odwołanego przez rdzeń — bez zgody Windows Hello (klucz jest już bezwartościowy,
/// a odmowa Hello nie może zostawić na komputerze tożsamości, której rdzeń nie przyjmuje). Warunek sprawdza Rust sam:
/// podpisane żądanie do rdzenia musi zwrócić 403 E_DEVICE_REVOKED, inaczej polecenie niczego nie usuwa — interfejs
/// nie ma więc drogi na kasowanie klucza z pominięciem Hello.
#[tauri::command]
async fn tozsamosc_uniewaznij(app: AppHandle, stan: Wspolny<'_>) -> Result<(), String> {
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let adres = stan.ustawienia.lock().unwrap().core_url.clone();
        let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let czas = signature::czas_unix().saturating_add_signed(stan.przesuniecie_zegara.load(Ordering::Relaxed));
        let o = core_client::zadanie(&adres, "GET", "/api/stan", None, &stan.sklad, &id, czas)?;
        if !signature::odpowiedz_oznacza_odwolanie(o.status, &o.body) {
            return Err("Rdzeń nie potwierdza odwołania tego urządzenia".into());
        }
        dziennik(&app, "tożsamość: usunięta po odwołaniu urządzenia przez rdzeń");
        stan.sklad.usun()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Podpis Ed25519 kluczem urządzenia. Dozwolone wyłącznie teksty protokołu rdzenia (decyzja „Uwierzytelnienie urządzeń”): żądanie HTTP
/// i wyzwanie WebSocket. Potwierdzenia działań krytycznych podpisuje wyłącznie `podpisz_potwierdzenie` (po zgodzie Hello).
#[tauri::command]
fn podpisz_tekst(stan: Wspolny<'_>, tekst: String) -> Result<String, String> {
    if !signature::dozwolony_tekst(&tekst) {
        return Err("Ten tekst nie jest komunikatem protokołu Danaco Too".into());
    }
    stan.sklad.podpisz(tekst.as_bytes())
}

/// Potwierdzenie działania krytycznego (docs/architecture/credential-vault.md, rozdział „Potwierdzenie krytyczne (dodanie)”): Rust sam liczy skrót kanonicznego ciała bez pola
/// `confirmation`, żąda zgody użytkownika (Windows Hello), wyznacza metodę (`biometric` przy Hello), buduje tekst
/// `DANACO-TOO-CONFIRM-V1` i dopiero wtedy podpisuje kluczem urządzenia. Interfejs dostaje gotowe pole `confirmation`,
/// ale nie może podpisać potwierdzenia bez weryfikacji ani wskazać innej metody czy innego deviceId.
#[tauri::command]
async fn podpisz_potwierdzenie(app: AppHandle, stan: Wspolny<'_>, akcja: String, cialo: serde_json::Value) -> Result<signature::Potwierdzenie, String> {
    if !signature::akcja_poprawna(&akcja) {
        return Err("Nieprawidłowa nazwa działania do potwierdzenia".into());
    }
    let skrot = signature::skrot_ciala_potwierdzenia(&cialo)?;
    let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
    // Podsumowanie ciała (bez pól wrażliwych) liczymy, nim przejdziemy do wątku blokującego — żeby okno zgody pokazało,
    // JAKIE działanie i na jakich danych właściciel potwierdza (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Potwierdzenia”), a nie tylko ogólny komunikat.
    let podsumowanie = signature::podsumowanie_ciala(&cialo);
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let powod_bazowy = texts::tekst(&["funkcjeUrzadzen", "hello", if akcja == "access.add" { "potwierdzenieDostepu" } else { "potwierdzenie" }]);
        let powod = if podsumowanie.is_empty() {
            format!("{powod_bazowy}\n\n[{akcja}]")
        } else {
            format!("{powod_bazowy}\n\n[{akcja}]\n{podsumowanie}")
        };
        let zgoda = stan.zgoda.potwierdz(&powod);
        dziennik(&app, &format!("zgoda ({}): potwierdzenie działania {akcja} {}", stan.zgoda.nazwa(), if zgoda { "potwierdzone" } else { "odrzucone" }));
        if !zgoda {
            return Err(texts::tekst(&["funkcjeUrzadzen", "hello", "odmowa"]));
        }
        let metoda = signature::metoda_potwierdzenia(stan.zgoda.nazwa());
        let czas = signature::czas_unix().saturating_add_signed(stan.przesuniecie_zegara.load(Ordering::Relaxed));
        let signature = stan.sklad.podpisz(&signature::tekst_potwierdzenia(&id, &akcja, &skrot, czas))?;
        Ok(signature::Potwierdzenie { method: metoda, signed_at: czas, signature })
    })
    .await
    .map_err(|e| e.to_string())?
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
        let czas = signature::czas_unix().saturating_add_signed(stan.przesuniecie_zegara.load(Ordering::Relaxed));
        let o = core_client::zadanie(&adres, &metoda, &cel, cialo.as_deref(), &stan.sklad, &id, czas)?;
        Ok(WynikHttp { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Rozpoznanie mowy przez rdzeń (voice.stt, `POST /api/glos/rozpoznaj`): nagranie Opus w Base64 z pomocnika, podpis
/// urządzenia nad bajtami nagrania (decyzja „Uwierzytelnienie urządzeń”). Kodek wynika z formatu nagrania (WebM/Opus z WebView2), 48 kHz.
#[tauri::command]
async fn rdzen_glos_rozpoznaj(stan: Wspolny<'_>, mime: String, audio: String) -> Result<WynikHttp, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let typ = core_client::typ_nagrania(&mime)?;
    let bajty = STANDARD.decode(audio.as_bytes()).map_err(|_| "Nagranie nie jest poprawnym Base64".to_string())?;
    if bajty.is_empty() || bajty.len() > 10 * 1024 * 1024 {
        return Err("Nagranie jest puste albo większe niż 10 MB".into());
    }
    let kodek = if typ == "audio/ogg" { "OGG_OPUS" } else { "WEBM_OPUS" };
    let stan = Arc::clone(&stan);
    tauri::async_runtime::spawn_blocking(move || {
        let adres = stan.ustawienia.lock().unwrap().core_url.clone();
        let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane z rdzeniem")?;
        let czas = signature::czas_unix().saturating_add_signed(stan.przesuniecie_zegara.load(Ordering::Relaxed));
        let cel = format!("/api/glos/rozpoznaj?kodek={kodek}&czestotliwosc=48000");
        let o = core_client::zadanie_bajtowe(&adres, "POST", &cel, Some(&bajty), typ, &stan.sklad, &id, czas)?;
        Ok(WynikHttp { status: o.status, body: o.body })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Podpis odpowiedzi na wyzwanie WebSocket (`auth.challenge`) dla pomocnika; zwraca deviceId i podpis.
#[tauri::command]
fn rdzen_podpisz_wyzwanie(stan: Wspolny<'_>, nonce: String) -> Result<(String, String), String> {
    let id = stan.sklad.device_id().ok_or("Urządzenie nie jest sparowane")?;
    let podpis = stan.sklad.podpisz(&signature::tekst_wyzwania(&nonce, &id))?;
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
fn pomocnik_odbierz_glos(stan: Wspolny<'_>) -> bool {
    stan.glos_oczekuje.swap(false, Ordering::SeqCst)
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

/// Pomocnik od razu w trybie rozmowy głosowej (przycisk „Mów” przybornika).
#[tauri::command]
fn otworz_pomocnika_glos(app: AppHandle) {
    std::thread::spawn(move || pokaz_pomocnika_z(&app, true));
}

#[tauri::command]
fn przybornik_stan(app: AppHandle) -> StanPrzybornika {
    stan_przybornika(&app)
}

/// Tryb przybornika z interfejsu: najechanie kursorem (wysunięty), opuszczenie (schowany), ustawienia.
#[tauri::command]
fn przybornik_tryb(app: AppHandle, tryb: String) -> Result<(), String> {
    let tryb = Tryb::z_napisu(&tryb).ok_or("Nieznany tryb przybornika")?;
    std::thread::spawn(move || uloz_przybornik(&app, tryb));
    Ok(())
}

#[tauri::command]
fn przybornik_ustaw(
    app: AppHandle,
    wlaczony: Option<bool>,
    krawedz: Option<String>,
    monitor: Option<String>,
    rezerwuj: Option<bool>,
) -> Result<(), String> {
    let krawedz = match krawedz {
        Some(k) => Some(Krawedz::z_napisu(&k).ok_or("Nieznana krawędź")?),
        None => None,
    };
    if let Some(m) = &monitor {
        if m.len() > 128 {
            return Err("Nieprawidłowa nazwa monitora".into());
        }
    }
    std::thread::spawn(move || {
        let wynik = zmien_przybornik(&app, |u| {
            if let Some(w) = wlaczony {
                u.wlaczony = w;
            }
            if let Some(k) = krawedz {
                u.krawedz = k;
            }
            if let Some(m) = monitor {
                u.monitor = Some(m);
            }
            if let Some(r) = rezerwuj {
                u.rezerwuj = r;
            }
        });
        if let Err(e) = wynik {
            dziennik(&app, &format!("przybornik: błąd zapisu {e}"));
        }
    });
    Ok(())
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

/// Wykonawca narzędzia urządzenia target=windows (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Wołany przez ws.ts dla koperty `device.action`
/// na uwierzytelnionym (sparowanym) gnieździe — czyli w turze właściciela. Dodatkowa zapora (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”): bez
/// sparowania (brak deviceId) nie wykonujemy niczego. Zwraca `result` z rejestru; błąd trafia do `error` wyniku.
#[tauri::command]
async fn urzadzenie_wykonaj(app: AppHandle, stan: Wspolny<'_>, tool: String, args: serde_json::Value) -> Result<serde_json::Value, String> {
    if stan.sklad.device_id().is_none() {
        return Err("Urządzenie nie jest sparowane — narzędzia działają tylko w sesji właściciela".into());
    }
    if tool.len() > 64 {
        return Err("Nieprawidłowa nazwa narzędzia".into());
    }
    let app_do_dziennika = app.clone();
    let wynik = tauri::async_runtime::spawn_blocking(move || {
        executor::dyspozytor(
            &tool,
            &args,
            || app.clipboard().read_text().map(Some).map_err(|e| e.to_string()),
            |t| app.clipboard().write_text(t.to_string()).map_err(|e| e.to_string()),
        )
    })
    .await
    .map_err(|e| e.to_string())?;
    dziennik(&app_do_dziennika, &format!("narzędzie urządzenia: {}", if wynik.is_ok() { "wykonane" } else { "błąd" }));
    wynik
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
                    } else if *skrot == skrot_glosu() {
                        dziennik(&app, "skrót: rozmowa głosowa");
                        std::thread::spawn(move || pokaz_pomocnika_z(&app, true));
                    } else if *skrot == skrot_przybornika() {
                        std::thread::spawn(move || skrot_przybornika_wcisniety(&app));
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
                sklad: SkladKlucza::nowy(key::domyslny_magazyn()),
                ustawienia: Mutex::new(settings::wczytaj(&sciezka_ustawien)),
                sciezka_ustawien,
                zaznaczenie: Mutex::new(String::new()),
                glos_oczekuje: AtomicBool::new(false),
                zgoda: key::domyslna_zgoda(),
                skrot_wstrzymany: AtomicBool::new(false),
                przesuniecie_zegara: AtomicI64::new(0),
                pozycja_autostartu: Mutex::new(None),
                pozycja_przybornika: Mutex::new(None),
                tryb_przybornika: Mutex::new(Tryb::Schowany),
                animacja_przybornika: AtomicU64::new(0),
                appbar: AtomicBool::new(false),
            });
            app.manage(Arc::clone(&stan));
            let uchwyt = app.handle().clone();
            dziennik(&uchwyt, &format!("start {} (ochrona klucza: {})", env!("CARGO_PKG_VERSION"), stan.sklad.ochrona()));

            // Windows Hello: dialog przypięty do okna głównego; dostępność sprawdzana w tle (wynik w dzienniku).
            #[cfg(windows)]
            if let Some(o) = app.get_webview_window("main") {
                stan.zgoda.ustaw_okno(hwnd(&o));
            }
            {
                let (stan, uchwyt) = (Arc::clone(&stan), uchwyt.clone());
                std::thread::spawn(move || {
                    stan.zgoda.sprawdz();
                    dziennik(&uchwyt, &format!("zgoda na operacje kluczem: {}", stan.zgoda.nazwa()));
                });
            }
            if let Some(o) = app.get_webview_window("main") {
                zezwol_na_mikrofon(&uchwyt, &o);
            }

            for (skrot, opis) in [
                (skrot_okna(), OPIS_SKROTU_OKNA),
                (skrot_pomocnika(), OPIS_SKROTU_POMOCNIKA),
                (skrot_glosu(), OPIS_SKROTU_GLOSU),
                (skrot_przybornika(), OPIS_SKROTU_PRZYBORNIKA),
            ] {
                match app.global_shortcut().register(skrot) {
                    Ok(()) => dziennik(&uchwyt, &format!("skrót {opis}: zarejestrowany")),
                    Err(e) => dziennik(&uchwyt, &format!("skrót {opis}: nie zarejestrowano ({e})")),
                }
            }

            let autostart_wlaczony = autostart::wlaczony();
            let pozycja_autostartu = CheckMenuItem::with_id(app, "autostart", "Uruchamiaj przy logowaniu", true, autostart_wlaczony, None::<&str>)?;
            let pozycja_skrotu = CheckMenuItem::with_id(app, "wstrzymaj", "Wstrzymaj skróty globalne", true, false, None::<&str>)?;
            let przybornik_wlaczony = stan.ustawienia.lock().unwrap().przybornik.wlaczony;
            let pozycja_przybornika = CheckMenuItem::with_id(
                app,
                "przybornik",
                format!("{}\t{OPIS_SKROTU_PRZYBORNIKA}", texts::tekst(&["funkcjeUrzadzen", "przybornik", "nazwa"])),
                true,
                przybornik_wlaczony,
                None::<&str>,
            )?;
            let menu = MenuBuilder::new(app)
                .item(&MenuItem::with_id(app, "otworz", format!("Otwórz okno\t{OPIS_SKROTU_OKNA}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "nowa", "Nowa rozmowa", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "pomocnik", format!("Pomocnik przy kursorze\t{OPIS_SKROTU_POMOCNIKA}"), true, None::<&str>)?)
                .item(&MenuItem::with_id(
                    app,
                    "glos",
                    format!("{}\t{OPIS_SKROTU_GLOSU}", texts::tekst(&["funkcjeUrzadzen", "glos", "przycisk"])),
                    true,
                    None::<&str>,
                )?)
                .item(&pozycja_przybornika)
                .separator()
                .item(&pozycja_autostartu)
                .item(&pozycja_skrotu)
                .item(&MenuItem::with_id(app, "ustawienia", "Ustawienia", true, None::<&str>)?)
                .separator()
                .item(&MenuItem::with_id(app, "wylacz", "Wyłącz awaryjnie", true, None::<&str>)?)
                .build()?;
            *stan.pozycja_autostartu.lock().unwrap() = Some(pozycja_autostartu);
            *stan.pozycja_przybornika.lock().unwrap() = Some(pozycja_przybornika);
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
                    "glos" => {
                        let app = app.clone();
                        std::thread::spawn(move || pokaz_pomocnika_z(&app, true));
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
            if przybornik_wlaczony {
                let app = uchwyt.clone();
                std::thread::spawn(move || uloz_przybornik(&app, Tryb::Schowany));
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
            tozsamosc_wczytaj,
            klucz_utworz,
            tozsamosc_zapisz,
            tozsamosc_usun,
            tozsamosc_uniewaznij,
            podpisz_tekst,
            podpisz_potwierdzenie,
            rdzen_zadanie,
            rdzen_podpisz_wyzwanie,
            ustaw_przesuniecie_zegara,
            zaznaczenie_biezace,
            zamknij_okno_pomocnicze,
            otworz_pomocnika,
            otworz_pomocnika_glos,
            pomocnik_odbierz_glos,
            otworz_okno_glowne,
            przybornik_stan,
            przybornik_tryb,
            przybornik_ustaw,
            rdzen_glos_rozpoznaj,
            autostart_stan,
            autostart_ustaw,
            powiadom,
            urzadzenie_wykonaj,
            zapisz_w_dzienniku,
        ]);
    skladnik
        .run(tauri::generate_context!())
        .expect("błąd uruchomienia aplikacji Danaco Too");
}
