#!/usr/bin/env node
// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tools/contracts/generate.mjs
// Responsibility:   Implements generate.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Generator typów kontraktu Danaco Too (Node ESM, bez zależności).
//   node tools/contracts/generate.mjs [--root KATALOG]
// Czyta contracts/schemas/contract.json i emituje typy do:
//   packages/typescript/contract/, packages/kotlin/contract/, packages/python/danaco_too_contract/,
//   apps/windows/src-tauri/src/contract.rs
// --root zmienia katalog wyjściowy (używane przez test świeżości); domyślnie korzeń repozytorium.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitKotlin } from './emitter-kotlin.mjs';
import { emitPython } from './emitter-python.mjs';
import { emitRust } from './emitter-rust.mjs';
import { emitTypescript } from './emitter-typescript.mjs';
import { loadContract, verifyContract } from './load-contract.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const rootIndex = args.indexOf('--root');
const output = rootIndex >= 0 ? resolve(args[rootIndex + 1]) : root;

const { contract, hash } = loadContract(join(root, 'contracts', 'schemas', 'contract.json'));
verifyContract(contract);

const directories = [
  ['packages/typescript/contract', emitTypescript(contract, hash)],
  ['packages/kotlin/contract', emitKotlin(contract, hash)],
  ['packages/python/danaco_too_contract', emitPython(contract, hash)],
];

// Plik build.gradle.kts modułu kontraktu jest utrzymywany ręcznie i nie jest wytworem generatora.
const MANUAL_PLIKI = new Set(['__pycache__', 'build.gradle.kts']);

let saved = 0;
let redundant = 0;
for (const [relative, files] of directories) {
  const directory = join(output, relative);
  mkdirSync(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(directory, name), content, 'utf8');
    saved += 1;
  }
  for (const existing of readdirSync(directory)) {
    if (!(existing in files) && !MANUAL_PLIKI.has(existing)) {
      console.error(`Nadmiarowy plik w katalogu wytworów (usuń przez rm): ${relative}/${existing}`);
      redundant += 1;
    }
  }
}

const rustFile = join(output, 'apps', 'windows', 'src-tauri', 'src', 'contract.rs');
mkdirSync(dirname(rustFile), { recursive: true });
writeFileSync(rustFile, emitRust(contract, hash), 'utf8');
saved += 1;

console.log(`generate.mjs: kontrakt ${contract.contractVersion} (hash ${hash}), zapisano ${saved} plików w ${output}`);
if (redundant > 0) process.exitCode = 1;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
