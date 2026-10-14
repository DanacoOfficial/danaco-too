//! Klient HTTP rdzenia z podpisem urządzenia. Żądania wykonuje Rust (webview nie ma CORS do rdzenia).

use crate::klucz::SkladKlucza;
use crate::podpis;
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

pub fn zadanie(
    adres: &str,
    metoda: &str,
    cel: &str,
    cialo: Option<&str>,
    sklad: &SkladKlucza,
    device_id: &str,
) -> Result<Odpowiedz, String> {
    let cel = cel_zadania(cel)?;
    let bajty = cialo.unwrap_or("").as_bytes();
    let czas = podpis::czas_unix();
    let nonce = podpis::nowy_nonce();
    let tekst = podpis::tekst_zadania(metoda, cel, bajty, czas, &nonce, device_id);
    let sygnatura = sklad.podpisz(&tekst)?;
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(20)).build();
    let zadanie = agent
        .request(&metoda.to_uppercase(), &format!("{adres}{cel}"))
        .set("X-Too-Device", device_id)
        .set("X-Too-Timestamp", &czas.to_string())
        .set("X-Too-Nonce", &nonce)
        .set("X-Too-Signature", &sygnatura)
        .set("Content-Type", "application/json");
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
    zadanie(adres, "POST", "/api/urzadzenia/rejestracja", Some(cialo), sklad, podpis::REJESTRACJA)
}

#[cfg(test)]
mod testy {
    use super::*;

    #[test]
    fn cel_tylko_api() {
        assert!(cel_zadania("/api/stan").is_ok());
        assert!(cel_zadania("/ws").is_err());
        assert!(cel_zadania("/api/../x").is_err());
        assert!(cel_zadania("http://obcy/api/x").is_err());
    }
}
