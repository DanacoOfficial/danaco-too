// Czas do podpisów żądań: zegar komputera poprawiony o różnicę wobec rdzenia (nagłówek Date odpowiedzi).
// Rdzeń odrzuca żądania ze znacznikiem czasu spoza wąskiego okna, a zegar Windows bywa przesunięty
// (zła strefa przy zegarze sprzętowym, maszyna bez NTP) — wtedy logowanie kończyłoby się E_UNAUTHORIZED.

let przesuniecieS = 0;

export function czasRdzenia(): number {
  return Math.floor(Date.now() / 1000) + przesuniecieS;
}

export function przesuniecieZegara(): number {
  return przesuniecieS;
}

/** Ustala przesunięcie z nagłówka Date (środek przedziału żądania); różnice do 5 s pomija. Zwraca przesunięcie w sekundach. */
export function ustawZNaglowkaDate(naglowekDate: string | null, wyslanoMs: number, odebranoMs: number): number {
  const serwerMs = naglowekDate ? Date.parse(naglowekDate) : Number.NaN;
  if (Number.isNaN(serwerMs)) return przesuniecieS;
  const roznica = Math.round((serwerMs + 500 - (wyslanoMs + odebranoMs) / 2) / 1000);
  przesuniecieS = Math.abs(roznica) > 5 ? roznica : 0;
  return przesuniecieS;
}
