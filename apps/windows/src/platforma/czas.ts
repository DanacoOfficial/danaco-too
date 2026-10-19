// Czas do podpisów żądań: zegar komputera poprawiony o różnicę wobec rdzenia (nagłówek Date odpowiedzi).
// Rdzeń odrzuca żądania ze znacznikiem czasu spoza wąskiego okna, a zegar Windows bywa przesunięty
// (zła strefa przy zegarze sprzętowym, maszyna bez NTP) — wtedy logowanie kończyłoby się E_UNAUTHORIZED.
// Logika jest wspólna z klientem webowym (apps/web/src/core/czas.ts): jedno przesunięcie dla podpisów, strumienia i żądań.
export { czasRdzenia, przesuniecieZegara, ustawZNaglowkaDate } from '../../../web/src/core/czas.ts';
