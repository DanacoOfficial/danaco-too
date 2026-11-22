// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przybornik krawędzi — typy stanu z Rust (polecenie `przybornik_stan`, zdarzenie `przybornik:tryb`) i czyste funkcje.
import { TEKST } from '../../../web/src/tekst/pl.ts';

export type Krawedz = 'lewa' | 'prawa' | 'gorna' | 'dolna';
export type TrybPrzybornika = 'schowany' | 'wysuniety' | 'ustawienia';

export interface OpisMonitora {
  nazwa: string;
  etykieta: string;
}

export interface StanPrzybornika {
  wlaczony: boolean;
  krawedz: Krawedz;
  monitor: string | null;
  rezerwuj: boolean;
  tryb: TrybPrzybornika;
  monitory: OpisMonitora[];
  rezerwacjaDostepna: boolean;
}

export const KRAWEDZIE: readonly Krawedz[] = ['lewa', 'prawa', 'gorna', 'dolna'];

export function etykietaKrawedzi(k: Krawedz): string {
  return TEKST.funkcjeUrzadzen.przybornik.krawedzie[k];
}

/** Opóźnienie schowania po odejściu kursora; null — pasek zostaje (schowany, ustawienia albo rezerwacja miejsca). */
export function opoznienieChowania(s: Pick<StanPrzybornika, 'tryb' | 'rezerwuj'>): number | null {
  if (s.tryb !== 'wysuniety' || s.rezerwuj) return null;
  return 700;
}
