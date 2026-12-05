// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Podpisy żądań i wyzwań WebSocket zgodne z rdzeniem (`danaco_too.auth`, decyzja „Uwierzytelnienie urządzeń”).

use base64::{engine::general_purpose::STANDARD, engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

pub const PREFIKS_ZADANIA: &str = "DANACO-TOO-V1";
pub const PREFIKS_WS: &str = "DANACO-TOO-WS-V1";
pub const PREFIKS_KLUCZA: &str = "DANACO-TOO-KEY-V1";
pub const PREFIKS_POTWIERDZENIA: &str = "DANACO-TOO-CONFIRM-V1";

/// Czy tekst jest komunikatem protokołu, który interfejs może podpisać kluczem urządzenia (`podpisz_tekst`):
/// żądanie HTTP (7 wierszy) albo wyzwanie WebSocket (3 wiersze). Potwierdzenia działań krytycznych (`DANACO-TOO-CONFIRM-V1`)
/// NIE przechodzą tą drogą — podpisuje je wyłącznie `podpisz_potwierdzenie`, po zgodzie użytkownika (Windows Hello).
pub fn dozwolony_tekst(tekst: &str) -> bool {
    let wiersze: Vec<&str> = tekst.split('\n').collect();
    match wiersze.first().copied() {
        Some(PREFIKS_ZADANIA) => wiersze.len() == 7,
        Some(PREFIKS_WS) => wiersze.len() == 3,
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

/// Kanoniczny JSON jak w rdzeniu (`json.dumps(sort_keys=True, ensure_ascii=False, separators=(",", ":"))`): klucze
/// posortowane, bez spacji, znaki spoza ASCII bez ucieczki. Napisy koduje serde_json tak samo jak Python (cudzysłów,
/// ukośnik wsteczny, `\n`, `\r`, `\t`, `\b`, `\f`, pozostałe znaki sterujące jako `\u00xx`).
pub fn kanoniczny_json(wartosc: &Value) -> String {
    match wartosc {
        Value::Array(elementy) => format!("[{}]", elementy.iter().map(kanoniczny_json).collect::<Vec<_>>().join(",")),
        Value::Object(pola) => {
            let mut klucze: Vec<&String> = pola.keys().collect();
            klucze.sort();
            let wpisy: Vec<String> = klucze.iter().map(|k| format!("{}:{}", napis_json(k), kanoniczny_json(&pola[k.as_str()]))).collect();
            format!("{{{}}}", wpisy.join(","))
        }
        Value::String(napis) => napis_json(napis),
        inne => inne.to_string(),
    }
}

fn napis_json(napis: &str) -> String {
    serde_json::to_string(napis).unwrap_or_default()
}

/// SHA-256 (hex) kanonicznego JSON ciała bez pola `confirmation` — reguła `auth.skrot_ciala_potwierdzenia` rdzenia.
/// Skrót liczy Rust sam, więc interfejs nie podsunie podpisu pod inną treść niż ta, którą rdzeń zweryfikuje.
pub fn skrot_ciala_potwierdzenia(cialo: &Value) -> Result<String, String> {
    let Value::Object(pola) = cialo else {
        return Err("Ciało potwierdzenia musi być obiektem JSON".into());
    };
    let bez: serde_json::Map<String, Value> =
        pola.iter().filter(|(k, _)| k.as_str() != "confirmation").map(|(k, v)| (k.clone(), v.clone())).collect();
    Ok(hex(&Sha256::digest(kanoniczny_json(&Value::Object(bez)).as_bytes())))
}

/// Klucze pól, których wartości są wrażliwe i nie trafiają do podsumowania pokazywanego w oknie zgody (Windows Hello).
const POLA_WRAZLIWE: [&str; 6] = ["secret", "confirmation", "privatekey", "password", "token", "haslo"];

/// Krótkie, czytelne podsumowanie ciała działania do okna zgody — żeby właściciel widział, CO potwierdza (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Potwierdzenia”).
/// Pokazuje tylko płytkie pola skalarne (napis/liczba/bool) spoza listy wrażliwej; zagnieżdżone obiekty i tablice pomija
/// (ich wartości, np. `secret`, nie mogą wyciec na ekran). Każda wartość przycięta, całość ograniczona długością.
pub fn podsumowanie_ciala(cialo: &Value) -> String {
    let Value::Object(pola) = cialo else { return String::new() };
    let mut klucze: Vec<&String> = pola.keys().collect();
    klucze.sort();
    let mut wiersze = Vec::new();
    for k in klucze {
        if POLA_WRAZLIWE.contains(&k.to_ascii_lowercase().as_str()) {
            continue;
        }
        let v = &pola[k.as_str()];
        let wartosc = match v {
            Value::String(s) => s.chars().take(60).collect::<String>(),
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            _ => continue, // obiekty/tablice/null pomijamy (mogą kryć dane wrażliwe)
        };
        wiersze.push(format!("{k}: {wartosc}"));
        if wiersze.len() >= 6 {
            break;
        }
    }
    wiersze.join("\n").chars().take(400).collect()
}

/// Tekst potwierdzenia działania krytycznego: prefiks, urządzenie, działanie, skrót ciała, czas (wiersze rozdzielone `\n`).
pub fn tekst_potwierdzenia(device_id: &str, akcja: &str, skrot_ciala: &str, czas: u64) -> Vec<u8> {
    [PREFIKS_POTWIERDZENIA, device_id, akcja, skrot_ciala, &czas.to_string()].join("\n").into_bytes()
}

/// Nazwa działania krytycznego (np. `access.add`): małe litery, kropki i podkreślenia — bez znaku nowego wiersza, który
/// pozwoliłby podsunąć inny tekst do podpisu.
pub fn akcja_poprawna(akcja: &str) -> bool {
    !akcja.is_empty() && akcja.len() <= 64 && akcja.chars().all(|c| c.is_ascii_lowercase() || c == '.' || c == '_')
}

/// Metoda potwierdzenia dla rdzenia wynika ze sposobu zgody (`Zgoda::nazwa`), nie z wyboru interfejsu:
/// Windows Hello to `biometric`, awaryjne okno potwierdzenia (Hello niedostępne) to `device_password`.
pub fn metoda_potwierdzenia(sposob_zgody: &str) -> &'static str {
    if sposob_zgody == "windows-hello" {
        "biometric"
    } else {
        "device_password"
    }
}

/// Pole `confirmation` zwracane interfejsowi.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Potwierdzenie {
    pub method: &'static str,
    pub signed_at: u64,
    pub signature: String,
}

/// Czy odpowiedź rdzenia oznacza odwołanie urządzenia (HTTP 403, kod `E_DEVICE_REVOKED`). Tylko wtedy tożsamość
/// wolno usunąć bez zgody użytkownika (`tozsamosc_uniewaznij`).
pub fn odpowiedz_oznacza_odwolanie(status: u16, body: &str) -> bool {
    status == 403
        && serde_json::from_str::<Value>(body).ok().is_some_and(|v| {
            v.get("code").or_else(|| v.get("payload").and_then(|p| p.get("code"))).and_then(Value::as_str) == Some("E_DEVICE_REVOKED")
        })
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
        let t = String::from_utf8(tekst_zadania("post", "/api/conversations?limit=5", b"{}", 1700000000, "n0nce", "dev-1")).unwrap();
        let w: Vec<&str> = t.split('\n').collect();
        assert_eq!(w.len(), 7);
        assert_eq!(w[0], "DANACO-TOO-V1");
        assert_eq!(w[1], "POST");
        assert_eq!(w[2], "/api/conversations?limit=5");
        // SHA-256("{}")
        assert_eq!(w[3], "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
        assert_eq!(w[4], "1700000000");
        assert_eq!(w[6], "dev-1");
    }

    #[test]
    fn pusty_skrot_sha256() {
        let t = String::from_utf8(tekst_zadania("GET", "/api/status", b"", 1, "a", "b")).unwrap();
        assert!(t.contains("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    }

    #[test]
    fn wyzwanie_i_rotacja() {
        assert_eq!(tekst_wyzwania("abc", "d1"), b"DANACO-TOO-WS-V1\nabc\nd1");
        assert_eq!(tekst_rotacji("d1", "KLUCZ"), b"DANACO-TOO-KEY-V1\nd1\nKLUCZ");
    }

    #[test]
    fn podpisac_mozna_tylko_komunikaty_protokolu() {
        let zadanie = String::from_utf8(tekst_zadania("GET", "/api/status", b"", 1, "n", "d")).unwrap();
        assert!(dozwolony_tekst(&zadanie));
        assert!(dozwolony_tekst("DANACO-TOO-WS-V1\nnonce\ndev"));
        assert!(!dozwolony_tekst("DANACO-TOO-CONFIRM-V1\ndev\naccess.add\nabc\n1"), "potwierdzeń nie podpisuje podpisz_tekst");
        assert!(!dozwolony_tekst("DANACO-TOO-KEY-V1\ndev\nklucz"), "rotacji klucza interfejs nie podpisuje");
        assert!(!dozwolony_tekst("dowolny tekst"));
        assert!(!dozwolony_tekst("DANACO-TOO-WS-V1\nnonce"));
    }

    // Wektor złotego wzorca z apps/web/tests/confirmation.test.ts, policzony w Pythonie jak w rdzeniu
    // (auth.skrot_ciala_potwierdzenia): json.dumps(bez_confirmation, sort_keys=True, ensure_ascii=False, separators=(",", ":")).
    const KANON: &str = r#"{"kind":"computer_tunnel","name":"Komputer biurowy","secret":{"extra":null,"flag":true,"host":"192.168.1.5","lista":[3,1,{"a":1,"b":2}],"port":22,"privateKey":"-----BEGIN-----\nżółw \"x\"\n-----END-----","user":"zażółć"}}"#;
    const SKROT: &str = "a1b7da3e107ac43667480834bdd1767ffb797b39425e34fbea3d83ad806779a0";

    fn cialo_wzorcowe() -> Value {
        serde_json::json!({
            "kind": "computer_tunnel", "name": "Komputer biurowy",
            "secret": { "host": "192.168.1.5", "user": "zażółć", "port": 22, "privateKey": "-----BEGIN-----\nżółw \"x\"\n-----END-----",
                        "extra": null, "flag": true, "lista": [3, 1, { "b": 2, "a": 1 }] }
        })
    }

    #[test]
    fn skrot_kanoniczny_zgodny_ze_zlotym_wektorem_rdzenia() {
        assert_eq!(kanoniczny_json(&cialo_wzorcowe()), KANON);
        assert_eq!(skrot_ciala_potwierdzenia(&cialo_wzorcowe()).unwrap(), SKROT);
    }

    #[test]
    fn pole_confirmation_jest_wylaczone_ze_skrotu() {
        let mut z = cialo_wzorcowe();
        z["confirmation"] = serde_json::json!({ "method": "biometric", "signedAt": 1, "signature": "x" });
        assert_eq!(skrot_ciala_potwierdzenia(&z).unwrap(), SKROT);
        z["name"] = Value::String("Inny komputer".into());
        assert_ne!(skrot_ciala_potwierdzenia(&z).unwrap(), SKROT, "inna treść daje inny skrót");
        assert!(skrot_ciala_potwierdzenia(&serde_json::json!([1, 2])).is_err(), "ciało musi być obiektem");
    }

    #[test]
    fn podsumowanie_pomija_pola_wrazliwe_i_zagniezdzone() {
        let p = podsumowanie_ciala(&cialo_wzorcowe());
        assert!(p.contains("kind: computer_tunnel"));
        assert!(p.contains("name: Komputer biurowy"));
        assert!(!p.contains("secret"), "wartość secret nie może trafić na ekran");
        assert!(!p.contains("192.168.1.5"));
        assert!(!p.contains("privateKey"));
        // potwierdzenie i pola wrażliwe są pomijane po nazwie (bez względu na wielkość liter)
        let z = serde_json::json!({ "akcja": "x", "Password": "tajne", "token": "t", "flaga": true, "ile": 3 });
        let s = podsumowanie_ciala(&z);
        assert!(s.contains("akcja: x") && s.contains("flaga: true") && s.contains("ile: 3"));
        assert!(!s.contains("tajne") && !s.contains("token"));
        assert_eq!(podsumowanie_ciala(&serde_json::json!([1, 2])), "");
    }

    #[test]
    fn tekst_potwierdzenia_ma_piec_wierszy() {
        let t = String::from_utf8(tekst_potwierdzenia("dev-1", "access.add", SKROT, 1700000000)).unwrap();
        assert_eq!(t, format!("DANACO-TOO-CONFIRM-V1\ndev-1\naccess.add\n{SKROT}\n1700000000"));
        assert!(!dozwolony_tekst(&t));
    }

    #[test]
    fn akcja_bez_znakow_sterujacych_i_metoda_z_rodzaju_zgody() {
        assert!(akcja_poprawna("access.add"));
        assert!(!akcja_poprawna(""));
        assert!(!akcja_poprawna("access.add\nabc"));
        assert!(!akcja_poprawna("Access.Add"));
        assert!(!akcja_poprawna(&"a".repeat(65)));
        assert_eq!(metoda_potwierdzenia("windows-hello"), "biometric");
        assert_eq!(metoda_potwierdzenia("okno-potwierdzenia"), "device_password");
        assert_eq!(metoda_potwierdzenia("atrapa"), "device_password");
    }

    #[test]
    fn potwierdzenie_serializuje_sie_jak_pole_confirmation() {
        let p = Potwierdzenie { method: "biometric", signed_at: 5, signature: "S".into() };
        assert_eq!(serde_json::to_string(&p).unwrap(), r#"{"method":"biometric","signedAt":5,"signature":"S"}"#);
    }

    #[test]
    fn odwolanie_tylko_przy_403_z_kodem_odwolania() {
        assert!(odpowiedz_oznacza_odwolanie(403, r#"{"code":"E_DEVICE_REVOKED","message":"x","status":"error"}"#));
        assert!(odpowiedz_oznacza_odwolanie(403, r#"{"payload":{"code":"E_DEVICE_REVOKED"}}"#));
        assert!(!odpowiedz_oznacza_odwolanie(401, r#"{"code":"E_UNAUTHORIZED"}"#));
        assert!(!odpowiedz_oznacza_odwolanie(403, r#"{"code":"E_FORBIDDEN"}"#));
        assert!(!odpowiedz_oznacza_odwolanie(403, "bramka"));
        assert!(!odpowiedz_oznacza_odwolanie(200, r#"{"code":"E_DEVICE_REVOKED"}"#));
    }

    #[test]
    fn nonce_spelnia_wzorzec_rdzenia() {
        let n = nowy_nonce();
        assert!((16..=64).contains(&n.len()));
        assert!(n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
        assert_ne!(n, nowy_nonce());
    }
}
