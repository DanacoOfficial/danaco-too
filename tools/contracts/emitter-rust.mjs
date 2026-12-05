// Emiter Rust (serde) → apps/windows/src-tauri/src/contract.rs
import { naSnake, rozbierzTyp } from './load-contract.mjs';

const SLOWA_KLUCZOWE = new Set(['type', 'match', 'move', 'ref', 'mod', 'fn', 'use', 'impl', 'loop', 'in']);

function typRust(zapis) {
  const mapuj = (x) => {
    if (x.rodzaj === 'prosty') {
      return { string: 'String', int: 'i64', number: 'f64', bool: 'bool', timestamp: 'String', json: 'serde_json::Value' }[x.nazwa];
    }
    if (x.rodzaj === 'enum' || x.rodzaj === 'typ') return x.nazwa;
    return `Vec<${mapuj(x.element)}>`;
  };
  return mapuj(rozbierzTyp(zapis));
}

const pascal = (nazwa) =>
  nazwa
    .toLowerCase()
    .split('_')
    .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
    .join('');

export function emitujRust(kontrakt, hash) {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push(`// Źródło: contracts/schemas/contract.json, contractVersion ${kontrakt.contractVersion}, hash ${hash}.`);
  w.push('#![allow(dead_code)]\n');
  w.push('use serde::{Deserialize, Serialize};\n');
  w.push(`pub const CONTRACT_VERSION: &str = "${kontrakt.contractVersion}";`);
  w.push(`pub const CONTRACT_HASH: &str = "${hash}";\n`);

  for (const e of kontrakt.enums) {
    w.push(`/// ${e.description}`);
    if (e.base === 'int') {
      w.push('#[derive(Debug, Clone, Copy, PartialEq, Eq)]');
      w.push(`pub enum ${e.name} {`);
      for (const v of e.values) {
        w.push(`    /// ${v.description}`);
        w.push(`    ${pascal(v.name)} = ${v.value},`);
      }
      w.push('}\n');
      w.push(`impl Serialize for ${e.name} {`);
      w.push('    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {');
      w.push('        serializer.serialize_i64(*self as i64)');
      w.push('    }');
      w.push('}\n');
      w.push(`impl<'de> Deserialize<'de> for ${e.name} {`);
      w.push('    fn deserialize<D: serde::Deserializer<\'de>>(deserializer: D) -> Result<Self, D::Error> {');
      w.push('        let wartosc = i64::deserialize(deserializer)?;');
      w.push('        match wartosc {');
      for (const v of e.values) w.push(`            ${v.value} => Ok(${e.name}::${pascal(v.name)}),`);
      w.push(`            inna => Err(serde::de::Error::custom(format!("nieznana wartość ${e.name}: {inna}"))),`);
      w.push('        }');
      w.push('    }');
      w.push('}\n');
    } else {
      w.push('#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]');
      w.push(`pub enum ${e.name} {`);
      for (const v of e.values) {
        w.push(`    /// ${v.description}`);
        w.push(`    #[serde(rename = "${v.value}")]`);
        w.push(`    ${pascal(v.name)},`);
      }
      w.push('}\n');
    }
  }

  const struktura = (nazwa, opis, pola) => {
    w.push(`/// ${opis}`);
    w.push('#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]');
    w.push(`pub struct ${nazwa} {`);
    for (const p of pola) {
      const ident = naSnake(p.name);
      const pole = SLOWA_KLUCZOWE.has(ident) ? `r#${ident}` : ident;
      const typ = typRust(p.type);
      w.push(`    /// ${p.description}`);
      w.push(`    #[serde(rename = "${p.name}")]`);
      if (p.required) {
        w.push(`    pub ${pole}: ${typ},`);
      } else {
        w.push('    #[serde(default, skip_serializing_if = "Option::is_none")]');
        w.push(`    pub ${pole}: Option<${typ}>,`);
      }
    }
    w.push('}\n');
  };
  struktura(kontrakt.envelope.name, kontrakt.envelope.description, kontrakt.envelope.fields);
  for (const t of kontrakt.types) struktura(t.name, t.description, t.fields);

  w.push('/// Zdarzenia kontraktu (typ zdarzenia).');
  w.push('pub mod events {');
  for (const z of kontrakt.events) {
    w.push(`    pub const ${z.type.toUpperCase().replace(/[^A-Z0-9]/g, '_')}: &str = "${z.type}";`);
  }
  w.push('}\n');

  w.push('/// Błędy kontraktu: (kod, status HTTP, opis po polsku).');
  w.push('pub const ERRORS: &[(&str, u16, &str)] = &[');
  for (const b of kontrakt.errors) {
    w.push(`    ("${b.code}", ${b.httpStatus}, ${JSON.stringify(b.message)}),`);
  }
  w.push('];');
  return `${w.join('\n')}\n`;
}
