// Emiter Python (stdlib: dataclass + enum, bez zależności) → packages/python/danaco_too_contract/
import { rozbierzTyp } from './load-contract.mjs';

function adnotacja(zapis) {
  const mapuj = (x) => {
    if (x.rodzaj === 'prosty') {
      return { string: 'str', int: 'int', number: 'float', bool: 'bool', timestamp: 'str', json: 'Any' }[x.nazwa];
    }
    if (x.rodzaj === 'enum' || x.rodzaj === 'typ') return x.nazwa;
    return `list[${mapuj(x.element)}]`;
  };
  return mapuj(rozbierzTyp(zapis));
}

function dekoduj(t, zm) {
  if (t.rodzaj === 'prosty') {
    return { string: `_jako_str(${zm})`, int: `_jako_int(${zm})`, number: `_jako_float(${zm})`, bool: `_jako_bool(${zm})`, timestamp: `_jako_str(${zm})`, json: zm }[t.nazwa];
  }
  if (t.rodzaj === 'enum') return `${t.nazwa}(${zm})`;
  if (t.rodzaj === 'typ') return `${t.nazwa}.from_dict(${zm})`;
  return `[${dekoduj(t.element, 'x')} for x in _jako_lista(${zm})]`;
}

function koduj(t, zm) {
  if (t.rodzaj === 'prosty') return zm;
  if (t.rodzaj === 'enum') return `${zm}.value`;
  if (t.rodzaj === 'typ') return `${zm}.to_dict()`;
  return `[${koduj(t.element, 'x')} for x in ${zm}]`;
}

const POMOCNICZE = `
class ContractValidationError(ValueError):
    """Dane nie spełniają kontraktu (bez treści wiadomości w komunikacie)."""


def _wymagane(dane: Any, pola: tuple[str, ...], nazwa: str) -> None:
    if not isinstance(dane, dict):
        raise ContractValidationError(f"{nazwa}: oczekiwano obiektu JSON")
    brak = [p for p in pola if p not in dane]
    if brak:
        raise ContractValidationError(f"{nazwa}: brak wymaganych pól: {', '.join(brak)}")


def _jako_str(v: Any) -> str:
    if not isinstance(v, str):
        raise ContractValidationError("oczekiwano tekstu")
    return v


def _jako_int(v: Any) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise ContractValidationError("oczekiwano liczby całkowitej")
    return v


def _jako_float(v: Any) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ContractValidationError("oczekiwano liczby")
    return float(v)


def _jako_bool(v: Any) -> bool:
    if not isinstance(v, bool):
        raise ContractValidationError("oczekiwano wartości logicznej")
    return v


def _jako_lista(v: Any) -> list[Any]:
    if not isinstance(v, list):
        raise ContractValidationError("oczekiwano listy")
    return v
`;

export function emitujPython(kontrakt, hash) {
  const w = [];
  w.push('"""WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push('');
  w.push(`Źródło: contracts/schemas/contract.json, contractVersion ${kontrakt.contractVersion}, hash ${hash}.`);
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
  w.push(`CONTRACT_VERSION = "${kontrakt.contractVersion}"`);
  w.push(`CONTRACT_HASH = "${hash}"`);
  w.push(POMOCNICZE);

  for (const e of kontrakt.enums) {
    const baza = e.base === 'int' ? 'IntEnum' : 'str, Enum';
    w.push('');
    w.push(`class ${e.name}(${baza}):`);
    w.push(`    """${e.description}"""`);
    w.push('');
    for (const v of e.values) {
      const wartosc = e.base === 'int' ? String(v.value) : JSON.stringify(v.value);
      w.push(`    ${v.name} = ${wartosc}  # ${v.description}`);
    }
    if (e.base !== 'int') {
      w.push('');
      w.push('    def __str__(self) -> str:');
      w.push('        return self.value');
    }
    w.push('');
  }

  const klasa = (nazwa, opis, pola) => {
    const posortowane = [...pola.filter((p) => p.required), ...pola.filter((p) => !p.required)];
    w.push('');
    w.push('@dataclass');
    w.push(`class ${nazwa}:`);
    w.push(`    """${opis}"""`);
    w.push('');
    for (const p of posortowane) {
      const a = adnotacja(p.type);
      w.push(p.required ? `    ${p.name}: ${a}  # ${p.description}` : `    ${p.name}: ${a} | None = None  # ${p.description}`);
    }
    w.push('');
    w.push('    @classmethod');
    w.push(`    def from_dict(cls, dane: Any) -> ${nazwa}:`);
    const wymagane = pola.filter((p) => p.required).map((p) => JSON.stringify(p.name));
    w.push(`        _wymagane(dane, (${wymagane.join(', ')}${wymagane.length === 1 ? ',' : ''}), "${nazwa}")`);
    w.push('        return cls(');
    for (const p of posortowane) {
      const t = rozbierzTyp(p.type);
      if (p.required) {
        w.push(`            ${p.name}=${dekoduj(t, `dane["${p.name}"]`)},`);
      } else {
        w.push(`            ${p.name}=(${dekoduj(t, `dane["${p.name}"]`)} if dane.get("${p.name}") is not None else None),`);
      }
    }
    w.push('        )');
    w.push('');
    w.push('    def to_dict(self) -> dict[str, Any]:');
    w.push('        wynik: dict[str, Any] = {}');
    for (const p of posortowane) {
      const t = rozbierzTyp(p.type);
      const wyrazenie = koduj(t, `self.${p.name}`);
      if (p.required) {
        w.push(`        wynik["${p.name}"] = ${wyrazenie}`);
      } else {
        w.push(`        if self.${p.name} is not None:`);
        w.push(`            wynik["${p.name}"] = ${wyrazenie}`);
      }
    }
    w.push('        return wynik');
    w.push('');
  };
  klasa(kontrakt.envelope.name, kontrakt.envelope.description, kontrakt.envelope.fields);
  for (const t of kontrakt.types) klasa(t.name, t.description, t.fields);

  w.push('');
  w.push('EVENT_PAYLOADS: dict[str, type] = {');
  for (const z of kontrakt.events) w.push(`    "${z.type}": ${z.payload},`);
  w.push('}');
  w.push('');
  w.push('EVENT_DIRECTIONS: dict[str, str] = {');
  for (const z of kontrakt.events) w.push(`    "${z.type}": "${z.direction}",`);
  w.push('}');
  w.push('');
  w.push('ERRORS: dict[str, dict[str, Any]] = {');
  for (const b of kontrakt.errors) {
    w.push(`    "${b.code}": {"httpStatus": ${b.httpStatus}, "message": ${JSON.stringify(b.message)}},`);
  }
  w.push('}');
  w.push('');
  // Rejestr narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): dane kontraktu dostępne dla rdzenia (nazwa, cel, działanie zasad, schemat, wynik).
  w.push('TOOLS: list[dict[str, Any]] = [');
  for (const n of kontrakt.tools ?? []) w.push(`    ${JSON.stringify(n)},`);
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
