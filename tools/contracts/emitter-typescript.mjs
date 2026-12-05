// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/emitter-typescript.mjs
// Responsibility:   Implements emitter-typescript.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// Emiter TypeScript → packages/typescript/contract/
import { parseType } from './load-contract.mjs';

function kindTs(saved) {
  const t = parseType(saved);
  const convert = (x) => {
    if (x.kind === 'simple') {
      return { string: 'string', int: 'number', number: 'number', bool: 'boolean', timestamp: 'string', json: 'JsonValue' }[x.name];
    }
    if (x.kind === 'enum' || x.kind === 'kind') return x.name;
    return `${convert(x.element)}[]`;
  };
  return convert(t);
}

const HEADER = (contract, hash) =>
  `// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).\n// Źródło: contracts/schemas/contract.json, contractVersion ${contract.contractVersion}, hash ${hash}.\n`;

export function emitTypescript(contract, hash) {
  const w = [HEADER(contract, hash)];
  w.push(`export const CONTRACT_VERSION = '${contract.contractVersion}';`);
  w.push(`export const CONTRACT_HASH = '${hash}';\n`);
  w.push('export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };\n');

  for (const e of contract.enums) {
    w.push(`/** ${e.description} */`);
    w.push(`export const ${e.name} = {`);
    for (const v of e.values) {
      const value = e.base === 'int' ? String(v.value) : `'${v.value}'`;
      w.push(`  /** ${v.description} */`);
      w.push(`  ${v.name}: ${value},`);
    }
    w.push('} as const;');
    w.push(`export type ${e.name} = (typeof ${e.name})[keyof typeof ${e.name}];\n`);
  }

  const interfaceDefinition = (name, description, fields) => {
    w.push(`/** ${description} */`);
    w.push(`export interface ${name} {`);
    for (const p of fields) {
      w.push(`  /** ${p.description} */`);
      w.push(`  ${p.name}${p.required ? '' : '?'}: ${kindTs(p.type)};`);
    }
    w.push('}\n');
  };
  interfaceDefinition(contract.envelope.name, contract.envelope.description, contract.envelope.fields);
  for (const t of contract.types) interfaceDefinition(t.name, t.description, t.fields);

  w.push('/** Zdarzenia: typ → ładunek. */');
  w.push('export interface EventPayloads {');
  for (const z of contract.events) w.push(`  '${z.type}': ${z.payload};`);
  w.push('}');
  w.push('export type EventType = keyof EventPayloads;\n');
  w.push('export const EVENT_DIRECTIONS: Record<EventType, \'client_to_core\' | \'core_to_client\'> = {');
  for (const z of contract.events) w.push(`  '${z.type}': '${z.direction}',`);
  w.push('};\n');

  w.push('export const ERRORS = {');
  for (const b of contract.errors) {
    w.push(`  ${b.code}: { httpStatus: ${b.httpStatus}, message: ${JSON.stringify(b.message)} },`);
  }
  w.push('} as const;');
  w.push('export type ErrorCode = keyof typeof ERRORS;\n');

  const index = `${HEADER(contract, hash)}export * from './contract';\n`;
  const bundle = {
    name: '@danaco-too/contract',
    version: contract.contractVersion,
    private: true,
    description: 'Typy kontraktu Danaco Too (wytwór generatora).',
    type: 'module',
    main: 'index.ts',
    types: 'index.ts',
  };
  return {
    'contract.ts': `${w.join('\n')}\n`,
    'index.ts': index,
    'package.json': `${JSON.stringify(bundle, null, 2)}\n`,
  };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
