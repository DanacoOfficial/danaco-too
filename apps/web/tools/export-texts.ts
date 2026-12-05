// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Eksport zestawu tekstów (src/text/pl.ts) do contracts/schemas/text-pl.json — wspólne źródło dla Androida, Windows i rozszerzenia.
// Uruchomienie z katalogu apps/web: node tools/export-texts.ts   (sprawdzenie zgodności: node tools/export-texts.ts --sprawdz)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TEKST } from '../src/text/pl.ts';

export const SCIEZKA_JSON = fileURLToPath(new URL('../../../contracts/schemas/text-pl.json', import.meta.url));

export function tekstJson(): string {
  return `${JSON.stringify({ jezyk: 'pl', zrodlo: 'apps/web/src/text/pl.ts', teksty: TEKST }, null, 2)}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--sprawdz')) {
    const zgodny = readFileSync(SCIEZKA_JSON, 'utf8') === tekstJson();
    console.log(zgodny ? 'contracts/schemas/text-pl.json zgodny z src/text/pl.ts' : 'contracts/schemas/text-pl.json nieaktualny: uruchom node tools/export-texts.ts');
    process.exit(zgodny ? 0 : 1);
  }
  writeFileSync(SCIEZKA_JSON, tekstJson());
  console.log(`zapisano ${SCIEZKA_JSON}`);
}
