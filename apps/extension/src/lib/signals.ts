// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/signals.ts
// Responsibility:   Implements signals.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Sygnały między tłem, kartą zgody i panelem (chrome.storage.session) — bez zależności, także dla skryptu tła.
/** Sygnał „zacznij słuchać” od skrótu klawiaturowego (tło, następnie panel przez chrome.storage.session). */
export const VOICE_START_KEY = 'too-voice-start';
/** Sygnał oznacza zgodę na mikrofon udzieloną w karcie zgody (z karty do panelu). */
export const VOICE_CONSENT_KEY = 'too-voice-consent';
/** Sygnał ze skrótu jest ważny przez 15 s (panel mógł się dopiero otwierać). */
export function currentSignal(marker: unknown, now: number = Date.now(), validityMs = 15_000): boolean {
  return typeof marker === 'number' && now - marker >= 0 && now - marker < validityMs;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
