// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Klient HTTP rdzenia z podpisem urządzenia. Żądania wykonuje Rust (webview nie ma CORS do rdzenia).

use crate::key::SkladKlucza;
use crate::signature;
use serde::Serialize;
use std::time::Duration;

#[derive(Debug, Serialize)]
pub struct Odpowiedz {
    pub status: u16,
    pub body: String,
}

fn cel_zadania(cel: &str) -> Result<&str, String> {
    if cel.starts_with("/api/") && !cel.contains("..") && !cel.contains(char::is_whitespace) {
        Ok(cel)
    } else {
        Err("Dozwolone są wyłącznie ścieżki /api/…".into())
    }
}

/// Biała lista metod HTTP dozwolonych w żądaniach do rdzenia (interfejs podaje metodę, więc musi być ograniczona —
/// bez TRACE/CONNECT ani dowolnych nagłówków metod). Zwraca metodę wielkimi literami.
fn metoda_dozwolona(metoda: &str) -> Result<String, String> {
    let m = metoda.trim().to_ascii_uppercase();
    match m.as_str() {
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" => Ok(m),
        _ => Err("Niedozwolona metoda HTTP (dozwolone: GET, POST, PUT, PATCH, DELETE)".into()),
    }
}

pub fn zadanie(
    adres: &str,
    metoda: &str,
    cel: &str,
    cialo: Option<&str>,
    sklad: &SkladKlucza,
    device_id: &str,
    czas: u64,
) -> Result<Odpowiedz, String> {
    zadanie_bajtowe(adres, metoda, cel, cialo.map(str::as_bytes), "application/json", sklad, device_id, czas)
}

/// Typy ciała binarnego dozwolone dla rdzenia: nagrania mowy (voice.stt, `POST /api/voice/recognize`).
pub fn typ_nagrania(mime: &str) -> Result<&'static str, String> {
    match mime.split(';').next().unwrap_or("").trim() {
        "audio/webm" => Ok("audio/webm"),
        "audio/ogg" => Ok("audio/ogg"),
        _ => Err("Nieobsługiwany format nagrania (dozwolone audio/webm i audio/ogg)".into()),
    }
}

/// Żądanie z ciałem dowolnych bajtów (podpis Ed25519 nad skrótem SHA-256 bajtów — decyzja „Uwierzytelnienie urządzeń”).
#[allow(clippy::too_many_arguments)]
pub fn zadanie_bajtowe(
    adres: &str,
    metoda: &str,
    cel: &str,
    cialo: Option<&[u8]>,
    typ: &str,
    sklad: &SkladKlucza,
    device_id: &str,
    czas: u64,
) -> Result<Odpowiedz, String> {
    let cel = cel_zadania(cel)?;
    let metoda = metoda_dozwolona(metoda)?;
    let bajty = cialo.unwrap_or(&[]);
    let nonce = signature::nowy_nonce();
    let tekst = signature::tekst_zadania(&metoda, cel, bajty, czas, &nonce, device_id);
    let sygnatura = sklad.podpisz(&tekst)?;
    let limit = if typ.starts_with("audio/") { 45 } else { 20 }; // rozpoznanie mowy trwa dłużej niż zwykłe żądanie
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(limit)).build();
    let zadanie = agent
        .request(&metoda, &format!("{adres}{cel}"))
        .set("X-Too-Device", device_id)
        .set("X-Too-Timestamp", &czas.to_string())
        .set("X-Too-Nonce", &nonce)
        .set("X-Too-Signature", &sygnatura)
        .set("Content-Type", typ);
    let wynik = if cialo.is_some() { zadanie.send_bytes(bajty) } else { zadanie.call() };
    match wynik {
        Ok(o) => Ok(Odpowiedz { status: o.status(), body: o.into_string().map_err(|e| e.to_string())? }),
        Err(ureq::Error::Status(kod, o)) => Ok(Odpowiedz { status: kod, body: o.into_string().unwrap_or_default() }),
        Err(e) => Err(format!("Brak połączenia z rdzeniem: {e}")),
    }
}

/// Rejestracja kodem jednorazowym: podpis kluczem z ciała, deviceId = `register`.
pub fn rejestracja(adres: &str, kod: &str, nazwa: &str, sklad: &SkladKlucza) -> Result<Odpowiedz, String> {
    let publiczny = sklad.publiczny_b64()?;
    let cialo = serde_json::json!({
        "pairingCode": kod.trim(),
        "deviceName": nazwa,
        "deviceType": "windows",
        "publicKey": publiczny,
    })
    .to_string();
    zadanie_rejestracji(adres, &cialo, sklad)
}

fn zadanie_rejestracji(adres: &str, cialo: &str, sklad: &SkladKlucza) -> Result<Odpowiedz, String> {
    zadanie(adres, "POST", "/api/devices/registration", Some(cialo), sklad, signature::REJESTRACJA, signature::czas_unix())
}

#[cfg(test)]
mod testy {
    use super::*;

    #[test]
    fn cel_tylko_api() {
        assert!(cel_zadania("/api/status").is_ok());
        assert!(cel_zadania("/ws").is_err());
        assert!(cel_zadania("/api/../x").is_err());
        assert!(cel_zadania("http://obcy/api/x").is_err());
    }

    #[test]
    fn metody_http_tylko_z_bialej_listy() {
        assert_eq!(metoda_dozwolona("get").unwrap(), "GET");
        assert_eq!(metoda_dozwolona(" Post ").unwrap(), "POST");
        assert_eq!(metoda_dozwolona("DELETE").unwrap(), "DELETE");
        for zla in ["TRACE", "CONNECT", "OPTIONS", "HEAD", "", "GET\r\nX: 1", "PROPFIND"] {
            assert!(metoda_dozwolona(zla).is_err(), "{zla}");
        }
    }

    #[test]
    fn typy_nagran() {
        assert_eq!(typ_nagrania("audio/webm;codecs=opus").unwrap(), "audio/webm");
        assert_eq!(typ_nagrania("audio/ogg").unwrap(), "audio/ogg");
        assert!(typ_nagrania("application/json").is_err());
    }
}
