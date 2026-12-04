// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Czas do podpisów żądań: zegar urządzenia poprawiony o różnicę wobec rdzenia (nagłówek Date odpowiedzi).
// Rdzeń odrzuca żądania ze znacznikiem czasu spoza okna ±120 s (E_UNAUTHORIZED), a zegary urządzeń bywają przesunięte
// (zła strefa przy zegarze sprzętowym, maszyna bez NTP, telefon po uśpieniu) — bez korekty urządzenie nie mogłoby się zalogować.
// Moduł jest wspólny dla przeglądarki, rozszerzenia i aplikacji Windows (apps/windows/src/platforma/time.ts go re-eksportuje).

let przesuniecieS = 0;

/** Maksymalna korekta (s): większa różnica oznacza błędny nagłówek, a nie przesunięty zegar. */
export const MAKS_PRZESUNIECIE_S = 86_400;

/** Różnice do tylu sekund pomijamy — mieszczą się w oknie rdzenia, a korekta wprowadzałaby tylko szum. */
export const PROG_KOREKTY_S = 5;

/** Bieżący czas rdzenia (s od epoki Unix): zegar urządzenia plus ustalone przesunięcie. */
export function czasRdzenia(): number {
  return Math.floor(Date.now() / 1000) + przesuniecieS;
}

export function przesuniecieZegara(): number {
  return przesuniecieS;
}

/** Zeruje korektę (testy, zmiana rdzenia). */
export function zerujPrzesuniecie(): void {
  przesuniecieS = 0;
}

/**
 * Ustala przesunięcie z nagłówka Date (środek przedziału żądania); różnice do 5 s pomija. Zwraca przesunięcie w sekundach.
 * Nagłówek ma dokładność do sekundy, stąd +500 ms. Brak albo błędny nagłówek zostawia dotychczasową korektę.
 */
export function ustawZNaglowkaDate(naglowekDate: string | null, wyslanoMs: number, odebranoMs: number): number {
  const serwerMs = naglowekDate ? Date.parse(naglowekDate) : Number.NaN;
  if (Number.isNaN(serwerMs)) return przesuniecieS;
  const roznica = Math.round((serwerMs + 500 - (wyslanoMs + odebranoMs) / 2) / 1000);
  if (Math.abs(roznica) > MAKS_PRZESUNIECIE_S) return przesuniecieS;
  przesuniecieS = Math.abs(roznica) > PROG_KOREKTY_S ? roznica : 0;
  return przesuniecieS;
}
