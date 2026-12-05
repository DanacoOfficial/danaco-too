// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/text/errors.ts
// Responsibility:   Implements errors.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Komunikaty błędów dla użytkownika: co się stało (tytuł) i co zrobić (opis); szczegóły techniczne osobno.
import { TEXT } from './pl.ts';

export interface ErrorDescription {
  title: string;
  description: string;
  details?: string;
}

export interface Message {
  title: string;
  description: string;
}

type ErrorCode = keyof typeof TEXT.errors.codes;

/** Kody, dla których komunikat serwera jest konkretny (na przykład „Takie zadanie już czeka w kolejce.”) i lepszy od ogólnego. */
const CODES_WITH_SERVER_MESSAGE = new Set(['E_BAD_REQUEST', 'E_CONFLICT', 'E_NOT_FOUND']);

/** Funkcja zwraca komunikat dla kodu błędu kontraktu; dla kodów spoza kontraktu (na przykład HTTP_502) zwraca komunikat ogólny. */
export function codeMessage(code: string): Message {
  return (TEXT.errors.codes as Record<string, Message>)[code] ?? TEXT.errors.default;
}

/** Tytuł błędu do pokazania użytkownikowi: komunikat serwera tylko dla kodów, w których jest konkretny. */
export function titleError(code: string, serverMessage: string | undefined): string {
  if (serverMessage && CODES_WITH_SERVER_MESSAGE.has(code)) return serverMessage;
  return codeMessage(code as ErrorCode).title;
}

interface ErrorWithCode {
  code: string;
  message: string;
  description: string;
  details: string;
}

function hasCode(error: unknown): error is ErrorWithCode {
  return error instanceof Error && typeof (error as Partial<ErrorWithCode>).code === 'string' && typeof (error as Partial<ErrorWithCode>).description === 'string';
}

/** Funkcja opisuje dowolny błąd: błąd serwera według kodu, a inny wyjątek — komunikat domyślny ekranu z treścią wyjątku w szczegółach. */
export function errorDescription(error: unknown, fallback: Message | string): ErrorDescription {
  const base: Message = typeof fallback === 'string' ? { title: fallback, description: TEXT.errors.default.description } : fallback;
  if (hasCode(error)) return { title: error.message, description: error.description, details: error.details };
  if (error instanceof Error && error.message) return { ...base, details: error.message };
  return { ...base };
}

/**
 * Błąd rejestracji urządzenia (ekran „Pierwsze urządzenie” i „Kolejne urządzenie”): limit nieudanych prób (429,
 * `E_RATE_LIMITED`) i kod błędny, użyty albo wygasły (403, `E_PAIRING_CODE_INVALID`, `E_PAIRING_CODE_EXPIRED`) dostają
 * komunikat z instrukcją; pozostałe — opis ogólny według kodu. Kod i komunikat serwera zostają w „Szczegółach”.
 */
export function pairingErrorDescription(error: unknown, fallback: Message): ErrorDescription {
  const general = errorDescription(error, fallback);
  const b = error as { code?: unknown; status?: unknown } | null;
  const code = typeof b?.code === 'string' ? b.code : '';
  const status = typeof b?.status === 'number' ? b.status : 0;
  const p = TEXT.pairing;
  if (code === 'E_RATE_LIMITED' || status === 429) return { ...p.errorLimit, details: general.details };
  if (code === 'E_PAIRING_CODE_INVALID' || code === 'E_PAIRING_CODE_EXPIRED' || status === 403) return { ...p.errorCode, details: general.details };
  return general;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
