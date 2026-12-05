#!/usr/bin/env node
// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Generator typów kontraktu Danaco Too (Node ESM, bez zależności).
//   node tools/contracts/generate.mjs [--root KATALOG]
// Czyta contracts/schemas/contract.json i emituje typy do:
//   packages/typescript/contract/, packages/kotlin/contract/, packages/python/danaco_too_contract/,
//   apps/windows/src-tauri/src/contract.rs
// --root zmienia katalog wyjściowy (używane przez test świeżości); domyślnie korzeń repozytorium.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitujKotlin } from './emitter-kotlin.mjs';
import { emitujPython } from './emitter-python.mjs';
import { emitujRust } from './emitter-rust.mjs';
import { emitujTypescript } from './emitter-typescript.mjs';
import { wczytajKontrakt, zweryfikujKontrakt } from './load-contract.mjs';

const korzen = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argumenty = process.argv.slice(2);
const indeksRoot = argumenty.indexOf('--root');
const wyjscie = indeksRoot >= 0 ? resolve(argumenty[indeksRoot + 1]) : korzen;

const { kontrakt, hash } = wczytajKontrakt(join(korzen, 'contracts', 'schemas', 'contract.json'));
zweryfikujKontrakt(kontrakt);

const katalogi = [
  ['packages/typescript/contract', emitujTypescript(kontrakt, hash)],
  ['packages/kotlin/contract', emitujKotlin(kontrakt, hash)],
  ['packages/python/danaco_too_contract', emitujPython(kontrakt, hash)],
];

// Plik build.gradle.kts modułu kontraktu jest utrzymywany ręcznie i nie jest wytworem generatora.
const RECZNE_PLIKI = new Set(['__pycache__', 'build.gradle.kts']);

let zapisane = 0;
let nadmiarowe = 0;
for (const [wzgledna, pliki] of katalogi) {
  const katalog = join(wyjscie, wzgledna);
  mkdirSync(katalog, { recursive: true });
  for (const [nazwa, tresc] of Object.entries(pliki)) {
    writeFileSync(join(katalog, nazwa), tresc, 'utf8');
    zapisane += 1;
  }
  for (const istniejacy of readdirSync(katalog)) {
    if (!(istniejacy in pliki) && !RECZNE_PLIKI.has(istniejacy)) {
      console.error(`Nadmiarowy plik w katalogu wytworów (usuń przez rm): ${wzgledna}/${istniejacy}`);
      nadmiarowe += 1;
    }
  }
}

const plikRust = join(wyjscie, 'apps', 'windows', 'src-tauri', 'src', 'contract.rs');
mkdirSync(dirname(plikRust), { recursive: true });
writeFileSync(plikRust, emitujRust(kontrakt, hash), 'utf8');
zapisane += 1;

console.log(`generate.mjs: kontrakt ${kontrakt.contractVersion} (hash ${hash}), zapisano ${zapisane} plików w ${wyjscie}`);
if (nadmiarowe > 0) process.exitCode = 1;
