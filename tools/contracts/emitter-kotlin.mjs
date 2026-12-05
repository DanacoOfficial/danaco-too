// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/emitter-kotlin.mjs
// Responsibility:   Implements emitter-kotlin.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// Emiter Kotlin (kotlinx.serialization) → packages/kotlin/contract/
import { parseType } from './load-contract.mjs';

function kotlinType(saved) {
  const t = parseType(saved);
  const convert = (x) => {
    if (x.kind === 'simple') {
      return { string: 'String', int: 'Long', number: 'Double', bool: 'Boolean', timestamp: 'String', json: 'JsonElement' }[x.name];
    }
    if (x.kind === 'enum' || x.kind === 'kind') return x.name;
    return `List<${convert(x.element)}>`;
  };
  return convert(t);
}

const kdoc = (text, indent = '') => `${indent}/** ${text} */`;

export function emitKotlin(contract, hash) {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push(`// Źródło: contracts/schemas/contract.json, contractVersion ${contract.contractVersion}, hash ${hash}.`);
  w.push('package pl.danaco.too.contract\n');
  w.push('import kotlinx.serialization.KSerializer');
  w.push('import kotlinx.serialization.SerialName');
  w.push('import kotlinx.serialization.Serializable');
  w.push('import kotlinx.serialization.descriptors.PrimitiveKind');
  w.push('import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor');
  w.push('import kotlinx.serialization.descriptors.SerialDescriptor');
  w.push('import kotlinx.serialization.encoding.Decoder');
  w.push('import kotlinx.serialization.encoding.Encoder');
  w.push('import kotlinx.serialization.json.JsonElement\n');
  w.push(`const val CONTRACT_VERSION: String = "${contract.contractVersion}"`);
  w.push(`const val CONTRACT_HASH: String = "${hash}"\n`);

  for (const e of contract.enums) {
    w.push(kdoc(e.description));
    if (e.base === 'int') {
      w.push(`@Serializable(with = ${e.name}Serializer::class)`);
      w.push(`enum class ${e.name}(val value: Int) {`);
      w.push(e.values.map((v) => `${kdoc(v.description, '    ')}\n    ${v.name}(${v.value})`).join(',\n') + ';');
      w.push('');
      w.push('    companion object {');
      w.push(`        fun fromValue(value: Int): ${e.name} = entries.first { it.value == value }`);
      w.push('    }');
      w.push('}\n');
      w.push(`object ${e.name}Serializer : KSerializer<${e.name}> {`);
      w.push(`    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("${e.name}", PrimitiveKind.INT)`);
      w.push(`    override fun serialize(encoder: Encoder, value: ${e.name}) = encoder.encodeInt(value.value)`);
      w.push(`    override fun deserialize(decoder: Decoder): ${e.name} = ${e.name}.fromValue(decoder.decodeInt())`);
      w.push('}\n');
    } else {
      w.push('@Serializable');
      w.push(`enum class ${e.name}(val value: String) {`);
      w.push(
        e.values
          .map((v) => `${kdoc(v.description, '    ')}\n    @SerialName("${v.value}") ${v.name}("${v.value}")`)
          .join(',\n') + ';',
      );
      w.push('}\n');
    }
  }

  const className = (name, description, fields) => {
    w.push(kdoc(description));
    w.push('@Serializable');
    if (fields.length === 0) {
      // data class wymaga co najmniej jednego parametru — typ pusty jest zwykłą klasą
      w.push(`class ${name}\n`);
      return;
    }
    w.push(`data class ${name}(`);
    w.push(
      fields
        .map((p) => {
          const kind = kotlinType(p.type);
          const rest = p.required ? `val ${p.name}: ${kind}` : `val ${p.name}: ${kind}? = null`;
          return `${kdoc(p.description, '    ')}\n    ${rest}`;
        })
        .join(',\n'),
    );
    w.push(')\n');
  };
  className(contract.envelope.name, contract.envelope.description, contract.envelope.fields);
  for (const t of contract.types) className(t.name, t.description, t.fields);

  w.push('/** Zdarzenia kontraktu: typ → (kierunek, nazwa typu ładunku). */');
  w.push('object ContractEvents {');
  for (const z of contract.events) {
    const constant = z.type.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    w.push(`    const val ${constant}: String = "${z.type}"`);
  }
  w.push('}\n');

  w.push('/** Opis błędu kontraktu. */');
  w.push('data class ContractError(val code: String, val httpStatus: Int, val message: String)\n');
  w.push('object ContractErrors {');
  w.push('    val all: List<ContractError> = listOf(');
  w.push(
    contract.errors
      .map((b) => `        ContractError("${b.code}", ${b.httpStatus}, ${JSON.stringify(b.message).replace(/\$/g, '\\$')})`)
      .join(',\n'),
  );
  w.push('    )\n');
  w.push('    fun byCode(code: String): ContractError? = all.firstOrNull { it.code == code }');
  w.push('}');
  return { 'Contract.kt': `${w.join('\n')}\n` };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
