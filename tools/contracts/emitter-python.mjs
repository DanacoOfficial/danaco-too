// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/emitter-python.mjs
// Responsibility:   Implements emitter-python.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Emiter Python (stdlib: dataclass + enum, bez zależności) → packages/python/danaco_too_contract/
import { parseType } from './load-contract.mjs';

function annotation(saved) {
  const convert = (x) => {
    if (x.kind === 'simple') {
      return { string: 'str', int: 'int', number: 'float', bool: 'bool', timestamp: 'str', json: 'Any' }[x.name];
    }
    if (x.kind === 'enum' || x.kind === 'kind') return x.name;
    return `list[${convert(x.element)}]`;
  };
  return convert(parseType(saved));
}

function decode(t, expr) {
  if (t.kind === 'simple') {
    return { string: `_as_str(${expr})`, int: `_as_int(${expr})`, number: `_as_float(${expr})`, bool: `_as_bool(${expr})`, timestamp: `_as_str(${expr})`, json: expr }[t.name];
  }
  if (t.kind === 'enum') return `${t.name}(${expr})`;
  if (t.kind === 'kind') return `${t.name}.from_dict(${expr})`;
  return `[${decode(t.element, 'x')} for x in _as_list(${expr})]`;
}

function encode(t, expr) {
  if (t.kind === 'simple') return expr;
  if (t.kind === 'enum') return `${expr}.value`;
  if (t.kind === 'kind') return `${expr}.to_dict()`;
  return `[${encode(t.element, 'x')} for x in ${expr}]`;
}

const HELPERS = `
class ContractValidationError(ValueError):
    """Dane nie spełniają kontraktu (bez treści wiadomości w komunikacie)."""


def _require_fields(data: Any, fields: tuple[str, ...], name: str) -> None:
    if not isinstance(data, dict):
        raise ContractValidationError(f"{name}: oczekiwano obiektu JSON")
    missing = [p for p in fields if p not in data]
    if missing:
        raise ContractValidationError(f"{name}: brak wymaganych pól: {', '.join(missing)}")


def _as_str(v: Any) -> str:
    if not isinstance(v, str):
        raise ContractValidationError("oczekiwano tekstu")
    return v


def _as_int(v: Any) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise ContractValidationError("oczekiwano liczby całkowitej")
    return v


def _as_float(v: Any) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ContractValidationError("oczekiwano liczby")
    return float(v)


def _as_bool(v: Any) -> bool:
    if not isinstance(v, bool):
        raise ContractValidationError("oczekiwano wartości logicznej")
    return v


def _as_list(v: Any) -> list[Any]:
    if not isinstance(v, list):
        raise ContractValidationError("oczekiwano listy")
    return v
`;

export function emitPython(contract, hash) {
  const w = [];
  w.push('"""WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push('');
  w.push(`Źródło: contracts/schemas/contract.json, contractVersion ${contract.contractVersion}, hash ${hash}.`);
  w.push('Atrybuty mają nazwy pól JSON (camelCase), dzięki czemu to_dict/from_dict nie tłumaczą nazw.');
  w.push('"""');
  w.push('');
  w.push('# ruff: noqa');
  w.push('');
  w.push('from __future__ import annotations');
  w.push('');
  w.push('from dataclasses import dataclass');
  w.push('from enum import Enum, IntEnum');
  w.push('from typing import Any');
  w.push('');
  w.push(`CONTRACT_VERSION = "${contract.contractVersion}"`);
  w.push(`CONTRACT_HASH = "${hash}"`);
  w.push(HELPERS);

  for (const e of contract.enums) {
    const base = e.base === 'int' ? 'IntEnum' : 'str, Enum';
    w.push('');
    w.push(`class ${e.name}(${base}):`);
    w.push(`    """${e.description}"""`);
    w.push('');
    for (const v of e.values) {
      const value = e.base === 'int' ? String(v.value) : JSON.stringify(v.value);
      w.push(`    ${v.name} = ${value}  # ${v.description}`);
    }
    if (e.base !== 'int') {
      w.push('');
      w.push('    def __str__(self) -> str:');
      w.push('        return self.value');
    }
    w.push('');
  }

  const className = (name, description, fields) => {
    const sortedItems = [...fields.filter((p) => p.required), ...fields.filter((p) => !p.required)];
    w.push('');
    w.push('@dataclass');
    w.push(`class ${name}:`);
    w.push(`    """${description}"""`);
    w.push('');
    for (const p of sortedItems) {
      const a = annotation(p.type);
      w.push(p.required ? `    ${p.name}: ${a}  # ${p.description}` : `    ${p.name}: ${a} | None = None  # ${p.description}`);
    }
    w.push('');
    w.push('    @classmethod');
    w.push(`    def from_dict(cls, data: Any) -> ${name}:`);
    const required = fields.filter((p) => p.required).map((p) => JSON.stringify(p.name));
    w.push(`        _require_fields(data, (${required.join(', ')}${required.length === 1 ? ',' : ''}), "${name}")`);
    w.push('        return cls(');
    for (const p of sortedItems) {
      const t = parseType(p.type);
      if (p.required) {
        w.push(`            ${p.name}=${decode(t, `data["${p.name}"]`)},`);
      } else {
        w.push(`            ${p.name}=(${decode(t, `data["${p.name}"]`)} if data.get("${p.name}") is not None else None),`);
      }
    }
    w.push('        )');
    w.push('');
    w.push('    def to_dict(self) -> dict[str, Any]:');
    w.push('        result: dict[str, Any] = {}');
    for (const p of sortedItems) {
      const t = parseType(p.type);
      const expression = encode(t, `self.${p.name}`);
      if (p.required) {
        w.push(`        result["${p.name}"] = ${expression}`);
      } else {
        w.push(`        if self.${p.name} is not None:`);
        w.push(`            result["${p.name}"] = ${expression}`);
      }
    }
    w.push('        return result');
    w.push('');
  };
  className(contract.envelope.name, contract.envelope.description, contract.envelope.fields);
  for (const t of contract.types) className(t.name, t.description, t.fields);

  w.push('');
  w.push('EVENT_PAYLOADS: dict[str, type] = {');
  for (const z of contract.events) w.push(`    "${z.type}": ${z.payload},`);
  w.push('}');
  w.push('');
  w.push('EVENT_DIRECTIONS: dict[str, str] = {');
  for (const z of contract.events) w.push(`    "${z.type}": "${z.direction}",`);
  w.push('}');
  w.push('');
  w.push('ERRORS: dict[str, dict[str, Any]] = {');
  for (const b of contract.errors) {
    w.push(`    "${b.code}": {"httpStatus": ${b.httpStatus}, "message": ${JSON.stringify(b.message)}},`);
  }
  w.push('}');
  w.push('');
  // Rejestr narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): dane kontraktu dostępne dla rdzenia (nazwa, cel, działanie zasad, schemat, wynik).
  w.push('TOOLS: list[dict[str, Any]] = [');
  for (const n of contract.tools ?? []) w.push(`    ${JSON.stringify(n)},`);
  w.push(']');
  w.push('');
  w.push('TOOLS_BY_NAME: dict[str, dict[str, Any]] = {t["name"]: t for t in TOOLS}');
  w.push('');

  const init = [
    '"""WYTWÓR GENERATORA — nie edytuj ręcznie. Typy kontraktu Danaco Too."""',
    '',
    'from .contract import *  # noqa: F401,F403',
    'from .contract import CONTRACT_HASH, CONTRACT_VERSION  # noqa: F401',
    '',
  ].join('\n');
  return { 'contract.py': `${w.join('\n')}\n`, '__init__.py': init, 'py.typed': '' };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
