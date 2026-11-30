// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Zlecenie „zapytaj o tę stronę”: odczyt karty (activeTab z gestu) i przekazanie do panelu przez chrome.storage.session.
// Do rdzenia nic nie wychodzi, dopóki użytkownik nie zgodzi się w panelu.
import { LIMITY, oczyscTekst } from './kontekst.ts';
import { zapiszOczekujace, type ZrodloZlecenia } from './oczekujace.ts';
import { BladOdczytu, odczytajKarte } from './przechwyt.ts';

export async function zlecZapytanie(karta: chrome.tabs.Tab | undefined, zrodlo: ZrodloZlecenia, zaznaczenieZMenu?: string): Promise<void> {
  const zapas = zaznaczenieZMenu ? { zaznaczenie: oczyscTekst(zaznaczenieZMenu, LIMITY.zaznaczenie), adres: karta?.url ?? '', tytul: karta?.title ?? '' } : undefined;
  const windowId = karta?.windowId;
  try {
    const kontekst = await odczytajKarte(karta, zapas);
    await zapiszOczekujace({ id: crypto.randomUUID(), zrodlo, kontekst, windowId, utworzono: Date.now() });
  } catch (e) {
    await zapiszOczekujace({ id: crypto.randomUUID(), zrodlo, kontekst: null, blad: e instanceof BladOdczytu ? e.message : 'Nie udało się odczytać strony.', windowId, utworzono: Date.now() });
  }
}
