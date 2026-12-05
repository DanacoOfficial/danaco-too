// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tools/export-texts.ts
// Responsibility:   Implements export-texts.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Eksport zestawu tekstów (src/text/pl.ts) do contracts/schemas/text-pl.json — wspólne źródło dla Androida, Windows i rozszerzenia.
// Uruchomienie z katalogu apps/web: node tools/export-texts.ts   (sprawdzenie zgodności: node tools/export-texts.ts --check)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TEXT } from '../src/text/pl.ts';

export const PATH_JSON = fileURLToPath(new URL('../../../contracts/schemas/text-pl.json', import.meta.url));

export function textJson(): string {
  return `${JSON.stringify({ language: 'pl', source: 'apps/web/src/text/pl.ts', texts: TEXT }, null, 2)}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const consistent = readFileSync(PATH_JSON, 'utf8') === textJson();
    console.log(consistent ? 'contracts/schemas/text-pl.json zgodny z src/text/pl.ts' : 'contracts/schemas/text-pl.json nieaktualny: uruchom node tools/export-texts.ts');
    process.exit(consistent ? 0 : 1);
  }
  writeFileSync(PATH_JSON, textJson());
  console.log(`zapisano ${PATH_JSON}`);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
