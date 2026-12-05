// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/texts.rs
// Responsibility:   Implements texts.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Teksty interfejsu warstwy natywnej z `contracts/schemas/text-pl.json` (wspólny zestaw z klientem webowym, Androidem
//! i rozszerzeniem) — wkompilowane w program, odczyt po ścieżce kluczy, np. `text(&["deviceFeatures", "hello", "denial"])`.

use serde_json::Value;
use std::sync::OnceLock;

const SOURCE: &str = include_str!("../../../../contracts/schemas/text-pl.json");

fn texts() -> &'static Value {
    static T: OnceLock<Value> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str::<Value>(SOURCE).map(|v| v["texts"].clone()).unwrap_or(Value::Null))
}

/// Tekst po ścieżce kluczy; brak klucza daje ostatni element ścieżki (widoczny błąd zamiast pustego napisu).
pub fn text(path: &[&str]) -> String {
    let mut w = texts();
    for k in path {
        w = &w[*k];
    }
    w.as_str().map(str::to_string).unwrap_or_else(|| path.last().copied().unwrap_or_default().to_string())
}

/// Podstawia `{name}` w szablonie.
pub fn template(path: &[&str], params: &[(&str, &str)]) -> String {
    params.iter().fold(text(path), |t, (k, v)| t.replace(&format!("{{{k}}}"), v))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_feature_texts_are_in_bundle() {
        assert!(text(&["deviceFeatures", "hello", "creation"]).contains("klucza"));
        assert_eq!(text(&["deviceFeatures", "toolbox", "edges", "right"]), "Prawa");
        assert_eq!(text(&["missing", "path"]), "path");
        assert!(template(&["deviceFeatures", "hello", "unavailable"], &[("reason", "POWÓD")]).contains("POWÓD"));
        assert_eq!(template(&["deviceFeatures", "toolbox", "monitorNumber"], &[("n", "2")]), "Monitor 2");
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
