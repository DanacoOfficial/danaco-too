// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/load-contract.mjs
// Responsibility:   Implements load-contract.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// Wczytanie i walidacja contracts/schemas/contract.json oraz zbudowanie modelu pomocniczego dla emiterów.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SIMPLE = new Set(['string', 'int', 'number', 'bool', 'timestamp', 'json']);

export function loadContract(path) {
  const text = readFileSync(path, 'utf8');
  const contract = JSON.parse(text);
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 16);
  return { contract, hash };
}

/** Rozbiera zapis typu pola: string | int | number | bool | timestamp | json | enum:X | type:X | array:<typ>. */
export function parseType(saved) {
  if (SIMPLE.has(saved)) return { kind: 'simple', name: saved };
  const [prefix, ...rest] = saved.split(':');
  const value = rest.join(':');
  if (prefix === 'enum' && value) return { kind: 'enum', name: value };
  if (prefix === 'type' && value) return { kind: 'kind', name: value };
  if (prefix === 'array' && value) return { kind: 'board', element: parseType(value) };
  throw new Error(`Nieznany zapis typu pola: ${saved}`);
}

/** Sprawdza spójność kontraktu; zgłasza wyjątek z listą problemów. */
export function verifyContract(contract) {
  const problems = [];
  const enumNames = new Set(contract.enums.map((e) => e.name));
  const typeNames = new Set(contract.types.map((t) => t.name));
  const checkKind = (saved, slot) => {
    try {
      const t = parseType(saved);
      const check = (x) => {
        if (x.kind === 'enum' && !enumNames.has(x.name)) problems.push(`${slot}: brak enum ${x.name}`);
        if (x.kind === 'kind' && !typeNames.has(x.name)) problems.push(`${slot}: brak typu ${x.name}`);
        if (x.kind === 'board') check(x.element);
      };
      check(t);
    } catch (e) {
      problems.push(`${slot}: ${e.message}`);
    }
  };
  for (const field of contract.envelope.fields) checkKind(field.type, `Envelope.${field.name}`);
  for (const kind of contract.types) {
    for (const field of kind.fields) checkKind(field.type, `${kind.name}.${field.name}`);
  }
  for (const eventValue of contract.events) {
    if (!typeNames.has(eventValue.payload)) problems.push(`zdarzenie ${eventValue.type}: brak typu ${eventValue.payload}`);
    // Pola opcjonalne opisujące trasę HTTP: response (typ odpowiedzi) i route ("METODA /ścieżka").
    if (eventValue.response !== undefined && !typeNames.has(eventValue.response)) {
      problems.push(`zdarzenie ${eventValue.type}: brak typu odpowiedzi ${eventValue.response}`);
    }
    if (eventValue.route !== undefined && !/^(GET|POST|PUT|PATCH|DELETE) \/api\/\S*$/.test(eventValue.route)) {
      problems.push(`zdarzenie ${eventValue.type}: zła trasa ${eventValue.route}`);
    }
  }
  const eventTypes = new Set();
  for (const eventValue of contract.events) {
    if (eventTypes.has(eventValue.type)) problems.push(`powtórzony typ zdarzenia ${eventValue.type}`);
    eventTypes.add(eventValue.type);
  }
  const codes = new Set();
  for (const error of contract.errors) {
    if (codes.has(error.code)) problems.push(`powtórzony kod błędu ${error.code}`);
    codes.add(error.code);
  }
  // Rejestr narzędzi (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): cel musi być wartością enumu ToolTarget, nazwy są unikalne, schemat argumentów to obiekt.
  const toolTargets = new Set((contract.enums.find((e) => e.name === 'ToolTarget')?.values ?? []).map((v) => v.value));
  const toolNames = new Set();
  for (const tool of contract.tools ?? []) {
    if (!tool.name) problems.push('narzędzie bez nazwy');
    else if (toolNames.has(tool.name)) problems.push(`powtórzona nazwa narzędzia ${tool.name}`);
    toolNames.add(tool.name);
    if (!toolTargets.has(tool.target)) problems.push(`narzędzie ${tool.name}: nieznany cel ${tool.target}`);
    if (typeof tool.argsSchema !== 'object' || tool.argsSchema === null) {
      problems.push(`narzędzie ${tool.name}: argsSchema musi być obiektem JSON Schema`);
    }
  }
  if (problems.length > 0) throw new Error(`Kontrakt niespójny:\n - ${problems.join('\n - ')}`);
}

export function toSnake(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

export function toCamel(name) {
  return name.charAt(0).toLowerCase() + name.slice(1);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
