// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/time.ts
// Responsibility:   Implements time.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Czas do podpisów żądań: zegar urządzenia poprawiony o różnicę wobec rdzenia (nagłówek Date odpowiedzi).
// Rdzeń odrzuca żądania ze znacznikiem czasu spoza okna ±120 s (E_UNAUTHORIZED), a zegary urządzeń bywają przesunięte
// (zła strefa przy zegarze sprzętowym, maszyna bez NTP, telefon po uśpieniu) — bez korekty urządzenie nie mogłoby się zalogować.
// Moduł jest wspólny dla przeglądarki, rozszerzenia i aplikacji Windows (apps/windows/src/platform/time.ts go re-eksportuje).

let offsetS = 0;

/** Maksymalna korekta (s): większa różnica oznacza błędny nagłówek, a nie przesunięty zegar. */
export const MAX_OFFSET_S = 86_400;

/** Różnice do tylu sekund pomijamy — mieszczą się w oknie rdzenia, a korekta wprowadzałaby tylko szum. */
export const CORRECTION_THRESHOLD_S = 5;

/** Funkcja zwraca bieżący czas rdzenia (s od epoki Unix): zegar urządzenia plus ustalone przesunięcie. */
export function coreTime(): number {
  return Math.floor(Date.now() / 1000) + offsetS;
}

export function clockOffset(): number {
  return offsetS;
}

/** Zeruje korektę (testy, zmiana rdzenia). */
export function resetOffset(): void {
  offsetS = 0;
}

/**
 * Ustala przesunięcie z nagłówka Date (środek przedziału żądania); różnice do 5 s pomija. Zwraca przesunięcie w sekundach.
 * Nagłówek ma dokładność do sekundy, stąd +500 ms. Brak albo błędny nagłówek zostawia dotychczasową korektę.
 */
export function setFromHeaderDate(headerDate: string | null, sentMs: number, receivedMs: number): number {
  const serverMs = headerDate ? Date.parse(headerDate) : Number.NaN;
  if (Number.isNaN(serverMs)) return offsetS;
  const difference = Math.round((serverMs + 500 - (sentMs + receivedMs) / 2) / 1000);
  if (Math.abs(difference) > MAX_OFFSET_S) return offsetS;
  offsetS = Math.abs(difference) > CORRECTION_THRESHOLD_S ? difference : 0;
  return offsetS;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
