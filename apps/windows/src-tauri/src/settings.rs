// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/settings.rs
// Responsibility:   Implements settings.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Ustawienia lokalne aplikacji (adres rdzenia, przybornik krawędzi). Bez sekretów — tożsamość urządzenia jest w Menedżerze poświadczeń (`key.rs`).

use crate::toolbox::ToolboxSettings;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Rdzeń produkcyjny Danaco Too (ten sam host, z którego korzysta klient webowy).
pub const DEFAULT_CORE: &str = "https://too.danaco-group.pl";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_core")]
    pub core_url: String,
    #[serde(default, alias = "przybornik")]
    pub toolbox: ToolboxSettings,
}

/// Stała zawiera nazwę pliku ustawień, który zapisywała wersja 0.1.4.
pub const LEGACY_FILE: &str = "ustawienia.json";

/// Przenosi plik ustawień wersji 0.1.4 (`ustawienia.json`) pod bieżącą nazwę, gdy bieżącego pliku jeszcze nie ma.
/// Starych pól nie trzeba tłumaczyć: struktury czytają je przez aliasy serde.
pub fn migrate_legacy_file(directory: &std::path::Path, current: &std::path::Path) -> bool {
    let legacy = directory.join(LEGACY_FILE);
    if current.exists() || !legacy.exists() {
        return false;
    }
    std::fs::rename(&legacy, current).is_ok()
}

fn default_core() -> String {
    DEFAULT_CORE.to_string()
}

impl Default for Settings {
    fn default() -> Self {
        Self { core_url: default_core(), toolbox: ToolboxSettings::default() }
    }
}

/// Hosty, dla których dozwolony jest nieszyfrowany `http` (rdzeń uruchomiony na tym samym komputerze).
const LOCAL_HOSTS: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];

/// Rozdziela `host[:port]`; host IPv6 w nawiasach kwadratowych. Port, jeśli jest, to 1–65535.
fn host_and_port(rest: &str) -> Option<(&str, Option<&str>)> {
    let (host, port) = if let Some(after_bracket) = rest.strip_prefix('[') {
        let end = after_bracket.find(']')?;
        let host = &rest[..end + 2];
        match &after_bracket[end + 1..] {
            "" => (host, None),
            port_rest => (host, Some(port_rest.strip_prefix(':')?)),
        }
    } else {
        match rest.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (rest, None),
        }
    };
    if host.is_empty() || host == "[]" || port.is_some_and(|p| p.parse::<u16>().map_or(true, |n| n == 0)) {
        return None;
    }
    Some((host, port))
}

/// Przyjmuje `https://host[:port]` bez ścieżki; `http://` tylko dla `127.0.0.1`, `localhost` i `[::1]` (rdzeń lokalny).
/// Usuwa końcowy ukośnik. Inne hosty przez `http` przesyłałyby podpisane żądania i odpowiedzi jawnym tekstem.
pub fn normalize_address(input: &str) -> Result<String, String> {
    let t = input.trim().trim_end_matches('/');
    let (https, rest) = match (t.strip_prefix("https://"), t.strip_prefix("http://")) {
        (Some(r), _) => (true, r),
        (None, Some(r)) => (false, r),
        _ => return Err("Adres rdzenia musi zaczynać się od https:// (http:// tylko dla 127.0.0.1, localhost i [::1])".into()),
    };
    // Odrzucamy też `?`, `#` i `\\`: zapytanie, fragment i ukośnik wsteczny nie mają sensu w samym adresie host[:port],
    // a przepuszczone mogłyby zmienić cel podpisanych żądań (na przykład `host\\@obcy` albo `host#/api`).
    if rest.is_empty() || rest.contains(['/', '?', '#', '\\', '@']) || rest.contains(char::is_whitespace) {
        return Err("Adres rdzenia ma mieć postać https://host[:port] bez ścieżki".into());
    }
    let (host, _) = host_and_port(rest).ok_or("Adres rdzenia ma nieprawidłowy host albo port")?;
    if !https && !LOCAL_HOSTS.iter().any(|h| h.eq_ignore_ascii_case(host)) {
        return Err("Adres rdzenia musi używać https:// (http:// tylko dla 127.0.0.1, localhost i [::1])".into());
    }
    Ok(t.to_string())
}

/// Czy URI z żądania uprawnienia WebView2 pochodzi ze strony aplikacji: schemat `https` albo `http` i host dokładnie
/// `tauri.localhost` (bez portu i danych logowania). Samo `contains("tauri.localhost")` przepuszczałoby też adresy
/// w rodzaju `https://tauri.localhost.obcy.pl/` albo `https://obcy.pl/?x=tauri.localhost`.
pub fn app_origin(uri: &str) -> bool {
    let Some((scheme, rest)) = uri.split_once("://") else { return false };
    if !(scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http")) {
        return false;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    authority.eq_ignore_ascii_case("tauri.localhost")
}

pub fn load(path: &Path) -> Settings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn save(path: &Path, u: &Settings) -> Result<(), String> {
    if let Some(k) = path.parent() {
        std::fs::create_dir_all(k).map_err(|e| format!("katalog ustawień: {e}"))?;
    }
    let text = serde_json::to_string_pretty(u).map_err(|e| e.to_string())?;
    // Zapis jest atomowy: najpierw plik tymczasowy, potem rename na docelowy. Przerwanie w trakcie (zanik zasilania, wyjątek)
    // nie zostawia wtedy obciętego `settings.json`, który `load` odrzuciłby i wrócił do adresu domyślnego.
    let temporary = path.with_extension("json.tmp");
    std::fs::write(&temporary, text).map_err(|e| format!("zapis ustawień: {e}"))?;
    std::fs::rename(&temporary, path).map_err(|e| {
        let _ = std::fs::remove_file(&temporary);
        format!("zapis ustawień: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn address_valid_and_invalid() {
        assert_eq!(normalize_address(" https://too.example.pl/ ").unwrap(), "https://too.example.pl");
        assert_eq!(normalize_address("http://127.0.0.1:18481").unwrap(), "http://127.0.0.1:18481");
        assert!(normalize_address("ftp://x").is_err());
        assert!(normalize_address("https://x/api").is_err());
        assert!(normalize_address("https://u@x").is_err());
        assert!(normalize_address("https://").is_err());
        assert!(normalize_address("https://x?a=1").is_err());
        assert!(normalize_address("https://x#frag").is_err());
        assert!(normalize_address("https://x\\y").is_err());
    }

    #[test]
    fn http_only_for_local_host() {
        for local in ["http://127.0.0.1", "http://localhost:18481", "http://LOCALHOST", "http://[::1]:8080", "https://localhost"] {
            assert_eq!(normalize_address(local).unwrap(), local, "{local}");
        }
        for foreign in [
            "http://too.example.pl",
            "http://192.168.1.5:18481",
            "http://127.0.0.1.obcy.pl",
            "http://localhost.obcy.pl",
            "http://[2001:db8::1]",
        ] {
            assert!(normalize_address(foreign).is_err(), "{foreign}");
        }
        assert_eq!(normalize_address("https://too.example.pl:8443/").unwrap(), "https://too.example.pl:8443");
        assert_eq!(normalize_address("https://[2001:db8::1]:8443").unwrap(), "https://[2001:db8::1]:8443");
    }

    #[test]
    fn port_and_host_must_be_valid() {
        for invalid in ["https://x:0", "https://x:70000", "https://x:abc", "https://x:", "http://[::1]x", "http://[::1", "https://:443"] {
            assert!(normalize_address(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn microphone_only_for_app_page() {
        assert!(app_origin("https://tauri.localhost/"));
        assert!(app_origin("http://tauri.localhost/index.html?a=1#b"));
        assert!(app_origin("https://tauri.localhost"));
        assert!(app_origin("HTTPS://Tauri.Localhost/"));
        for foreign_origin in [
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
            assert!(!app_origin(foreign_origin), "{foreign_origin}");
        }
    }

    #[test]
    fn write_and_read() {
        let k = std::env::temp_dir().join(format!("too-settings-{}", std::process::id()));
        let p = k.join("u.json");
        let u = Settings { core_url: "http://a:1".into(), ..Default::default() };
        save(&p, &u).unwrap();
        assert_eq!(load(&p), u);
        assert_eq!(load(&k.join("missing.json")).core_url, DEFAULT_CORE);
        std::fs::write(k.join("old.json"), r#"{"coreUrl":"http://b:2","deviceId":"x"}"#).unwrap();
        assert_eq!(load(&k.join("old.json")).core_url, "http://b:2");
        let _ = std::fs::remove_dir_all(k);
    }

    #[test]
    fn legacy_settings_file_is_moved_and_read_with_old_field_names() {
        let k = std::env::temp_dir().join(format!("too-settings-legacy-{}", std::process::id()));
        std::fs::create_dir_all(&k).unwrap();
        let current = k.join("settings.json");
        std::fs::write(
            k.join(LEGACY_FILE),
            r#"{"coreUrl":"https://too.example","przybornik":{"wlaczony":true,"krawedz":"lewa","monitor":null,"rezerwuj":true}}"#,
        )
        .unwrap();
        assert!(migrate_legacy_file(&k, &current));
        assert!(!k.join(LEGACY_FILE).exists());
        let u = load(&current);
        assert_eq!(u.core_url, "https://too.example");
        assert!(u.toolbox.enabled && u.toolbox.reserve);
        assert_eq!(u.toolbox.edge, crate::toolbox::Edge::Left);
        // Drugie uruchomienie niczego nie nadpisuje.
        std::fs::write(k.join(LEGACY_FILE), r#"{"coreUrl":"https://inny.example"}"#).unwrap();
        assert!(!migrate_legacy_file(&k, &current));
        assert_eq!(load(&current).core_url, "https://too.example");
        let _ = std::fs::remove_dir_all(k);
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
