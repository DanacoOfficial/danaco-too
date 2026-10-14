#!/usr/bin/env node
// Generator typów kontraktu Danaco Too (Node ESM, bez zależności).
//   node contracts/generate/generate.mjs [--root KATALOG]
// Czyta contracts/contract.json i emituje typy do:
//   packages/typescript/contract/, packages/kotlin/contract/, packages/python/danaco_too_contract/,
//   apps/windows/src-tauri/src/contract.rs
// --root zmienia katalog wyjściowy (używane przez test świeżości); domyślnie korzeń repozytorium.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitujKotlin } from './emiter-kotlin.mjs';
import { emitujPython } from './emiter-python.mjs';
import { emitujRust } from './emiter-rust.mjs';
import { emitujTypescript } from './emiter-typescript.mjs';
import { wczytajKontrakt, zweryfikujKontrakt } from './wczytaj-kontrakt.mjs';

const korzen = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argumenty = process.argv.slice(2);
const indeksRoot = argumenty.indexOf('--root');
const wyjscie = indeksRoot >= 0 ? resolve(argumenty[indeksRoot + 1]) : korzen;

const { kontrakt, hash } = wczytajKontrakt(join(korzen, 'contracts', 'contract.json'));
zweryfikujKontrakt(kontrakt);

const katalogi = [
  ['packages/typescript/contract', emitujTypescript(kontrakt, hash)],
  ['packages/kotlin/contract', emitujKotlin(kontrakt, hash)],
  ['packages/python/danaco_too_contract', emitujPython(kontrakt, hash)],
];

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
    if (!(istniejacy in pliki) && istniejacy !== '__pycache__') {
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
