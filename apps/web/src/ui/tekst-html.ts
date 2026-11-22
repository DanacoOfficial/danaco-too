// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wstawianie tekstów z zestawu do HTML: fragmenty `kodu` jako <code>, rozwijany blok „Szczegóły”.
import { TEKST } from '../tekst/pl.ts';
import { opisBledu, type Komunikat } from '../tekst/bledy.ts';
import { esc, komunikatBledu } from './html.ts';

/** Ucieczka znaków i zamiana fragmentów w odwrotnych apostrofach na <code>. */
export function zKodem(tekst: string): string {
  return esc(tekst).replace(/`([^`]+)`/g, '<code class="too-mono">$1</code>');
}

/** Rozwijany blok „Szczegóły” dla informacji technicznych; pusty tekst — brak bloku. */
export function blokSzczegolow(tekst: string | undefined): string {
  if (!tekst) return '';
  return `<details class="app-szczegoly"><summary>${esc(TEKST.ogolne.szczegoly)}</summary><p>${zKodem(tekst)}</p></details>`;
}

/** Komunikat błędu z dowolnego wyjątku: tytuł i opis dla użytkownika, szczegóły techniczne w bloku „Szczegóły”. */
export function komunikatZBledu(blad: unknown, domyslny: Komunikat, akcja?: string): string {
  const o = opisBledu(blad, domyslny);
  return komunikatBledu(o.tytul, o.opis, akcja, blokSzczegolow(o.szczegoly));
}

/** Tytuł błędu do dymka powiadomienia. */
export function tytulZBledu(blad: unknown, domyslny: string): string {
  return opisBledu(blad, domyslny).tytul;
}
