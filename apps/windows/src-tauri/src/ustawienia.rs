// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Ustawienia lokalne aplikacji (adres rdzenia, przybornik krawędzi). Bez sekretów — tożsamość urządzenia jest w Menedżerze poświadczeń (`klucz.rs`).

use crate::przybornik::UstawieniaPrzybornika;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Rdzeń produkcyjny Danaco Too (ten sam host, z którego korzysta klient webowy).
pub const DOMYSLNY_RDZEN: &str = "https://too.danaco-group.pl";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ustawienia {
    #[serde(default = "domyslny_rdzen")]
    pub core_url: String,
    #[serde(default)]
    pub przybornik: UstawieniaPrzybornika,
}

fn domyslny_rdzen() -> String {
    DOMYSLNY_RDZEN.to_string()
}

impl Default for Ustawienia {
    fn default() -> Self {
        Self { core_url: domyslny_rdzen(), przybornik: UstawieniaPrzybornika::default() }
    }
}

/// Hosty, dla których dozwolony jest nieszyfrowany `http` (rdzeń uruchomiony na tym samym komputerze).
const HOSTY_LOKALNE: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];

/// Rozdziela `host[:port]`; host IPv6 w nawiasach kwadratowych. Port, jeśli jest, to 1–65535.
fn host_i_port(reszta: &str) -> Option<(&str, Option<&str>)> {
    let (host, port) = if let Some(po_nawiasie) = reszta.strip_prefix('[') {
        let koniec = po_nawiasie.find(']')?;
        let host = &reszta[..koniec + 2];
        match &po_nawiasie[koniec + 1..] {
            "" => (host, None),
            reszta_portu => (host, Some(reszta_portu.strip_prefix(':')?)),
        }
    } else {
        match reszta.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (reszta, None),
        }
    };
    if host.is_empty() || host == "[]" || port.is_some_and(|p| p.parse::<u16>().map_or(true, |n| n == 0)) {
        return None;
    }
    Some((host, port))
}

/// Przyjmuje `https://host[:port]` bez ścieżki; `http://` tylko dla `127.0.0.1`, `localhost` i `[::1]` (rdzeń lokalny).
/// Usuwa końcowy ukośnik. Inne hosty przez `http` przesyłałyby podpisane żądania i odpowiedzi jawnym tekstem.
pub fn normalizuj_adres(wejscie: &str) -> Result<String, String> {
    let t = wejscie.trim().trim_end_matches('/');
    let (https, reszta) = match (t.strip_prefix("https://"), t.strip_prefix("http://")) {
        (Some(r), _) => (true, r),
        (None, Some(r)) => (false, r),
        _ => return Err("Adres rdzenia musi zaczynać się od https:// (http:// tylko dla 127.0.0.1, localhost i [::1])".into()),
    };
    // Odrzucamy też `?`, `#` i `\\`: zapytanie, fragment i ukośnik wsteczny nie mają sensu w samym adresie host[:port],
    // a przepuszczone mogłyby zmienić cel podpisanych żądań (np. `host\\@obcy` albo `host#/api`).
    if reszta.is_empty() || reszta.contains(['/', '?', '#', '\\', '@']) || reszta.contains(char::is_whitespace) {
        return Err("Adres rdzenia ma mieć postać https://host[:port] bez ścieżki".into());
    }
    let (host, _) = host_i_port(reszta).ok_or("Adres rdzenia ma nieprawidłowy host albo port")?;
    if !https && !HOSTY_LOKALNE.iter().any(|h| h.eq_ignore_ascii_case(host)) {
        return Err("Adres rdzenia musi używać https:// (http:// tylko dla 127.0.0.1, localhost i [::1])".into());
    }
    Ok(t.to_string())
}

/// Czy URI z żądania uprawnienia WebView2 pochodzi ze strony aplikacji: schemat `https` albo `http` i host dokładnie
/// `tauri.localhost` (bez portu i danych logowania). Samo `contains("tauri.localhost")` przepuszczałoby też adresy
/// w rodzaju `https://tauri.localhost.obcy.pl/` albo `https://obcy.pl/?x=tauri.localhost`.
pub fn origin_aplikacji(uri: &str) -> bool {
    let Some((schemat, reszta)) = uri.split_once("://") else { return false };
    if !(schemat.eq_ignore_ascii_case("https") || schemat.eq_ignore_ascii_case("http")) {
        return false;
    }
    let urzad = reszta.split(['/', '?', '#']).next().unwrap_or("");
    urzad.eq_ignore_ascii_case("tauri.localhost")
}

pub fn wczytaj(sciezka: &Path) -> Ustawienia {
    std::fs::read_to_string(sciezka)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn zapisz(sciezka: &Path, u: &Ustawienia) -> Result<(), String> {
    if let Some(k) = sciezka.parent() {
        std::fs::create_dir_all(k).map_err(|e| format!("katalog ustawień: {e}"))?;
    }
    let tekst = serde_json::to_string_pretty(u).map_err(|e| e.to_string())?;
    // Zapis atomowy: najpierw plik tymczasowy, potem rename na docelowy. Przerwanie w trakcie (zanik zasilania, wyjątek)
    // nie zostawia wtedy obciętego `ustawienia.json`, który `wczytaj` odrzuciłby i wrócił do adresu domyślnego.
    let tymczasowy = sciezka.with_extension("json.tmp");
    std::fs::write(&tymczasowy, tekst).map_err(|e| format!("zapis ustawień: {e}"))?;
    std::fs::rename(&tymczasowy, sciezka).map_err(|e| {
        let _ = std::fs::remove_file(&tymczasowy);
        format!("zapis ustawień: {e}")
    })
}

#[cfg(test)]
mod testy {
    use super::*;

    #[test]
    fn adres_poprawny_i_niepoprawny() {
        assert_eq!(normalizuj_adres(" https://too.example.pl/ ").unwrap(), "https://too.example.pl");
        assert_eq!(normalizuj_adres("http://127.0.0.1:18481").unwrap(), "http://127.0.0.1:18481");
        assert!(normalizuj_adres("ftp://x").is_err());
        assert!(normalizuj_adres("https://x/api").is_err());
        assert!(normalizuj_adres("https://u@x").is_err());
        assert!(normalizuj_adres("https://").is_err());
        assert!(normalizuj_adres("https://x?a=1").is_err());
        assert!(normalizuj_adres("https://x#frag").is_err());
        assert!(normalizuj_adres("https://x\\y").is_err());
    }

    #[test]
    fn http_tylko_dla_hosta_lokalnego() {
        for lokalny in ["http://127.0.0.1", "http://localhost:18481", "http://LOCALHOST", "http://[::1]:8080", "https://localhost"] {
            assert_eq!(normalizuj_adres(lokalny).unwrap(), lokalny, "{lokalny}");
        }
        for obcy in [
            "http://too.example.pl",
            "http://192.168.1.5:18481",
            "http://127.0.0.1.obcy.pl",
            "http://localhost.obcy.pl",
            "http://[2001:db8::1]",
        ] {
            assert!(normalizuj_adres(obcy).is_err(), "{obcy}");
        }
        assert_eq!(normalizuj_adres("https://too.example.pl:8443/").unwrap(), "https://too.example.pl:8443");
        assert_eq!(normalizuj_adres("https://[2001:db8::1]:8443").unwrap(), "https://[2001:db8::1]:8443");
    }

    #[test]
    fn port_i_host_musza_byc_poprawne() {
        for zly in ["https://x:0", "https://x:70000", "https://x:abc", "https://x:", "http://[::1]x", "http://[::1", "https://:443"] {
            assert!(normalizuj_adres(zly).is_err(), "{zly}");
        }
    }

    #[test]
    fn mikrofon_tylko_dla_strony_aplikacji() {
        assert!(origin_aplikacji("https://tauri.localhost/"));
        assert!(origin_aplikacji("http://tauri.localhost/index.html?a=1#b"));
        assert!(origin_aplikacji("https://tauri.localhost"));
        assert!(origin_aplikacji("HTTPS://Tauri.Localhost/"));
        for obce in [
            "https://tauri.localhost.obcy.pl/",
            "https://obcy.pl/tauri.localhost",
            "https://obcy.pl/?x=tauri.localhost",
            "https://obcy.pl/#tauri.localhost",
            "https://tauri.localhost@obcy.pl/",
            "https://tauri.localhost:8443/",
            "https://xtauri.localhost/",
            "https://tauri.localhost./",
            "ftp://tauri.localhost/",
            "tauri://localhost",
            "about:blank",
            "tauri.localhost",
            "",
        ] {
            assert!(!origin_aplikacji(obce), "{obce}");
        }
    }

    #[test]
    fn zapis_i_odczyt() {
        let k = std::env::temp_dir().join(format!("too-ust-{}", std::process::id()));
        let p = k.join("u.json");
        let u = Ustawienia { core_url: "http://a:1".into(), ..Default::default() };
        zapisz(&p, &u).unwrap();
        assert_eq!(wczytaj(&p), u);
        assert_eq!(wczytaj(&k.join("brak.json")).core_url, DOMYSLNY_RDZEN);
        std::fs::write(k.join("stary.json"), r#"{"coreUrl":"http://b:2","deviceId":"x"}"#).unwrap();
        assert_eq!(wczytaj(&k.join("stary.json")).core_url, "http://b:2");
        let _ = std::fs::remove_dir_all(k);
    }
}
