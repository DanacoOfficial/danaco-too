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

/// Przyjmuje `http(s)://host[:port]` bez ścieżki; usuwa końcowy ukośnik.
pub fn normalizuj_adres(wejscie: &str) -> Result<String, String> {
    let t = wejscie.trim().trim_end_matches('/');
    let reszta = t
        .strip_prefix("https://")
        .or_else(|| t.strip_prefix("http://"))
        .ok_or("Adres rdzenia musi zaczynać się od http:// lub https://")?;
    if reszta.is_empty() || reszta.contains('/') || reszta.contains(char::is_whitespace) || reszta.contains('@') {
        return Err("Adres rdzenia ma mieć postać http(s)://host[:port] bez ścieżki".into());
    }
    Ok(t.to_string())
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
    std::fs::write(sciezka, tekst).map_err(|e| format!("zapis ustawień: {e}"))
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
