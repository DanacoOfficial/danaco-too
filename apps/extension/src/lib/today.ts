// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/today.ts
// Responsibility:   Implements today.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Dzisiejszy dzień dla okienka: data po polsku, powitanie, zakres doby i terminy dnia (z /api/context i /api/calendar).

export interface Deadline {
  uid?: string;
  start: string;
  end?: string;
  summary: string;
  allDay?: boolean;
}

export function greeting(now: Date = new Date()): string {
  const g = now.getHours();
  if (g < 5) return 'Dobrej nocy';
  if (g < 18) return 'Dzień dobry';
  return 'Dobry wieczór';
}

/** Funkcja zwraca na przykład „wtorek, 14 października 2026”. */
export function dataWords(now: Date = new Date()): string {
  return now.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function dayRange(now: Date = new Date()): { start: string; end: string } {
  // Północ lokalna dziś i następna północ lokalna — nie +24 h: w dobie zmiany czasu (DST) doba ma 23 albo 25 godzin,
  // a stałe 86 400 000 ms wypadłoby wtedy przed albo po północy, obcinając lub nachodząc na sąsiedni dzień.
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Terminy, które dotyczą dzisiejszego dnia (trwające albo zaczynające się dziś), bez powtórzeń, posortowane. */
export function deadlinesOfDay(lists: Deadline[][], now: Date = new Date()): Deadline[] {
  const seen = new Set<string>();
  const result: Deadline[] = [];
  for (const t of lists.flat()) {
    const start = new Date(t.start);
    if (Number.isNaN(start.getTime())) continue;
    const end = t.end ? new Date(t.end) : start;
    const today = sameDay(start, now) || (start <= now && end >= now);
    if (!today) continue;
    const key = t.uid || `${t.start}|${t.summary}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(t);
  }
  return result.sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || new Date(a.start).getTime() - new Date(b.start).getTime());
}

export function hour(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

/** „trwa”, „za 49 min”, „za 3 h”, „minęło”. */
export function when(t: Deadline, now: Date = new Date()): string {
  const start = new Date(t.start).getTime();
  const end = t.end ? new Date(t.end).getTime() : start;
  const n = now.getTime();
  if (t.allDay) return 'cały dzień';
  if (start <= n && end >= n) return 'trwa';
  if (end < n) return 'minęło';
  const minutes = Math.round((start - n) / 60_000);
  return minutes < 60 ? `za ${minutes} min` : `za ${Math.round(minutes / 60)} h`;
}

/** Funkcja odmienia liczebnik: 1 decyzja, 2 decyzje, 5 decyzji. */
export function inflection(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const j = n % 10;
  const d = n % 100;
  return j >= 2 && j <= 4 && (d < 12 || d > 14) ? few : many;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
