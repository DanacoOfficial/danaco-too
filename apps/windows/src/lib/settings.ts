// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/settings.ts
// Responsibility:   Implements settings.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ustawienia: adres rdzenia, kod parowania, poziomy autonomii.
import { AutonomyLevel } from '@danaco-too/contract';

export function normalizeAddress(input: string): { address?: string; error?: string } {
  const t = input.trim().replace(/\/+$/, '');
  const m = /^(https?):\/\/([^/\s@]+)$/.exec(t);
  if (!m) return { error: 'Podaj adres w postaci http(s)://host[:port], bez ścieżki.' };
  return { address: t };
}

/** Kod jednorazowy ma 10 znaków; wejście może mieć spacje i myślniki. */
export function normalizeCode(input: string): { code?: string; error?: string } {
  const k = input.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(k)) return { error: 'Kod parowania ma 10 znaków (litery i cyfry).' };
  return { code: k };
}

export const AUTONOMY_LEVELS: { level: AutonomyLevel; name: string; description: string }[] = [
  { level: AutonomyLevel.OFF, name: 'Wyłączona', description: 'Tylko podsumowanie.' },
  { level: AutonomyLevel.APPROVE, name: 'Do zatwierdzenia', description: 'Projekt zatwierdzasz jednym dotknięciem (domyślny).' },
  { level: AutonomyLevel.RULES, name: 'Według reguł', description: 'Automatycznie wg kategorii, okna godzin i limitów.' },
  { level: AutonomyLevel.FULL, name: 'Pełna', description: 'Wymaga potwierdzenia biometrycznego; zmiana jest działaniem krytycznym.' },
];

export const levelName = (p: number): string => AUTONOMY_LEVELS.find((x) => x.level === p)?.name ?? String(p);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
