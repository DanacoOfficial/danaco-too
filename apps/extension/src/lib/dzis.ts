// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Dzisiejszy dzień dla okienka: data po polsku, powitanie, zakres doby i terminy dnia (z /api/kontekst i /api/kalendarz).

export interface Termin {
  uid?: string;
  start: string;
  end?: string;
  summary: string;
  allDay?: boolean;
}

export function powitanie(teraz: Date = new Date()): string {
  const g = teraz.getHours();
  if (g < 5) return 'Dobrej nocy';
  if (g < 18) return 'Dzień dobry';
  return 'Dobry wieczór';
}

/** „wtorek, 14 października 2026” */
export function dataSlownie(teraz: Date = new Date()): string {
  return teraz.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function zakresDoby(teraz: Date = new Date()): { od: string; do: string } {
  // Północ lokalna dziś i następna północ lokalna — nie +24 h: w dobie zmiany czasu (DST) doba ma 23 albo 25 godzin,
  // a stałe 86 400 000 ms wypadłoby wtedy przed albo po północy, obcinając lub nachodząc na sąsiedni dzień.
  const od = new Date(teraz.getFullYear(), teraz.getMonth(), teraz.getDate());
  const koniec = new Date(teraz.getFullYear(), teraz.getMonth(), teraz.getDate() + 1);
  return { od: od.toISOString(), do: koniec.toISOString() };
}

function tenSamDzien(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Terminy, które dotyczą dzisiejszego dnia (trwające albo zaczynające się dziś), bez powtórzeń, posortowane. */
export function terminyDnia(listy: Termin[][], teraz: Date = new Date()): Termin[] {
  const widziane = new Set<string>();
  const wynik: Termin[] = [];
  for (const t of listy.flat()) {
    const start = new Date(t.start);
    if (Number.isNaN(start.getTime())) continue;
    const koniec = t.end ? new Date(t.end) : start;
    const dzis = tenSamDzien(start, teraz) || (start <= teraz && koniec >= teraz);
    if (!dzis) continue;
    const klucz = t.uid || `${t.start}|${t.summary}`;
    if (widziane.has(klucz)) continue;
    widziane.add(klucz);
    wynik.push(t);
  }
  return wynik.sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || new Date(a.start).getTime() - new Date(b.start).getTime());
}

export function godzina(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

/** „trwa”, „za 49 min”, „za 3 h”, „minęło” */
export function kiedy(t: Termin, teraz: Date = new Date()): string {
  const start = new Date(t.start).getTime();
  const koniec = t.end ? new Date(t.end).getTime() : start;
  const n = teraz.getTime();
  if (t.allDay) return 'cały dzień';
  if (start <= n && koniec >= n) return 'trwa';
  if (koniec < n) return 'minęło';
  const minuty = Math.round((start - n) / 60_000);
  return minuty < 60 ? `za ${minuty} min` : `za ${Math.round(minuty / 60)} h`;
}

/** Odmiana liczebnika: 1 decyzja, 2 decyzje, 5 decyzji. */
export function odmiana(n: number, jeden: string, kilka: string, wiele: string): string {
  if (n === 1) return jeden;
  const j = n % 10;
  const d = n % 100;
  return j >= 2 && j <= 4 && (d < 12 || d > 14) ? kilka : wiele;
}
