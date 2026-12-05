// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Teksty interfejsu warstwy natywnej z `contracts/schemas/text-pl.json` (wspólny zestaw z klientem webowym, Androidem
//! i rozszerzeniem) — wkompilowane w program, odczyt po ścieżce kluczy, np. `tekst(&["funkcjeUrzadzen", "hello", "odmowa"])`.

use serde_json::Value;
use std::sync::OnceLock;

const ZRODLO: &str = include_str!("../../../../contracts/schemas/text-pl.json");

fn teksty() -> &'static Value {
    static T: OnceLock<Value> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str::<Value>(ZRODLO).map(|v| v["teksty"].clone()).unwrap_or(Value::Null))
}

/// Tekst po ścieżce kluczy; brak klucza daje ostatni element ścieżki (widoczny błąd zamiast pustego napisu).
pub fn tekst(sciezka: &[&str]) -> String {
    let mut w = teksty();
    for k in sciezka {
        w = &w[*k];
    }
    w.as_str().map(str::to_string).unwrap_or_else(|| sciezka.last().copied().unwrap_or_default().to_string())
}

/// Podstawia `{nazwa}` w szablonie.
pub fn szablon(sciezka: &[&str], parametry: &[(&str, &str)]) -> String {
    parametry.iter().fold(tekst(sciezka), |t, (k, v)| t.replace(&format!("{{{k}}}"), v))
}

#[cfg(test)]
mod testy {
    use super::*;

    #[test]
    fn teksty_funkcji_urzadzen_sa_w_zestawie() {
        assert!(tekst(&["funkcjeUrzadzen", "hello", "utworzenie"]).contains("klucza"));
        assert_eq!(tekst(&["funkcjeUrzadzen", "przybornik", "krawedzie", "prawa"]), "Prawa");
        assert_eq!(tekst(&["nie", "ma"]), "ma");
        assert!(szablon(&["funkcjeUrzadzen", "hello", "niedostepne"], &[("powod", "POWÓD")]).contains("POWÓD"));
        assert_eq!(szablon(&["funkcjeUrzadzen", "przybornik", "monitorNumer"], &[("n", "2")]), "Monitor 2");
    }
}
