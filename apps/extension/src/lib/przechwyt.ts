// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
/**
 * Odczyt karty WYŁĄCZNIE na gest użytkownika przez activeTab (ikona okienka, menu kontekstowe, skrót klawiszowy,
 * otwarcie panelu skrótem). Rozszerzenie nie ma stałego dostępu do stron ani skryptów treści; wstrzykiwana funkcja
 * tylko czyta tekst, nic nie wysyła. Wysyłka do rdzenia następuje dopiero po zgodzie w panelu.
 */
import { LIMITY, oczyscKontekst, oczyscTekst, type KontekstStrony } from './kontekst.ts';

/** Wykonywana w karcie: tytuł, adres, zaznaczenie i widoczny tekst. */
function odczytajStrone(): Partial<KontekstStrony> {
  const zaznaczenie = String(getSelection() ?? '');
  const tresc = document.body ? document.body.innerText : '';
  return { tytul: document.title, adres: location.href, zaznaczenie, tresc };
}

export class BladOdczytu extends Error {
  constructor(komunikat: string) {
    super(komunikat);
    this.name = 'BladOdczytu';
  }
}

const WEWNETRZNE = /^(chrome|edge|about|moz-extension|chrome-extension|view-source|devtools|resource|file):/i;

export const PODPOWIEDZ_GESTU = 'Przejdź na stronę i naciśnij Alt+Shift+Y albo wybierz „Zapytaj Danaco Too o tę stronę” z menu kontekstowego — przeglądarka udostępni wtedy rozszerzeniu tylko tę jedną kartę.';

/** Odczytuje kartę; `zapas` — dane z menu kontekstowego (zaznaczenie, adres) na wypadek strony bez dostępu. */
export async function odczytajKarte(karta: chrome.tabs.Tab | undefined, zapas?: Partial<KontekstStrony>): Promise<KontekstStrony> {
  if (!karta || karta.id === undefined) throw new BladOdczytu('Brak aktywnej karty do odczytu.');
  if (karta.url && WEWNETRZNE.test(karta.url)) throw new BladOdczytu('Stron wewnętrznych przeglądarki nie można odczytać. Przejdź na zwykłą stronę.');
  try {
    const [wynik] = await chrome.scripting.executeScript({ target: { tabId: karta.id }, func: odczytajStrone });
    const kontekst = oczyscKontekst((wynik?.result ?? null) as Partial<KontekstStrony> | null);
    // Zaznaczenie w iframe albo w polu formularza (input/textarea) nie trafia do getSelection() dokumentu głównego, więc
    // odczyt wraca bez zaznaczenia. Menu kontekstowe zna jednak zaznaczony tekst (zapas.zaznaczenie) — użyj go wtedy.
    if (!kontekst.zaznaczenie && zapas?.zaznaczenie) kontekst.zaznaczenie = oczyscTekst(zapas.zaznaczenie, LIMITY.zaznaczenie);
    if (!kontekst.adres && !kontekst.tresc && !kontekst.zaznaczenie) throw new BladOdczytu('Strona nie zwróciła treści.');
    return kontekst;
  } catch (blad) {
    if (zapas && (zapas.zaznaczenie || zapas.adres)) return oczyscKontekst(zapas);
    if (blad instanceof BladOdczytu) throw blad;
    throw new BladOdczytu(`Rozszerzenie nie ma teraz dostępu do tej karty. ${PODPOWIEDZ_GESTU}`);
  }
}
