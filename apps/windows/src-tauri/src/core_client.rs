// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/core_client.rs
// Responsibility:   Implements core_client.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Klient HTTP rdzenia z podpisem urządzenia. Żądania wykonuje Rust (webview nie ma CORS do rdzenia).

use crate::key::KeyStore;
use crate::signature;
use serde::Serialize;
use std::time::Duration;

#[derive(Debug, Serialize)]
pub struct CoreResponse {
    pub status: u16,
    pub body: String,
}

fn request_target(target: &str) -> Result<&str, String> {
    if target.starts_with("/api/") && !target.contains("..") && !target.contains(char::is_whitespace) {
        Ok(target)
    } else {
        Err("Dozwolone są wyłącznie ścieżki /api/…".into())
    }
}

/// Biała lista metod HTTP dozwolonych w żądaniach do rdzenia (interfejs podaje metodę, więc musi być ograniczona —
/// bez TRACE/CONNECT ani dowolnych nagłówków metod). Zwraca metodę wielkimi literami.
fn method_allowed(method: &str) -> Result<String, String> {
    let m = method.trim().to_ascii_uppercase();
    match m.as_str() {
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" => Ok(m),
        _ => Err("Niedozwolona metoda HTTP (dozwolone: GET, POST, PUT, PATCH, DELETE)".into()),
    }
}

pub fn json_request(
    address: &str,
    method: &str,
    target: &str,
    body: Option<&str>,
    store: &KeyStore,
    device_id: &str,
    time: u64,
) -> Result<CoreResponse, String> {
    byte_request(address, method, target, body.map(str::as_bytes), "application/json", store, device_id, time)
}

/// Funkcja zwraca typy ciała binarnego dozwolone dla rdzenia: nagrania mowy (voice.stt, `POST /api/voice/recognize`).
pub fn recording_type(mime: &str) -> Result<&'static str, String> {
    match mime.split(';').next().unwrap_or("").trim() {
        "audio/webm" => Ok("audio/webm"),
        "audio/ogg" => Ok("audio/ogg"),
        _ => Err("Nieobsługiwany format nagrania (dozwolone audio/webm i audio/ogg)".into()),
    }
}

/// Funkcja buduje żądanie z ciałem dowolnych bajtów (podpis Ed25519 nad skrótem SHA-256 bajtów — decyzja „Uwierzytelnienie urządzeń”).
#[allow(clippy::too_many_arguments)]
pub fn byte_request(
    address: &str,
    method: &str,
    target: &str,
    body: Option<&[u8]>,
    kind: &str,
    store: &KeyStore,
    device_id: &str,
    time: u64,
) -> Result<CoreResponse, String> {
    let target = request_target(target)?;
    let method = method_allowed(method)?;
    let bytes = body.unwrap_or(&[]);
    let nonce = signature::new_nonce();
    let text = signature::request_text(&method, target, bytes, time, &nonce, device_id);
    let signature = store.sign(&text)?;
    let limit = if kind.starts_with("audio/") { 45 } else { 20 }; // Rozpoznanie mowy trwa dłużej niż zwykłe żądanie.
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(limit)).build();
    let pending = agent
        .request(&method, &format!("{address}{target}"))
        .set("X-Too-Device", device_id)
        .set("X-Too-Timestamp", &time.to_string())
        .set("X-Too-Nonce", &nonce)
        .set("X-Too-Signature", &signature)
        .set("Content-Type", kind);
    let result = if body.is_some() { pending.send_bytes(bytes) } else { pending.call() };
    match result {
        Ok(o) => Ok(CoreResponse { status: o.status(), body: o.into_string().map_err(|e| e.to_string())? }),
        Err(ureq::Error::Status(code, o)) => Ok(CoreResponse { status: code, body: o.into_string().unwrap_or_default() }),
        Err(e) => Err(format!("Brak połączenia z rdzeniem: {e}")),
    }
}

/// Funkcja rejestruje urządzenie kodem jednorazowym: podpis kluczem z ciała, deviceId = `register`.
pub fn registration(address: &str, code: &str, name: &str, store: &KeyStore) -> Result<CoreResponse, String> {
    let public_key = store.public_b64()?;
    let body = serde_json::json!({
        "pairingCode": code.trim(),
        "deviceName": name,
        "deviceType": "windows",
        "publicKey": public_key,
    })
    .to_string();
    registration_request(address, &body, store)
}

fn registration_request(address: &str, body: &str, store: &KeyStore) -> Result<CoreResponse, String> {
    json_request(address, "POST", "/api/devices/registration", Some(body), store, signature::REGISTRATION, signature::unix_time())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn target_api_only() {
        assert!(request_target("/api/status").is_ok());
        assert!(request_target("/ws").is_err());
        assert!(request_target("/api/../x").is_err());
        assert!(request_target("http://obcy/api/x").is_err());
    }

    #[test]
    fn http_methods_only_from_allowlist() {
        assert_eq!(method_allowed("get").unwrap(), "GET");
        assert_eq!(method_allowed(" Post ").unwrap(), "POST");
        assert_eq!(method_allowed("DELETE").unwrap(), "DELETE");
        for invalid in ["TRACE", "CONNECT", "OPTIONS", "HEAD", "", "GET\r\nX: 1", "PROPFIND"] {
            assert!(method_allowed(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn recording_types() {
        assert_eq!(recording_type("audio/webm;codecs=opus").unwrap(), "audio/webm");
        assert_eq!(recording_type("audio/ogg").unwrap(), "audio/ogg");
        assert!(recording_type("application/json").is_err());
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
