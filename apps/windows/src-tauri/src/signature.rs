// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/signature.rs
// Responsibility:   Implements signature.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Podpisy żądań i wyzwań WebSocket zgodne z rdzeniem (`danaco_too.auth`, decyzja „Uwierzytelnienie urządzeń”).

use base64::{engine::general_purpose::STANDARD, engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

pub const REQUEST_PREFIX: &str = "DANACO-TOO-V1";
pub const WS_PREFIX: &str = "DANACO-TOO-WS-V1";
pub const KEY_PREFIX: &str = "DANACO-TOO-KEY-V1";
pub const CONFIRMATION_PREFIX: &str = "DANACO-TOO-CONFIRM-V1";

/// Czy tekst jest komunikatem protokołu, który interfejs może podpisać kluczem urządzenia (`sign_text`):
/// żądanie HTTP (7 wierszy) albo wyzwanie WebSocket (3 wiersze). Potwierdzenia działań krytycznych (`DANACO-TOO-CONFIRM-V1`)
/// NIE przechodzą tą drogą — podpisuje je wyłącznie `sign_confirmation`, po zgodzie użytkownika (Windows Hello).
pub fn allowed_text(text: &str) -> bool {
    let lines: Vec<&str> = text.split('\n').collect();
    match lines.first().copied() {
        Some(REQUEST_PREFIX) => lines.len() == 7,
        Some(WS_PREFIX) => lines.len() == 3,
        _ => false,
    }
}
/// `deviceId` użyty w podpisie rejestracji (urządzenie nie ma jeszcze identyfikatora).
pub const REGISTRATION: &str = "register";

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Funkcja zwraca tekst podpisywany dla żądania HTTP: wiersze rozdzielone `\n`.
pub fn request_text(method: &str, target: &str, body: &[u8], time: u64, nonce: &str, device_id: &str) -> Vec<u8> {
    let hash = hex(&Sha256::digest(body));
    [REQUEST_PREFIX, &method.to_uppercase(), target, &hash, &time.to_string(), nonce, device_id]
        .join("\n")
        .into_bytes()
}

pub fn challenge_text(nonce: &str, device_id: &str) -> Vec<u8> {
    format!("{WS_PREFIX}\n{nonce}\n{device_id}").into_bytes()
}

/// Funkcja zwraca kanoniczny JSON jak w rdzeniu (`json.dumps(sort_keys=True, ensure_ascii=False, separators=(",", ":"))`): klucze
/// posortowane, bez spacji, znaki spoza ASCII bez ucieczki. Napisy koduje serde_json tak samo jak Python (cudzysłów,
/// ukośnik wsteczny, `\n`, `\r`, `\t`, `\b`, `\f`, pozostałe znaki sterujące jako `\u00xx`).
pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Array(elements) => format!("[{}]", elements.iter().map(canonical_json).collect::<Vec<_>>().join(",")),
        Value::Object(fields) => {
            let mut keys: Vec<&String> = fields.keys().collect();
            keys.sort();
            let entries: Vec<String> = keys.iter().map(|k| format!("{}:{}", json_string(k), canonical_json(&fields[k.as_str()]))).collect();
            format!("{{{}}}", entries.join(","))
        }
        Value::String(text) => json_string(text),
        other => other.to_string(),
    }
}

fn json_string(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_default()
}

/// Funkcja zwraca SHA-256 (hex) kanonicznego JSON ciała bez pola `confirmation` — reguła `auth.confirmation_body_hash` rdzenia.
/// Skrót liczy Rust sam, więc interfejs nie podsunie podpisu pod inną treść niż ta, którą rdzeń zweryfikuje.
pub fn confirmation_body_hash(body: &Value) -> Result<String, String> {
    let Value::Object(fields) = body else {
        return Err("Ciało potwierdzenia musi być obiektem JSON".into());
    };
    let without: serde_json::Map<String, Value> =
        fields.iter().filter(|(k, _)| k.as_str() != "confirmation").map(|(k, v)| (k.clone(), v.clone())).collect();
    Ok(hex(&Sha256::digest(canonical_json(&Value::Object(without)).as_bytes())))
}

/// Klucze pól, których wartości są wrażliwe i nie trafiają do podsumowania pokazywanego w oknie zgody (Windows Hello).
const SENSITIVE_FIELDS: [&str; 5] = ["secret", "confirmation", "privatekey", "password", "token"];

/// Funkcja zwraca krótkie, czytelne podsumowanie ciała działania do okna zgody — żeby Danaco Official widział, CO potwierdza (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Potwierdzenia”).
/// Pokazuje tylko płytkie pola skalarne (napis/liczba/bool) spoza listy wrażliwej; zagnieżdżone obiekty i tablice pomija
/// (ich wartości, na przykład `secret`, nie mogą wyciec na ekran). Każda wartość jest przycięta, a całość ograniczona długością.
pub fn body_summary(body: &Value) -> String {
    let Value::Object(fields) = body else { return String::new() };
    let mut keys: Vec<&String> = fields.keys().collect();
    keys.sort();
    let mut lines = Vec::new();
    for k in keys {
        if SENSITIVE_FIELDS.contains(&k.to_ascii_lowercase().as_str()) {
            continue;
        }
        let v = &fields[k.as_str()];
        let value = match v {
            Value::String(s) => s.chars().take(60).collect::<String>(),
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            _ => continue, // `obiekty/tablice/null` pomijamy (mogą kryć dane wrażliwe).
        };
        lines.push(format!("{k}: {value}"));
        if lines.len() >= 6 {
            break;
        }
    }
    lines.join("\n").chars().take(400).collect()
}

/// Funkcja zwraca tekst potwierdzenia działania krytycznego: prefiks, urządzenie, działanie, skrót ciała, czas (wiersze rozdzielone `\n`).
pub fn confirmation_text(device_id: &str, action: &str, hash_body: &str, time: u64) -> Vec<u8> {
    [CONFIRMATION_PREFIX, device_id, action, hash_body, &time.to_string()].join("\n").into_bytes()
}

/// Nazwa działania krytycznego (na przykład `access.add`): małe litery, kropki i podkreślenia — bez znaku nowego wiersza, który
/// pozwoliłby podsunąć inny tekst do podpisu.
pub fn action_valid(action: &str) -> bool {
    !action.is_empty() && action.len() <= 64 && action.chars().all(|c| c.is_ascii_lowercase() || c == '.' || c == '_')
}

/// Metoda potwierdzenia dla rdzenia wynika ze sposobu zgody (`Consent::name`), nie z wyboru interfejsu:
/// Windows Hello to `biometric`, awaryjne okno potwierdzenia (Hello niedostępne) to `device_password`.
pub fn confirmation_method(consent_method: &str) -> &'static str {
    if consent_method == "windows-hello" {
        "biometric"
    } else {
        "device_password"
    }
}

/// Pole `confirmation` jest zwracane interfejsowi.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Confirmation {
    pub method: &'static str,
    pub signed_at: u64,
    pub signature: String,
}

/// Czy odpowiedź rdzenia oznacza odwołanie urządzenia (HTTP 403, kod `E_DEVICE_REVOKED`). Tylko wtedy tożsamość
/// wolno usunąć bez zgody użytkownika (`identity_invalidate`).
pub fn response_means_revocation(status: u16, body: &str) -> bool {
    status == 403
        && serde_json::from_str::<Value>(body).ok().is_some_and(|v| {
            v.get("code").or_else(|| v.get("payload").and_then(|p| p.get("code"))).and_then(Value::as_str) == Some("E_DEVICE_REVOKED")
        })
}

pub fn rotation_text(device_id: &str, new_key: &str) -> Vec<u8> {
    format!("{KEY_PREFIX}\n{device_id}\n{new_key}").into_bytes()
}

/// Jednorazowa wartość 32 znaków `[A-Za-z0-9_-]` (rdzeń wymaga 16–64).
pub fn new_nonce() -> String {
    use rand_core::{OsRng, RngCore};
    let mut b = [0u8; 24];
    OsRng.fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}

pub fn base64(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}

pub fn unix_time() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_text_has_seven_lines_and_body_hash() {
        let t = String::from_utf8(request_text("post", "/api/conversations?limit=5", b"{}", 1700000000, "n0nce", "dev-1")).unwrap();
        let w: Vec<&str> = t.split('\n').collect();
        assert_eq!(w.len(), 7);
        assert_eq!(w[0], "DANACO-TOO-V1");
        assert_eq!(w[1], "POST");
        assert_eq!(w[2], "/api/conversations?limit=5");
        // SHA-256("{}").
        assert_eq!(w[3], "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
        assert_eq!(w[4], "1700000000");
        assert_eq!(w[6], "dev-1");
    }

    #[test]
    fn empty_sha256_hash() {
        let t = String::from_utf8(request_text("GET", "/api/status", b"", 1, "a", "b")).unwrap();
        assert!(t.contains("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    }

    #[test]
    fn challenge_and_rotation() {
        assert_eq!(challenge_text("abc", "d1"), b"DANACO-TOO-WS-V1\nabc\nd1");
        assert_eq!(rotation_text("d1", "KLUCZ"), b"DANACO-TOO-KEY-V1\nd1\nKLUCZ");
    }

    #[test]
    fn only_protocol_messages_can_be_signed() {
        let task = String::from_utf8(request_text("GET", "/api/status", b"", 1, "n", "d")).unwrap();
        assert!(allowed_text(&task));
        assert!(allowed_text("DANACO-TOO-WS-V1\nnonce\ndev"));
        assert!(!allowed_text("DANACO-TOO-CONFIRM-V1\ndev\naccess.add\nabc\n1"), "potwierdzeń nie podpisuje sign_text");
        assert!(!allowed_text("DANACO-TOO-KEY-V1\ndev\nklucz"), "rotacji klucza interfejs nie podpisuje");
        assert!(!allowed_text("dowolny tekst"));
        assert!(!allowed_text("DANACO-TOO-WS-V1\nnonce"));
    }

    // Wektor złotego wzorca pochodzi z apps/web/tests/confirmation.test.ts, policzony w Pythonie jak w rdzeniu
    // (auth.confirmation_body_hash): json.dumps(without_confirmation, sort_keys=True, ensure_ascii=False, separators=(",", ":")).
    const CANON: &str = r#"{"kind":"computer_tunnel","name":"Komputer biurowy","secret":{"extra":null,"flag":true,"host":"192.168.1.5","lista":[3,1,{"a":1,"b":2}],"port":22,"privateKey":"-----BEGIN-----\nżółw \"x\"\n-----END-----","user":"zażółć"}}"#;
    const HASH: &str = "a1b7da3e107ac43667480834bdd1767ffb797b39425e34fbea3d83ad806779a0";

    fn reference_body() -> Value {
        serde_json::json!({
            "kind": "computer_tunnel", "name": "Komputer biurowy",
            "secret": { "host": "192.168.1.5", "user": "zażółć", "port": 22, "privateKey": "-----BEGIN-----\nżółw \"x\"\n-----END-----",
                        "extra": null, "flag": true, "lista": [3, 1, { "b": 2, "a": 1 }] }
        })
    }

    #[test]
    fn canonical_hash_matches_core_golden_vector() {
        assert_eq!(canonical_json(&reference_body()), CANON);
        assert_eq!(confirmation_body_hash(&reference_body()).unwrap(), HASH);
    }

    #[test]
    fn confirmation_field_is_excluded_from_hash() {
        let mut z = reference_body();
        z["confirmation"] = serde_json::json!({ "method": "biometric", "signedAt": 1, "signature": "x" });
        assert_eq!(confirmation_body_hash(&z).unwrap(), HASH);
        z["name"] = Value::String("Inny komputer".into());
        assert_ne!(confirmation_body_hash(&z).unwrap(), HASH, "inna treść daje inny skrót");
        assert!(confirmation_body_hash(&serde_json::json!([1, 2])).is_err(), "ciało musi być obiektem");
    }

    #[test]
    fn summary_skips_sensitive_and_nested_fields() {
        let p = body_summary(&reference_body());
        assert!(p.contains("kind: computer_tunnel"));
        assert!(p.contains("name: Komputer biurowy"));
        assert!(!p.contains("secret"), "wartość secret nie może trafić na ekran");
        assert!(!p.contains("192.168.1.5"));
        assert!(!p.contains("privateKey"));
        // Potwierdzenie i pola wrażliwe są pomijane po nazwie (bez względu na wielkość liter).
        let z = serde_json::json!({ "action": "x", "Password": "secret", "token": "t", "flag": true, "count": 3 });
        let s = body_summary(&z);
        assert!(s.contains("action: x") && s.contains("flag: true") && s.contains("count: 3"));
        assert!(!s.contains("secret") && !s.contains("token"));
        assert_eq!(body_summary(&serde_json::json!([1, 2])), "");
    }

    #[test]
    fn confirmation_text_has_five_lines() {
        let t = String::from_utf8(confirmation_text("dev-1", "access.add", HASH, 1700000000)).unwrap();
        assert_eq!(t, format!("DANACO-TOO-CONFIRM-V1\ndev-1\naccess.add\n{HASH}\n1700000000"));
        assert!(!allowed_text(&t));
    }

    #[test]
    fn action_without_control_chars_and_method_from_consent_kind() {
        assert!(action_valid("access.add"));
        assert!(!action_valid(""));
        assert!(!action_valid("access.add\nabc"));
        assert!(!action_valid("Access.Add"));
        assert!(!action_valid(&"a".repeat(65)));
        assert_eq!(confirmation_method("windows-hello"), "biometric");
        assert_eq!(confirmation_method("confirmation-window"), "device_password");
        assert_eq!(confirmation_method("stub"), "device_password");
    }

    #[test]
    fn confirmation_serializes_as_confirmation_field() {
        let p = Confirmation { method: "biometric", signed_at: 5, signature: "S".into() };
        assert_eq!(serde_json::to_string(&p).unwrap(), r#"{"method":"biometric","signedAt":5,"signature":"S"}"#);
    }

    #[test]
    fn revocation_only_on_403_with_revocation_code() {
        assert!(response_means_revocation(403, r#"{"code":"E_DEVICE_REVOKED","message":"x","status":"error"}"#));
        assert!(response_means_revocation(403, r#"{"payload":{"code":"E_DEVICE_REVOKED"}}"#));
        assert!(!response_means_revocation(401, r#"{"code":"E_UNAUTHORIZED"}"#));
        assert!(!response_means_revocation(403, r#"{"code":"E_FORBIDDEN"}"#));
        assert!(!response_means_revocation(403, "gate"));
        assert!(!response_means_revocation(200, r#"{"code":"E_DEVICE_REVOKED"}"#));
    }

    #[test]
    fn nonce_matches_core_pattern() {
        let n = new_nonce();
        assert!((16..=64).contains(&n.len()));
        assert!(n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
        assert_ne!(n, new_nonce());
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
