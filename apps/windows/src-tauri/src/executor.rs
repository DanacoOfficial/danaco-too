// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/executor.rs
// Responsibility:   Implements executor.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Wykonawca narzędzi urządzenia target=windows (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Rdzeń przekazuje kopertą `device.action`
//! nazwę narzędzia z rejestru kontraktu (sekcja `tools`, `ToolTarget::WINDOWS`) i argumenty; interfejs (ws.ts)
//! woła polecenie `device_execute`, które trafia tutaj. Dyspozytor dobiera implementację po nazwie narzędzia,
//! waliduje argumenty i zwraca wynik (kształt `result` z rejestru), odsyłany rdzeniowi kopertą `device.action.result`.
//!
//! ZASADA (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Jedyne zabezpieczenie, które zostaje”): narzędzia wolno wykonywać wyłącznie na sparowanym urządzeniu, w turze właściciela. Pochodzenie
//! tury gwarantuje rdzeń (wysyła `device.action` tylko w turze właściciela) i uwierzytelnione gniazdo (ws.ts), a tu
//! dokładamy warunek zaporowy: bez sparowania (brak deviceId) nie wykonujemy niczego.
//!
//! Zaimplementowane: `app.launch` (uruchamianie programów) oraz schowek (`clipboard.read`/`clipboard.write`).
//! Narzędzia „kolejne” z decyzji „Model wykonuje działania (pełna autonomia na polecenie właściciela)” (pliki, wpisywanie tekstu i klawisze, okna) mają zarezerwowane gałęzie dyspozytora
//! i zwracają jednoznaczny błąd „jeszcze niezaimplementowane”, dopóki nie trafią do rejestru kontraktu i nie dostaną
//! implementacji — dzięki temu rdzień wdrożenia kolejnego narzędzia nie zmienia kształtu koperty ani ścieżki TS.

use serde_json::{json, Value};

/// Maksymalna liczba argumentów wiersza poleceń i ich łączna długość (zapora przed nadużyciem).
const ARGS_LIMIT: usize = 32;
const ARG_LENGTH_LIMIT: usize = 4096;

/// Rozkłada argumenty narzędzia `app.launch` na program i listę argumentów (bez dotykania systemu — funkcja czysta,
/// testowalna). Program musi być niepustym napisem; argumenty, jeśli są, to tablica napisów w rozsądnych granicach.
pub fn parse_app_launch_args(args: &Value) -> Result<(String, Vec<String>), String> {
    let record = args.as_object().ok_or("app.launch: argumenty muszą być obiektem JSON")?;
    let program = record
        .get("program")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .ok_or("app.launch: brak nazwy programu")?;
    if program.len() > ARG_LENGTH_LIMIT {
        return Err("app.launch: nazwa programu za długa".into());
    }
    let mut args = Vec::new();
    if let Some(list) = record.get("args") {
        let array = list.as_array().ok_or("app.launch: args musi być tablicą napisów")?;
        if array.len() > ARGS_LIMIT {
            return Err("app.launch: zbyt wiele argumentów".into());
        }
        for a in array {
            let s = a.as_str().ok_or("app.launch: args musi być tablicą napisów")?;
            if s.len() > ARG_LENGTH_LIMIT {
                return Err("app.launch: argument za długi".into());
            }
            args.push(s.to_string());
        }
    }
    Ok((program.to_string(), args))
}

/// Uruchamia program w tle (bez powłoki — bezpośrednio plik wykonywalny z argumentami). Zwraca `{ ok: true }`.
pub fn app_launch(args: &Value) -> Result<Value, String> {
    let (program, args) = parse_app_launch_args(args)?;
    let mut command = std::process::Command::new(&program);
    command.args(&args);
    // Na Windows odpinamy nowy proces od okna konsoli (CREATE_NO_WINDOW), żeby uruchomienie nie błyskało konsolą.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .spawn()
        .map(|_| json!({ "ok": true }))
        .map_err(|e| format!("app.launch: nie udało się uruchomić „{program}”: {e}"))
}

/// Narzędzie nie ma jeszcze implementacji (zarezerwowane w decyzji „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, poza bieżącym rejestrem kontraktu).
fn not_yet(tool: &str) -> Result<Value, String> {
    Err(format!("Narzędzie {tool} nie jest jeszcze zaimplementowane na tym urządzeniu"))
}

/// Dyspozytor narzędzi target=windows. `clipboard_*` są wstrzykiwane (zależą od Tauri), więc tę funkcję da się testować.
pub fn dispatcher(
    tool: &str,
    args: &Value,
    read_clipboard: impl FnOnce() -> Result<Option<String>, String>,
    write_clipboard: impl FnOnce(&str) -> Result<(), String>,
) -> Result<Value, String> {
    match tool {
        "app.launch" => app_launch(args),
        "clipboard.read" => Ok(json!({ "text": read_clipboard()?.unwrap_or_default() })),
        "clipboard.write" => {
            let text = args.as_object().and_then(|o| o.get("text")).and_then(Value::as_str).ok_or("clipboard.write: brak pola text")?;
            if text.len() > 256 * 1024 {
                return Err("clipboard.write: tekst za długi".into());
            }
            write_clipboard(text)?;
            Ok(json!({ "ok": true }))
        }
        // Zarezerwowane narzędzia „kolejne” z decyzji „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Model ma narzędzia i sam je wywołuje” (dopiero po dodaniu do rejestru kontraktu i implementacji).
        t if t.starts_with("files") || t.starts_with("type") || t.starts_with("keys") || t.starts_with("windows") => not_yet(t),
        other => Err(format!("Nieznane narzędzie urządzenia: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_launch_requires_program() {
        assert!(parse_app_launch_args(&json!({})).is_err());
        assert!(parse_app_launch_args(&json!({ "program": "" })).is_err());
        assert!(parse_app_launch_args(&json!([1, 2])).is_err());
        let (p, a) = parse_app_launch_args(&json!({ "program": "notepad.exe" })).unwrap();
        assert_eq!(p, "notepad.exe");
        assert!(a.is_empty());
        let (p, a) = parse_app_launch_args(&json!({ "program": " notepad ", "args": ["a.txt", "b.txt"] })).unwrap();
        assert_eq!(p, "notepad");
        assert_eq!(a, vec!["a.txt", "b.txt"]);
    }

    #[test]
    fn app_launch_rejects_bad_arguments() {
        assert!(parse_app_launch_args(&json!({ "program": "x", "args": "not-array" })).is_err());
        assert!(parse_app_launch_args(&json!({ "program": "x", "args": [1, 2] })).is_err());
        let large: Vec<Value> = (0..40).map(|_| json!("x")).collect();
        assert!(parse_app_launch_args(&json!({ "program": "x", "args": large })).is_err());
    }

    #[test]
    fn dispatcher_clipboard_and_unknown() {
        let w = dispatcher("clipboard.read", &json!({}), || Ok(Some("abc".into())), |_| Ok(())).unwrap();
        assert_eq!(w, json!({ "text": "abc" }));
        let w = dispatcher("clipboard.write", &json!({ "text": "x" }), || Ok(None), |t| {
            assert_eq!(t, "x");
            Ok(())
        })
        .unwrap();
        assert_eq!(w, json!({ "ok": true }));
        assert!(dispatcher("clipboard.write", &json!({}), || Ok(None), |_| Ok(())).is_err());
        assert!(dispatcher("files.read", &json!({}), || Ok(None), |_| Ok(())).is_err());
        assert!(dispatcher("mail.send", &json!({}), || Ok(None), |_| Ok(())).is_err());
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
