// Emiter TypeScript → packages/typescript/contract/
import { rozbierzTyp } from './load-contract.mjs';

function typTs(zapis) {
  const t = rozbierzTyp(zapis);
  const mapuj = (x) => {
    if (x.rodzaj === 'prosty') {
      return { string: 'string', int: 'number', number: 'number', bool: 'boolean', timestamp: 'string', json: 'JsonValue' }[x.nazwa];
    }
    if (x.rodzaj === 'enum' || x.rodzaj === 'typ') return x.nazwa;
    return `${mapuj(x.element)}[]`;
  };
  return mapuj(t);
}

const NAGLOWEK = (kontrakt, hash) =>
  `// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).\n// Źródło: contracts/schemas/contract.json, contractVersion ${kontrakt.contractVersion}, hash ${hash}.\n`;

export function emitujTypescript(kontrakt, hash) {
  const w = [NAGLOWEK(kontrakt, hash)];
  w.push(`export const CONTRACT_VERSION = '${kontrakt.contractVersion}';`);
  w.push(`export const CONTRACT_HASH = '${hash}';\n`);
  w.push('export type JsonValue = string | number | boolean | null | JsonValue[] | { [klucz: string]: JsonValue };\n');

  for (const e of kontrakt.enums) {
    w.push(`/** ${e.description} */`);
    w.push(`export const ${e.name} = {`);
    for (const v of e.values) {
      const wartosc = e.base === 'int' ? String(v.value) : `'${v.value}'`;
      w.push(`  /** ${v.description} */`);
      w.push(`  ${v.name}: ${wartosc},`);
    }
    w.push('} as const;');
    w.push(`export type ${e.name} = (typeof ${e.name})[keyof typeof ${e.name}];\n`);
  }

  const interfejs = (nazwa, opis, pola) => {
    w.push(`/** ${opis} */`);
    w.push(`export interface ${nazwa} {`);
    for (const p of pola) {
      w.push(`  /** ${p.description} */`);
      w.push(`  ${p.name}${p.required ? '' : '?'}: ${typTs(p.type)};`);
    }
    w.push('}\n');
  };
  interfejs(kontrakt.envelope.name, kontrakt.envelope.description, kontrakt.envelope.fields);
  for (const t of kontrakt.types) interfejs(t.name, t.description, t.fields);

  w.push('/** Zdarzenia: typ → ładunek. */');
  w.push('export interface EventPayloads {');
  for (const z of kontrakt.events) w.push(`  '${z.type}': ${z.payload};`);
  w.push('}');
  w.push('export type EventType = keyof EventPayloads;\n');
  w.push('export const EVENT_DIRECTIONS: Record<EventType, \'client_to_core\' | \'core_to_client\'> = {');
  for (const z of kontrakt.events) w.push(`  '${z.type}': '${z.direction}',`);
  w.push('};\n');

  w.push('export const ERRORS = {');
  for (const b of kontrakt.errors) {
    w.push(`  ${b.code}: { httpStatus: ${b.httpStatus}, message: ${JSON.stringify(b.message)} },`);
  }
  w.push('} as const;');
  w.push('export type ErrorCode = keyof typeof ERRORS;\n');

  const indeks = `${NAGLOWEK(kontrakt, hash)}export * from './contract';\n`;
  const pakiet = {
    name: '@danaco-too/contract',
    version: kontrakt.contractVersion,
    private: true,
    description: 'Typy kontraktu Danaco Too (wytwór generatora).',
    type: 'module',
    main: 'index.ts',
    types: 'index.ts',
  };
  return {
    'contract.ts': `${w.join('\n')}\n`,
    'index.ts': indeks,
    'package.json': `${JSON.stringify(pakiet, null, 2)}\n`,
  };
}
