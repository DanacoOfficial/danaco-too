// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/emitter-rust.mjs
// Responsibility:   Implements emitter-rust.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Emiter Rust (serde) → apps/windows/src-tauri/src/contract.rs
import { toSnake, parseType } from './load-contract.mjs';

const KEYWORDS = new Set(['type', 'match', 'move', 'ref', 'mod', 'fn', 'use', 'impl', 'loop', 'in']);

function kindRust(saved) {
  const convert = (x) => {
    if (x.kind === 'simple') {
      return { string: 'String', int: 'i64', number: 'f64', bool: 'bool', timestamp: 'String', json: 'serde_json::Value' }[x.name];
    }
    if (x.kind === 'enum' || x.kind === 'kind') return x.name;
    return `Vec<${convert(x.element)}>`;
  };
  return convert(parseType(saved));
}

const pascal = (name) =>
  name
    .toLowerCase()
    .split('_')
    .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
    .join('');

export function emitRust(contract, hash) {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push(`// Źródło: contracts/schemas/contract.json, contractVersion ${contract.contractVersion}, hash ${hash}.`);
  w.push('#![allow(dead_code)]\n');
  w.push('use serde::{Deserialize, Serialize};\n');
  w.push(`pub const CONTRACT_VERSION: &str = "${contract.contractVersion}";`);
  w.push(`pub const CONTRACT_HASH: &str = "${hash}";\n`);

  for (const e of contract.enums) {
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
      w.push('        let value = i64::deserialize(deserializer)?;');
      w.push('        match value {');
      for (const v of e.values) w.push(`            ${v.value} => Ok(${e.name}::${pascal(v.name)}),`);
      w.push(`            other => Err(serde::de::Error::custom(format!("nieznana wartość ${e.name}: {other}"))),`);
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

  const structure = (name, description, fields) => {
    w.push(`/// ${description}`);
    w.push('#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]');
    w.push(`pub struct ${name} {`);
    for (const p of fields) {
      const ident = toSnake(p.name);
      const field = KEYWORDS.has(ident) ? `r#${ident}` : ident;
      const kind = kindRust(p.type);
      w.push(`    /// ${p.description}`);
      w.push(`    #[serde(rename = "${p.name}")]`);
      if (p.required) {
        w.push(`    pub ${field}: ${kind},`);
      } else {
        w.push('    #[serde(default, skip_serializing_if = "Option::is_none")]');
        w.push(`    pub ${field}: Option<${kind}>,`);
      }
    }
    w.push('}\n');
  };
  structure(contract.envelope.name, contract.envelope.description, contract.envelope.fields);
  for (const t of contract.types) structure(t.name, t.description, t.fields);

  w.push('/// Zdarzenia kontraktu (typ zdarzenia).');
  w.push('pub mod events {');
  for (const z of contract.events) {
    w.push(`    pub const ${z.type.toUpperCase().replace(/[^A-Z0-9]/g, '_')}: &str = "${z.type}";`);
  }
  w.push('}\n');

  w.push('/// Błędy kontraktu: (kod, status HTTP, opis po polsku).');
  w.push('pub const ERRORS: &[(&str, u16, &str)] = &[');
  for (const b of contract.errors) {
    w.push(`    ("${b.code}", ${b.httpStatus}, ${JSON.stringify(b.message)}),`);
  }
  w.push('];');
  return `${w.join('\n')}\n`;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
