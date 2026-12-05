// Emiter Kotlin (kotlinx.serialization) → packages/kotlin/contract/
import { rozbierzTyp } from './load-contract.mjs';

function typKotlin(zapis) {
  const t = rozbierzTyp(zapis);
  const mapuj = (x) => {
    if (x.rodzaj === 'prosty') {
      return { string: 'String', int: 'Long', number: 'Double', bool: 'Boolean', timestamp: 'String', json: 'JsonElement' }[x.nazwa];
    }
    if (x.rodzaj === 'enum' || x.rodzaj === 'typ') return x.nazwa;
    return `List<${mapuj(x.element)}>`;
  };
  return mapuj(t);
}

const kdoc = (tekst, wciecie = '') => `${wciecie}/** ${tekst} */`;

export function emitujKotlin(kontrakt, hash) {
  const w = [];
  w.push('// WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).');
  w.push(`// Źródło: contracts/schemas/contract.json, contractVersion ${kontrakt.contractVersion}, hash ${hash}.`);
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
  w.push(`const val CONTRACT_VERSION: String = "${kontrakt.contractVersion}"`);
  w.push(`const val CONTRACT_HASH: String = "${hash}"\n`);

  for (const e of kontrakt.enums) {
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

  const klasa = (nazwa, opis, pola) => {
    w.push(kdoc(opis));
    w.push('@Serializable');
    if (pola.length === 0) {
      // data class wymaga co najmniej jednego parametru — typ pusty jest zwykłą klasą
      w.push(`class ${nazwa}\n`);
      return;
    }
    w.push(`data class ${nazwa}(`);
    w.push(
      pola
        .map((p) => {
          const typ = typKotlin(p.type);
          const reszta = p.required ? `val ${p.name}: ${typ}` : `val ${p.name}: ${typ}? = null`;
          return `${kdoc(p.description, '    ')}\n    ${reszta}`;
        })
        .join(',\n'),
    );
    w.push(')\n');
  };
  klasa(kontrakt.envelope.name, kontrakt.envelope.description, kontrakt.envelope.fields);
  for (const t of kontrakt.types) klasa(t.name, t.description, t.fields);

  w.push('/** Zdarzenia kontraktu: typ → (kierunek, nazwa typu ładunku). */');
  w.push('object ContractEvents {');
  for (const z of kontrakt.events) {
    const stala = z.type.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    w.push(`    const val ${stala}: String = "${z.type}"`);
  }
  w.push('}\n');

  w.push('/** Opis błędu kontraktu. */');
  w.push('data class ContractError(val code: String, val httpStatus: Int, val message: String)\n');
  w.push('object ContractErrors {');
  w.push('    val all: List<ContractError> = listOf(');
  w.push(
    kontrakt.errors
      .map((b) => `        ContractError("${b.code}", ${b.httpStatus}, ${JSON.stringify(b.message).replace(/\$/g, '\\$')})`)
      .join(',\n'),
  );
  w.push('    )\n');
  w.push('    fun byCode(code: String): ContractError? = all.firstOrNull { it.code == code }');
  w.push('}');
  return { 'Contract.kt': `${w.join('\n')}\n` };
}
