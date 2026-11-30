// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ustawienia: adres rdzenia, kod parowania, poziomy autonomii.
import { AutonomyLevel } from '@danaco-too/contract';

export function normalizujAdres(wejscie: string): { adres?: string; blad?: string } {
  const t = wejscie.trim().replace(/\/+$/, '');
  const m = /^(https?):\/\/([^/\s@]+)$/.exec(t);
  if (!m) return { blad: 'Podaj adres w postaci http(s)://host[:port], bez ścieżki.' };
  return { adres: t };
}

/** Kod jednorazowy ma 10 znaków; wejście może mieć spacje i myślniki. */
export function normalizujKod(wejscie: string): { kod?: string; blad?: string } {
  const k = wejscie.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(k)) return { blad: 'Kod parowania ma 10 znaków (litery i cyfry).' };
  return { kod: k };
}

export const POZIOMY_AUTONOMII: { poziom: AutonomyLevel; nazwa: string; opis: string }[] = [
  { poziom: AutonomyLevel.OFF, nazwa: 'Wyłączona', opis: 'Tylko podsumowanie.' },
  { poziom: AutonomyLevel.APPROVE, nazwa: 'Do zatwierdzenia', opis: 'Projekt zatwierdzasz jednym dotknięciem (domyślny).' },
  { poziom: AutonomyLevel.RULES, nazwa: 'Według reguł', opis: 'Automatycznie wg kategorii, okna godzin i limitów.' },
  { poziom: AutonomyLevel.FULL, nazwa: 'Pełna', opis: 'Wymaga potwierdzenia biometrycznego; zmiana jest działaniem krytycznym.' },
];

export const nazwaPoziomu = (p: number): string => POZIOMY_AUTONOMII.find((x) => x.poziom === p)?.nazwa ?? String(p);
