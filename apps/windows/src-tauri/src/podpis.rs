//! Podpisy żądań i wyzwań WebSocket zgodne z rdzeniem (`danaco_too.auth`, ADR-12).

use base64::{engine::general_purpose::STANDARD, engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use sha2::{Digest, Sha256};

pub const PREFIKS_ZADANIA: &str = "DANACO-TOO-V1";
pub const PREFIKS_WS: &str = "DANACO-TOO-WS-V1";
pub const PREFIKS_KLUCZA: &str = "DANACO-TOO-KEY-V1";
pub const PREFIKS_POTWIERDZENIA: &str = "DANACO-TOO-CONFIRM-V1";

/// Czy tekst jest komunikatem protokołu, który interfejs może podpisać kluczem urządzenia:
/// żądanie HTTP (7 wierszy), wyzwanie WebSocket (3 wiersze) albo potwierdzenie działania krytycznego (5 wierszy).
pub fn dozwolony_tekst(tekst: &str) -> bool {
    let wiersze: Vec<&str> = tekst.split('\n').collect();
    match wiersze.first().copied() {
        Some(PREFIKS_ZADANIA) => wiersze.len() == 7,
        Some(PREFIKS_WS) => wiersze.len() == 3,
        Some(PREFIKS_POTWIERDZENIA) => wiersze.len() == 5,
        _ => false,
    }
}
/// deviceId użyty w podpisie rejestracji (urządzenie nie ma jeszcze identyfikatora).
pub const REJESTRACJA: &str = "register";

pub fn hex(bajty: &[u8]) -> String {
    bajty.iter().map(|b| format!("{b:02x}")).collect()
}

/// Tekst podpisywany dla żądania HTTP: wiersze rozdzielone `\n`.
pub fn tekst_zadania(metoda: &str, cel: &str, cialo: &[u8], czas: u64, nonce: &str, device_id: &str) -> Vec<u8> {
    let skrot = hex(&Sha256::digest(cialo));
    [PREFIKS_ZADANIA, &metoda.to_uppercase(), cel, &skrot, &czas.to_string(), nonce, device_id]
        .join("\n")
        .into_bytes()
}

pub fn tekst_wyzwania(nonce: &str, device_id: &str) -> Vec<u8> {
    format!("{PREFIKS_WS}\n{nonce}\n{device_id}").into_bytes()
}

pub fn tekst_rotacji(device_id: &str, nowy_klucz: &str) -> Vec<u8> {
    format!("{PREFIKS_KLUCZA}\n{device_id}\n{nowy_klucz}").into_bytes()
}

/// Jednorazowa wartość 32 znaków `[A-Za-z0-9_-]` (rdzeń wymaga 16–64).
pub fn nowy_nonce() -> String {
    use rand_core::{OsRng, RngCore};
    let mut b = [0u8; 24];
    OsRng.fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}

pub fn base64(bajty: &[u8]) -> String {
    STANDARD.encode(bajty)
}

pub fn czas_unix() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod testy {
    use super::*;

    #[test]
    fn tekst_zadania_ma_siedem_wierszy_i_skrot_ciala() {
        let t = String::from_utf8(tekst_zadania("post", "/api/rozmowy?limit=5", b"{}", 1700000000, "n0nce", "dev-1")).unwrap();
        let w: Vec<&str> = t.split('\n').collect();
        assert_eq!(w.len(), 7);
        assert_eq!(w[0], "DANACO-TOO-V1");
        assert_eq!(w[1], "POST");
        assert_eq!(w[2], "/api/rozmowy?limit=5");
        // SHA-256("{}")
        assert_eq!(w[3], "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
        assert_eq!(w[4], "1700000000");
        assert_eq!(w[6], "dev-1");
    }

    #[test]
    fn pusty_skrot_sha256() {
        let t = String::from_utf8(tekst_zadania("GET", "/api/stan", b"", 1, "a", "b")).unwrap();
        assert!(t.contains("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    }

    #[test]
    fn wyzwanie_i_rotacja() {
        assert_eq!(tekst_wyzwania("abc", "d1"), b"DANACO-TOO-WS-V1\nabc\nd1");
        assert_eq!(tekst_rotacji("d1", "KLUCZ"), b"DANACO-TOO-KEY-V1\nd1\nKLUCZ");
    }

    #[test]
    fn podpisac_mozna_tylko_komunikaty_protokolu() {
        let zadanie = String::from_utf8(tekst_zadania("GET", "/api/stan", b"", 1, "n", "d")).unwrap();
        assert!(dozwolony_tekst(&zadanie));
        assert!(dozwolony_tekst("DANACO-TOO-WS-V1\nnonce\ndev"));
        assert!(dozwolony_tekst("DANACO-TOO-CONFIRM-V1\ndev\naccess.add\nabc\n1"));
        assert!(!dozwolony_tekst("DANACO-TOO-KEY-V1\ndev\nklucz"), "rotacji klucza interfejs nie podpisuje");
        assert!(!dozwolony_tekst("dowolny tekst"));
        assert!(!dozwolony_tekst("DANACO-TOO-WS-V1\nnonce"));
    }

    #[test]
    fn nonce_spelnia_wzorzec_rdzenia() {
        let n = nowy_nonce();
        assert!((16..=64).contains(&n.len()));
        assert!(n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
        assert_ne!(n, nowy_nonce());
    }
}
