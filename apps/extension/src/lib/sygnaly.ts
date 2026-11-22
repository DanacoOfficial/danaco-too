// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Sygnały między tłem, kartą zgody i panelem (chrome.storage.session) — bez zależności, także dla skryptu tła.
/** Sygnał „zacznij słuchać” od skrótu klawiaturowego (tło → panel przez chrome.storage.session). */
export const KLUCZ_STARTU_GLOSU = 'too-glos-start';
/** Zgoda na mikrofon udzielona w karcie zgody (karta → panel). */
export const KLUCZ_ZGODY_GLOSU = 'too-glos-zgoda';
/** Sygnał ze skrótu jest ważny przez 15 s (panel mógł się dopiero otwierać). */
export function sygnalAktualny(znacznik: unknown, teraz: number = Date.now(), waznoscMs = 15_000): boolean {
  return typeof znacznik === 'number' && teraz - znacznik >= 0 && teraz - znacznik < waznoscMs;
}
